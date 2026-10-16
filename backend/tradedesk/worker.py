"""Worker: satu proses per akun/terminal MT5.

`WorkerCore` berisi semua logika (bisa dites dengan FakeMT5 dan jam palsu).
`run_worker` adalah loop proses yang membaca perintah dan mengirim event lewat Queue.
"""
from __future__ import annotations

import queue
import time
from typing import Callable

from .mt5gw import ACCOUNT_TRADE_MODE, Gateway
from .protocol import (
    AccountSpec, Bar, GetCandles, GetSymbols, Heartbeat, OffsetUpdate, Reply, Shutdown, State,
    Subscribe, Tick, TIMEFRAMES, Unsubscribe,
)

LOGIN_WAIT_S = 60
OFFSET_RECHECK_S = 3600
OFFSET_STEP_S = 1800        # zona waktu broker selalu kelipatan 30 menit
OFFSET_FRESH_TOL_S = 120    # tick harus segar (pasar buka) agar offset bisa dihitung
OFFSET_MIN_S, OFFSET_MAX_S = -12 * 3600, 14 * 3600  # rentang zona waktu yang mungkin
INIT_TIMEOUT_MS = 60_000


class WorkerCore:
    def __init__(self, spec: AccountSpec, gw: Gateway, emit: Callable[[object], None],
                 now: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep) -> None:
        self.spec = spec
        self.gw = gw
        self.emit = emit
        self.now = now
        self.sleep = sleep
        self.state = State.STARTING
        self.detail = ""
        self.trade_mode: str | None = None
        self.offset_s: int | None = spec.offset_s
        self.offset_known = spec.offset_s is not None
        self.last_offset_check = 0.0
        self.tick_symbols: set[str] = set()
        self.bar_subs: set[tuple[str, str]] = set()
        self.last_tick_msc: dict[str, int] = {}
        self.last_bar: dict[tuple[str, str], tuple] = {}
        self.last_tick_detected: float | None = None
        self.poll_samples: list[float] = []
        self.tick_age_samples: list[float] = []
        self._last_poll_at: float | None = None
        self.running = True

    # ---------- status ----------
    def _set(self, state: State, detail: str = "") -> State:
        self.state, self.detail = state, detail
        return state

    def heartbeat(self) -> Heartbeat:
        hb = Heartbeat(
            account_id=self.spec.id, ts_ms=int(self.now() * 1000), state=self.state, detail=self.detail,
            connected=self.state in (State.HEALTHY, State.DEGRADED),
            last_tick_age_ms=None if self.last_tick_detected is None else int((self.now() - self.last_tick_detected) * 1000),
            offset_s=self.offset_s, offset_known=self.offset_known, trade_mode=self.trade_mode,
            poll_samples_ms=tuple(self.poll_samples), tick_age_samples_ms=tuple(self.tick_age_samples),
        )
        self.poll_samples.clear()
        self.tick_age_samples.clear()
        return hb

    # ---------- start: initialize + identitas + mode akun ----------
    def start(self) -> State:
        if not self.gw.initialize(self.spec.terminal_path, portable=True, timeout=INIT_TIMEOUT_MS):
            code, msg = self.gw.last_error()
            return self._set(State.DEGRADED, f"initialize gagal ({code}): {msg}")
        deadline = self.now() + LOGIN_WAIT_S
        ai = self.gw.account_info()
        while ai is None and self.now() < deadline:
            self.sleep(1.0)
            ai = self.gw.account_info()
        if ai is None:
            return self._set(State.NEEDS_LOGIN, "Terminal belum login. Login akun di terminal MT5, lalu tekan Coba lagi.")
        if int(ai.login) != self.spec.login or str(ai.server) != self.spec.server:
            return self._set(State.IDENTITY_MISMATCH,
                             f"Terminal login {ai.login}@{ai.server}, registry {self.spec.login}@{self.spec.server}")
        self.trade_mode = ACCOUNT_TRADE_MODE.get(int(ai.trade_mode), "unknown")
        detail = "AKUN REAL terdeteksi: order diblokir di server" if self.trade_mode == "real" else ""
        return self._set(State.HEALTHY, detail)

    # ---------- waktu ----------
    def to_utc_ms(self, server_ms: int) -> int:
        """Waktu server broker -> UTC ms. Bila offset belum diketahui, waktu broker diteruskan apa adanya."""
        if self.offset_s is None:
            return server_ms
        return server_ms - self.offset_s * 1000

    def detect_offset(self, tick_server_s: float) -> None:
        """Hitung offset dari tick yang terbukti baru (waktunya berubah sejak poll sebelumnya).

        Tick pertama yang terlihat bisa saja tick lama dari Jumat (pasar tutup), jadi tidak dipakai.
        """
        diff = tick_server_s - self.now()
        off = int(round(diff / OFFSET_STEP_S)) * OFFSET_STEP_S
        self.last_offset_check = self.now()
        if abs(diff - off) > OFFSET_FRESH_TOL_S or not (OFFSET_MIN_S <= off <= OFFSET_MAX_S):
            return  # tick basi atau offset mustahil: pertahankan offset terakhir
        if off != self.offset_s or not self.offset_known:
            self.offset_s = off
            self.offset_known = True
            self.emit(OffsetUpdate(self.spec.id, off))

    # ---------- perintah ----------
    def handle(self, cmd: object) -> None:
        if isinstance(cmd, Subscribe):
            if not self.gw.symbol_select(cmd.symbol, True):
                code, msg = self.gw.last_error()
                self.detail = f"Simbol {cmd.symbol} tidak tersedia ({code}): {msg}"
                return
            self.tick_symbols.add(cmd.symbol)
            if cmd.tf:
                self.bar_subs.add((cmd.symbol, cmd.tf))
        elif isinstance(cmd, Unsubscribe):
            if cmd.tf:
                self.bar_subs.discard((cmd.symbol, cmd.tf))
                self.last_bar.pop((cmd.symbol, cmd.tf), None)
            if not any(s == cmd.symbol for s, _ in self.bar_subs):
                self.tick_symbols.discard(cmd.symbol)
        elif isinstance(cmd, GetSymbols):
            self.emit(self.symbols(cmd))
        elif isinstance(cmd, GetCandles):
            self.emit(self.candles(cmd))
        elif isinstance(cmd, Shutdown):
            self.running = False

    def symbols(self, cmd: GetSymbols) -> Reply:
        rows = self.gw.symbols_get()
        if rows is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"symbols_get gagal ({code}): {msg}")
        return Reply(cmd.req_id, True, [
            {"name": s.name, "description": s.description, "digits": int(s.digits), "visible": bool(s.visible),
             "currency_base": getattr(s, "currency_base", ""), "currency_profit": getattr(s, "currency_profit", ""),
             "path": getattr(s, "path", "")}
            for s in rows
        ])

    def candles(self, cmd: GetCandles) -> Reply:
        if cmd.tf not in TIMEFRAMES:
            return Reply(cmd.req_id, False, error=f"timeframe tidak dikenal: {cmd.tf}")
        self.gw.symbol_select(cmd.symbol, True)
        if cmd.to_ms is None:
            rows = self.gw.copy_rates_from_pos(cmd.symbol, cmd.tf, 0, cmd.limit)
        else:
            server_s = cmd.to_ms // 1000 + (self.offset_s or 0)
            rows = self.gw.copy_rates_from(cmd.symbol, cmd.tf, server_s, cmd.limit)
        if rows is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"copy_rates gagal ({code}): {msg}")
        return Reply(cmd.req_id, True, {
            "offset_known": self.offset_known,
            "bars": [{"t": self.to_utc_ms(r["time"] * 1000), "o": r["open"], "h": r["high"], "l": r["low"],
                      "c": r["close"], "v": r["tick_volume"]} for r in rows],
        })

    # ---------- polling ----------
    def poll(self) -> None:
        if self.state not in (State.HEALTHY, State.DEGRADED):
            return
        now = self.now()
        if self._last_poll_at is not None:
            self.poll_samples.append((now - self._last_poll_at) * 1000)
        self._last_poll_at = now
        errors: list[str] = []
        freshest: float | None = None
        for sym in sorted(self.tick_symbols):
            t = self.gw.symbol_info_tick(sym)
            if t is None:
                code, msg = self.gw.last_error()
                errors.append(f"{sym}: tick kosong ({code}) {msg}")
                continue
            if not t.time_msc or t.bid <= 0:
                # Sesaat setelah symbol_select, MT5 mengembalikan tick nol sebelum kuotasi pertama tiba.
                # Itu bukan harga: jangan dikirim dan jangan dipakai untuk offset.
                continue
            prev = self.last_tick_msc.get(sym)
            if prev is not None and t.time_msc > prev:  # tick baru = pasar sedang bergerak
                freshest = t.time if freshest is None else max(freshest, t.time)
            if prev != t.time_msc:
                self.last_tick_msc[sym] = t.time_msc
                self.last_tick_detected = now
                self.tick_age_samples.append(now * 1000 - self.to_utc_ms(t.time_msc))
                self.emit(Tick(self.spec.id, sym, float(t.bid), float(t.ask), self.to_utc_ms(int(t.time_msc)), int(now * 1000)))
        for sym, tf in sorted(self.bar_subs):
            rows = self.gw.copy_rates_from_pos(sym, tf, 0, 1)
            if not rows:
                code, msg = self.gw.last_error()
                errors.append(f"{sym} {tf}: bar kosong ({code}) {msg}")
                continue
            r = rows[-1]
            key = (r["time"], r["open"], r["high"], r["low"], r["close"], r["tick_volume"])
            if self.last_bar.get((sym, tf)) != key:
                self.last_bar[(sym, tf)] = key
                self.emit(Bar(self.spec.id, sym, tf, self.to_utc_ms(r["time"] * 1000), r["open"], r["high"],
                              r["low"], r["close"], r["tick_volume"]))
        if freshest is not None and (not self.offset_known or now - self.last_offset_check >= OFFSET_RECHECK_S):
            self.detect_offset(freshest)
        if errors and len(errors) >= len(self.tick_symbols) + len(self.bar_subs):
            self._set(State.DEGRADED, "; ".join(errors))
        elif self.state == State.DEGRADED:
            self._set(State.HEALTHY, "AKUN REAL terdeteksi: order diblokir di server" if self.trade_mode == "real" else "")


def run_worker(spec: AccountSpec, cmd_q, evt_q, poll_ms: int = 200, gw_factory: Callable[[], Gateway] | None = None) -> None:
    """Entry point proses worker (multiprocessing spawn)."""
    if gw_factory is None:
        from .mt5gw import RealGateway
        gw_factory = RealGateway
    gw = gw_factory()
    core = WorkerCore(spec, gw, evt_q.put)
    core.start()
    evt_q.put(core.heartbeat())
    if core.state != State.HEALTHY:
        gw.shutdown()
        return  # supervisor memutuskan restart atau berhenti berdasarkan status ini
    last_hb = time.time()
    try:
        while core.running:
            t0 = time.time()
            while True:
                try:
                    core.handle(cmd_q.get_nowait())
                except queue.Empty:
                    break
            core.poll()
            if time.time() - last_hb >= 1.0:
                evt_q.put(core.heartbeat())
                last_hb = time.time()
            time.sleep(max(0.0, poll_ms / 1000 - (time.time() - t0)))
    finally:
        gw.shutdown()
