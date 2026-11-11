"""Bulk Operations (T11): tutup/hapus massal seperti menu MT5 Trade > Bulk Operations.

Setiap tiket tetap lewat `submit_command` (kunci real, validasi, rekonsiliasi, jurnal). Modul ini hanya:
  - menghitung sasaran dari snapshot (`select_targets`), dikecualikan: posisi/order milik bot (D8);
  - menyimpan run + item (`BulkStore`, idempotensi lewat bulk_id, D2);
  - menjalankan tiket satu per satu dan menunggu status akhir tiap perintah (`BulkRunner`, D3/D4).
"""
from __future__ import annotations

import asyncio
import json
import re
import secrets
import sqlite3
import string
import threading
import time
from pathlib import Path
from typing import Any, Awaitable, Callable

ID_ALPHABET = string.ascii_lowercase + string.digits
BULK_ID_RE = re.compile(r"^[a-z0-9]{8}$")
MAX_TICKETS = 50
ITEM_WAIT_S = 20.0
POLL_S = 0.1

POSITION_ACTIONS = ("close_all", "close_profit", "close_loss", "close_side", "close_symbol", "close_symbol_side", "close_by")
ORDER_ACTIONS = ("delete_all", "delete_limit", "delete_stop", "delete_stop_limit")
ACTIONS = POSITION_ACTIONS + ORDER_ACTIONS
NEEDS_SYMBOL = ("close_symbol", "close_symbol_side", "close_by")
NEEDS_SIDE = ("close_side", "close_symbol_side")

RUNNING, DONE, STOPPED = "RUNNING", "DONE", "STOPPED"
OK_STATUSES = ("FILLED", "PLACED", "DONE")
BAD_STATUSES = ("REJECTED", "NOT_EXECUTED")

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS bulk_runs (
         bulk_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, action TEXT NOT NULL, params TEXT NOT NULL,
         tickets TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL, finished_at INTEGER,
         summary TEXT NOT NULL DEFAULT '')""",
    """CREATE TABLE IF NOT EXISTS bulk_items (
         id INTEGER PRIMARY KEY AUTOINCREMENT, bulk_id TEXT NOT NULL, ticket INTEGER NOT NULL, ticket_by INTEGER,
         client_id TEXT, status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', pnl REAL, volume REAL, symbol TEXT)""",
    "CREATE INDEX IF NOT EXISTS bulk_items_run ON bulk_items (bulk_id, id)",
    "CREATE INDEX IF NOT EXISTS bulk_runs_account ON bulk_runs (account_id, status)",
)


