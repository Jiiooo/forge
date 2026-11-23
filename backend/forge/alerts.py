"""Alert harga di server (Tahap 4 T1): tabel `alerts` + pemeriksa tick yang jalan di proses utama.

Pemicu = bid. `ref_side` (±1, sisi harga terhadap level saat alert dibuat/digeser) disimpan di database, sehingga
celah harga saat server mati atau akhir pekan tetap memicu alert pada tick pertama sesudahnya. Perubahan status
active→fired memakai CAS pada `version`: dua tick cepat hanya menghasilkan satu event. Tanpa panggilan MT5.
"""
from __future__ import annotations

import asyncio
import bisect
import json
import logging
import math
import re
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable

from . import indicators, mt5ind
from .bar_history import HIST_KEEP, MT5_WINDOW, BarHistory
from .timeframes import TF_MS

log = logging.getLogger("forge.alerts")

MAX_ACTIVE_PER_ACCOUNT = 200
MAX_MESSAGE = 200
UNMONITORED_AFTER_S = 60
CONDS = ("cross", "up", "down")
KINDS = ("price", "drawing", "indicator")
DRAWING_TOOLS = ("hline", "hray", "trendline", "ray", "parallel")
DRAWING_LINES = ("main", "upper", "lower")
MIN_N, MAX_N = 2, 500
HIST_LIMIT = HIST_KEEP                 # simpanan bar tutup (5000): alert gambar + indikator lama seperti sebelum T8B-0 (R7)
MAX_MT5_PER_ACCOUNT = 100              # T8B-0: alert indikator MT5 aktif per akun
GIL_SWITCH_S = 0.0005                  # G2: hitung indikator Python di thread; interval ganti GIL kecil menjaga lag loop event (<50 ms)
MT5_TIMEOUT_S = 5.0                    # R4: batas hitung indikator per kunci bar
MT5_OPS = ("cross_value", "cross_buffer", "color_change", "direction_change")
ABSOLUTE_LEVEL_TYPES = ("MT5_AD", "MT5_OBV")      # R6: level bergantung bar pertama
ABSOLUTE_MSG = "Level AD/OBV bergantung bar pertama; gunakan perpotongan atau perubahan arah"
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
    from .timeframes import TIMEFRAMES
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


def is_mt5_ref(ref: Any) -> bool:
    """Ref baru (T8B-0) dibedakan dari ref lama oleh kunci `type`; ref lama memakai `ind`."""
    return isinstance(ref, dict) and "type" in ref


def _is_color_buffer(buf: dict) -> bool:
    return buf.get("style") == "none" and buf["key"].endswith("COLOR")


def color_buffer_of(spec: dict, key: str) -> str | None:
    """Buffer warna untuk `key`: `key` sendiri bila buffer warna, atau pasangannya (AO→COLOR, UPPER→UPPER_COLOR)."""
    colors = [b["key"] for b in spec["buffers"] if _is_color_buffer(b)]
    if key in colors:
        return key
    if f"{key}_COLOR" in colors:
        return f"{key}_COLOR"
    return "COLOR" if "COLOR" in colors and key in {b["key"] for b in spec["buffers"]} else None


def _number(v: Any, what: str) -> float:
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
        raise AlertError(f"{what} harus angka")
    return float(v)


def _mt5_spec(type_: Any, inputs: Any) -> tuple[dict, dict]:
    spec = mt5ind.spec_of(type_) if isinstance(type_, str) else None
    if spec is None:
        raise AlertError("Indikator MT5 tidak dikenal")
    if inputs is not None and not isinstance(inputs, dict):
        raise AlertError("inputs wajib objek")
    return spec, mt5ind.normalize_inputs(spec, inputs)


def _value_buffer(spec: dict, key: Any) -> str:
    bufs = {b["key"]: b for b in spec["buffers"]}
    if not isinstance(key, str) or key not in bufs:
        raise AlertError("Buffer tidak ada pada indikator ini")
    if _is_color_buffer(bufs[key]):
        raise AlertError("Buffer warna hanya untuk perubahan warna")
    return key


