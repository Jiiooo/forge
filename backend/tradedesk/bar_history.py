"""Riwayat bar OHLCV bersama (T8B-0, R8): satu pemilik per (akun, simbol, tf) untuk alert dan bot.

- Pemakai mendaftar kunci dengan `acquire(key, owner)` / `release(key, owner)`. Langganan bar supervisor dibuka
  saat pemakai pertama datang dan ditutup saat pemakai terakhir pergi (riwayat kunci itu ikut dibuang).
- Muat `candles(limit + 1)` sekali per kunci (permintaan serentak digabung). Bar terakhir = bar berjalan.
- Event bar: bar sama → perbarui bar berjalan; bar baru → bar lama masuk daftar tutup (dipotong ke `limit`);
  celah > 1 TF → kunci dibuang dan dimuat ulang tanpa evaluasi.
- Listener dipanggil `(key, reason)` di luar lock: `"bar"` (ada bar tutup baru) atau `"load"` (riwayat baru dimuat
  dan ada bar tutup yang belum pernah dievaluasi untuk kunci itu; T5-10: muat ulang di tengah bar yang sama diam).
"""
from __future__ import annotations

import asyncio
import logging
import threading
from typing import Any, Awaitable, Callable

log = logging.getLogger("tradedesk.bars")

HIST_KEEP = 5000                      # bar tutup yang disimpan per kunci: alert gambar + indikator lama memakai semuanya (R7)
MT5_WINDOW = 2000                     # jendela hitung alert MT5 dan bot: slice bar tutup terakhir (R5)
HIST_BARS = MT5_WINDOW
TF_MS = {"M1": 60_000, "M5": 300_000, "M15": 900_000, "M30": 1_800_000, "H1": 3_600_000, "H4": 14_400_000,
         "D1": 86_400_000, "W1": 604_800_000, "MN1": 2_678_400_000}

Key = tuple[str, str, str]


class HistoryError(Exception):
    """Riwayat tidak bisa dimuat (akun tidak siap / belum ada data)."""


def norm_bar(b: dict) -> dict:
    """Bar lengkap `{t,o,h,l,c,v}`. Sumber yang hanya punya `t` + `c` (tes lama) diisi o=h=l=c, v=0."""
    c = b["c"]
    return {"t": b["t"], "o": b.get("o", c), "h": b.get("h", c), "l": b.get("l", c), "c": c, "v": b.get("v", 0)}


