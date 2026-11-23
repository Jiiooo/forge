"""Bot strategi demo-only (T6-3): penyimpanan, rem, dan BotRunner di proses API.

Aturan keras (rencana Tahap 6, 6B):
- Bot TIDAK memanggil MT5. Satu-satunya jalur order adalah `submit_command` bersama (validasi, `max_lot`,
  `trade_block_reason`, idempotensi, rekonsiliasi sama dengan order manual).
- Akun non-demo → BLOCKED_REAL, 0 perintah, KECUALI kunci tiga lapis T7A-5 lengkap: `FORGE_ALLOW_REAL` + saklar akun
  (keduanya lewat `sup.trade_block_reason is None`) + saklar bot `allow_real`. Bot real tidak pernah lanjut otomatis setelah restart.
- Rem dicek di server sebelum SETIAP intent, urutan tetap: kill → demo → RUNNING → SL → lot → risiko → posisi → rugi harian.
- Waktu "hari" = hari server broker (offset tersimpan di registry), bukan tanggal PC.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import secrets
import sqlite3
import string
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Awaitable, Callable

from .bar_history import HIST_BARS, BarHistory, HistoryError  # noqa: F401  (HIST_BARS: R5, 2000 bar)
from .orders import comment_for
from .protocol import State
from .timeframes import TIMEFRAMES
from .supervisor import KEY_BLOCK_PREFIX
from .strategies import Context, Intent, StrategyError, make, names as strategy_names

log = logging.getLogger("forge.bots")

STOPPED, RUNNING, PAUSED = "STOPPED", "RUNNING", "PAUSED"
PAUSED_UNCERTAIN, HALTED, BLOCKED_REAL = "PAUSED_UNCERTAIN", "HALTED_DAILY_LOSS", "BLOCKED_REAL"
STATES = (STOPPED, RUNNING, PAUSED, PAUSED_UNCERTAIN, HALTED, BLOCKED_REAL)

KILL_KEY = "bot:kill"
REAL_UNAVAILABLE = "Trading real tidak tersedia"
ID_ALPHABET = string.ascii_lowercase + string.digits
DEFAULT_LIMITS = {"lot_max": 0.10, "risk_pct": 1.0, "daily_loss_pct": 3.0, "max_positions": 3}   # D3
HARD_RISK_PCT, HARD_DAILY_LOSS_PCT, HARD_POSITIONS = 5.0, 10.0, 10
EVENT_KEEP = 2000
SENDING_STALE_MS = 30_000
REALIZED_REFRESH_S = 60
STRATEGY_TIMEOUT_S = 2.0
STRATEGY_MAX_FAILS = 3
RESUME_WAIT_S = 120
OPEN_STATUSES = ("FILLED", "PLACED", "DONE")
TERMINAL_ACCOUNT_STATES = (State.IDENTITY_MISMATCH, State.NEEDS_LOGIN, State.FAILED)
EPS = 1e-9

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS bots (
         id TEXT PRIMARY KEY, strategy TEXT NOT NULL, account_id TEXT NOT NULL, symbol TEXT NOT NULL, tf TEXT NOT NULL,
         params TEXT NOT NULL, limits TEXT NOT NULL, state TEXT NOT NULL, state_reason TEXT NOT NULL DEFAULT '',
         halted_day INTEGER, updated_at INTEGER NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS bot_commands (
         client_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, created_at INTEGER NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS bot_commands_bot ON bot_commands (bot_id, created_at)",
    """CREATE TABLE IF NOT EXISTS bot_events (
         id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id TEXT NOT NULL, t INTEGER NOT NULL, kind TEXT NOT NULL,
         detail TEXT NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS bot_events_bot ON bot_events (bot_id, id)",
)