def validate_ref_mt5(ref: Any, cond: str) -> dict:
    """Validasi ref alert indikator MT5: {type, inputs, tf, buffer, op, value?|other?|color?}. Input dinormalisasi."""
    from .timeframes import TIMEFRAMES
    if not isinstance(ref, dict):
        raise AlertError("ref indikator wajib objek")
    spec, inputs = _mt5_spec(ref.get("type"), ref.get("inputs"))
    tf, op = ref.get("tf"), ref.get("op")
    if tf not in TIMEFRAMES:
        raise AlertError(f"tf harus salah satu dari {', '.join(TIMEFRAMES)}")
    if op not in MT5_OPS:
        raise AlertError(f"op harus salah satu dari {', '.join(MT5_OPS)}")
    type_ = ref["type"]
    out: dict = {"type": type_, "inputs": inputs, "tf": tf, "op": op}
    if op == "color_change":
        buf = color_buffer_of(spec, ref.get("buffer")) if isinstance(ref.get("buffer"), str) else None
        if buf is None:
            raise AlertError("Perubahan warna hanya untuk buffer warna")
        color = ref.get("color")
        if not isinstance(color, int) or isinstance(color, bool) or color < 0:
            raise AlertError("color harus bilangan bulat ≥ 0")
        out.update(buffer=buf, color=color)
        return out
    out["buffer"] = _value_buffer(spec, ref.get("buffer"))
    if op == "cross_value":
        if type_ in ABSOLUTE_LEVEL_TYPES:
            raise AlertError(ABSOLUTE_MSG)
        out["value"] = _number(ref.get("value"), "value")
    elif op == "cross_buffer":
        other = ref.get("other")
        if not isinstance(other, dict):
            raise AlertError("other wajib objek")
        if "type" in other:
            ospec, oinputs = _mt5_spec(other.get("type"), other.get("inputs"))
            obuf = _value_buffer(ospec, other.get("buffer"))
            otype = other["type"]
            same = otype == type_ and oinputs == inputs
            if not same and (type_ in ABSOLUTE_LEVEL_TYPES or otype in ABSOLUTE_LEVEL_TYPES):
                raise AlertError(ABSOLUTE_MSG)
            out["other"] = {"type": otype, "inputs": oinputs, "buffer": obuf}
            if same and obuf == out["buffer"]:
                raise AlertError("Buffer pembanding harus berbeda")
        else:
            obuf = _value_buffer(spec, other.get("buffer"))
            if obuf == out["buffer"]:
                raise AlertError("Buffer pembanding harus berbeda")
            out["other"] = {"buffer": obuf}
    return out


def validate_line(v: Any) -> str:
    if v not in DRAWING_LINES:
        raise AlertError(f"line harus salah satu dari {', '.join(DRAWING_LINES)}")
    return v


