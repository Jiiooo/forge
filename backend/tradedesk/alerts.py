"""Alert harga di server (Tahap 4 T1): tabel `alerts` + pemeriksa tick yang jalan di proses utama.

Pemicu = bid. `ref_side` (±1, sisi harga terhadap level saat alert dibuat/digeser) disimpan di database, sehingga
celah harga saat server mati atau akhir pekan tetap memicu alert pada tick pertama sesudahnya. Perubahan status
active→fired memakai CAS pada `version`: dua tick cepat hanya menghasilkan satu event. Tanpa panggilan MT5.
"""
from __future__ import annotations

import bisect
import json
import logging
import math
import re
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Callable

from . import indicators

log = logging.getLogger("tradedesk.alerts")

MAX_ACTIVE_PER_ACCOUNT = 200
MAX_MESSAGE = 200
UNMONITORED_AFTER_S = 60
CONDS = ("cross", "up", "down")
KINDS = ("price", "drawing", "indicator")
DRAWING_TOOLS = ("hline", "hray", "trendline", "ray", "parallel")
DRAWING_LINES = ("main", "upper", "lower")
MIN_N, MAX_N = 2, 500
HIST_LIMIT = 5000                      # bar yang dimuat per (akun, simbol, tf): indeks bar + riwayat close indikator
TF_MS = {"M1": 60_000, "M5": 300_000, "M15": 900_000, "M30": 1_800_000, "H1": 3_600_000, "H4": 14_400_000,
         "D1": 86_400_000, "W1": 604_800_000, "MN1": 2_678_400_000}
ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS alerts (
         id TEXT PRIMARY KEY,
         account_id TEXT NOT NULL,
         symbol TEXT NOT NULL,
         cond TEXT NOT NULL,
         price REAL NOT NULL,
         ref_side INTEGER NOT NULL,
         message TEXT NOT NULL,
         status TEXT NOT NULL,
         version INTEGER NOT NULL,
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL,
         fired_at INTEGER,
         fired_price REAL)""",
    "CREATE INDEX IF NOT EXISTS alerts_account_status ON alerts (account_id, status)",
)


class AlertError(ValueError):
    """Isi alert tidak valid atau batas jumlah tercapai (422)."""


class AlertConflict(Exception):
    """Versi lama atau id milik akun lain (409)."""


class AlertNotFound(Exception):
    """Alert tidak ada (404)."""


def side_of(bid: float, price: float, ref_side: int) -> int:
    """Sisi bid terhadap level. Bid == level dianggap sudah menyentuh: sisi seberang ref_side."""
    if bid > price:
        return 1
    if bid < price:
        return -1
    return -ref_side


def ref_side_for(bid: float, price: float) -> int:
    return 1 if bid >= price else -1


def bar_index(times: list[int], tf_ms: int, t: float) -> float | None:
    """Indeks bar (pecahan) untuk waktu t. KLineChart menggambar di ruang indeks, jadi akhir pekan tidak
    memakan ruang: interpolasi antar bar memakai indeks, bukan waktu kalender (Q2)."""
    if not times:
        return None
    if t >= times[-1]:
        return (len(times) - 1) + (t - times[-1]) / tf_ms
    if t <= times[0]:
        return (t - times[0]) / tf_ms
    i = bisect.bisect_right(times, t) - 1
    return i + (t - times[i]) / (times[i + 1] - times[i])


def level_at(alert: dict, t_ms: float, times: list[int] | None = None) -> float | None:
    """Level alert pada waktu t. price: konstan. drawing: garis alat gambar di ruang indeks bar `ref.tf`
    (`times` = waktu bar TF itu, naik). None = garis tidak mencakup waktu itu / data bar belum ada."""
    if alert.get("kind", "price") == "price":
        return alert["price"]
    ref = alert["ref"]
    if alert["kind"] != "drawing":
        return None
    tool, pts = ref["tool"], ref["points"]
    if tool == "hline":
        return pts[0]["p"]
    tf_ms = TF_MS.get(ref["tf"])
    if not times or tf_ms is None:
        return None
    i = bar_index(times, tf_ms, t_ms)
    ia = bar_index(times, tf_ms, pts[0]["t"])
    if i is None or ia is None:
        return None
    if tool == "hray":
        return pts[0]["p"] if i >= ia - 1e-9 else None
    ib = bar_index(times, tf_ms, pts[1]["t"])
    if ib is None:
        return None
    eps = 1e-9
    line_a = pts[0]["p"]
    slope = 0.0 if abs(ib - ia) < eps else (pts[1]["p"] - pts[0]["p"]) / (ib - ia)
    on_main = line_a + slope * (i - ia)
    if tool == "trendline":
        return on_main if min(ia, ib) - eps <= i <= max(ia, ib) + eps else None
    if tool == "ray":
        ok = i >= ia - eps if ib >= ia else i <= ia + eps
        return on_main if ok else None
    if tool == "parallel":
        if not min(ia, ib) - eps <= i <= max(ia, ib) + eps:
            return None
        ic = bar_index(times, tf_ms, pts[2]["t"])
        if ic is None:
            return None
        second = pts[2]["p"] + slope * (i - ic)
        line = ref.get("line", "main")
        if line == "main":
            return on_main
        return max(on_main, second) if line == "upper" else min(on_main, second)
    return None


def validate_price(v: Any) -> float:
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or v <= 0:
        raise AlertError("Harga harus angka lebih dari 0")
    return float(v)


def validate_cond(v: Any) -> str:
    if v not in CONDS:
        raise AlertError(f"Kondisi harus salah satu dari {', '.join(CONDS)}")
    return v


def validate_message(v: Any) -> str:
    if not isinstance(v, str):
        raise AlertError("Pesan harus teks")
    if len(v) > MAX_MESSAGE:
        raise AlertError(f"Pesan maksimal {MAX_MESSAGE} karakter")
    return v


def validate_ref_indicator(ref: Any, cond: str) -> dict:
    """Validasi `ref` alert indikator: {ind, n, tf, value?}. RSI wajib `value`; MA dibandingkan dengan close."""
    from .protocol import TIMEFRAMES
    if not isinstance(ref, dict):
        raise AlertError("ref indikator wajib objek")
    ind, n, tf = ref.get("ind"), ref.get("n"), ref.get("tf")
    if ind not in indicators.INDICATORS:
        raise AlertError(f"Indikator harus salah satu dari {', '.join(indicators.INDICATORS)}")
    if not isinstance(n, int) or isinstance(n, bool) or not MIN_N <= n <= MAX_N:
        raise AlertError(f"n harus bilangan bulat {MIN_N}–{MAX_N}")
    if tf not in TIMEFRAMES:
        raise AlertError(f"tf harus salah satu dari {', '.join(TIMEFRAMES)}")
    out: dict = {"ind": ind, "n": n, "tf": tf}
    if ind == "rsi":
        v = ref.get("value")
        if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or not 0 <= v <= 100:
            raise AlertError("Nilai RSI harus angka 0–100")
        out["value"] = float(v)
    return out


def validate_line(v: Any) -> str:
    if v not in DRAWING_LINES:
        raise AlertError(f"line harus salah satu dari {', '.join(DRAWING_LINES)}")
    return v


def drawing_ref(drawing: dict, tf: Any, line: Any) -> dict:
    """Bentuk `ref` alert gambar dari baris gambar (salinan titik). Alat tidak didukung/titik kurang → AlertError."""
    from .protocol import TIMEFRAMES
    tool = drawing["tool"]
    if tool not in DRAWING_TOOLS:
        raise AlertError("Alat gambar ini belum bisa dipasangi alert")
    need = {"hline": 1, "hray": 1, "parallel": 3}.get(tool, 2)
    if len(drawing["points"]) < need:
        raise AlertError("Gambar belum lengkap")
    if tf not in TIMEFRAMES:
        raise AlertError(f"tf harus salah satu dari {', '.join(TIMEFRAMES)}")
    line = validate_line(line if line is not None else "main")
    if line != "main" and tool != "parallel":
        raise AlertError("Pilihan garis hanya untuk kanal")
    return {"drawing_id": drawing["id"], "tool": tool, "tf": tf, "points": drawing["points"][:need], "line": line}


class AlertStore:
    def __init__(self, path: Path | str, now_ms=lambda: int(time.time() * 1000)) -> None:
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.now_ms = now_ms
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)
            have = {r[1] for r in self.conn.execute("PRAGMA table_info(alerts)")}
            if "kind" not in have:                 # T5-6: migrasi idempoten, alert lama tetap 'price'
                self.conn.execute("ALTER TABLE alerts ADD COLUMN kind TEXT NOT NULL DEFAULT 'price'")
            if "ref" not in have:
                self.conn.execute("ALTER TABLE alerts ADD COLUMN ref TEXT")

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def _query(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            cur = self.conn.execute(sql, params)
            cols = [c[0] for c in cur.description]
            rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        for row in rows:
            if isinstance(row.get("ref"), str):
                row["ref"] = json.loads(row["ref"])
        return rows

    def list(self, account_id: str) -> list[dict]:
        return self._query("SELECT * FROM alerts WHERE account_id=? ORDER BY created_at, id", (account_id,))

    def active(self) -> list[dict]:
        return self._query("SELECT * FROM alerts WHERE status='active'")

    def get(self, alert_id: str) -> dict | None:
        rows = self._query("SELECT * FROM alerts WHERE id=?", (alert_id,))
        return rows[0] if rows else None

    def _active_count(self, account_id: str) -> int:
        return self.conn.execute("SELECT COUNT(*) FROM alerts WHERE account_id=? AND status='active'",
                                 (account_id,)).fetchone()[0]

    def create(self, alert_id: str, account_id: str, symbol: str, cond: str, price: float, ref_side: int,
               message: str, kind: str = "price", ref: dict | None = None) -> tuple[dict, bool]:
        """Buat alert aktif. Id sama dikirim ulang → baris yang ada (created=False), idempoten."""
        if not ID_RE.match(alert_id):
            raise AlertError("id alert tidak valid")
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute("SELECT account_id FROM alerts WHERE id=?", (alert_id,)).fetchone()
                created = cur is None
                if cur is not None:
                    if cur[0] != account_id:
                        raise AlertConflict("id alert milik akun lain")
                else:
                    if self._active_count(account_id) >= MAX_ACTIVE_PER_ACCOUNT:
                        raise AlertError(f"Batas {MAX_ACTIVE_PER_ACCOUNT} alert aktif per akun tercapai")
                    self.conn.execute(
                        """INSERT INTO alerts (id, account_id, symbol, cond, price, ref_side, message, status, version,
                             created_at, updated_at, kind, ref) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?)""",
                        (alert_id, account_id, symbol, cond, price, ref_side, message, now, now, kind,
                         None if ref is None else json.dumps(ref, separators=(",", ":"))))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(alert_id)
        assert row is not None
        return row, created

    def update(self, alert_id: str, version: Any, changes: dict, ref_side: int | None, reactivate: bool) -> dict:
        """Ubah harga/kondisi/pesan atau aktifkan ulang; versi lama → AlertConflict."""
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute("SELECT account_id, status, version FROM alerts WHERE id=?",
                                        (alert_id,)).fetchone()
                if cur is None:
                    raise AlertNotFound("Alert tidak ditemukan")
                account_id, status, cur_version = cur
                if version != cur_version:
                    raise AlertConflict("Alert sudah diubah di perangkat lain")
                sets, params = ["version=version+1", "updated_at=?"], [now]
                for col, val in changes.items():
                    sets.append(f"{col}=?")
                    params.append(json.dumps(val, separators=(",", ":")) if col == "ref" else val)
                if ref_side is not None:
                    sets.append("ref_side=?")
                    params.append(ref_side)
                if reactivate:
                    if status != "active" and self._active_count(account_id) >= MAX_ACTIVE_PER_ACCOUNT:
                        raise AlertError(f"Batas {MAX_ACTIVE_PER_ACCOUNT} alert aktif per akun tercapai")
                    sets += ["status='active'", "fired_at=NULL", "fired_price=NULL"]
                params.append(alert_id)
                self.conn.execute(f"UPDATE alerts SET {', '.join(sets)} WHERE id=?", params)
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(alert_id)
        assert row is not None
        return row

    def fire(self, alert_id: str, version: int, price: float) -> dict | None:
        """CAS active→fired. None bila alert sudah berubah/terpicu (event tidak boleh dobel)."""
        now = self.now_ms()
        with self.lock:
            n = self.conn.execute(
                """UPDATE alerts SET status='fired', fired_at=?, fired_price=?, version=version+1, updated_at=?
                   WHERE id=? AND status='active' AND version=?""", (now, price, now, alert_id, version)).rowcount
        return self.get(alert_id) if n == 1 else None

    def for_drawing(self, drawing_id: str) -> list[dict]:
        """Alert aktif yang menunjuk gambar ini (disaring di Python; jumlahnya kecil)."""
        return [r for r in self._query("SELECT * FROM alerts WHERE status='active' AND kind='drawing'")
                if (r.get("ref") or {}).get("drawing_id") == drawing_id]

    def cancel(self, alert_id: str) -> bool:
        now = self.now_ms()
        with self.lock:
            return self.conn.execute(
                "UPDATE alerts SET status='cancelled', version=version+1, updated_at=? WHERE id=? AND status='active'",
                (now, alert_id)).rowcount == 1

    def cancel_for_account(self, account_id: str) -> int:
        """T7A-3: batalkan semua alert aktif akun yang dihapus."""
        now = self.now_ms()
        with self.lock:
            return self.conn.execute(
                "UPDATE alerts SET status='cancelled', version=version+1, updated_at=? WHERE account_id=? AND status='active'",
                (now, account_id)).rowcount

    def delete(self, alert_id: str, account_id: str) -> dict | None:
        row = self.get(alert_id)
        if row is None or row["account_id"] != account_id:
            return None
        with self.lock:
            self.conn.execute("DELETE FROM alerts WHERE id=? AND account_id=?", (alert_id, account_id))
        return row


class AlertChecker:
    """Memeriksa alert aktif pada setiap tick, melacak kesehatan akun (D3), dan memiliki langganan tick server."""

    def __init__(self, store: AlertStore, *, subscribe: Callable[[str, str, None], None],
                 unsubscribe: Callable[[str, str, None], None], emit: Callable[[dict], Any],
                 notify: Callable[[str, dict], Any] = lambda kind, payload: None,
                 now: Callable[[], float] = time.monotonic) -> None:
        self.store = store
        self._subscribe, self._unsubscribe = subscribe, unsubscribe
        self.emit = emit
        self._notify = notify
        self.now = now
        self.lock = threading.RLock()
        self.last_bid: dict[tuple[str, str], float] = {}
        self.cache: dict[tuple[str, str], list[dict]] = {}
        self.subscribed: set[tuple[str, str]] = set()
        # T5-6: riwayat bar per (akun, simbol, tf) untuk alert gambar (indeks bar) dan indikator (close bar tutup)
        self.hist: dict[tuple[str, str, str], dict] = {}
        self.evaluated_t: dict[tuple[str, str, str], int] = {}     # T5-10: waktu bar berjalan saat evaluasi terakhir
        self.bar_subscribed: set[tuple[str, str, str]] = set()
        self.state: dict[str, str] = {}            # akun -> state terakhir dari event health
        self.bad_since: dict[str, float] = {}      # akun ber-alert aktif yang tidak HEALTHY sejak kapan
        self.warned: set[str] = set()              # akun yang sudah dikirimi notify("unmonitored")
        self.reload()

    # ---------- notifikasi ----------
    def notify(self, kind: str, payload: dict) -> None:
        try:
            self._notify(kind, payload)
        except Exception:
            log.exception("notify(%s) gagal", kind)

    # ---------- cache + langganan ----------
    def reload(self) -> None:
        """Muat ulang alert aktif dari database dan selaraskan langganan tick (panggil setelah setiap CRUD)."""
        with self.lock:
            cache: dict[tuple[str, str], list[dict]] = {}
            for row in self.store.active():
                cache.setdefault((row["account_id"], row["symbol"]), []).append(row)
            self.cache = cache
            self.sync_subscriptions()

    def sync_subscriptions(self) -> None:
        with self.lock:
            wanted = set(self.cache)
            for key in sorted(wanted - self.subscribed):
                try:
                    self._subscribe(key[0], key[1], None)
                except KeyError:        # akun tidak ada lagi di accounts.json: alert tetap tersimpan, tidak dipantau
                    log.warning("Alert untuk akun tidak dikenal: %s", key[0])
                    continue
                self.subscribed.add(key)
            for key in sorted(self.subscribed - wanted):
                self._unsubscribe(key[0], key[1], None)
                self.subscribed.discard(key)
            wanted_bars = {(k[0], k[1], row["ref"]["tf"]) for k, rows in self.cache.items() for row in rows
                           if row.get("kind", "price") != "price"}
            for bkey in sorted(wanted_bars - self.bar_subscribed):
                try:
                    self._subscribe(*bkey)
                except KeyError:
                    continue
                self.bar_subscribed.add(bkey)
            for bkey in sorted(self.bar_subscribed - wanted_bars):
                self._unsubscribe(*bkey)
                self.bar_subscribed.discard(bkey)
                self.hist.pop(bkey, None)
                self.evaluated_t.pop(bkey, None)

    def has_active(self, account_id: str) -> bool:
        return any(k[0] == account_id for k in self.cache)

    # ---------- tick ----------
    def on_tick(self, account_id: str, symbol: str, bid: float) -> None:
        key = (account_id, symbol)
        with self.lock:
            self.last_bid[key] = bid
            rows = self.cache.get(key)
            if not rows:
                return
            fired: list[dict] = []
            stale = False
            for row in list(rows):
                kind = row.get("kind", "price")
                if kind == "indicator":         # indikator hanya dicek saat bar tutup (on_bar)
                    continue
                level = row["price"] if kind == "price" else self._drawing_level(row)
                if level is None:
                    continue
                side = side_of(bid, level, row["ref_side"])
                if side == row["ref_side"]:
                    continue
                if row["cond"] == "up" and side != 1 or row["cond"] == "down" and side != -1:
                    continue
                done = self.store.fire(row["id"], row["version"], bid)
                rows.remove(row)
                if done is None:      # sudah diubah/terpicu di tempat lain: cache basi, muat ulang
                    stale = True
                else:
                    fired.append(done)
            self._after_fire(key, rows, fired, stale)
        self._publish(account_id, fired)

    def _after_fire(self, key: tuple[str, str], rows: list[dict], fired: list[dict], stale: bool) -> None:
        if stale:
            self.reload()
        else:
            if not rows:
                self.cache.pop(key, None)
            if fired:
                self.sync_subscriptions()

    def _publish(self, account_id: str, fired: list[dict]) -> None:
        for done in fired:
            payload = {"id": done["id"], "account_id": done["account_id"], "symbol": done["symbol"],
                       "price": done["fired_price"], "message": done["message"], "fired_at": done["fired_at"]}
            self.emit({"type": "alert_fired", **payload})
            self.emit(self.changed_event(account_id))
            self.notify("fired", payload)

    # ---------- T5-6: bar, gambar, indikator ----------
    def _drawing_level(self, row: dict) -> float | None:
        h = self.hist.get((row["account_id"], row["symbol"], row["ref"]["tf"]))
        if not h:
            return None
        return level_at(row, h["times"][-1], h["times"])

    def missing_history(self) -> list[tuple[str, str, str]]:
        with self.lock:
            return [k for k in sorted(self.bar_subscribed) if k not in self.hist]

    def set_history(self, key: tuple[str, str, str], bars: list[dict], reason: str = "muat") -> None:
        """Pasang riwayat bar (urut naik; bar terakhir = bar berjalan, tidak dipakai indikator).

        T5-10: evaluasi hanya bila ada bar tutup baru yang belum pernah dievaluasi (`evaluated_t`);
        muat ulang di tengah bar yang sama hanya mengisi riwayat, tanpa memicu."""
        if not bars:
            return
        bars = bars[-HIST_LIMIT:]
        with self.lock:
            self.hist[key] = {"times": [b["t"] for b in bars], "closes": [b["c"] for b in bars[:-1]],
                              "cur_t": bars[-1]["t"], "cur_c": bars[-1]["c"]}
            prev = self.evaluated_t.get(key)
            log.info("Riwayat alert dimuat %s/%s/%s: %d bar, bar berjalan %s, alasan=%s",
                     key[0], key[1], key[2], len(bars), bars[-1]["t"], reason)
            if prev is None or bars[-1]["t"] > prev:
                fired = self._eval_indicators(key)      # pertama kali (start server) / ada bar tutup baru
                self.evaluated_t[key] = bars[-1]["t"]
            else:
                fired = []
        self._publish(key[0], fired)

    def on_bar(self, evt: dict) -> None:
        key = (evt["account_id"], evt["symbol"], evt["tf"])
        with self.lock:
            h = self.hist.get(key)
            if h is None or key not in self.bar_subscribed:
                return
            t = evt["t"]
            if t < h["cur_t"]:
                return
            if t == h["cur_t"]:
                h["cur_c"] = evt["c"]
                return
            gap = t - h["cur_t"] > TF_MS.get(key[2], 0)         # bar terlewat (server mati/akhir pekan): muat ulang
            h["closes"].append(h["cur_c"])                      # bar sebelumnya tutup
            h["times"].append(t)
            h["cur_t"], h["cur_c"] = t, evt["c"]
            for lst in (h["times"], h["closes"]):
                del lst[:-HIST_LIMIT]
            log.info("Bar tutup dievaluasi %s/%s/%s: bar baru %s", key[0], key[1], key[2], t)
            fired = self._eval_indicators(key)
            self.evaluated_t[key] = t
            if gap:
                self.hist.pop(key, None)
        self._publish(key[0], fired)

    def observe(self, kind: str, ref: dict, bid: float | None, key: tuple[str, str, str]) -> tuple[float, float] | None:
        """(nilai yang diamati, level) untuk alert gambar/indikator, atau None bila data belum cukup."""
        h = self.hist.get(key)
        if h is None:
            return None
        if kind == "drawing":
            if bid is None:
                return None
            lvl = level_at({"kind": "drawing", "ref": ref}, h["times"][-1], h["times"])
            return None if lvl is None else (bid, lvl)
        v = indicators.compute(ref["ind"], h["closes"], ref["n"])
        if v is None:
            return None
        if ref["ind"] == "rsi":
            return v, ref["value"]
        return h["closes"][-1], v

    def _eval_indicators(self, key: tuple[str, str, str]) -> list[dict]:
        acc, sym, tf = key
        rows = self.cache.get((acc, sym))
        if not rows:
            return []
        fired: list[dict] = []
        stale = False
        for row in list(rows):
            if row.get("kind") != "indicator" or row["ref"]["tf"] != tf:
                continue
            obs = self.observe("indicator", row["ref"], None, key)
            if obs is None:
                continue
            value, level = obs
            side = side_of(value, level, row["ref_side"])
            if side == row["ref_side"]:
                continue
            if row["cond"] == "up" and side != 1 or row["cond"] == "down" and side != -1:
                continue
            done = self.store.fire(row["id"], row["version"], self.hist[key]["closes"][-1])
            rows.remove(row)
            if done is None:
                stale = True
            else:
                fired.append(done)
        self._after_fire((acc, sym), rows, fired, stale)
        return fired

    def ref_side_for_new(self, kind: str, ref: dict | None, price: float, account_id: str, symbol: str) -> int:
        """ref_side untuk alert baru/diubah. Gambar/indikator butuh riwayat bar (API memuatnya dulu)."""
        if kind == "price":
            return ref_side_for(self.last_bid[(account_id, symbol)], price)
        key = (account_id, symbol, ref["tf"])      # type: ignore[index]
        with self.lock:
            obs = self.observe(kind, ref, self.last_bid.get((account_id, symbol)), key)  # type: ignore[arg-type]
        if obs is None:
            raise AlertError("Garis tidak mencakup waktu sekarang" if kind == "drawing"
                             else "Data bar belum cukup untuk indikator ini")
        return ref_side_for(*obs)

    def drawing_changed(self, drawing: dict) -> set[str]:
        """Gambar diubah: salin titik baru ke alert aktif, hitung ulang ref_side. Alat tak didukung → cancelled."""
        touched: set[str] = set()
        for row in self.store.for_drawing(drawing["id"]):
            touched.add(row["account_id"])
            try:
                ref = drawing_ref(drawing, row["ref"]["tf"], row["ref"].get("line", "main"))
            except AlertError:
                self.store.cancel(row["id"])
                continue
            side = None
            with self.lock:
                obs = self.observe("drawing", ref, self.last_bid.get((row["account_id"], row["symbol"])),
                                   (row["account_id"], row["symbol"], ref["tf"]))
            if obs is not None:
                side = ref_side_for(*obs)
            try:
                self.store.update(row["id"], row["version"], {"ref": ref}, side, False)
            except (AlertConflict, AlertNotFound):
                pass
        if touched:
            self.reload()
        return touched

    def drawings_removed(self, drawing_ids: list[str]) -> set[str]:
        touched: set[str] = set()
        for did in drawing_ids:
            for row in self.store.for_drawing(did):
                if self.store.cancel(row["id"]):
                    touched.add(row["account_id"])
        if touched:
            self.reload()
        return touched

    # ---------- D3: akun tidak sehat ----------
    def on_health(self, evt: dict) -> None:
        was = self.monitored(evt["account_id"])
        self.state[evt["account_id"]] = evt["state"]
        self.check_monitoring()
        if self.has_active(evt["account_id"]) and was != self.monitored(evt["account_id"]):
            self.emit(self.changed_event(evt["account_id"]))

    def monitored(self, account_id: str) -> bool:
        return self.state.get(account_id, "STARTING") == "HEALTHY"

    def check_monitoring(self) -> None:
        with self.lock:
            now = self.now()
            accounts = {k[0] for k in self.cache}
            for acc in list(self.bad_since):
                if acc not in accounts:     # tidak ada alert aktif lagi: lupakan
                    del self.bad_since[acc]
                    self.warned.discard(acc)
            events: list[tuple[str, dict]] = []
            for acc in accounts:
                if self.monitored(acc):
                    self.bad_since.pop(acc, None)
                    if acc in self.warned:
                        self.warned.discard(acc)
                        events.append(("monitored", {"account_id": acc}))
                else:
                    since = self.bad_since.setdefault(acc, now)
                    if now - since >= UNMONITORED_AFTER_S and acc not in self.warned:
                        self.warned.add(acc)
                        events.append(("unmonitored", {"account_id": acc, "state": self.state.get(acc, "STARTING")}))
        for kind, payload in events:
            self.notify(kind, payload)

    def changed_event(self, account_id: str) -> dict:
        return {"type": "alerts_changed", "account_id": account_id, "monitored": self.monitored(account_id)}