class BarHistory:
    def __init__(self, *, subscribe: Callable[[str, str, str], Any], unsubscribe: Callable[[str, str, str], Any],
                 fetch: Callable[..., Awaitable[Any]] | None = None, limit: int = HIST_KEEP) -> None:
        self._subscribe, self._unsubscribe, self._fetch = subscribe, unsubscribe, fetch
        self.limit = limit
        self.lock = threading.RLock()
        self.hist: dict[Key, dict] = {}                 # key -> {"bars": [tutup...], "cur": bar, "times": [t...]}
        self.owners: dict[Key, set[str]] = {}
        self.evaluated_t: dict[Key, int] = {}           # waktu bar berjalan saat evaluasi terakhir (T5-10)
        self.listeners: list[Callable[[Key, str], Any]] = []
        self._loading: dict[Key, asyncio.Future] = {}

    # ---------- pemilik ----------
    def add_listener(self, fn: Callable[[Key, str], Any]) -> None:
        self.listeners.append(fn)

    def acquire(self, key: Key, owner: str) -> bool:
        """Daftarkan pemakai. False bila akun tidak dikenal supervisor (KeyError)."""
        with self.lock:
            owners = self.owners.get(key)
            if owners is not None and owner in owners:
                return True
            if not owners:
                try:
                    self._subscribe(*key)
                except KeyError:
                    return False
                owners = self.owners.setdefault(key, set())
            owners.add(owner)
            return True

    def release(self, key: Key, owner: str) -> None:
        with self.lock:
            owners = self.owners.get(key)
            if not owners or owner not in owners:
                return
            owners.discard(owner)
            if owners:
                return
            del self.owners[key]
            self._unsubscribe(*key)
            self.hist.pop(key, None)
            self.evaluated_t.pop(key, None)

    def missing(self) -> list[Key]:
        with self.lock:
            return [k for k in sorted(self.owners) if k not in self.hist]

    # ---------- baca ----------
    def closed(self, key: Key, window: int | None = None) -> list[dict]:
        """Salinan dangkal bar tutup; `window` = hanya N terakhir (MT5_WINDOW untuk alert MT5 dan bot). Kosong bila belum dimuat."""
        with self.lock:
            h = self.hist.get(key)
            if not h:
                return []
            return list(h["bars"][-window:]) if window else list(h["bars"])

    def times(self, key: Key) -> list[int] | None:
        """Waktu semua bar termasuk bar berjalan (naik); dipakai alert gambar."""
        with self.lock:
            h = self.hist.get(key)
            if h is None:
                return None
            if "times" not in h:
                h["times"] = [b["t"] for b in h["bars"]] + [h["cur"]["t"]]
            return h["times"]

    # ---------- muat ----------
    async def ensure(self, key: Key) -> None:
        """Muat riwayat bila belum ada. Permintaan serentak untuk kunci sama digabung."""
        if key in self.hist:
            return
        fut = self._loading.get(key)
        if fut is None:
            fut = asyncio.ensure_future(self._load(key))
            self._loading[key] = fut

            def _done(f: asyncio.Future, key: Key = key) -> None:
                if self._loading.get(key) is f:
                    del self._loading[key]
                if not f.cancelled():
                    f.exception()                       # tandai terbaca
            fut.add_done_callback(_done)
        await asyncio.shield(fut)

    def loading(self, key: Key) -> bool:
        return key in self._loading

    async def _load(self, key: Key) -> None:
        if self._fetch is None:
            raise HistoryError("Sumber candle tidak tersedia")
        reply = await self._fetch(key[0], key[1], key[2], self.limit + 1, None)
        if not reply.ok or not reply.data.get("bars"):
            raise HistoryError(reply.error or "Belum ada data bar")
        self.set_history(key, reply.data["bars"])

    def set_history(self, key: Key, bars: list[dict], reason: str = "muat") -> None:
        """Pasang riwayat (urut naik; bar terakhir = bar berjalan).

        T5-10: listener dipanggil hanya bila ada bar tutup yang belum pernah dievaluasi (`evaluated_t`)."""
        if not bars:
            return
        bars = [norm_bar(b) for b in bars[-(self.limit + 1):]]
        with self.lock:
            self.hist[key] = {"bars": bars[:-1], "cur": bars[-1], "times": [b["t"] for b in bars]}
            prev = self.evaluated_t.get(key)
            log.info("Riwayat bar dimuat %s/%s/%s: %d bar, bar berjalan %s, alasan=%s",
                     key[0], key[1], key[2], len(bars), bars[-1]["t"], reason)
            fire = prev is None or bars[-1]["t"] > prev
            if fire:
                self.evaluated_t[key] = bars[-1]["t"]
        if fire:
            self._notify(key, "load")

    def on_bar(self, evt: dict) -> None:
        key = (evt["account_id"], evt["symbol"], evt["tf"])
        with self.lock:
            h = self.hist.get(key)
            if h is None:
                return
            bar = norm_bar(evt)
            cur = h["cur"]
            if bar["t"] < cur["t"]:
                return
            if bar["t"] == cur["t"]:
                h["cur"] = bar
                return
            gap = bar["t"] - cur["t"] > TF_MS.get(key[2], 0)    # bar terlewat (server mati/akhir pekan): muat ulang
            h["bars"].append(cur)
            del h["bars"][:-self.limit]
            h["cur"] = bar
            if gap:
                self.hist.pop(key, None)
                return
            if "times" in h:
                h["times"].append(bar["t"])
                del h["times"][:-(self.limit + 1)]
            log.info("Bar tutup baru %s/%s/%s: bar baru %s", key[0], key[1], key[2], bar["t"])
            self.evaluated_t[key] = bar["t"]
        self._notify(key, "bar")

    def _notify(self, key: Key, reason: str) -> None:
        for fn in list(self.listeners):
            try:
                fn(key, reason)
            except Exception:
                log.exception("listener riwayat bar gagal %s", key)