def drawing_ref(drawing: dict, tf: Any, line: Any) -> dict:
    """Bentuk `ref` alert gambar dari baris gambar (salinan titik). Alat tidak didukung/titik kurang → AlertError."""
    from .timeframes import TIMEFRAMES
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

    def _mt5_count(self, account_id: str) -> int:
        rows = self.conn.execute("SELECT ref FROM alerts WHERE account_id=? AND status='active' AND kind='indicator'",
                                 (account_id,)).fetchall()
        return sum(1 for (r,) in rows if r and '"type"' in r and is_mt5_ref(json.loads(r)))

    def _check_mt5_cap(self, account_id: str) -> None:
        if self._mt5_count(account_id) >= MAX_MT5_PER_ACCOUNT:
            raise AlertError(f"Batas {MAX_MT5_PER_ACCOUNT} alert indikator MT5 aktif per akun tercapai")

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
                    if is_mt5_ref(ref):
                        self._check_mt5_cap(account_id)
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
                cur = self.conn.execute("SELECT account_id, status, version, ref FROM alerts WHERE id=?",
                                        (alert_id,)).fetchone()
                if cur is None:
                    raise AlertNotFound("Alert tidak ditemukan")
                account_id, status, cur_version, old_ref = cur
                old_mt5 = is_mt5_ref(json.loads(old_ref)) if old_ref else False
                new_mt5 = is_mt5_ref(changes["ref"]) if "ref" in changes else old_mt5
                if new_mt5 and ((not old_mt5) or (reactivate and status != "active")):
                    self._check_mt5_cap(account_id)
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
                 now: Callable[[], float] = time.monotonic, history: BarHistory | None = None,
                 mt5_timeout_s: float = MT5_TIMEOUT_S) -> None:
        self.store = store
        self._subscribe, self._unsubscribe = subscribe, unsubscribe
        self.emit = emit
        self._notify = notify
        self.now = now
        self.lock = threading.RLock()
        self.last_bid: dict[tuple[str, str], float] = {}
        self.cache: dict[tuple[str, str], list[dict]] = {}
        self.subscribed: set[tuple[str, str]] = set()
        # T5-6/T8B-0: riwayat bar dipegang BarHistory (bersama bot); di sini hanya kunci yang dipakai alert
        self.history = history or BarHistory(subscribe=subscribe, unsubscribe=unsubscribe)
        self.history.add_listener(self._on_history)
        self.bar_subscribed: set[tuple[str, str, str]] = set()
        self.mt5_timeout_s = mt5_timeout_s
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="alert-ind")
        self.eval_error: dict[tuple[str, str, str], str] = {}      # kunci bar -> pesan, sampai evaluasi berikutnya sukses
        self._mt5_running: set[tuple[str, str, str]] = set()
        self._mt5_dirty: set[tuple[str, str, str]] = set()
        self._tasks: set[asyncio.Task] = set()
        self.state: dict[str, str] = {}            # akun -> state terakhir dari event health
        self.bad_since: dict[str, float] = {}      # akun ber-alert aktif yang tidak HEALTHY sejak kapan
        self.warned: set[str] = set()              # akun yang sudah dikirimi notify("unmonitored")
        self.reload()

    @property
    def hist(self) -> dict[tuple[str, str, str], dict]:
        return self.history.hist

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
                if self.history.acquire(bkey, "alerts"):
                    self.bar_subscribed.add(bkey)
            for bkey in sorted(self.bar_subscribed - wanted_bars):
                self.history.release(bkey, "alerts")
                self.bar_subscribed.discard(bkey)
                self.eval_error.pop(bkey, None)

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
        times = self.history.times((row["account_id"], row["symbol"], row["ref"]["tf"]))
        if not times:
            return None
        return level_at(row, times[-1], times)

    def missing_history(self) -> list[tuple[str, str, str]]:
        with self.lock:
            return [k for k in sorted(self.bar_subscribed) if k not in self.history.hist]

    def set_history(self, key: tuple[str, str, str], bars: list[dict], reason: str = "muat") -> None:
        """Fasad ke BarHistory (T5-10 ada di sana); evaluasi berjalan lewat `_on_history`."""
        self.history.set_history(key, bars, reason)

    def on_bar(self, evt: dict) -> None:
        """Fasad: di server, api.py memanggil `history.on_bar` sekali untuk alert dan bot."""
        if (evt["account_id"], evt["symbol"], evt["tf"]) in self.bar_subscribed:
            self.history.on_bar(evt)

    def _on_history(self, key: tuple[str, str, str], reason: str) -> None:
        """Ada bar tutup baru (atau riwayat baru dengan bar tutup belum dievaluasi): alert lama sinkron, MT5 di executor."""
        if key not in self.bar_subscribed:
            return
        with self.lock:
            fired = self._eval_indicators(key)
            has_mt5 = any(r.get("kind") == "indicator" and is_mt5_ref(r["ref"]) and r["ref"]["tf"] == key[2]
                          for r in self.cache.get((key[0], key[1]), []))
        self._publish(key[0], fired)
        if has_mt5:
            self._schedule_mt5(key)

    def observe(self, kind: str, ref: dict, bid: float | None, key: tuple[str, str, str]) -> tuple[float, float] | None:
        """(nilai yang diamati, level) untuk alert gambar/indikator lama, atau None bila data belum cukup."""
        h = self.history.hist.get(key)
        if h is None:
            return None
        if kind == "drawing":
            if bid is None:
                return None
            times = self.history.times(key)
            lvl = level_at({"kind": "drawing", "ref": ref}, times[-1], times)
            return None if lvl is None else (bid, lvl)
        closes = [b["c"] for b in h["bars"]]
        v = indicators.compute(ref["ind"], closes, ref["n"])
        if v is None:
            return None
        if ref["ind"] == "rsi":
            return v, ref["value"]
        return closes[-1], v

    def _eval_indicators(self, key: tuple[str, str, str]) -> list[dict]:
        """Alert indikator LAMA ({ind,...}); alert MT5 dievaluasi terpisah di executor."""
        acc, sym, tf = key
        rows = self.cache.get((acc, sym))
        if not rows:
            return []
        fired: list[dict] = []
        stale = False
        for row in list(rows):
            if row.get("kind") != "indicator" or row["ref"]["tf"] != tf or is_mt5_ref(row["ref"]):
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
            done = self.store.fire(row["id"], row["version"], self.history.hist[key]["bars"][-1]["c"])
            rows.remove(row)
            if done is None:
                stale = True
            else:
                fired.append(done)
        self._after_fire((acc, sym), rows, fired, stale)
        return fired

    def ref_side_for_new(self, kind: str, ref: dict | None, price: float, account_id: str, symbol: str) -> int:
        """ref_side untuk alert baru/diubah (harga, gambar, indikator lama). Butuh riwayat bar (API memuatnya dulu);
        alert MT5 memakai `ref_side_for_new_mt5`."""
        if kind == "price":
            return ref_side_for(self.last_bid[(account_id, symbol)], price)
        key = (account_id, symbol, ref["tf"])      # type: ignore[index]
        with self.lock:
            obs = self.observe(kind, ref, self.last_bid.get((account_id, symbol)), key)  # type: ignore[arg-type]
        if obs is None:
            raise AlertError("Garis tidak mencakup waktu sekarang" if kind == "drawing"
                             else "Data bar belum cukup untuk indikator ini")
        return ref_side_for(*obs)

    # ---------- T8B-0: alert indikator MT5 (executor, batas waktu) ----------
    @staticmethod
    def _spec_id(type_: str, inputs: dict) -> tuple[str, str]:
        return type_, json.dumps(inputs, sort_keys=True, separators=(",", ":"))

    @staticmethod
    def _needed_specs(refs: list[dict]) -> dict[tuple[str, str], tuple[str, dict]]:
        out: dict[tuple[str, str], tuple[str, dict]] = {}
        for ref in refs:
            out.setdefault(AlertChecker._spec_id(ref["type"], ref["inputs"]), (ref["type"], ref["inputs"]))
            other = ref.get("other")
            if other and "type" in other:
                out.setdefault(AlertChecker._spec_id(other["type"], other["inputs"]), (other["type"], other["inputs"]))
        return out

    @staticmethod
    def _compute_all(bars: list[dict], specs: dict[tuple[str, str], tuple[str, dict]]) -> dict:
        """Jalan di thread pool: satu `compute` per (type, inputs). Galat per indikator disimpan, tidak menghentikan lainnya."""
        out: dict = {}
        for sid, (type_, inputs) in specs.items():
            try:
                out[sid] = mt5ind.compute(type_, bars, inputs)
            except Exception as e:
                out[sid] = e
        return out

    async def _run_compute(self, bars: list[dict], specs: dict) -> dict:
        fut = asyncio.get_running_loop().run_in_executor(self.pool, self._compute_all, bars, specs)
        return await asyncio.wait_for(fut, self.mt5_timeout_s)

    @staticmethod
    def _at(result: Any, buf: str, i: int) -> float | None:
        arr = None if isinstance(result, Exception) or result is None else result.get(buf)
        if not arr or not 0 <= i < len(arr):
            return None
        v = arr[i]
        return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None

    def _levels(self, ref: dict, results: dict, i: int) -> tuple[float, float] | None:
        """(nilai buffer, level) di indeks bar i untuk cross_value/cross_buffer; None bila data kurang."""
        a = self._at(results.get(self._spec_id(ref["type"], ref["inputs"])), ref["buffer"], i)
        if a is None:
            return None
        if ref["op"] == "cross_value":
            return a, ref["value"]
        other = ref["other"]
        src = results.get(self._spec_id(other["type"], other["inputs"]) if "type" in other
                          else self._spec_id(ref["type"], ref["inputs"]))
        b = self._at(src, other["buffer"], i)
        return None if b is None else (a, b)

    def _mt5_fire(self, row: dict, results: dict, n: int) -> bool:
        """Apakah alert MT5 berbunyi pada bar tutup terakhir (indeks n-1)? Tidak pernah membaca elemen horizon."""
        ref = row["ref"]
        op = ref["op"]
        if op in ("cross_value", "cross_buffer"):
            lv = self._levels(ref, results, n - 1)
            if lv is None:
                return False
            side = side_of(lv[0], lv[1], row["ref_side"])
            if side == row["ref_side"]:
                return False
            return not (row["cond"] == "up" and side != 1 or row["cond"] == "down" and side != -1)
        res = results.get(self._spec_id(ref["type"], ref["inputs"]))
        if op == "color_change":
            now, prev = self._at(res, ref["buffer"], n - 1), self._at(res, ref["buffer"], n - 2)
            return now is not None and now == ref["color"] and prev != ref["color"]
        v1, v2, v3 = (self._at(res, ref["buffer"], n - k) for k in (1, 2, 3))
        if v1 is None or v2 is None or v3 is None:
            return False
        new, old = v1 - v2, v2 - v3
        up, down = old < 0 < new, old > 0 > new
        cond = row["cond"]
        return up if cond == "up" else down if cond == "down" else up or down

    def _schedule_mt5(self, key: tuple[str, str, str]) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            log.warning("Alert MT5 %s tidak dievaluasi: tidak ada event loop", key)
            return
        if key in self._mt5_running:
            self._mt5_dirty.add(key)             # evaluasi berjalan: ulangi sekali setelah selesai
            return
        self._mt5_running.add(key)
        task = loop.create_task(self._mt5_loop(key))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _mt5_loop(self, key: tuple[str, str, str]) -> None:
        try:
            while True:
                self._mt5_dirty.discard(key)
                try:
                    await self.evaluate_mt5(key)
                except Exception:
                    log.exception("evaluasi alert MT5 gagal %s", key)
                if key not in self._mt5_dirty:
                    return
        finally:
            self._mt5_running.discard(key)
            self._mt5_dirty.discard(key)

    async def wait_idle(self) -> None:
        """Tunggu evaluasi MT5 yang sedang berjalan (tes + shutdown)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def evaluate_mt5(self, key: tuple[str, str, str]) -> list[dict]:
        """Hitung indikator alert MT5 kunci ini di executor (batas waktu), lalu terapkan di loop di bawah lock."""
        acc, sym, tf = key
        with self.lock:
            rows = [r for r in self.cache.get((acc, sym), [])
                    if r.get("kind") == "indicator" and is_mt5_ref(r["ref"]) and r["ref"]["tf"] == tf]
        if not rows:
            self._eval_ok(key)
            return []
        bars = self.history.closed(key, MT5_WINDOW)          # R5: jendela hitung 2000 bar tutup
        specs = self._needed_specs([r["ref"] for r in rows])
        try:
            results = await self._run_compute(bars, specs)
        except asyncio.TimeoutError:
            self._eval_failed(key, f"Hitung indikator melewati batas {self.mt5_timeout_s:g} dtk")
            return []
        except Exception as e:
            self._eval_failed(key, f"{type(e).__name__}: {e}")
            return []
        bad = next((v for v in results.values() if isinstance(v, Exception)), None)
        if bad is not None:
            self._eval_failed(key, f"{type(bad).__name__}: {bad}")
        else:
            self._eval_ok(key)
        n = len(bars)
        fired: list[dict] = []
        with self.lock:
            live = self.cache.get((acc, sym))
            stale = False
            for row in rows:
                if not self._mt5_fire(row, results, n):
                    continue
                done = self.store.fire(row["id"], row["version"], bars[-1]["c"])
                if live is not None:
                    live[:] = [r for r in live if r["id"] != row["id"]]
                if done is None:      # diubah/dihapus selama hitung, atau sudah terpicu: tidak boleh berbunyi
                    stale = True
                else:
                    fired.append(done)
            self._after_fire((acc, sym), live if live is not None else [], fired, stale)
        self._publish(acc, fired)
        return fired

    def _eval_failed(self, key: tuple[str, str, str], reason: str) -> None:
        first = key not in self.eval_error
        self.eval_error[key] = reason
        log.error("Evaluasi alert indikator %s gagal: %s", key, reason)
        if first:
            self.notify("unmonitored", {"account_id": key[0], "symbol": key[1], "tf": key[2], "reason": reason})
            self.emit(self.changed_event(key[0]))

    def _eval_ok(self, key: tuple[str, str, str]) -> None:
        if self.eval_error.pop(key, None) is not None:
            self.notify("monitored", {"account_id": key[0], "symbol": key[1], "tf": key[2]})
            self.emit(self.changed_event(key[0]))

    async def ref_side_for_new_mt5(self, ref: dict, account_id: str, symbol: str) -> int:
        """ref_side alert MT5 baru dari bar tutup terakhir (cross_*); op lain tidak memakainya. Dihitung di executor."""
        key = (account_id, symbol, ref["tf"])
        bars = self.history.closed(key, MT5_WINDOW)
        if len(bars) < 3:
            raise AlertError("Data bar belum cukup untuk indikator ini")
        specs = self._needed_specs([ref])
        try:
            results = await self._run_compute(bars, specs)
        except asyncio.TimeoutError:
            raise AlertError(f"Hitung indikator melewati batas {self.mt5_timeout_s:g} dtk")
        bad = next((v for v in results.values() if isinstance(v, Exception)), None)
        if bad is not None:
            raise AlertError(f"Indikator tidak bisa dihitung: {bad}")
        n = len(bars)
        if ref["op"] in ("cross_value", "cross_buffer"):
            lv = self._levels(ref, results, n - 1)
            if lv is None:
                raise AlertError("Data bar belum cukup untuk indikator ini")
            return ref_side_for(*lv)
        if self._at(results.get(self._spec_id(ref["type"], ref["inputs"])), ref["buffer"], n - 1) is None:
            raise AlertError("Data bar belum cukup untuk indikator ini")
        return 1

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