class BulkError(Exception):
    """Kesalahan permintaan bulk; status meniru kode HTTP."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


def new_client_id() -> str:
    return "".join(secrets.choice(ID_ALPHABET) for _ in range(8))


def pnl_of(p: dict) -> float:
    return float(p.get("profit") or 0) + float(p.get("swap") or 0)


def bot_client_id(item: dict) -> str | None:
    c = str(item.get("comment") or "")
    return c[3:] if c.startswith("td:") and len(c) > 3 else None


def validate_params(action: Any, symbol: Any, side: Any) -> dict:
    if action not in ACTIONS:
        raise BulkError(422, f"Aksi bulk tidak dikenal: {action}")
    params: dict = {}
    if action in NEEDS_SYMBOL:
        if not isinstance(symbol, str) or not 0 < len(symbol) <= 32:
            raise BulkError(422, "symbol wajib diisi untuk aksi ini")
        params["symbol"] = symbol
    if action in NEEDS_SIDE:
        if side not in ("buy", "sell"):
            raise BulkError(422, "side harus buy atau sell")
        params["side"] = side
    return params


def matches(action: str, item: dict, params: dict) -> bool:
    """Apakah satu posisi/order termasuk sasaran aksi (tanpa urusan bot)."""
    if action in ORDER_ACTIONS:
        return action == "delete_all" or item.get("type") == action[len("delete_"):]
    if action == "close_by":
        return item.get("symbol") == params["symbol"]
    if action == "close_profit":
        return pnl_of(item) > 0
    if action == "close_loss":
        return pnl_of(item) < 0
    if action == "close_side":
        return item.get("side") == params["side"]
    if action == "close_symbol":
        return item.get("symbol") == params["symbol"]
    if action == "close_symbol_side":
        return item.get("symbol") == params["symbol"] and item.get("side") == params["side"]
    return True   # close_all


def select_targets(action: str, positions: list[dict], orders: list[dict], params: dict,
                   is_bot: Callable[[dict], bool]) -> tuple[list[dict], int]:
    """(sasaran non-bot, jumlah yang dikecualikan karena milik bot). Sasaran berupa baris snapshot."""
    pool = orders if action in ORDER_ACTIONS else positions
    hits = [it for it in pool if matches(action, it, params)]
    mine = [it for it in hits if not is_bot(it)]
    return mine, len(hits) - len(mine)


def plan_pairs(positions: list[dict]) -> list[tuple[dict, dict]]:
    """Pasangan buy↔sell tertua dulu (untuk perkiraan jumlah; pemasangan nyata dihitung ulang tiap langkah)."""
    buys = sorted((p for p in positions if p["side"] == "buy"), key=lambda p: p.get("time_ms", 0))
    sells = sorted((p for p in positions if p["side"] == "sell"), key=lambda p: p.get("time_ms", 0))
    sim = {p["ticket"]: float(p["volume"]) for p in buys + sells}
    pairs: list[tuple[dict, dict]] = []
    bi = si = 0
    while bi < len(buys) and si < len(sells):
        a, b = buys[bi], sells[si]
        pairs.append((a, b))
        v = min(sim[a["ticket"]], sim[b["ticket"]])
        sim[a["ticket"]] = round(sim[a["ticket"]] - v, 8)
        sim[b["ticket"]] = round(sim[b["ticket"]] - v, 8)
        if sim[a["ticket"]] <= 1e-9:
            bi += 1
        if sim[b["ticket"]] <= 1e-9:
            si += 1
    return pairs


class BulkStore:
    """Tabel bulk_runs dan bulk_items di file SQLite yang sama (WAL, ikut backup). Migrasi idempoten."""

    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    @staticmethod
    def _run(r: tuple) -> dict:
        return {"bulk_id": r[0], "account_id": r[1], "action": r[2], "params": json.loads(r[3]),
                "tickets": json.loads(r[4]), "created_at": r[5], "status": r[6], "finished_at": r[7], "summary": r[8]}

    RUN_COLS = "bulk_id, account_id, action, params, tickets, created_at, status, finished_at, summary"

    def get_run(self, bulk_id: str) -> dict | None:
        with self.lock:
            r = self.conn.execute(f"SELECT {self.RUN_COLS} FROM bulk_runs WHERE bulk_id=?", (bulk_id,)).fetchone()
        return self._run(r) if r else None

    def active_run(self, account_id: str) -> dict | None:
        with self.lock:
            r = self.conn.execute(f"SELECT {self.RUN_COLS} FROM bulk_runs WHERE account_id=? AND status=?",
                                  (account_id, RUNNING)).fetchone()
        return self._run(r) if r else None

    def create_run(self, bulk_id: str, account_id: str, action: str, params: dict, tickets: list[int], now_ms: int) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO bulk_runs (bulk_id, account_id, action, params, tickets, created_at, status) "
                              "VALUES (?,?,?,?,?,?,?)",
                              (bulk_id, account_id, action, json.dumps(params, sort_keys=True), json.dumps(tickets), now_ms, RUNNING))

    def set_run(self, bulk_id: str, status: str, now_ms: int | None = None, summary: str | None = None) -> None:
        with self.lock:
            self.conn.execute("UPDATE bulk_runs SET status=?, finished_at=COALESCE(?, finished_at), "
                              "summary=COALESCE(?, summary) WHERE bulk_id=?", (status, now_ms, summary, bulk_id))

    def add_item(self, bulk_id: str, ticket: int, status: str = "PENDING", reason: str = "", *, ticket_by: int | None = None,
                 client_id: str | None = None, pnl: float | None = None, volume: float | None = None,
                 symbol: str | None = None) -> int:
        with self.lock:
            cur = self.conn.execute(
                "INSERT INTO bulk_items (bulk_id, ticket, ticket_by, client_id, status, reason, pnl, volume, symbol) "
                "VALUES (?,?,?,?,?,?,?,?,?)", (bulk_id, ticket, ticket_by, client_id, status, reason, pnl, volume, symbol))
            return int(cur.lastrowid)

    def set_item(self, item_id: int, status: str, reason: str | None = None) -> None:
        with self.lock:
            self.conn.execute("UPDATE bulk_items SET status=?, reason=COALESCE(?, reason) WHERE id=?", (status, reason, item_id))

    def items(self, bulk_id: str) -> list[dict]:
        with self.lock:
            rows = self.conn.execute("SELECT id, ticket, ticket_by, client_id, status, reason, pnl, volume, symbol "
                                     "FROM bulk_items WHERE bulk_id=? ORDER BY id", (bulk_id,)).fetchall()
        return [{"id": r[0], "ticket": r[1], "ticket_by": r[2], "client_id": r[3], "status": r[4], "reason": r[5],
                 "pnl": r[6], "volume": r[7], "symbol": r[8]} for r in rows]

    def recover(self, now_ms: int) -> list[str]:
        """Server dimulai ulang saat run berjalan: run → STOPPED, item belum dikirim → SKIPPED, yang sedang
        menunggu hasil → UNKNOWN (pengguna memeriksa jurnal)."""
        with self.lock:
            ids = [r[0] for r in self.conn.execute("SELECT bulk_id FROM bulk_runs WHERE status=?", (RUNNING,)).fetchall()]
            for b in ids:
                self.conn.execute("UPDATE bulk_items SET status='SKIPPED', reason='Server dimulai ulang' "
                                  "WHERE bulk_id=? AND status='PENDING'", (b,))
                self.conn.execute("UPDATE bulk_items SET status='UNKNOWN', reason='Server dimulai ulang; cek jurnal order' "
                                  "WHERE bulk_id=? AND status='SENDING'", (b,))
                self.conn.execute("UPDATE bulk_runs SET status=?, finished_at=?, summary='Server dimulai ulang' WHERE bulk_id=?",
                                  (STOPPED, now_ms, b))
        return ids


def run_view(store: BulkStore, bulk_id: str) -> dict | None:
    run = store.get_run(bulk_id)
    if run is None:
        return None
    items = store.items(bulk_id)
    done = sum(1 for i in items if i["status"] not in ("PENDING", "SENDING"))
    return {**run, "items": items, "total": len(items), "done": done,
            "ok": sum(1 for i in items if i["status"] == "OK"),
            "failed": sum(1 for i in items if i["status"] in ("FAILED", "UNKNOWN"))}


class BulkRunner:
    """Membuat dan menjalankan run. Semua ketergantungan disuntikkan agar bisa dites tanpa server penuh."""

    def __init__(self, *, store: BulkStore, submit: Callable[..., Awaitable[tuple[dict, bool]]],
                 cmd_get: Callable[[str], dict | None], snapshot: Callable[[str, str], list[dict]],
                 positions_fresh: Callable[[str, str], Awaitable[list[dict] | None]], is_bot: Callable[[dict], bool],
                 block_reason: Callable[[str], str | None], margin_mode: Callable[[str], str | None],
                 journal: Callable[[str, str, dict], None], emit: Callable[[dict], None],
                 now_ms: Callable[[], int] = lambda: int(time.time() * 1000), rejected_exc: type[Exception] = Exception) -> None:
        self.store, self.submit, self.cmd_get, self.snapshot = store, submit, cmd_get, snapshot
        self.positions_fresh, self.is_bot, self.block_reason, self.margin_mode = positions_fresh, is_bot, block_reason, margin_mode
        self.journal, self.emit, self.now_ms, self.rejected_exc = journal, emit, now_ms, rejected_exc
        self.tasks: dict[str, asyncio.Task] = {}

    # ---- membuat run ----
    def create(self, account_id: str, bulk_id: str, action: Any, symbol: Any, side: Any, tickets: Any) -> tuple[dict, bool]:
        if not isinstance(bulk_id, str) or not BULK_ID_RE.match(bulk_id):
            raise BulkError(422, "bulk_id harus 8 karakter [a-z0-9]")
        params = validate_params(action, symbol, side)
        if (not isinstance(tickets, list) or any(not isinstance(t, int) or isinstance(t, bool) or t <= 0 for t in tickets)
                or len(set(tickets)) != len(tickets)):
            raise BulkError(422, "tickets harus daftar bilangan bulat unik")
        if not tickets:
            raise BulkError(422, "Tidak ada sasaran")
        if len(tickets) > MAX_TICKETS:
            raise BulkError(422, f"Maksimal {MAX_TICKETS} tiket per aksi bulk; persempit sasaran (mis. per simbol)")
        tickets = sorted(tickets)
        existing = self.store.get_run(bulk_id)
        if existing is not None:      # D2: kirim ulang → run lama; isi berbeda → 409
            if (existing["account_id"], existing["action"], existing["params"], existing["tickets"]) != \
                    (account_id, action, params, tickets):
                raise BulkError(409, "bulk_id sudah dipakai untuk aksi lain")
            return run_view(self.store, bulk_id), False  # type: ignore[return-value]
        block = self.block_reason(account_id)
        if block:
            raise BulkError(403, block)
        if action == "close_by" and self.margin_mode(account_id) != "hedging":
            raise BulkError(422, "Close by hanya untuk akun hedging")
        if self.store.active_run(account_id) is not None:
            raise BulkError(409, "Bulk lain masih berjalan di akun ini")

        positions, orders = self.snapshot(account_id, "positions"), self.snapshot(account_id, "orders")
        current, _ = select_targets(action, positions, orders, params, self.is_bot)
        cur_by_ticket = {t["ticket"]: t for t in current}
        every = {t["ticket"]: t for t in (orders if action in ORDER_ACTIONS else positions)}
        self.store.create_run(bulk_id, account_id, action, params, tickets, self.now_ms())
        if action == "close_by":      # D1: pasangan dihitung dari irisan tiket; item nyata dibuat saat dijalankan
            allowed = [cur_by_ticket[t] for t in tickets if t in cur_by_ticket]
            for t in tickets:
                if t not in cur_by_ticket:
                    self.store.add_item(bulk_id, t, "SKIPPED", self._why_skipped(t, every), symbol=params["symbol"])
            for a, b in plan_pairs(allowed):
                self.store.add_item(bulk_id, a["ticket"], "PENDING", ticket_by=b["ticket"], client_id=new_client_id(),
                                    symbol=a["symbol"], volume=min(float(a["volume"]), float(b["volume"])))
        else:
            for t in tickets:
                it = cur_by_ticket.get(t)
                if it is None:
                    self.store.add_item(bulk_id, t, "SKIPPED", self._why_skipped(t, every))
                else:
                    self.store.add_item(bulk_id, t, "PENDING", client_id=new_client_id(), symbol=it["symbol"],
                                        volume=float(it["volume"]),
                                        pnl=pnl_of(it) if action not in ORDER_ACTIONS else None)
        self.tasks[bulk_id] = asyncio.get_running_loop().create_task(self._run(account_id, bulk_id, action, params, tickets))
        return run_view(self.store, bulk_id), True  # type: ignore[return-value]

    def _why_skipped(self, ticket: int, every: dict[int, dict]) -> str:
        it = every.get(ticket)
        if it is None:
            return "Sudah tidak ada"
        if self.is_bot(it):
            return "Milik bot"
        return "Tidak lagi sesuai aksi (P/L atau filter berubah)"

    # ---- menjalankan ----
    def _notify(self, account_id: str, bulk_id: str, status: str) -> None:
        items = self.store.items(bulk_id)
        done = sum(1 for i in items if i["status"] not in ("PENDING", "SENDING"))
        self.emit({"type": "bulk", "account_id": account_id, "bulk_id": bulk_id, "status": status, "done": done, "total": len(items)})

    async def _run(self, account_id: str, bulk_id: str, action: str, params: dict, tickets: list[int]) -> None:
        status = DONE
        try:
            if action == "close_by":
                status = await self._run_close_by(account_id, bulk_id, params, tickets)
            else:
                for item in [i for i in self.store.items(bulk_id) if i["status"] == "PENDING"]:
                    if not await self._one(account_id, bulk_id, action, params, item):
                        status = STOPPED
                        self._skip_rest(bulk_id, "Run dihentikan")
                        break
        except Exception as e:      # jangan sampai run menggantung RUNNING
            status = STOPPED
            self._skip_rest(bulk_id, f"Run dihentikan: {e}")
        items = self.store.items(bulk_id)
        ok = sum(1 for i in items if i["status"] == "OK")
        failed = sum(1 for i in items if i["status"] in ("FAILED", "UNKNOWN"))
        self.store.set_run(bulk_id, status, self.now_ms(), f"{ok} berhasil, {failed} gagal, {len(items) - ok - failed} dilewati")
        self.journal(account_id, "bulk", {"bulk_id": bulk_id, "action": action, "total": len(items), "ok": ok, "failed": failed})
        self._notify(account_id, bulk_id, status)
        self.tasks.pop(bulk_id, None)

    def _skip_rest(self, bulk_id: str, reason: str) -> None:
        for i in self.store.items(bulk_id):
            if i["status"] == "PENDING":
                self.store.set_item(i["id"], "SKIPPED", reason)
            elif i["status"] == "SENDING":
                self.store.set_item(i["id"], "UNKNOWN", reason)

    async def _wait_final(self, cid: str) -> tuple[str, str]:
        """Tunggu status akhir perintah. (status, teks); status 'TIMEOUT' bila belum final dalam ITEM_WAIT_S."""
        deadline = time.monotonic() + ITEM_WAIT_S
        while True:
            row = self.cmd_get(cid)
            if row is not None and row["status"] not in ("QUEUED", "SENDING"):
                return row["status"], row.get("retcode_text") or ""
            if time.monotonic() > deadline:
                return "TIMEOUT", "Belum ada hasil dalam 20 detik"
            await asyncio.sleep(POLL_S)

    async def _send(self, account_id: str, item: dict, kind: str, request: dict) -> tuple[str, str]:
        """Kirim satu perintah dan tunggu hasilnya. (status item, alasan); status item OK/FAILED/UNKNOWN/BLOCKED."""
        self.store.set_item(item["id"], "SENDING")
        try:
            await self.submit(account_id, item["client_id"], kind, request)
        except self.rejected_exc as e:
            code = getattr(e, "status", 0)
            return ("BLOCKED" if code in (403, 503) else "FAILED"), getattr(e, "message", str(e))
        st, text = await self._wait_final(item["client_id"])
        if st in OK_STATUSES:
            return "OK", text
        if st in BAD_STATUSES:
            return "FAILED", text
        return "UNKNOWN", text or "Status tidak pasti; selesaikan lewat jurnal order"

    async def _one(self, account_id: str, bulk_id: str, action: str, params: dict, item: dict) -> bool:
        """Satu tiket posisi/order. False = run harus berhenti."""
        is_order = action in ORDER_ACTIONS
        pool = self.snapshot(account_id, "orders" if is_order else "positions")
        cur = next((p for p in pool if p["ticket"] == item["ticket"]), None)
        if cur is None:
            self.store.set_item(item["id"], "SKIPPED", "Sudah tidak ada")
        elif self.is_bot(cur):
            self.store.set_item(item["id"], "SKIPPED", "Milik bot")
        elif action in ("close_profit", "close_loss") and not matches(action, cur, params):
            self.store.set_item(item["id"], "SKIPPED", "P/L berpindah tanda; tidak ditutup")
        else:
            if is_order:
                kind, req = "cancel_pending", {"symbol": cur["symbol"], "ticket": cur["ticket"]}
            else:
                kind, req = "close", {"symbol": cur["symbol"], "side": cur["side"], "ticket": cur["ticket"], "volume": cur["volume"]}
            st, text = await self._send(account_id, item, kind, req)
            self.store.set_item(item["id"], "FAILED" if st == "BLOCKED" else st, text)
            self._notify(account_id, bulk_id, RUNNING)
            return st in ("OK", "FAILED")
        self._notify(account_id, bulk_id, RUNNING)
        return True

    async def _run_close_by(self, account_id: str, bulk_id: str, params: dict, tickets: list[int]) -> str:
        """D6: pasangkan buy↔sell tertua, baca ulang posisi dari worker tiap langkah, ulangi sampai satu sisi habis."""
        allowed = set(tickets)
        symbol = params["symbol"]
        pending = [i for i in self.store.items(bulk_id) if i["status"] == "PENDING"]
        used = set()
        for _ in range(len(tickets)):
            fresh = await self.positions_fresh(account_id, symbol)
            if fresh is None:
                self._skip_rest(bulk_id, "Gagal membaca posisi dari terminal")
                return STOPPED
            live = [p for p in fresh if p["ticket"] in allowed and not self.is_bot(p)]
            pairs = plan_pairs(live)
            if not pairs:
                break
            a, b = pairs[0]
            item = next((i for i in pending if i["id"] not in used), None)
            if item is None:      # pemasangan nyata lebih panjang dari perkiraan awal
                iid = self.store.add_item(bulk_id, a["ticket"], "PENDING", ticket_by=b["ticket"], client_id=new_client_id(),
                                          symbol=symbol)
                item = {"id": iid, "client_id": self.store.items(bulk_id)[-1]["client_id"]}
            used.add(item["id"])
            vol = min(float(a["volume"]), float(b["volume"]))
            with self.store.lock:
                self.store.conn.execute("UPDATE bulk_items SET ticket=?, ticket_by=?, volume=? WHERE id=?",
                                        (a["ticket"], b["ticket"], vol, item["id"]))
            req = {"symbol": symbol, "ticket": a["ticket"], "ticket_by": b["ticket"], "volume": float(a["volume"]),
                   "volume_by": float(b["volume"])}
            st, text = await self._send(account_id, item, "close_by", req)
            self.store.set_item(item["id"], "FAILED" if st == "BLOCKED" else st, text)
            self._notify(account_id, bulk_id, RUNNING)
            if st != "OK":
                self._skip_rest(bulk_id, "Run dihentikan")
                return STOPPED
        for i in pending:             # perkiraan awal lebih banyak daripada pasangan nyata
            if i["id"] not in used:
                self.store.set_item(i["id"], "SKIPPED", "Tidak ada pasangan lagi")
        return DONE
