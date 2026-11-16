"""T15A-1: pelacak perubahan SL/TP posisi terbuka dari selisih snapshot `positions` (Tahap 12, D1-D6).

Posisi dikunci dengan `identifier` MT5 (R2). Tulis ke `journal_sltp` hanya saat nilai berubah (F3).
"""
from __future__ import annotations

import json
import logging
import sqlite3
import time
from typing import Any, Callable

log = logging.getLogger("tradedesk.sltp")

EXACT_WINDOW_MS = 10_000      # R1: baseline pasti bila posisi terlihat <= 10 dtk setelah dibuka
ATTRIB_WINDOW_MS = 10_000     # D5: perintah modify_sltp selesai <= 10 dtk sebelum pengamatan
MAX_ROWS_PER_POSITION = 500   # D6/P2
SUCCESS_STATUSES = ("FILLED", "PLACED", "DONE")


def _lvl(v: Any) -> float | None:
    try:
        f = float(v or 0.0)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def _same(a: float | None, b: float | None) -> bool:
    if a is None or b is None:
        return a is None and b is None
    return abs(a - b) <= max(1e-9, 1e-9 * abs(a))


def _close(a: float | None, b: float | None, tol: float | None) -> bool:
    if a is None or b is None:
        return a is None and b is None
    return abs(a - b) <= (tol if tol is not None else max(1e-6 * abs(a), 1e-12))


def command_lookup_from_db(store: Any) -> Callable[[str, set[int], int], list[dict]]:
    """Pencari perintah modify_sltp sukses (baca saja) dari DB yang sama; `store` = JournalStore."""
    def lookup(account_id: str, tickets: set[int], since_ms: int) -> list[dict]:
        ph = ",".join("?" * len(SUCCESS_STATUSES))
        rows = store._try(
            f"SELECT client_id, request FROM commands WHERE account_id=? AND kind='modify_sltp' "
            f"AND status IN ({ph}) AND finished_at>=? ORDER BY finished_at DESC",
            (account_id, *SUCCESS_STATUSES, since_ms))
        out = []
        for r in rows:
            try:
                req = json.loads(r["request"])
                if int(req.get("ticket", -1)) not in tickets:
                    continue
            except (ValueError, TypeError, AttributeError):
                continue
            out.append({"client_id": r["client_id"], "sl": _lvl(req.get("sl")), "tp": _lvl(req.get("tp")),
                        "bot": store.bot_of(r["client_id"])})
        return out
    return lookup


class SltpTracker:
    def __init__(self, store: Any, now_ms: Callable[[], int] = lambda: int(time.time() * 1000),
                 command_lookup: Callable[[str, set[int], int], list[dict]] | None = None) -> None:
        self.store = store
        self.now_ms = now_ms
        self.command_lookup = command_lookup or (lambda acc, tickets, since: [])
        self.mem: dict[tuple[str, int], tuple[float | None, float | None]] = {}

    # ---- DB ----
    def _last(self, acc: str, pid: int) -> dict | None:
        rows = self.store._q("SELECT * FROM journal_sltp WHERE account_id=? AND position_id=? ORDER BY id DESC LIMIT 1",
                             (acc, pid))
        return rows[0] if rows else None

    def _write(self, acc: str, pid: int, time_ms: int, sl, tp, prev_sl, prev_tp, source: str,
               client_id: str | None, exact: int) -> None:
        with self.store.lock:
            c = self.store.conn
            n = c.execute("SELECT COUNT(*) FROM journal_sltp WHERE account_id=? AND position_id=?", (acc, pid)).fetchone()[0]
            if n >= MAX_ROWS_PER_POSITION:   # D6: baris terakhir ditimpa, exact tetap
                last = c.execute("SELECT id FROM journal_sltp WHERE account_id=? AND position_id=? ORDER BY id DESC LIMIT 1",
                                 (acc, pid)).fetchone()
                c.execute("""UPDATE journal_sltp SET time_ms=?, sl=?, tp=?, prev_sl=?, prev_tp=?, source=?, client_id=?,
                             compacted=1 WHERE id=?""", (time_ms, sl, tp, prev_sl, prev_tp, source, client_id, last[0]))
            else:
                c.execute("""INSERT INTO journal_sltp (account_id, position_id, time_ms, sl, tp, prev_sl, prev_tp, source,
                             client_id, exact) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                          (acc, pid, time_ms, sl, tp, prev_sl, prev_tp, source, client_id, exact))

    # ---- atribusi (D5) ----
    def _attribute(self, acc: str, tickets: set[int], sl, tp, now: int) -> tuple[str, str | None]:
        try:
            cands = self.command_lookup(acc, tickets, now - ATTRIB_WINDOW_MS)
        except Exception:   # noqa: BLE001 - pencarian gagal = anggap luar, jangan memutus pelacakan
            log.exception("sltp: pencarian perintah gagal")
            return "luar", None
        for c in cands:
            if _close(c["sl"], sl, None) and _close(c["tp"], tp, None):
                return ("bot" if c.get("bot") else "tradedesk"), c["client_id"]
        return "luar", None

    # ---- masukan ----
    def on_positions(self, account_id: str, items: list[dict]) -> None:
        now = self.now_ms()
        seen: set[int] = set()
        for it in items:
            pid = int(it.get("identifier") or it["ticket"])
            seen.add(pid)
            sl, tp = _lvl(it.get("sl")), _lvl(it.get("tp"))
            key = (account_id, pid)
            old = self.mem.get(key)
            if old is None:
                last = self._last(account_id, pid)
                if last is not None:
                    if not (_same(last["sl"], sl) and _same(last["tp"], tp)):
                        self._write(account_id, pid, now, sl, tp, last["sl"], last["tp"], "terdeteksi saat start", None, 0)
                else:
                    exact = 1 if now - int(it.get("time_ms") or 0) <= EXACT_WINDOW_MS else 0
                    self._write(account_id, pid, now, sl, tp, None, None, "awal", None, exact)
            elif not (_same(old[0], sl) and _same(old[1], tp)):
                source, cid = self._attribute(account_id, {int(it["ticket"]), pid}, sl, tp, now)
                self._write(account_id, pid, now, sl, tp, old[0], old[1], source, cid, 1)   # terpantau langsung: waktu pasti (± interval poll)
            self.mem[key] = (sl, tp)
        for key in [k for k in self.mem if k[0] == account_id and k[1] not in seen]:
            del self.mem[key]   # D4/langkah 5: hanya memori; DB tidak disentuh