class BotError(Exception):
    """Kesalahan permintaan API bot; status meniru kode HTTP."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


class Rejected(Exception):
    """Intent ditolak rem; `code` tercatat di bot_events."""

    def __init__(self, code: str, text: str) -> None:
        super().__init__(text)
        self.code, self.text = code, text


# ---------- fungsi murni ----------
def broker_day(now_ms: int, offset_s: int) -> int:
    """Nomor hari menurut jam server broker (offset_s = server − UTC)."""
    return (now_ms // 1000 + offset_s) // 86400


def broker_day_start_ms(day: int, offset_s: int) -> int:
    """Awal hari broker itu dalam UTC ms."""
    return (day * 86400 - offset_s) * 1000


def floor_step(v: float, step: float) -> float:
    return round(int(v / step + 1e-9) * step, 8) if step > 0 else v


def new_client_id() -> str:
    return "".join(secrets.choice(ID_ALPHABET) for _ in range(8))


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _symbol_digits(info: dict) -> int | None:
    """Digits simbol: dari `digits`, kalau tidak ada diturunkan dari `point`; None bila tidak diketahui."""
    d = info.get("digits")
    if _is_num(d) and 0 <= d <= 10:
        return int(d)
    p = info.get("point")
    if _is_num(p) and 0 < p <= 1:
        return max(0, round(-math.log10(p)))
    return None


def validate_limits(raw: Any, max_lot_account: float, base: dict | None = None) -> dict:
    """Batas rem: bawaan D3 + batas keras. Di luar batas keras → BotError 422."""
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise BotError(422, "limits wajib berupa objek")
    unknown = set(raw) - set(DEFAULT_LIMITS)
    if unknown:
        raise BotError(422, f"Batas tidak dikenal: {sorted(unknown)}")
    out = {**DEFAULT_LIMITS, **(base or {}), **raw}
    for k in ("lot_max", "risk_pct", "daily_loss_pct"):
        if not _is_num(out[k]) or out[k] <= 0:
            raise BotError(422, f"{k} harus angka positif")
    if not isinstance(out["max_positions"], int) or isinstance(out["max_positions"], bool) or out["max_positions"] < 1:
        raise BotError(422, "max_positions harus bilangan bulat ≥ 1")
    if out["lot_max"] > max_lot_account + EPS:
        raise BotError(422, f"lot_max melebihi batas lot akun ({max_lot_account:g})")
    if out["risk_pct"] > HARD_RISK_PCT:
        raise BotError(422, f"risk_pct maksimal {HARD_RISK_PCT:g}%")
    if out["daily_loss_pct"] > HARD_DAILY_LOSS_PCT:
        raise BotError(422, f"daily_loss_pct maksimal {HARD_DAILY_LOSS_PCT:g}%")
    if out["max_positions"] > HARD_POSITIONS:
        raise BotError(422, f"max_positions maksimal {HARD_POSITIONS}")
    return {"lot_max": float(out["lot_max"]), "risk_pct": float(out["risk_pct"]),
            "daily_loss_pct": float(out["daily_loss_pct"]), "max_positions": int(out["max_positions"])}


# ---------- penyimpanan ----------
class BotStore:
    """Tabel bots, bot_commands, bot_events di file SQLite yang sama (WAL, ikut backup)."""

    def __init__(self, path: Path | str, now_ms: Callable[[], int] = lambda: int(time.time() * 1000)) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.now_ms = now_ms
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)
            if "allow_real" not in {r[1] for r in self.conn.execute("PRAGMA table_info(bots)")}:   # migrasi idempoten T7A-5
                self.conn.execute("ALTER TABLE bots ADD COLUMN allow_real INTEGER NOT NULL DEFAULT 0")

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    @staticmethod
    def _bot(r: tuple) -> dict:
        params = {k: v for k, v in json.loads(r[5]).items() if k != "risk_pct"}   # bot lama: kunci usang diabaikan
        return {"id": r[0], "strategy": r[1], "account_id": r[2], "symbol": r[3], "tf": r[4], "params": params,
                "limits": json.loads(r[6]), "state": r[7], "state_reason": r[8], "halted_day": r[9], "updated_at": r[10],
                "allow_real": bool(r[11])}

    INSERT_COLS = "id, strategy, account_id, symbol, tf, params, limits, state, state_reason, halted_day, updated_at"
    COLS = INSERT_COLS + ", allow_real"

    def list(self) -> list[dict]:
        with self.lock:
            return [self._bot(r) for r in self.conn.execute(f"SELECT {self.COLS} FROM bots ORDER BY updated_at, id")]

    def get(self, bot_id: str) -> dict | None:
        with self.lock:
            r = self.conn.execute(f"SELECT {self.COLS} FROM bots WHERE id=?", (bot_id,)).fetchone()
        return self._bot(r) if r else None

    def create(self, strategy: str, account_id: str, symbol: str, tf: str, params: dict, limits: dict) -> dict:
        bot_id = "".join(secrets.choice(ID_ALPHABET) for _ in range(6))
        with self.lock:
            self.conn.execute(f"INSERT INTO bots ({self.INSERT_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                              (bot_id, strategy, account_id, symbol, tf, json.dumps(params), json.dumps(limits),
                               STOPPED, "", None, self.now_ms()))
        bot = self.get(bot_id)
        assert bot is not None
        return bot

    def set_state(self, bot_id: str, state: str, reason: str = "", halted_day: int | None = None) -> None:
        with self.lock:
            self.conn.execute("UPDATE bots SET state=?, state_reason=?, halted_day=?, updated_at=? WHERE id=?",
                              (state, reason, halted_day, self.now_ms(), bot_id))

    def set_allow_real(self, bot_id: str, value: bool) -> None:
        with self.lock:
            self.conn.execute("UPDATE bots SET allow_real=?, updated_at=? WHERE id=?", (1 if value else 0, self.now_ms(), bot_id))

    def set_config(self, bot_id: str, params: dict, limits: dict) -> None:
        with self.lock:
            self.conn.execute("UPDATE bots SET params=?, limits=?, updated_at=? WHERE id=?",
                              (json.dumps(params), json.dumps(limits), self.now_ms(), bot_id))

    def delete(self, bot_id: str) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM bots WHERE id=?", (bot_id,))
            self.conn.execute("DELETE FROM bot_events WHERE bot_id=?", (bot_id,))   # bot_commands dipertahankan (jejak audit)

    # ---- perintah milik bot ----
    def add_command(self, client_id: str, bot_id: str) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO bot_commands (client_id, bot_id, created_at) VALUES (?,?,?)",
                              (client_id, bot_id, self.now_ms()))

    def command_ids(self, bot_id: str) -> list[str]:
        with self.lock:
            return [r[0] for r in self.conn.execute(
                "SELECT client_id FROM bot_commands WHERE bot_id=? ORDER BY created_at DESC", (bot_id,))]

    def owner(self, client_id: str) -> str | None:
        with self.lock:
            r = self.conn.execute("SELECT bot_id FROM bot_commands WHERE client_id=?", (client_id,)).fetchone()
        return r[0] if r else None

    # ---- kejadian ----
    def add_event(self, bot_id: str, kind: str, detail: dict | None = None) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO bot_events (bot_id, t, kind, detail) VALUES (?,?,?,?)",
                              (bot_id, self.now_ms(), kind, json.dumps(detail or {}, ensure_ascii=False, default=str)))
            self.conn.execute("""DELETE FROM bot_events WHERE bot_id=? AND id NOT IN
                                 (SELECT id FROM bot_events WHERE bot_id=? ORDER BY id DESC LIMIT ?)""",
                              (bot_id, bot_id, EVENT_KEEP))

    def events(self, bot_id: str, limit: int = 50) -> list[dict]:
        with self.lock:
            rows = self.conn.execute("SELECT id, t, kind, detail FROM bot_events WHERE bot_id=? ORDER BY id DESC LIMIT ?",
                                     (bot_id, limit)).fetchall()
        return [{"id": r[0], "t": r[1], "kind": r[2], "detail": json.loads(r[3])} for r in rows]


# ---------- BotRunner ----------
class BotRunner:
    """Memegang bot di proses API. Semua metode dipanggil dari satu event loop (asyncio)."""

    def __init__(self, store: BotStore, *, sup: Any, cmd_store: Any, registry: Any, snapshots: dict,
                 submit: Callable[..., Awaitable[tuple[dict, bool]]], offset_s: Callable[[str], int | None],
                 max_lot: Callable[[str], float], notify: Callable[[str, dict], Any] = lambda k, p: None,
                 now_ms: Callable[[], int] = lambda: int(time.time() * 1000),
                 resume_wait_s: float = RESUME_WAIT_S, strategy_timeout_s: float = STRATEGY_TIMEOUT_S,
                 history: BarHistory | None = None) -> None:
        self.store, self.sup, self.cmds, self.registry, self.snapshots = store, sup, cmd_store, registry, snapshots
        self.submit, self.offset_s, self.max_lot, self._notify = submit, offset_s, max_lot, notify
        self.now_ms = now_ms
        self.resume_wait_s, self.strategy_timeout_s = resume_wait_s, strategy_timeout_s
        self.pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="bot")
        # T8B-0 (R8): riwayat bar OHLCV dipegang BarHistory bersama alert; di sini hanya kunci yang dipakai bot
        self.history = history or BarHistory(subscribe=sup.subscribe, unsubscribe=sup.unsubscribe, fetch=sup.candles)
        self.history.add_listener(self._on_history)
        self.hist_loading: set[tuple[str, str, str]] = set()
        self.subscribed: set[tuple[str, str, str]] = set()
        self.realized: dict[str, dict] = {}              # bot_id -> {day, value, at_ms}
        self.fails: dict[str, int] = {}
        self.resuming: dict[str, int] = {}               # bot_id -> batas waktu (ms) menunggu syarat lanjut
        self.locks: dict[str, asyncio.Lock] = {}
        self._tasks: set[asyncio.Task] = set()
        self._last_refresh: dict[str, float] = {}

    @property
    def hist(self) -> dict[tuple[str, str, str], dict]:
        return self.history.hist

    # ---------- util ----------
    def killed(self) -> bool:
        return bool(self.registry.get_setting(KILL_KEY, False))

    def set_killed(self, value: bool) -> None:
        self.registry.set_setting(KILL_KEY, bool(value))
        for b in self.store.list():
            self.store.add_event(b["id"], "kill_on" if value else "kill_off", {})

    def event(self, bot_id: str, kind: str, detail: dict | None = None) -> None:
        self.store.add_event(bot_id, kind, detail)

    def notify(self, message: str, bot: dict, kind: str) -> None:
        """Web Push. Teks pesan menjadi judul (compose() bawaan memakai `kind` sebagai judul)."""
        try:
            self._notify(f"Bot {bot['id']} ({bot['symbol']}): {message}", {"account_id": bot["account_id"], "bot_id": bot["id"],
                                                                      "event": kind})
        except Exception:
            log.exception("notify bot gagal")

    def _spawn(self, coro: Awaitable) -> None:
        task = asyncio.get_running_loop().create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._task_done)

    def _task_done(self, task: asyncio.Task) -> None:
        self._tasks.discard(task)
        if not task.cancelled() and task.exception() is not None:
            log.error("Tugas bot gagal: %r", task.exception())

    def set_state(self, bot: dict, state: str, reason: str, kind: str, *, push: str | None = None,
                  halted_day: int | None = None, detail: dict | None = None) -> None:
        self.store.set_state(bot["id"], state, reason, halted_day)
        self.event(bot["id"], kind, {"state": state, "reason": reason, **(detail or {})})
        if state != RUNNING:
            self.resuming.pop(bot["id"], None)
        if push:
            self.notify(push, bot, kind)

    # ---------- akun ----------
    def _acc(self, account_id: str) -> Any:
        return self.sup.accounts.get(account_id)

    def trade_mode(self, account_id: str) -> str | None:
        acc = self._acc(account_id)
        hb = acc.last_heartbeat if acc is not None else None
        return hb.trade_mode if hb else None

    def equity(self, account_id: str) -> float | None:
        snap = self.snapshots.get(("account", account_id))
        return float(snap["equity"]) if snap and snap.get("equity") is not None else None

    # ---------- kepemilikan ----------
    def _owned_rows(self, bot: dict) -> list[dict]:
        cids = set(self.store.command_ids(bot["id"]))
        if not cids:
            return []
        rows: list[dict] = []
        ids = sorted(cids)
        for i in range(0, len(ids), 400):       # batas variabel SQLite; ambil berdasarkan client_id, bukan 500 terbaru akun
            chunk = ids[i:i + 400]
            rows += self.cmds._query(
                f"SELECT * FROM commands WHERE account_id=? AND client_id IN ({','.join('?' * len(chunk))})",
                (bot["account_id"], *chunk))
        return rows

    def _owned_ids(self, bot: dict, rows: list[dict] | None = None) -> tuple[set[int], set[str]]:
        rows = self._owned_rows(bot) if rows is None else rows
        tickets = {t for r in rows if r["status"] in OPEN_STATUSES
                   for t in (r.get("order_ticket"), r.get("deal_ticket"), r.get("position_ticket")) if t}
        return tickets, {comment_for(r["client_id"]) for r in rows}

    def owned_positions(self, bot: dict, rows: list[dict] | None = None) -> list[dict]:
        tickets, comments = self._owned_ids(bot, rows)
        items = self.snapshots.get(("positions", bot["account_id"]), {}).get("items", [])
        return [p for p in items if p["symbol"] == bot["symbol"] and (p["ticket"] in tickets or p.get("comment") in comments)]

    def owned_orders(self, bot: dict, rows: list[dict] | None = None) -> list[dict]:
        tickets, comments = self._owned_ids(bot, rows)
        items = self.snapshots.get(("orders", bot["account_id"]), {}).get("items", [])
        return [o for o in items if o["symbol"] == bot["symbol"] and (o["ticket"] in tickets or o.get("comment") in comments)]

    def open_count(self, bot: dict) -> int:
        rows = self._owned_rows(bot)
        in_flight = sum(1 for r in rows if r["kind"] == "open" and r["status"] in ("QUEUED", "SENDING", "UNKNOWN"))
        return len(self.owned_positions(bot, rows)) + len(self.owned_orders(bot, rows)) + in_flight

    def floating(self, bot: dict) -> float:
        return sum(float(p.get("profit", 0)) + float(p.get("swap", 0)) for p in self.owned_positions(bot))

    # ---------- realisasi harian (cache, P1) ----------
    async def refresh_realized(self, bot: dict) -> bool:
        off = self.offset_s(bot["account_id"])
        if off is None:
            return False
        now = self.now_ms()
        day = broker_day(now, off)
        start = broker_day_start_ms(day, off)
        reply = await self.sup.history(bot["account_id"], start, now + 60_000)
        if not reply.ok:
            return False
        rows = self._owned_rows(bot)
        tickets, comments = self._owned_ids(bot, rows)
        deals = reply.data.get("deals", [])
        pos_ids = set(tickets) | {d["position_id"] for d in deals if d.get("comment") in comments and d.get("position_id")}
        pos_ids |= {p["ticket"] for p in self.owned_positions(bot, rows)}
        total = sum(float(d.get("profit", 0)) + float(d.get("swap", 0)) + float(d.get("commission", 0))
                    for d in deals if d.get("time_ms", 0) >= start and (d.get("position_id") in pos_ids
                                                                    or d.get("order") in tickets or d.get("ticket") in tickets))
        self.realized[bot["id"]] = {"day": day, "value": total, "at_ms": now}
        return True

    def pnl_today(self, bot: dict) -> dict | None:
        off = self.offset_s(bot["account_id"])
        cache = self.realized.get(bot["id"])
        if off is None or cache is None or cache["day"] != broker_day(self.now_ms(), off):
            return None
        fl = self.floating(bot)
        return {"realized": round(cache["value"], 2), "floating": round(fl, 2), "total": round(cache["value"] + fl, 2),
                "day": cache["day"]}

    def daily_loss_hit(self, bot: dict) -> bool:
        pnl, eq = self.pnl_today(bot), self.equity(bot["account_id"])
        if pnl is None or eq is None:
            return False
        return pnl["total"] < 0 and pnl["total"] <= -(bot["limits"]["daily_loss_pct"] / 100.0) * eq

    def halt(self, bot: dict) -> None:
        off = self.offset_s(bot["account_id"]) or 0
        pnl = self.pnl_today(bot)
        self.set_state(bot, HALTED, "Batas rugi harian tercapai; lanjut otomatis di hari broker berikutnya", "halted_daily_loss",
                       push="batas rugi harian tercapai, bot berhenti sampai hari broker berikutnya",
                       halted_day=broker_day(self.now_ms(), off), detail={"pnl": pnl})

    def block_real(self, bot: dict, mode: str | None) -> None:
        self.set_state(bot, BLOCKED_REAL, f"Akun bukan demo (mode {mode}); bot hanya bisa dihapus", "blocked_real",
                       push="akun bukan demo, bot diblokir")

    def _key_block(self, account_id: str) -> str | None:
        """Alasan kunci 1–2 belum lengkap (None = lengkap). Gagal tertutup bila supervisor tak punya pemeriksaan."""
        fn = getattr(self.sup, "trade_block_reason", None)
        return fn(account_id) if fn is not None else REAL_UNAVAILABLE

    def real_status(self, bot: dict) -> str:
        """Untuk akun non-demo: "ok" (tiga kunci lengkap) | "block" (kunci kurang) | "wait" (akun sementara tidak siap)."""
        if not bot.get("allow_real"):
            return "block"
        why = self._key_block(bot["account_id"])
        if why is None:
            return "ok"
        return "block" if why.startswith(KEY_BLOCK_PREFIX) or why == REAL_UNAVAILABLE else "wait"

    # ---------- rem ----------
    async def _brake(self, bot: dict, intent: Intent) -> dict:
        """Urutan tetap 1..8. Mengembalikan rencana order; melempar Rejected bila ditolak."""
        acc_id = bot["account_id"]
        lim = bot["limits"]
        if self.killed():                                                           # 1. saklar mati global
            raise Rejected("kill", "Saklar mati global aktif")
        mode = self.trade_mode(acc_id)                                              # 2. akun demo
        if mode is None:
            raise Rejected("mode_unknown", "Mode akun belum diketahui")
        if mode != "demo":                                                          # real: tiga kunci (T7A-5)
            rs = self.real_status(bot)
            if rs == "wait":
                raise Rejected("not_ready", "Akun real belum siap")
            if rs != "ok":
                self.block_real(bot, mode)
                raise Rejected("not_demo", f"Akun bukan demo ({mode})")
        if bot["state"] != RUNNING or bot["id"] in self.resuming:                   # 3. state RUNNING
            raise Rejected("not_running", f"Bot berstatus {bot['state']}")
        info_reply = await self.sup.symbol_info(acc_id, bot["symbol"])
        if not info_reply.ok:
            raise Rejected("no_symbol_info", f"Info simbol tidak tersedia: {info_reply.error}")
        info = info_reply.data
        bid, ask = float(info.get("bid") or 0), float(info.get("ask") or 0)
        if bid <= 0 or ask <= 0:
            raise Rejected("no_price", "Harga pasar belum tersedia")
        entry = ask if intent.side == "buy" else bid
        sl = intent.sl                                                              # 4. SL wajib
        if not _is_num(sl) or sl <= 0:
            raise Rejected("no_sl", "Intent tanpa SL")
        digits = _symbol_digits(info)
        sl = round(float(sl), digits) if digits is not None else float(sl)         # dibulatkan SEBELUM cek sisi dan risiko
        tp = intent.tp
        if tp is not None and digits is not None and _is_num(tp):
            tp = round(float(tp), digits)
        if sl <= 0 or (intent.side == "buy" and sl >= bid) or (intent.side == "sell" and sl <= ask):
            raise Rejected("bad_sl", "SL di sisi yang salah")
        step, vmin, vmax = float(info["volume_step"]), float(info["volume_min"]), float(info["volume_max"])
        if intent.lot is not None:                                                  # 5. lot
            lot = float(intent.lot)
        else:                                       # ukuran = batas risiko bot; intent boleh lebih kecil, tidak lebih besar
            size_pct = float(lim["risk_pct"])
            if intent.risk_pct is not None:
                size_pct = min(size_pct, float(intent.risk_pct))
            r = await self.sup.calc_risk(acc_id, symbol=bot["symbol"], side=intent.side, price=float(entry), sl=float(sl),
                                         volume=None, risk_pct=size_pct)
            if not r.ok:
                raise Rejected("calc", f"Hitung lot gagal: {r.error}")
            lot = float(r.data["volume"])
        lot = floor_step(min(lot, vmax), step)
        if lot < vmin - EPS:
            text = f"Lot {lot:g} di bawah minimum {vmin:g}"
            rm = await self.sup.calc_risk(acc_id, symbol=bot["symbol"], side=intent.side, price=float(entry), sl=float(sl),
                                          volume=vmin, risk_pct=None)
            eq0 = self.equity(acc_id)
            if rm.ok and rm.data.get("risk_money") is not None:
                need = float(rm.data["risk_money"])
                text += f"; lot minimum butuh risiko ${need:.2f}"
                if eq0 and eq0 > 0:
                    text += f" ({need / eq0 * 100:.2f}% equity), batas risiko bot {lim['risk_pct']:g}%"
            raise Rejected("lot_min", text)
        lot_cap = min(float(lim["lot_max"]), float(self.max_lot(acc_id)))
        if lot > lot_cap + EPS:
            raise Rejected("lot", f"Lot {lot:g} melebihi batas {lot_cap:g}")
        eq = self.equity(acc_id)                                                    # 6. risiko $ per order
        if eq is None or eq <= 0:
            raise Rejected("no_equity", "Equity akun belum tersedia")
        r2 = await self.sup.calc_risk(acc_id, symbol=bot["symbol"], side=intent.side, price=float(entry), sl=float(sl),
                                      volume=lot, risk_pct=None)
        if not r2.ok:
            raise Rejected("calc", f"Hitung risiko gagal: {r2.error}")
        risk_money = float(r2.data["risk_money"])
        risk_cap = eq * float(lim["risk_pct"]) / 100.0
        if risk_money > risk_cap + 1e-6:
            raise Rejected("risk", f"Risiko {risk_money:.2f} melebihi batas {risk_cap:.2f}")
        n = self.open_count(bot)                                                    # 7. posisi + order terbuka
        if n >= int(lim["max_positions"]):
            raise Rejected("positions", f"Posisi/order terbuka {n} mencapai batas {lim['max_positions']}")
        cache = self.realized.get(bot["id"])                                        # 8. rugi harian
        off = self.offset_s(acc_id)
        if off is None:
            raise Rejected("no_offset", "Jam server broker belum diketahui")
        if cache is None or cache["day"] != broker_day(self.now_ms(), off):
            if not await self.refresh_realized(bot):
                raise Rejected("no_realized", "Rugi harian tidak dapat dihitung")
        if self.daily_loss_hit(bot):
            self.halt(bot)
            raise Rejected("daily_loss", "Batas rugi harian tercapai")
        return {"lot": lot, "entry": entry, "risk_money": risk_money, "sl": sl, "tp": tp}

    async def handle_intent(self, bot_id: str, intent: Intent) -> None:
        lock = self.locks.setdefault(bot_id, asyncio.Lock())
        async with lock:
            bot = self.store.get(bot_id)
            if bot is None:
                return
            if intent.action == "close":            # T8C-0: niat tutup (sinyal berlawanan); jalur sama dengan close_positions
                out = await self._close_owned(bot, intent.side)
                self.event(bot_id, "close_intent", {"side": intent.side, "sent": len(out["sent"]), "failed": out["failed"]})
                return
            idetail = {"side": intent.side, "sl": intent.sl, "tp": intent.tp, "risk_pct": intent.risk_pct, "lot": intent.lot}
            try:
                plan = await self._brake(bot, intent)
                # pemeriksaan ulang sinkron tepat sebelum submit: kill/state bisa berubah selama await di atas
                if self.killed():
                    raise Rejected("kill", "Saklar mati global aktif")
                cur = self.store.get(bot_id)
                if cur is None or cur["state"] != RUNNING or bot_id in self.resuming:
                    raise Rejected("not_running", f"Bot berstatus {cur['state'] if cur else 'dihapus'}")
            except Rejected as r:
                self.event(bot_id, "rejected", {"code": r.code, "text": r.text, "intent": idetail})
                return
            cid = new_client_id()
            self.store.add_command(cid, bot_id)                                     # dicatat SEBELUM submit
            req = {"symbol": bot["symbol"], "side": intent.side, "type": "market", "volume": plan["lot"], "sl": plan["sl"]}
            if plan["tp"] is not None:
                req["tp"] = float(plan["tp"])
            try:
                await self.submit(bot["account_id"], cid, "open", req)
            except Exception as e:      # CommandRejected (status/message) atau galat lain: tanpa retry
                self.event(bot_id, "rejected", {"code": "submit", "text": getattr(e, "message", str(e)),
                                                "status": getattr(e, "status", None), "client_id": cid, "intent": idetail})
                return
            self.event(bot_id, "order_sent", {"client_id": cid, "lot": plan["lot"], "risk_money": plan["risk_money"],
                                              "intent": idetail})

    # ---------- strategi ----------
    def _open_sides(self, bot: dict) -> set[str]:
        rows = self._owned_rows(bot)
        sides = {p["side"] for p in self.owned_positions(bot, rows)} | {o["side"] for o in self.owned_orders(bot, rows)}
        sides |= {r["request"].get("side") for r in rows
                  if r["kind"] == "open" and r["status"] in ("QUEUED", "SENDING", "UNKNOWN")}
        return {s for s in sides if s}

    def _strategy_failed(self, bot: dict, why: str) -> None:
        n = self.fails.get(bot["id"], 0) + 1
        self.fails[bot["id"]] = n
        self.event(bot["id"], "strategy_error", {"error": why, "count": n})
        if n >= STRATEGY_MAX_FAILS:
            self.fails[bot["id"]] = 0
            self.set_state(bot, PAUSED, f"Strategi gagal {n}× berturut-turut: {why}", "paused_strategy_error",
                           push="dijeda karena strategi error berulang")

    async def _evaluate(self, key: tuple[str, str, str]) -> None:
        h = self.hist.get(key)
        if h is None:
            return
        closed = list(h["bars"][-HIST_BARS:])                      # R5: jendela bot 2000 bar tutup
        for bot in self.store.list():
            if (bot["account_id"], bot["symbol"], bot["tf"]) != key or bot["state"] != RUNNING or bot["id"] in self.resuming:
                continue
            try:
                strat = make(bot["strategy"], bot["params"])
            except StrategyError as e:
                self._strategy_failed(bot, str(e))
                continue
            if len(closed) < strat.min_bars():
                continue                                                            # data kurang: tanpa intent
            ctx = Context(bot["account_id"], bot["symbol"], bot["tf"], self._open_sides(bot))
            try:
                fut = asyncio.get_running_loop().run_in_executor(self.pool, strat.on_bar, ctx, closed)
                intents = await asyncio.wait_for(fut, self.strategy_timeout_s)
                if not isinstance(intents, list) or not all(isinstance(i, Intent) for i in intents):
                    raise TypeError("on_bar harus mengembalikan list[Intent]")
            except asyncio.TimeoutError:
                self._strategy_failed(bot, f"Melewati batas waktu {self.strategy_timeout_s:g} dtk")
                continue
            except Exception as e:
                self._strategy_failed(bot, f"{type(e).__name__}: {e}")
                continue
            self.fails[bot["id"]] = 0
            if getattr(strat, "last_conflict", False):
                self.event(bot["id"], "signal_conflict", {"text": "Sinyal beli dan jual bertentangan; tidak ada order"})
            for intent in intents:
                await self.handle_intent(bot["id"], intent)

    # ---------- event dari supervisor ----------
    def on_event(self, evt: dict) -> None:
        t = evt.get("type")
        if t == "bar":
            self._on_bar(evt)
        elif t == "command":
            cid = evt.get("client_id") or (evt.get("command") or {}).get("client_id")
            bot_id = self.store.owner(cid) if cid else None
            if bot_id and evt.get("status", (evt.get("command") or {}).get("status")) in (*OPEN_STATUSES, "UNKNOWN"):
                bot = self.store.get(bot_id)
                if bot is not None:
                    self._spawn(self.refresh_realized(bot))

    def _on_bar(self, evt: dict) -> None:
        """Fasad: di server, api.py memanggil `history.on_bar` sekali untuk alert dan bot."""
        if (evt["account_id"], evt["symbol"], evt["tf"]) in self.subscribed:
            self.history.on_bar(evt)

    def _on_history(self, key: tuple[str, str, str], reason: str) -> None:
        """Bar tutup baru → evaluasi strategi. Riwayat yang baru dimuat tidak memicu bot (perilaku sebelumnya)."""
        if reason == "bar" and key in self.subscribed:
            self._spawn(self._evaluate(key))

    # ---------- langganan + riwayat ----------
    def _wanted_keys(self) -> set[tuple[str, str, str]]:
        return {(b["account_id"], b["symbol"], b["tf"]) for b in self.store.list() if b["state"] == RUNNING}

    def sync_subscriptions(self) -> None:
        wanted = self._wanted_keys()
        for key in sorted(wanted - self.subscribed):
            if self.history.acquire(key, "bots"):
                self.subscribed.add(key)
        for key in sorted(self.subscribed - wanted):
            self.history.release(key, "bots")
            self.subscribed.discard(key)

    async def _load_history(self, key: tuple[str, str, str]) -> None:
        try:
            await self.history.ensure(key)
        except HistoryError:
            pass                                    # akun belum siap / belum ada data: dicoba lagi pada tick berikutnya
        except Exception:
            log.exception("Muat riwayat bot gagal %s", key)
        finally:
            self.hist_loading.discard(key)

    # ---------- siklus hidup ----------
    def start(self) -> None:
        """Dipanggil sekali saat server start. Bot RUNNING menunggu syarat lanjut (D2), tidak langsung berjalan."""
        for bot in self.store.list():
            if bot["state"] == RUNNING and bot["allow_real"]:                      # T7A-5: bot real tidak pernah lanjut sendiri
                self.pause_real_after_restart(bot)
            elif bot["state"] == RUNNING:
                self.resuming[bot["id"]] = self.now_ms() + int(self.resume_wait_s * 1000)
                self.store.set_state(bot["id"], RUNNING, "Menunggu syarat lanjut setelah restart")
        self.sync_subscriptions()

    def pause_real_after_restart(self, bot: dict) -> None:
        self.set_state(bot, PAUSED, "Akun REAL: dijeda setelah restart; tekan Mulai bila ingin lanjut", "paused_real_restart",
                       push=f"Bot {bot['id']} di akun REAL dijeda setelah restart; tekan Mulai bila ingin lanjut")

    def _uncertain(self, bot: dict) -> list[dict]:
        now = self.now_ms()
        return [r for r in self._owned_rows(bot) if r["status"] == "UNKNOWN"
                or (r["status"] == "SENDING" and now - (r.get("send_started_at") or now) > SENDING_STALE_MS)]

    def _any_sending_or_unknown(self, bot: dict) -> list[dict]:
        return [r for r in self._owned_rows(bot) if r["status"] in ("UNKNOWN", "SENDING")]

    async def _try_resume(self, bot: dict) -> None:
        """Syarat D2: (a) akun HEALTHY + identitas cocok, (b) rekonsiliasi start selesai, (c) tak ada perintah bot
        UNKNOWN/SENDING, (d) rem bot lolos. Tidak siap → tunggu sampai batas waktu; gagal pasti → PAUSED + Push."""
        acc_id = bot["account_id"]
        acc = self._acc(acc_id)
        deadline = self.resuming[bot["id"]]
        waiting: str | None = None
        fail: str | None = None
        if acc is None:
            fail = "Akun tidak dikenal"
        elif acc.state in TERMINAL_ACCOUNT_STATES:
            fail = f"Akun {acc.state.value}"
        elif acc.state != State.HEALTHY or acc.handle is None or acc.last_heartbeat is None:
            waiting = "Menunggu akun HEALTHY"
        elif self.cmds.in_status(acc_id, ("QUEUED", "SENDING")):
            waiting = "Menunggu rekonsiliasi perintah saat start"
        if fail is None and waiting is None:
            mode = self.trade_mode(acc_id)
            if mode != "demo":
                if mode is None:
                    waiting = "Menunggu mode akun"
                elif bot["allow_real"]:
                    self.pause_real_after_restart(bot)      # tidak pernah lanjut otomatis
                    return
                else:
                    self.block_real(bot, mode)
                    return
        if fail is None and waiting is None:
            stuck = self._any_sending_or_unknown(bot)
            if stuck:
                fail = f"Ada perintah bot {stuck[0]['status']} ({stuck[0]['client_id']})"
        if fail is None and waiting is None:
            fail = await self._resume_brake(bot)
            if fail is None:
                self.resuming.pop(bot["id"], None)
                self.store.set_state(bot["id"], RUNNING, "")
                self.event(bot["id"], "resumed_after_restart", {})
                return
        if fail is None and waiting is not None and self.now_ms() >= deadline:
            fail = f"{waiting} lebih dari {int(self.resume_wait_s)} dtk"
        if fail is not None:
            self.set_state(bot, PAUSED, fail, "resume_blocked", push="tidak dilanjutkan setelah restart: " + fail,
                           detail={"waiting_for": waiting})

    async def _resume_brake(self, bot: dict) -> str | None:
        if self.killed():
            return "Saklar mati global aktif"
        off = self.offset_s(bot["account_id"])
        if off is None:
            return "Jam server broker belum diketahui"
        if not await self.refresh_realized(bot):
            return "Rugi harian tidak dapat dihitung"
        if self.daily_loss_hit(bot):
            return "Batas rugi harian sudah tercapai"
        # posisi penuh bukan alasan menjeda: rem 7 (max_positions) tetap menolak intent baru
        return None

    async def tick(self) -> None:
        """Dipanggil ±tiap 1 dtk oleh loop di api.py."""
        now = self.now_ms()
        for bot in self.store.list():
            try:
                await self._tick_bot(bot, now)
            except Exception:
                log.exception("tick bot %s gagal", bot["id"])
        self.sync_subscriptions()
        for key in sorted(self.subscribed):
            if key not in self.hist and key not in self.hist_loading:
                self.hist_loading.add(key)
                self._spawn(self._load_history(key))

    async def _tick_bot(self, bot: dict, now: int) -> None:
        st = bot["state"]
        if st == BLOCKED_REAL:
            return
        mode = self.trade_mode(bot["account_id"])
        if mode is not None and mode != "demo":
            rs = self.real_status(bot)
            if rs == "block":
                self.block_real(bot, mode)
                return
            if rs == "wait":
                return
        if st == RUNNING and bot["id"] in self.resuming:
            await self._try_resume(bot)
        elif st == RUNNING:
            if self._uncertain(bot):
                self.set_state(bot, PAUSED_UNCERTAIN, "Ada perintah bot yang hasilnya tidak pasti; selesaikan di panel order",
                               "paused_uncertain", push="ada perintah tidak pasti, bot dijeda")
                return
            last = self._last_refresh.get(bot["id"], 0.0)
            if time.monotonic() - last >= REALIZED_REFRESH_S:
                self._last_refresh[bot["id"]] = time.monotonic()
                await self.refresh_realized(bot)
            if self.daily_loss_hit(bot):
                self.halt(bot)
        elif st == PAUSED_UNCERTAIN:
            if not self._uncertain(bot):
                self.set_state(bot, RUNNING, "", "uncertain_cleared")
        elif st == HALTED:
            off = self.offset_s(bot["account_id"])
            if off is not None and bot["halted_day"] is not None and broker_day(now, off) != bot["halted_day"]:
                self.realized.pop(bot["id"], None)
                self.set_state(bot, RUNNING, "", "new_broker_day_resume")

    # ---------- operasi API ----------
    def view(self, bot: dict) -> dict:
        return {"id": bot["id"], "strategy": bot["strategy"], "account_id": bot["account_id"], "symbol": bot["symbol"],
                "tf": bot["tf"], "params": bot["params"], "limits": bot["limits"], "state": bot["state"],
                "state_reason": bot["state_reason"], "updated_at": bot["updated_at"],
                "resuming": bot["id"] in self.resuming, "allow_real": bot["allow_real"], "mode": self.trade_mode(bot["account_id"]), "pnl_today": self.pnl_today(bot),
                "open_count": self.open_count(bot)}

    def listing(self) -> dict:
        from .strategies import REGISTRY
        names = strategy_names()
        return {"bots": [self.view(b) for b in self.store.list()], "killed": self.killed(),
                "defaults": {"limits": DEFAULT_LIMITS, "strategies": {n: REGISTRY[n].defaults for n in names}}}

    def _get(self, bot_id: str) -> dict:
        bot = self.store.get(bot_id)
        if bot is None:
            raise BotError(404, "Bot tidak ditemukan")
        return bot

    def create(self, body: dict) -> dict:
        strategy, acc_id = str(body.get("strategy", "")), str(body.get("account_id", ""))
        symbol, tf = body.get("symbol"), body.get("tf")
        acc = self._acc(acc_id)
        if acc is None:
            raise BotError(404, f"Akun tidak dikenal: {acc_id}")
        mode = self.trade_mode(acc_id)
        if mode is not None and mode != "demo" and self._key_block(acc_id) is not None:
            raise BotError(403, f"Akun {mode.upper()} belum diizinkan trading real (kunci server/akun); bot tidak bisa dibuat")
        if mode is None:
            raise BotError(409, "Mode akun belum diketahui; tunggu akun HEALTHY lalu coba lagi")
        if not isinstance(symbol, str) or not 0 < len(symbol) <= 32:
            raise BotError(422, "symbol wajib diisi")
        if tf not in TIMEFRAMES:
            raise BotError(422, f"tf harus salah satu dari {', '.join(TIMEFRAMES)}")
        try:
            params = make(strategy, body.get("params")).params
        except StrategyError as e:
            raise BotError(422, str(e))
        limits = validate_limits(body.get("limits"), float(self.max_lot(acc_id)))
        bot = self.store.create(strategy, acc_id, symbol, tf, params, limits)
        self.event(bot["id"], "created", {})
        return self.view(bot)

    def update(self, bot_id: str, body: dict) -> dict:
        bot = self._get(bot_id)
        params = bot["params"]
        if "params" in body:
            try:
                params = make(bot["strategy"], {**bot["params"], **(body["params"] or {})}).params
            except (StrategyError, TypeError) as e:
                raise BotError(422, str(e))
        limits = bot["limits"]
        if "limits" in body:
            limits = validate_limits(body["limits"], float(self.max_lot(bot["account_id"])), base=bot["limits"])
        self.store.set_config(bot_id, params, limits)
        self.event(bot_id, "config_changed", {"params": params, "limits": limits})
        return self.view(self._get(bot_id))

    def delete(self, bot_id: str) -> None:
        bot = self._get(bot_id)
        if bot["state"] != BLOCKED_REAL and self.open_count(bot) > 0:
            raise BotError(409, "Bot masih punya posisi/order terbuka; tutup dulu")
        self.store.delete(bot_id)
        self.resuming.pop(bot_id, None)
        self.realized.pop(bot_id, None)
        self.sync_subscriptions()

    def start_bot(self, bot_id: str) -> dict:
        bot = self._get(bot_id)
        if bot["state"] == BLOCKED_REAL:
            raise BotError(403, "Bot diblokir: akun bukan demo")
        if bot["state"] in (RUNNING, HALTED, PAUSED_UNCERTAIN):
            raise BotError(409, f"Bot berstatus {bot['state']}; tidak bisa dimulai")
        mode = self.trade_mode(bot["account_id"])
        if mode is None:
            raise BotError(409, "Mode akun belum diketahui")
        if mode != "demo":
            rs = self.real_status(bot)
            if rs == "wait":
                raise BotError(409, "Akun real belum siap; coba lagi")
            if rs != "ok":
                self.block_real(bot, mode)
                raise BotError(403, f"Akun bukan demo ({mode}); bot diblokir")
        self.fails[bot_id] = 0
        self.realized.pop(bot_id, None)
        self.set_state(bot, RUNNING, "", "started")
        self.sync_subscriptions()
        return self.view(self._get(bot_id))

    def set_allow_real(self, bot_id: str, enable: bool, confirm_id: Any) -> dict:
        """Kunci 3 (T7A-5). Menyalakan butuh ketik id bot dan kunci 1–2 lengkap; mematikan selalu boleh."""
        bot = self._get(bot_id)
        mode = self.trade_mode(bot["account_id"])
        if enable:
            if confirm_id != bot_id:
                raise BotError(422, "Ketik id bot dengan benar untuk konfirmasi")
            if mode is None or mode == "demo":
                raise BotError(403, "Saklar real hanya untuk bot di akun REAL/CONTEST")
            why = self._key_block(bot["account_id"])
            if why is not None:
                raise BotError(403, why)
        if bot["allow_real"] == enable:
            return self.view(bot)
        self.store.set_allow_real(bot_id, enable)
        kind = "bot_real_enabled" if enable else "bot_real_disabled"
        self.event(bot_id, kind, {})
        self.registry.add_account_event(bot["account_id"], kind, {"bot_id": bot_id})
        return self.view(self._get(bot_id))

    def unblock(self, bot_id: str) -> dict:
        """BLOCKED_REAL → STOPPED, hanya bila tiga kunci lengkap."""
        bot = self._get(bot_id)
        if bot["state"] != BLOCKED_REAL:
            raise BotError(409, f"Bot berstatus {bot['state']}; tidak diblokir")
        mode = self.trade_mode(bot["account_id"])
        if mode is None or mode == "demo" or self.real_status(bot) != "ok":
            raise BotError(403, "Kunci server, akun, dan bot belum lengkap; blokir tidak bisa dibuka")
        self.set_state(bot, STOPPED, "", "unblocked")
        return self.view(self._get(bot_id))

    def pause_bot(self, bot_id: str) -> dict:
        bot = self._get(bot_id)
        if bot["state"] not in (RUNNING, PAUSED_UNCERTAIN):
            raise BotError(409, f"Bot berstatus {bot['state']}; tidak bisa dijeda")
        self.set_state(bot, PAUSED, "Dijeda pengguna", "paused")
        self.sync_subscriptions()
        return self.view(self._get(bot_id))

    # ---------- pratinjau (T8C-0): baca-saja, tanpa submit/handle_intent, tanpa tulis commands/bots ----------
    PREVIEW_BARS = 20
    PREVIEW_TIMEOUT_S = 10.0

    @staticmethod
    def _preview_sync(strat: Any, account_id: str, symbol: str, tf: str, closed: list[dict], count: int) -> list[dict]:
        out = []
        n = len(closed)
        for k in range(max(0, n - count + 1), n + 1):
            ctx = Context(account_id, symbol, tf)
            intents = strat.on_bar(ctx, closed[:k])
            out.append({"t": closed[k - 1]["t"], "conflict": bool(getattr(strat, "last_conflict", False)),
                        "intents": [{"action": i.action, "side": i.side, "sl": i.sl, "tp": i.tp} for i in intents]})
        return out

    async def preview(self, account_id: str, symbol: str, tf: str, strategy: str, params: Any,
                      closed: list[dict]) -> dict:
        """Validasi via `make` (StrategyError → BotError 422), lalu jalankan strategi pada 20 bar tutup terakhir di executor."""
        try:
            strat = make(strategy, params if isinstance(params, dict) else {})
        except StrategyError as e:
            raise BotError(422, str(e))
        closed = closed[-HIST_BARS:]
        if len(closed) < self.PREVIEW_BARS:
            raise BotError(422, f"Data bar kurang untuk pratinjau ({len(closed)} < {self.PREVIEW_BARS})")
        fut = asyncio.get_running_loop().run_in_executor(self.pool, self._preview_sync, strat, account_id, symbol, tf, closed,
                                                          self.PREVIEW_BARS)
        try:
            entries = await asyncio.wait_for(fut, self.PREVIEW_TIMEOUT_S)
        except asyncio.TimeoutError:
            raise BotError(504, "Pratinjau melewati batas waktu")
        except Exception as e:
            raise BotError(422, f"{type(e).__name__}: {e}")
        return {"entries": entries, "warmup_ok": len(closed) - self.PREVIEW_BARS + 1 >= strat.min_bars(),
                "min_bars": strat.min_bars(), "bars": len(closed)}

    async def _close_owned(self, bot: dict, side: str | None = None) -> dict:
        """Satu-satunya jalur penutupan posisi bot: submit kind close per posisi milik bot (opsional hanya sisi `side`).
        Tidak memeriksa rem buka maupun saklar mati (menutup mengurangi risiko); kunci real berlaku di `submit` bersama."""
        sent, failed = [], []
        for p in self.owned_positions(bot):
            if side is not None and p["side"] != side:
                continue
            cid = new_client_id()
            self.store.add_command(cid, bot["id"])
            req = {"symbol": p["symbol"], "side": p["side"], "ticket": int(p["ticket"]), "volume": float(p["volume"])}
            try:
                await self.submit(bot["account_id"], cid, "close", req)
                sent.append({"client_id": cid, "ticket": p["ticket"]})
            except Exception as e:
                failed.append({"ticket": p["ticket"], "error": getattr(e, "message", str(e))})
        return {"sent": sent, "failed": failed}

    async def close_positions(self, bot_id: str) -> dict:
        """Tutup semua posisi milik bot lewat submit_command (kind close). Tidak terpengaruh saklar mati."""
        bot = self._get(bot_id)
        out = await self._close_owned(bot)
        self.event(bot_id, "close_positions", {"sent": len(out["sent"]), "failed": out["failed"]})
        return out

    def close(self) -> None:
        self.pool.shutdown(wait=False, cancel_futures=True)
