"""Supervisor: menjalankan dan mengawasi satu proses worker per akun.

`AccountSupervisor` = state machine murni satu akun (dites dengan jam palsu).
`Supervisor` = pengelola proses, antrian, langganan, dan permintaan REST ke worker.
"""
from __future__ import annotations

import asyncio
import multiprocessing as mp
import queue
import time
import uuid
from collections import deque
from dataclasses import asdict
from typing import Any, Callable, Protocol

from .orders import CommandStore
from .worker import TICK_BUSY_S
from .protocol import (
    AccountSnapshot, AccountSpec, Bar, CalcRisk, CommandUpdate, ExecuteCommand, GetCandles, GetHistory, GetHistoryOrders, GetPositions, GetSymbolInfo, GetTickProfile,
    GetSymbols,
    Heartbeat, HealthView, OffsetUpdate, Orders, Positions, Reconcile, Reply, Shutdown, State, Subscribe, Tick,
    Unsubscribe,
)

BACKOFF_S = (2, 4, 8, 16, 32, 60)
HEARTBEAT_TIMEOUT_S = 5
BUSY_GRACE_MAX_S = 30   # D5: tenggang maksimal selama worker memanggil order_send
EXPIRY_SWEEP_S = 1.0
MAX_RESTARTS = 5
RESTART_WINDOW_S = 600
STABLE_RESET_S = 600
STOP_STATES = {State.IDENTITY_MISMATCH, State.NEEDS_LOGIN}  # dari worker: jangan restart otomatis
SYMBOLS_CACHE_S = 600
KEY_BLOCK_PREFIX = "Order diblokir untuk akun"   # T7A-5: alasan penolakan karena kunci real (bukan keadaan sementara)
REAL_SERVER_LOCKED = "Trading real belum diizinkan di server (TRADEDESK_ALLOW_REAL)"


class WorkerHandle(Protocol):
    def alive(self) -> bool: ...
    def kill(self) -> None: ...
    def send(self, cmd: object) -> None: ...


class AccountSupervisor:
    def __init__(self, spec: AccountSpec, spawn: Callable[[AccountSpec], WorkerHandle], now: Callable[[], float] = time.monotonic) -> None:
        self.spec = spec
        self.spawn = spawn
        self.now = now
        self.state = State.STARTING
        self.detail = ""
        self.handle: WorkerHandle | None = None
        self.restart_times: deque[float] = deque()
        self.next_restart_at: float | None = None
        self.last_hb = 0.0
        self.healthy_since: float | None = None
        self.total_restarts = 0
        self.last_heartbeat: Heartbeat | None = None
        self.busy_deadline: float | None = None   # jam supervisor; worker sedang di dalam order_send
        self.on_started: Callable[[], None] = lambda: None

    def start(self) -> None:
        self.handle = self.spawn(self.spec)
        self.state, self.detail = State.STARTING, ""
        self.last_hb = self.now()
        self.busy_deadline = None
        self.last_heartbeat = None  # trade_mode akun baru diketahui dari heartbeat worker baru
        self.next_restart_at = None
        self.on_started()

    def on_heartbeat(self, hb: Heartbeat) -> None:
        self.last_hb = self.now()
        self.last_heartbeat = hb
        # busy_until dari jam worker diubah menjadi durasi, agar tidak bergantung pada beda jam dua proses
        if hb.busy_until_ms is not None:
            grace = min(BUSY_GRACE_MAX_S, max(0.0, (hb.busy_until_ms - hb.ts_ms) / 1000))
            self.busy_deadline = self.now() + grace
        else:
            self.busy_deadline = None
        if self.state in (State.FAILED, *STOP_STATES):
            return
        self.state, self.detail = hb.state, hb.detail
        if hb.state in STOP_STATES:
            self._kill()
            return
        if hb.state == State.HEALTHY and self.healthy_since is None:
            self.healthy_since = self.now()

    def tick(self) -> None:
        now = self.now()
        if self.state in (State.FAILED, *STOP_STATES):
            return
        if self.state == State.RESTARTING:
            if self.next_restart_at is not None and now >= self.next_restart_at:
                self.start()
            return
        busy = self.busy_deadline is not None and now < self.busy_deadline
        if self.handle is not None and (not self.handle.alive() or (now - self.last_hb > HEARTBEAT_TIMEOUT_S and not busy)):
            reason = "Proses worker berhenti" if not self.handle.alive() else f"Heartbeat hilang > {HEARTBEAT_TIMEOUT_S} dtk"
            self.schedule_restart(reason)
            return
        if self.healthy_since is not None and now - self.healthy_since >= STABLE_RESET_S:
            self.restart_times.clear()

    def schedule_restart(self, reason: str) -> None:
        now = self.now()
        self._kill()
        self.healthy_since = None
        while self.restart_times and now - self.restart_times[0] > RESTART_WINDOW_S:
            self.restart_times.popleft()
        if len(self.restart_times) >= MAX_RESTARTS:
            self.state = State.FAILED
            self.detail = f"{reason}. Lebih dari {MAX_RESTARTS} restart dalam {RESTART_WINDOW_S // 60} menit; tekan Coba lagi."
            self.next_restart_at = None
            return
        delay = BACKOFF_S[min(len(self.restart_times), len(BACKOFF_S) - 1)]
        self.restart_times.append(now)
        self.total_restarts += 1
        self.state = State.RESTARTING
        self.detail = f"{reason}. Mencoba lagi dalam {delay} dtk."
        self.next_restart_at = now + delay

    def retry(self) -> None:
        """Tombol "Coba lagi": hitungan restart di-reset dan worker dijalankan ulang."""
        self._kill()
        self.restart_times.clear()
        self.healthy_since = None
        self.start()

    def stop(self) -> None:
        if self.handle is not None:
            try:
                self.handle.send(Shutdown())
            except Exception:
                pass
        self._kill()

    def _kill(self) -> None:
        if self.handle is not None:
            self.handle.kill()
            self.handle = None

    def health(self) -> HealthView:
        hb = self.last_heartbeat
        return HealthView(
            account_id=self.spec.id, state=self.state, detail=self.detail, restarts=self.total_restarts,
            offset_known=bool(hb and hb.offset_known), trade_mode=hb.trade_mode if hb else None,
            last_tick_age_ms=hb.last_tick_age_ms if hb else None,
        )


