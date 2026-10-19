"""Alert harga di server (Tahap 4 T1): tabel `alerts` + pemeriksa tick yang jalan di proses utama.

Pemicu = bid. `ref_side` (±1, sisi harga terhadap level saat alert dibuat/digeser) disimpan di database, sehingga
celah harga saat server mati atau akhir pekan tetap memicu alert pada tick pertama sesudahnya. Perubahan status
active→fired memakai CAS pada `version`: dua tick cepat hanya menghasilkan satu event. Tanpa panggilan MT5.
"""
from __future__ import annotations

import logging
import math
import re
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger("tradedesk.alerts")

MAX_ACTIVE_PER_ACCOUNT = 200
MAX_MESSAGE = 200
UNMONITORED_AFTER_S = 60
CONDS = ("cross", "up", "down")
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

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def _query(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            cur = self.conn.execute(sql, params)
            cols = [c[0] for c in cur.description]
            return [dict(zip(cols, r)) for r in cur.fetchall()]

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
               message: str) -> tuple[dict, bool]:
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
                             created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)""",
                        (alert_id, account_id, symbol, cond, price, ref_side, message, now, now))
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
                    params.append(val)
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
                side = side_of(bid, row["price"], row["ref_side"])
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
            if stale:
                self.reload()
            else:
                if not rows:
                    self.cache.pop(key, None)
                if fired:
                    self.sync_subscriptions()
        for done in fired:
            payload = {"id": done["id"], "account_id": done["account_id"], "symbol": done["symbol"],
                       "price": done["fired_price"], "message": done["message"], "fired_at": done["fired_at"]}
            self.emit({"type": "alert_fired", **payload})
            self.emit(self.changed_event(account_id))
            self.notify("fired", payload)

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