class ProcessHandle:
    """Proses worker nyata (multiprocessing spawn) dengan antrian perintah dan event sendiri."""

    def __init__(self, spec: AccountSpec, ctx, target, db_path: str | None = None) -> None:
        self.cmd_q = ctx.Queue()
        self.evt_q = ctx.Queue()
        self.proc = ctx.Process(target=target, args=(spec, self.cmd_q, self.evt_q),
                                kwargs={"db_path": db_path}, daemon=True, name=f"worker-{spec.id}")
        self.proc.start()

    def alive(self) -> bool:
        return self.proc.is_alive()

    def kill(self) -> None:
        if self.proc.is_alive():
            self.proc.terminate()
            self.proc.join(timeout=3)

    def send(self, cmd: object) -> None:
        self.cmd_q.put(cmd)


class Supervisor:
    def __init__(self, specs: list[AccountSpec], *, on_event: Callable[[dict], Any],
                 on_offset: Callable[[str, int], None] = lambda a, o: None,
                 on_heartbeat: Callable[[Heartbeat], None] = lambda hb: None,
                 spawn: Callable[[AccountSpec], WorkerHandle] | None = None, request_timeout_s: float = 10.0,
                 store: CommandStore | None = None, db_path: str | None = None,
                 now_ms: Callable[[], int] = lambda: int(time.time() * 1000),
                 real_allowed: Callable[[str], str | None] = lambda a: REAL_SERVER_LOCKED) -> None:
        self.on_event = on_event
        self.real_allowed = real_allowed   # T7A-5: None = kunci server + akun lengkap; selain itu alasan penolakan
        self.on_offset = on_offset
        self.on_heartbeat_cb = on_heartbeat
        self.request_timeout_s = request_timeout_s
        self.store = store          # tabel commands (Tahap 2); None = tanpa trading
        self.now_ms = now_ms
        self.pending: dict[str, asyncio.Future] = {}
        self.subs: dict[str, dict[tuple[str, str | None], int]] = {s.id: {} for s in specs}
        if spawn is None:
            from .worker import run_worker
            ctx = mp.get_context("spawn")
            spawn = lambda spec: ProcessHandle(spec, ctx, run_worker, db_path)  # noqa: E731
        self._spawn = spawn
        self.accounts: dict[str, AccountSupervisor] = {}
        self.pending_owner: dict[str, str] = {}   # req_id -> account_id (supaya remove_account bisa membatalkan)
        for spec in specs:
            self.accounts[spec.id] = self._make_account(spec)
        self._last_sweep = 0.0
        self._last_health: dict[str, dict] = {}
        self._symbols_cache: dict[str, tuple[float, Reply]] = {}
        self._task: asyncio.Task | None = None

    def _make_account(self, spec: AccountSpec) -> AccountSupervisor:
        acc = AccountSupervisor(spec, self._spawn)
        acc.on_started = (lambda a=acc: self._on_started(a))
        return acc

    # ---------- siklus hidup ----------
    def add_account(self, spec: AccountSpec) -> None:
        """Tambah dan nyalakan satu akun saat server jalan. Worker akun lain tidak disentuh."""
        if spec.id in self.accounts:
            raise ValueError(f"Akun {spec.id} sudah ada")
        self.subs[spec.id] = {}
        acc = self._make_account(spec)
        self.accounts[spec.id] = acc
        try:
            acc.start()
        except Exception:
            self.accounts.pop(spec.id, None)
            self.subs.pop(spec.id, None)
            raise

    def remove_account(self, account_id: str) -> None:
        """Hentikan satu akun (Shutdown + kill) dan lupakan semua state-nya. Akun lain tidak disentuh."""
        acc = self.accounts.pop(account_id, None)
        if acc is None:
            raise KeyError(account_id)
        acc.stop()
        self.subs.pop(account_id, None)
        self._symbols_cache.pop(account_id, None)
        self._last_health.pop(account_id, None)
        for req_id in [r for r, a in self.pending_owner.items() if a == account_id]:
            self.pending_owner.pop(req_id, None)
            fut = self.pending.pop(req_id, None)
            if fut is not None and not fut.done():
                fut.set_result(Reply(req_id, False, error=f"Akun {account_id} dihapus"))

    def start(self) -> None:
        for acc in self.accounts.values():
            acc.start()
        self._task = asyncio.get_running_loop().create_task(self._loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        for acc in self.accounts.values():
            acc.stop()

    async def _loop(self) -> None:
        while True:
            self.pump()
            await asyncio.sleep(0.02)

    def pump(self) -> None:
        """Kuras event dari semua worker, jalankan state machine, kirim perubahan status."""
        for acc in list(self.accounts.values()):
            h = acc.handle
            evt_q = getattr(h, "evt_q", None)
            while evt_q is not None:
                try:
                    evt = evt_q.get_nowait()
                except (queue.Empty, OSError, EOFError):
                    break
                self.dispatch(acc, evt)
            acc.tick()
            health = acc.health().to_json()
            if self._last_health.get(acc.spec.id) != health:
                self._last_health[acc.spec.id] = health
                self.on_event(health)
        if self.store is not None and time.monotonic() - self._last_sweep >= EXPIRY_SWEEP_S:
            self._last_sweep = time.monotonic()
            self.sweep_expired()

    def dispatch(self, acc: AccountSupervisor, evt: object) -> None:
        if isinstance(evt, Heartbeat):
            acc.on_heartbeat(evt)
            self.on_heartbeat_cb(evt)
        elif isinstance(evt, Tick):
            self.on_event({"type": "tick", **asdict(evt)})
        elif isinstance(evt, Bar):
            self.on_event({"type": "bar", **asdict(evt)})
        elif isinstance(evt, CommandUpdate):
            self.on_event({"type": "command", **asdict(evt)})
        elif isinstance(evt, AccountSnapshot):
            self.on_event({"type": "account", **asdict(evt)})
        elif isinstance(evt, Positions):
            self.on_event({"type": "positions", "account_id": evt.account_id, "items": list(evt.items)})
        elif isinstance(evt, Orders):
            self.on_event({"type": "orders", "account_id": evt.account_id, "items": list(evt.items)})
        elif isinstance(evt, OffsetUpdate):
            self.on_offset(evt.account_id, evt.offset_s)
        elif isinstance(evt, Reply):
            self.pending_owner.pop(evt.req_id, None)
            fut = self.pending.pop(evt.req_id, None)
            if fut is not None and not fut.done():
                fut.set_result(evt)

    # ---------- start/restart worker ----------
    def _on_started(self, acc: AccountSupervisor) -> None:
        self._resubscribe(acc)
        if self.store is None:
            return
        # R3-4: perintah yang belum sempat diambil worker lama tidak pernah dikirim otomatis
        for cid in self.store.mark_queued_not_executed(acc.spec.id, self.now_ms(), expired_only=False):
            self.on_event({"type": "command", "account_id": acc.spec.id, "client_id": cid, "status": "NOT_EXECUTED"})
        acc.handle.send(Reconcile())  # SENDING milik worker lama dicocokkan oleh worker baru

    def sweep_expired(self) -> None:
        """QUEUED yang lewat 10 dtk (worker sibuk/macet) → NOT_EXECUTED; worker juga menolaknya lewat CAS."""
        for acc_id in list(self.accounts):
            for cid in self.store.mark_queued_not_executed(acc_id, self.now_ms(), expired_only=True):
                self.on_event({"type": "command", "account_id": acc_id, "client_id": cid, "status": "NOT_EXECUTED"})

    # ---------- trading ----------
    def trade_block_reason(self, account_id: str) -> str | None:
        """Lapis pertama blokir akun (desain "Pengaman wajib" 3). None = boleh kirim perintah."""
        acc = self.accounts.get(account_id)
        if acc is None:
            return "Akun tidak dikenal"
        if self.store is None:
            return "Trading belum aktif di server"
        if acc.handle is None or acc.state not in (State.HEALTHY, State.DEGRADED):
            return f"Akun tidak siap ({acc.state.value})"
        mode = acc.last_heartbeat.trade_mode if acc.last_heartbeat else None
        if mode is None:
            return "Mode akun belum diketahui"
        if mode == "demo":
            return None
        if mode in ("real", "contest"):
            why = self.real_allowed(account_id)
            if why is None:
                return None
            return f"{KEY_BLOCK_PREFIX} {mode.upper()}: {why}"
        return f"{KEY_BLOCK_PREFIX} {mode.upper()}"

    def submit(self, account_id: str, client_id: str) -> None:
        """Serahkan perintah QUEUED ke worker. Pemanggil wajib cek trade_block_reason dulu."""
        acc = self.accounts[account_id]
        if acc.handle is not None:
            acc.handle.send(ExecuteCommand(client_id))

    async def symbol_info(self, account_id: str, symbol: str) -> Reply:
        return await self.request(account_id, lambda rid: GetSymbolInfo(rid, symbol))

    async def positions_fresh(self, account_id: str, symbol: str | None = None) -> Reply:
        return await self.request(account_id, lambda rid: GetPositions(rid, symbol))

    async def history(self, account_id: str, from_ms: int, to_ms: int) -> Reply:
        return await self.request(account_id, lambda rid: GetHistory(rid, from_ms, to_ms))

    async def history_orders(self, account_id: str, from_ms: int, to_ms: int) -> Reply:
        return await self.request(account_id, lambda rid: GetHistoryOrders(rid, from_ms, to_ms))

    async def tick_profile(self, account_id: str, symbol: str, from_ms: int, to_ms: int, bins: int) -> Reply:
        return await self.request(account_id, lambda rid: GetTickProfile(rid, symbol, from_ms, to_ms, bins),
                                  timeout_s=TICK_BUSY_S + 5)  # worker boleh sibuk sampai TICK_BUSY_S

    async def calc_risk(self, account_id: str, **kw: Any) -> Reply:
        return await self.request(account_id, lambda rid: CalcRisk(rid, **kw))

    # ---------- langganan ----------
    def _resubscribe(self, acc: AccountSupervisor) -> None:
        for (sym, tf) in self.subs.get(acc.spec.id, {}):
            acc.handle.send(Subscribe(sym, tf))

    def subscribe(self, account_id: str, symbol: str, tf: str | None) -> None:
        subs = self.subs[account_id]
        key = (symbol, tf)
        subs[key] = subs.get(key, 0) + 1
        acc = self.accounts[account_id]
        if subs[key] == 1 and acc.handle is not None:
            acc.handle.send(Subscribe(symbol, tf))

    def unsubscribe(self, account_id: str, symbol: str, tf: str | None) -> None:
        subs = self.subs.get(account_id)
        if subs is None:   # akun sudah dihapus (klien WS yang lama baru lepas)
            return
        key = (symbol, tf)
        if key not in subs:
            return
        subs[key] -= 1
        if subs[key] <= 0:
            del subs[key]
            acc = self.accounts[account_id]
            if acc.handle is not None:
                acc.handle.send(Unsubscribe(symbol, tf))

    # ---------- permintaan ke worker ----------
    async def request(self, account_id: str, make_cmd: Callable[[str], object], timeout_s: float | None = None) -> Reply:
        acc = self.accounts[account_id]
        if acc.handle is None or acc.state not in (State.HEALTHY, State.DEGRADED):
            return Reply("", False, error=f"Akun {account_id} tidak siap ({acc.state.value})")
        req_id = uuid.uuid4().hex
        fut = asyncio.get_running_loop().create_future()
        self.pending[req_id] = fut
        self.pending_owner[req_id] = account_id
        acc.handle.send(make_cmd(req_id))
        try:
            return await asyncio.wait_for(fut, self.request_timeout_s if timeout_s is None else timeout_s)
        except asyncio.TimeoutError:
            self.pending.pop(req_id, None)
            self.pending_owner.pop(req_id, None)
            return Reply(req_id, False, error="Worker tidak menjawab dalam batas waktu")

    async def symbols(self, account_id: str) -> Reply:
        """Daftar simbol (±300 per akun) di-cache 10 menit agar dialog cari dan layar peta tidak membebani worker."""
        hit = self._symbols_cache.get(account_id)
        if hit and time.monotonic() - hit[0] < SYMBOLS_CACHE_S:
            return hit[1]
        reply = await self.request(account_id, lambda rid: GetSymbols(rid))
        if reply.ok:
            self._symbols_cache[account_id] = (time.monotonic(), reply)
        return reply

    async def candles(self, account_id: str, symbol: str, tf: str, limit: int, to_ms: int | None) -> Reply:
        return await self.request(account_id, lambda rid: GetCandles(rid, symbol, tf, limit, to_ms))

    def retry(self, account_id: str) -> None:
        self.accounts[account_id].retry()
