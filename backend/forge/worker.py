"""Worker: satu proses per akun/terminal MT5.

`WorkerCore` berisi semua logika (bisa dites dengan FakeMT5 dan jam palsu).
`run_worker` adalah loop proses yang membaca perintah dan mengirim event lewat Queue.
"""
from __future__ import annotations

import multiprocessing as mp
import os
import queue
import time
from pathlib import Path
from typing import Callable

from . import orders, terminals
from .aggregate import aggregate
from .config import env
from .timeframes import MAX_SOURCE_BARS, is_custom, source_tf, tf_ms
from .mt5gw import ACCOUNT_TRADE_MODE, Gateway
from .protocol import (
    AccountSnapshot, AccountSpec, Bar, CalcRisk, CommandUpdate, ExecuteCommand, GetCandles, GetHistory, GetHistoryOrders, GetPositions, GetSymbolInfo, GetTickProfile,
    GetSymbols,
    Heartbeat, OffsetUpdate, Orders, Positions, Reconcile, Reply, Shutdown, State, Subscribe, Tick, TIMEFRAMES,
    Unsubscribe,
)

LOGIN_WAIT_S = 60
OFFSET_RECHECK_S = 3600
OFFSET_STEP_S = 1800        # zona waktu broker selalu kelipatan 30 menit
OFFSET_FRESH_TOL_S = 120    # tick harus segar (pasar buka) agar offset bisa dihitung
OFFSET_MIN_S, OFFSET_MAX_S = -12 * 3600, 14 * 3600  # rentang zona waktu yang mungkin
INIT_TIMEOUT_MS = 60_000
SNAPSHOT_S = 0.5            # akun/posisi/order dibaca tiap 500 ms, dikirim hanya bila berubah
BUSY_GRACE_S = 30           # D5: supervisor tidak me-restart selama order_send berjalan (maks 30 dtk)
DEFAULT_DEVIATION = 10
TICK_BUSY_S = 20            # T5-5: anggaran copy_ticks_range + agregasi; supervisor tidak me-restart selama itu
MAX_TICKS = 3_000_000


MARGIN_MODE = {0: "netting", 1: "exchange", 2: "hedging"}   # ACCOUNT_MARGIN_MODE_RETAIL_NETTING/EXCHANGE/RETAIL_HEDGING


def poc_value_area(vol: list[float], *, median: float, pmin: float, width: float, pct: float = 0.70) -> tuple[int, int, int]:
    """POC = ember terbesar (seri: terdekat median harga). Value area: dari POC, perluas ke tetangga yang lebih besar."""
    top = max(vol)
    cands = [i for i, v in enumerate(vol) if v == top]
    poc = min(cands, key=lambda i: abs(pmin + (i + 0.5) * width - median))
    total = sum(vol)
    lo = hi = poc
    acc = vol[poc]
    while acc < pct * total and (lo > 0 or hi < len(vol) - 1):
        below = vol[lo - 1] if lo > 0 else -1.0
        above = vol[hi + 1] if hi < len(vol) - 1 else -1.0
        if above >= below:
            hi += 1
            acc += vol[hi]
        else:
            lo -= 1
            acc += vol[lo]
    return poc, lo, hi


def aggregate_profile(prices: list[float], vols: list[float], bins: int) -> dict:
    """Ember sama lebar antara harga min dan max; volume_real bila ada yang > 0, selain itu hitung tick."""
    n = len(prices)
    if n == 0:
        return {"bins": [], "poc_index": None, "va_lo_index": None, "va_hi_index": None, "ticks": 0,
                "volume_kind": "tick_count", "price_min": None, "price_max": None}
    real = any(v > 0 for v in vols)
    pmin, pmax = min(prices), max(prices)
    width = (pmax - pmin) / bins
    acc = [0.0] * bins
    for i, p in enumerate(prices):
        idx = 0 if width == 0 else min(bins - 1, int((p - pmin) / width))
        acc[idx] += vols[i] if real else 1
    rows = [{"lo": pmin + i * width, "hi": pmin + (i + 1) * width, "vol": acc[i]} for i in range(bins)]
    poc, lo, hi = poc_value_area(acc, median=sorted(prices)[n // 2], pmin=pmin, width=width)
    return {"bins": rows, "poc_index": poc, "va_lo_index": lo, "va_hi_index": hi, "ticks": n,
            "volume_kind": "real" if real else "tick_count", "price_min": pmin, "price_max": pmax}


class WorkerCore:
    def __init__(self, spec: AccountSpec, gw: Gateway, emit: Callable[[object], None],
                 now: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep,
                 store: orders.CommandStore | None = None, crash_after_sending: bool = False,
                 find_procs: Callable[[str], list] = terminals.find_processes) -> None:
        self.spec = spec
        self.find_procs = find_procs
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
        self.tick_only: set[str] = set()
        self.bar_subs: set[tuple[str, str]] = set()
        self.last_tick_msc: dict[str, int] = {}
        self.last_bar: dict[tuple[str, str], tuple] = {}
        self.last_tick_detected: float | None = None
        self.poll_samples: list[float] = []
        self.tick_age_samples: list[float] = []
        self._last_poll_at: float | None = None
        self.running = True
        # Tahap 2: tanpa store, worker hanya melayani data (chart/watchlist)
        self.store = store
        self.crash_after_sending = crash_after_sending  # hook uji nyata, hanya di akun demo
        self.busy_until: float | None = None
        self.reconcile_due: dict[str, list[float]] = {}   # client_id -> jadwal ulangan (detik jam worker)
        self._last_snapshot_at = 0.0
        self._last_snap: dict[str, object] = {}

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
            busy_until_ms=None if self.busy_until is None else int(self.busy_until * 1000),
        )
        self.poll_samples.clear()
        self.tick_age_samples.clear()
        return hb

    # ---------- start: initialize + identitas + mode akun ----------
    def start(self) -> State:
        if not self.gw.initialize(self.spec.terminal_path, portable=True, timeout=INIT_TIMEOUT_MS):
            code, msg = self.gw.last_error()
            if code == -10005 and self.find_procs(self.spec.terminal_path):
                # G1: terminal hidup tetapi belum/tidak login menjawab initialize dengan IPC timeout
                return self._set(State.NEEDS_LOGIN, "Terminal MT5 menyala tetapi belum login atau tidak menjawab. "
                                                    "Login di terminal, lalu tekan Coba lagi.")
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
            else:
                self.tick_only.add(cmd.symbol)   # S1: langganan tick-saja (mis. alert milik server)
        elif isinstance(cmd, Unsubscribe):
            if cmd.tf:
                self.bar_subs.discard((cmd.symbol, cmd.tf))
                self.last_bar.pop((cmd.symbol, cmd.tf), None)
            else:
                self.tick_only.discard(cmd.symbol)
            if cmd.symbol not in self.tick_only and not any(s == cmd.symbol for s, _ in self.bar_subs):
                self.tick_symbols.discard(cmd.symbol)
        elif isinstance(cmd, GetSymbols):
            self.emit(self.symbols(cmd))
        elif isinstance(cmd, GetCandles):
            self.emit(self.candles(cmd))
        elif isinstance(cmd, GetSymbolInfo):
            self.emit(self.symbol_info(cmd))
        elif isinstance(cmd, GetHistory):
            self.emit(self.history(cmd))
        elif isinstance(cmd, GetHistoryOrders):
            self.emit(self.history_orders(cmd))
        elif isinstance(cmd, GetPositions):
            self.emit(self.positions_fresh(cmd))
        elif isinstance(cmd, GetTickProfile):
            self.emit(self.tick_profile(cmd))
        elif isinstance(cmd, CalcRisk):
            self.emit(self.calc_risk(cmd))
        elif isinstance(cmd, ExecuteCommand):
            self.execute(cmd.client_id)
        elif isinstance(cmd, Reconcile):
            self.schedule_reconcile_all()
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
        if is_custom(cmd.tf):
            return self.custom_candles(cmd)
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
            "offset_known": self.offset_known, "offset_s": self.offset_s,
            "bars": [{"t": self.to_utc_ms(r["time"] * 1000), "o": r["open"], "h": r["high"], "l": r["low"],
                      "c": r["close"], "v": r["tick_volume"]} for r in rows],
        })

    def _src_bars(self, rows: list[dict]) -> list[dict]:
        return [{"t": self.to_utc_ms(r["time"] * 1000), "o": r["open"], "h": r["high"], "l": r["low"],
                 "c": r["close"], "v": r["tick_volume"]} for r in rows]

    def custom_candles(self, cmd: GetCandles) -> Reply:
        """TF kustom: ambil candle TF resmi sumber lalu gabungkan (forge/aggregate.py)."""
        src = source_tf(cmd.tf)
        ratio = max(1, tf_ms(cmd.tf) // tf_ms(src))
        need = cmd.limit * ratio + 2 * ratio     # +2 kotak: kotak tertua bisa tidak lengkap
        if need > MAX_SOURCE_BARS:
            return Reply(cmd.req_id, False, error=(
                f"Timeframe {cmd.tf} butuh terlalu banyak data. Pilih timeframe kustom yang lebih besar, "
                "atau kurangi jumlah candle."))
        self.gw.symbol_select(cmd.symbol, True)
        if cmd.to_ms is None:
            rows = self.gw.copy_rates_from_pos(cmd.symbol, src, 0, need)
        else:
            rows = self.gw.copy_rates_from(cmd.symbol, src, cmd.to_ms // 1000 + (self.offset_s or 0), need)
        if rows is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"copy_rates gagal ({code}): {msg}")
        bars = aggregate(self._src_bars(rows), cmd.tf, (self.offset_s or 0) * 1000)
        if rows and len(rows) >= need and bars:
            bars = bars[1:]          # data sumber habis dipotong: kotak tertua belum tentu lengkap
        return Reply(cmd.req_id, True, {
            "offset_known": self.offset_known, "offset_s": self.offset_s,
            "bars": [{"t": b["t"], "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "v": b["v"]}
                     for b in bars[-cmd.limit:]],
        })

    def poll_custom_bar(self, sym: str, tf: str) -> tuple[list[str], Bar | None]:
        """Candle berjalan TF kustom. Murah: satu candle sumber dicek dulu, digabung ulang hanya bila berubah."""
        src = source_tf(tf)
        rows = self.gw.copy_rates_from_pos(sym, src, 0, 1)
        if not rows:
            code, msg = self.gw.last_error()
            return [f"{sym} {tf}: bar kosong ({code}) {msg}"], None
        r = rows[-1]
        key = (r["time"], r["open"], r["high"], r["low"], r["close"], r["tick_volume"])
        if self.last_bar.get((sym, tf)) == key:
            return [], None
        ratio = max(1, tf_ms(tf) // tf_ms(src))
        more = self.gw.copy_rates_from_pos(sym, src, 0, ratio + 1)
        if not more:
            code, msg = self.gw.last_error()
            return [f"{sym} {tf}: bar kosong ({code}) {msg}"], None
        last = aggregate(self._src_bars(more), tf, (self.offset_s or 0) * 1000)[-1]
        # ratio+1 candle sumber selalu mencakup seluruh kotak terakhir (satu kotak memuat maks `ratio` candle sumber)
        self.last_bar[(sym, tf)] = key
        return [], Bar(self.spec.id, sym, tf, last["t"], last["o"], last["h"], last["l"], last["c"], last["v"])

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
            if is_custom(tf):
                errs, bar = self.poll_custom_bar(sym, tf)
                errors.extend(errs)
                if bar is not None:
                    self.emit(bar)
                continue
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
        self.run_due_reconciles()
        self.snapshot()

    # ---------- trading (Tahap 2) ----------
    def history(self, cmd: GetHistory) -> Reply:
        """Riwayat deal; rentang UTC dikonversi ke jam server, waktu hasil kembali ke UTC."""
        off = self.offset_s or 0
        rows = self.gw.history_deals_get(cmd.from_ms // 1000 + off, cmd.to_ms // 1000 + off)
        if rows is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"history_deals_get gagal ({code}): {msg}")
        return Reply(cmd.req_id, True, {"offset_known": self.offset_known, "deals": [
            {"ticket": int(d.ticket), "order": int(d.order), "position_id": int(getattr(d, "position_id", 0)),
             "symbol": str(d.symbol), "side": "buy" if int(d.type) == 0 else ("sell" if int(d.type) == 1 else "other"),
             "entry": {0: "in", 1: "out", 2: "inout", 3: "out_by"}.get(int(getattr(d, "entry", 0)), "other"),
             "volume": float(d.volume), "price": float(getattr(d, "price", 0)), "profit": float(getattr(d, "profit", 0)),
             "swap": float(getattr(d, "swap", 0)), "commission": float(getattr(d, "commission", 0)),
             "time_ms": self.to_utc_ms(int(d.time_msc)), "comment": str(getattr(d, "comment", "")),
             "magic": int(getattr(d, "magic", 0)), "type": int(d.type), "fee": float(getattr(d, "fee", 0))}
            for d in rows]})

    def history_orders(self, cmd: GetHistoryOrders) -> Reply:
        """T13B-1 (baca saja): order historis untuk SL awal jurnal; waktu kembali ke UTC."""
        off = self.offset_s or 0
        rows = self.gw.history_orders_get(cmd.from_ms // 1000 + off, cmd.to_ms // 1000 + off)
        if rows is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"history_orders_get gagal ({code}): {msg}")
        return Reply(cmd.req_id, True, {"orders": [
            {"ticket": int(o.ticket), "position_id": int(getattr(o, "position_id", 0)),
             "sl": float(getattr(o, "sl", 0) or 0), "tp": float(getattr(o, "tp", 0) or 0),
             "type": int(getattr(o, "type", 0)), "symbol": str(getattr(o, "symbol", "")),
             "time_ms": self.to_utc_ms(int(o.time_setup_msc)), "magic": int(getattr(o, "magic", 0)),
             "comment": str(getattr(o, "comment", ""))} for o in rows]})

    def tick_profile(self, cmd: GetTickProfile) -> Reply:
        """Volume profile: rentang UTC -> jam server, tick diagregasi di sini (bukan dikirim lewat pipe)."""
        if not self.offset_known:
            return Reply(cmd.req_id, False, error="jam server belum diketahui")
        off = self.offset_s or 0
        self.busy_until = self.now() + TICK_BUSY_S
        self.emit(self.heartbeat())  # kabari supervisor sebelum panggilan yang bisa lama
        try:
            self.gw.symbol_select(cmd.symbol, True)
            res = self.gw.copy_ticks_range(cmd.symbol, cmd.from_ms // 1000 + off, cmd.to_ms // 1000 + off)
            if res is None:
                code, msg = self.gw.last_error()
                return Reply(cmd.req_id, False, error=f"copy_ticks_range gagal ({code}): {msg}")
            prices, vols = res
            if len(prices) > MAX_TICKS:
                return Reply(cmd.req_id, False, error="Rentang terlalu besar, persempit")
            data = aggregate_profile(prices, vols, cmd.bins)
            data.update(from_ms=cmd.from_ms, to_ms=cmd.to_ms)
            return Reply(cmd.req_id, True, data)
        except Exception as e:
            return Reply(cmd.req_id, False, error=f"Volume profile gagal: {e}")
        finally:
            self.busy_until = None
            self.emit(self.heartbeat())

    def calc_risk(self, cmd: CalcRisk) -> Reply:
        """Rugi $ di SL untuk lot tertentu, atau lot terbesar (kelipatan step) untuk % risiko dari balance."""
        info = self.gw.symbol_info(cmd.symbol)
        ai = self.gw.account_info()
        if info is None or ai is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"Data simbol/akun tidak tersedia ({code}): {msg}")
        otype = orders.ORDER_TYPE[(cmd.side, "market")]
        per_lot = self.gw.order_calc_profit(otype, cmd.symbol, 1.0, cmd.price, cmd.sl)
        if per_lot is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"order_calc_profit gagal ({code}): {msg}")
        loss_per_lot = abs(float(per_lot))
        step, vmin, vmax = float(info.volume_step), float(info.volume_min), float(info.volume_max)
        basis = "equity" if cmd.basis == "equity" else "balance"
        balance = float(getattr(ai, basis, 0))
        extra = {"loss_per_lot": loss_per_lot, "basis": basis, "basis_value": balance}
        currency = str(getattr(ai, "currency", ""))
        volume = cmd.volume
        if cmd.risk_pct is not None or cmd.risk_money is not None:
            if loss_per_lot <= 0:
                return Reply(cmd.req_id, False, error="SL sama dengan harga entry")
            if cmd.risk_money is not None:
                if balance > 0 and cmd.risk_money > balance:
                    return Reply(cmd.req_id, True, {"volume": 0.0, "risk_money": 0.0, "risk_pct": 0.0, "margin": 0.0,
                                                    "currency": currency, **extra,
                                                    "note": f"Risiko {cmd.risk_money:g} lebih dari 100% basis ({basis})"})
                raw = cmd.risk_money / loss_per_lot
                label = f"Risiko {cmd.risk_money:g} {currency}".strip()
            else:
                raw = balance * cmd.risk_pct / 100 / loss_per_lot
                label = f"Risiko {cmd.risk_pct:g}%"
            volume = min(vmax, int(raw / step + 1e-9) * step)
            volume = round(volume, 8)
            if volume < vmin:
                return Reply(cmd.req_id, True, {"volume": 0.0, "risk_money": 0.0, "risk_pct": 0.0, "margin": 0.0,
                                                "currency": currency, **extra,
                                                "note": f"{label} terlalu kecil untuk lot minimum {vmin:g}"})
        if volume is None:
            return Reply(cmd.req_id, False, error="Isi lot atau % risiko")
        margin = self.gw.order_calc_margin(otype, cmd.symbol, volume, cmd.price)
        risk = round(loss_per_lot * volume, 2)
        return Reply(cmd.req_id, True, {"volume": volume, "risk_money": risk,
                                        "risk_pct": round(risk / balance * 100, 2) if balance else 0.0,
                                        "margin": float(margin) if margin is not None else None,
                                        "currency": currency, **extra, "note": ""})

    def positions_fresh(self, cmd: GetPositions) -> Reply:
        pos = self.gw.positions_get()
        if pos is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"positions_get gagal ({code}): {msg}")
        return Reply(cmd.req_id, True, [self._position(p) for p in pos if cmd.symbol in (None, str(p.symbol))])

    def symbol_info(self, cmd: GetSymbolInfo) -> Reply:
        info = self.gw.symbol_info(cmd.symbol)
        if info is None:
            code, msg = self.gw.last_error()
            return Reply(cmd.req_id, False, error=f"symbol_info {cmd.symbol} gagal ({code}): {msg}")
        return Reply(cmd.req_id, True, symbol_spec(info))

    def _account_block(self) -> str | None:
        """Lapis kedua blokir akun (desain "Pengaman wajib" 3): dibaca dari terminal tepat sebelum order_send."""
        ai = self.gw.account_info()
        if ai is None:
            return "Terminal tidak tersambung ke akun"
        if int(ai.login) != self.spec.login or str(ai.server) != self.spec.server:
            self._set(State.IDENTITY_MISMATCH,
                      f"Terminal login {ai.login}@{ai.server}, registry {self.spec.login}@{self.spec.server}")
            return "Identitas terminal tidak cocok dengan registry"
        mode = ACCOUNT_TRADE_MODE.get(int(ai.trade_mode), "unknown")
        self.trade_mode = mode
        if mode == "demo":
            return None
        if mode not in ("real", "contest"):
            return f"Order diblokir: akun {mode.upper()}, bukan demo"
        # T7A-5: lapis worker memeriksa sendiri kunci 1 (env) dan kunci 2 (DB terikat login/server terminal saat ini)
        if env("ALLOW_REAL") != "1":
            return f"Order diblokir: akun {mode.upper()}, kunci server FORGE_ALLOW_REAL belum aktif"
        enabled_at, key_login, key_server = self.store.real_key(self.spec.id)
        if enabled_at is None:
            return f"Order diblokir: akun {mode.upper()}, trading real belum dinyalakan untuk akun ini"
        if key_login != int(ai.login) or key_server != str(ai.server):
            return f"Order diblokir: akun {mode.upper()}, identitas berubah sejak trading real dinyalakan"
        return None

    def _now_ms(self) -> int:
        return int(self.now() * 1000)

    def _update(self, client_id: str) -> None:
        row = self.store.get(client_id) if self.store else None
        if row is not None:
            self.emit(CommandUpdate(self.spec.id, client_id, row["status"]))

    def _reject_queued(self, client_id: str, text: str) -> None:
        """Ditolak sebelum dikirim (order_send tidak pernah dipanggil)."""
        self.store.finish(client_id, orders.Outcome("REJECTED", text), self._now_ms(), resolved_by="worker",
                          from_statuses=("QUEUED",))
        self._update(client_id)

    def execute(self, client_id: str) -> None:
        """Kirim satu perintah. Tidak pernah mengirim ulang: hanya perintah QUEUED yang menang CAS yang dikirim."""
        if self.store is None:
            return
        row = self.store.get(client_id)
        if row is None or row["account_id"] != self.spec.id or row["status"] != "QUEUED":
            return
        if self.state not in (State.HEALTHY, State.DEGRADED):
            return  # tetap QUEUED; supervisor menandainya NOT_EXECUTED saat kedaluwarsa atau restart
        kind, req = row["kind"], row["request"]
        block = self._account_block()
        if block:
            self._reject_queued(client_id, block)
            return
        self.gw.symbol_select(req["symbol"], True)  # tick hanya tersedia untuk simbol di Market Watch
        info = self.gw.symbol_info(req["symbol"])
        tick = self.gw.symbol_info_tick(req["symbol"])
        if info is None or tick is None or not tick.bid:
            self._reject_queued(client_id, f"Simbol {req['symbol']} tidak tersedia atau belum ada harga")
            return
        request = orders.build_request(client_id, kind, req, filling_mode=int(getattr(info, "filling_mode", 0) or 0),
                                       bid=float(tick.bid), ask=float(tick.ask),
                                       deviation=int(req.get("deviation") or DEFAULT_DEVIATION))
        if not self.store.start_sending(client_id, self._now_ms()):
            self._update(client_id)
            return  # basi atau sudah NOT_EXECUTED
        self._update(client_id)
        self.busy_until = self.now() + BUSY_GRACE_S
        self.emit(self.heartbeat())  # D5: kabari supervisor sebelum panggilan yang bisa memblokir
        if self.crash_after_sending and self.trade_mode == "demo":
            os._exit(17)  # uji nyata: worker mati setelah SENDING, sebelum order_send
        err = ""
        attempt = 0
        while True:
            try:
                result = self.gw.order_send(request)
            except Exception as e:  # hasil ambigu, bukan REJECTED (R3-2)
                result, err = None, f"order_send exception: {e}"
            outcome = orders.outcome_from_result(kind, req, result)
            # 10004/10020/10021 = ditolak PASTI (tidak tereksekusi) karena harga basi/tidak ada. Aman dikirim ulang
            # dengan harga baru; sering terjadi saat beberapa order dikirim beruntun (tutup semua posisi).
            if (outcome.status != "REJECTED" or outcome.retcode not in orders.PRICE_RETRY_RETCODES
                    or attempt >= orders.PRICE_RETRIES or kind not in ("open", "close")
                    or orders.is_pending_open(kind, req)):
                break
            attempt += 1
            self.sleep(orders.PRICE_RETRY_DELAY_S)
            tick = self.gw.symbol_info_tick(req["symbol"])
            if tick is None or not tick.bid:
                break
            request = orders.build_request(client_id, kind, req, filling_mode=int(getattr(info, "filling_mode", 0) or 0),
                                           bid=float(tick.bid), ask=float(tick.ask),
                                           deviation=int(req.get("deviation") or DEFAULT_DEVIATION))
        self.busy_until = None
        if result is None and not err:
            code, msg = self.gw.last_error()
            err = f"order_send None ({code}): {msg}"
        if outcome.status is not None:
            self.store.finish(client_id, outcome, self._now_ms(), resolved_by="worker")
        else:
            self.store.record_attempt(client_id, outcome, err)
            self.schedule_reconcile(client_id, orders.RECONCILE_DELAYS_S)
        self._update(client_id)
        self._last_snapshot_at = 0.0  # posisi/order baru segera terlihat
        self.emit(self.heartbeat())   # busy_until sudah dilepas

    def schedule_reconcile(self, client_id: str, delays: tuple[float, ...]) -> None:
        base = self.now()
        self.reconcile_due[client_id] = [base + d for d in delays]

    def schedule_reconcile_all(self) -> None:
        """Setelah start/restart: semua SENDING akun ini direkonsiliasi sekarang, lalu diulang (desain)."""
        if self.store is None:
            return
        for row in self.store.in_status(self.spec.id, ["SENDING"]):
            self.schedule_reconcile(row["client_id"], (0, *orders.RECONCILE_DELAYS_S))

    def run_due_reconciles(self) -> None:
        """Ulangan rekonsiliasi dijadwalkan di loop (tanpa sleep), sehingga heartbeat tetap jalan (D5)."""
        if self.store is None or not self.reconcile_due:
            return
        now = self.now()
        for client_id in list(self.reconcile_due):
            due = self.reconcile_due[client_id]
            if not due or due[0] > now:
                continue
            due.pop(0)
            row = self.store.get(client_id)
            if row is None or row["status"] != "SENDING":
                del self.reconcile_due[client_id]
                continue
            try:
                out = orders.reconcile(row, self.gw, now_ms=self._now_ms(), offset_s=self.offset_s,
                                       offset_known=self.offset_known,
                                       linked=self.store.linked_tickets(self.spec.id, exclude=client_id))
            except Exception as e:  # error terminal saat membaca riwayat: coba lagi di jadwal berikutnya
                out = orders.Outcome(None, f"Rekonsiliasi gagal: {e}")
            if out.status is not None or not due:
                # final, atau ulangan terakhir habis → UNKNOWN dengan kandidat (konfirmasi pengguna)
                self.store.finish(client_id, out, self._now_ms(), resolved_by="reconcile")
                del self.reconcile_due[client_id]
                self._update(client_id)

    def snapshot(self) -> None:
        """Akun/posisi/order tiap 500 ms; event hanya dikirim bila isinya berubah."""
        if self.store is None or self.state not in (State.HEALTHY, State.DEGRADED):
            return
        now = self.now()
        if now - self._last_snapshot_at < SNAPSHOT_S:
            return
        self._last_snapshot_at = now
        ai = self.gw.account_info()
        if ai is not None:
            g = lambda name, default=0: getattr(ai, name, default)  # noqa: E731
            self._emit_if_changed("account", AccountSnapshot(
                self.spec.id, float(g("balance")), float(g("equity")), float(g("margin")), float(g("margin_free")),
                float(g("margin_level")), float(g("profit")), str(g("currency", "")), int(g("leverage") or 0),
                self.trade_mode, MARGIN_MODE.get(int(g("margin_mode", -1)))))
        pos = self.gw.positions_get()
        if pos is not None:
            self._emit_if_changed("positions", Positions(self.spec.id, tuple(self._position(p) for p in pos)))
        ords = self.gw.orders_get()
        if ords is not None:
            self._emit_if_changed("orders", Orders(self.spec.id, tuple(self._order(o) for o in ords)))

    def _emit_if_changed(self, key: str, evt: object) -> None:
        if self._last_snap.get(key) != evt:
            self._last_snap[key] = evt
            self.emit(evt)

    def _position(self, p) -> dict:
        return {"ticket": int(p.ticket), "identifier": int(getattr(p, "identifier", 0) or p.ticket),
                "symbol": str(p.symbol), "side": "buy" if int(p.type) == 0 else "sell",
                "volume": float(p.volume), "price_open": float(p.price_open), "price_current": float(p.price_current),
                "sl": float(p.sl), "tp": float(p.tp), "swap": float(getattr(p, "swap", 0)), "profit": float(p.profit),
                "time_ms": self.to_utc_ms(int(p.time_msc)), "comment": str(getattr(p, "comment", "")),
                "magic": int(getattr(p, "magic", 0))}

    def _order(self, o) -> dict:
        t = int(o.type)
        return {"ticket": int(o.ticket), "symbol": str(o.symbol), "side": "buy" if t % 2 == 0 else "sell",
                "type": {2: "limit", 3: "limit", 4: "stop", 5: "stop", 6: "stop_limit", 7: "stop_limit"}.get(t, "other"),
                "volume": float(o.volume_current), "price_open": float(o.price_open), "sl": float(o.sl),
                "tp": float(o.tp), "time_setup_ms": self.to_utc_ms(int(o.time_setup_msc)),
                "comment": str(getattr(o, "comment", "")), "magic": int(getattr(o, "magic", 0))}


def symbol_spec(info) -> dict:
    """Spesifikasi trading simbol dari akun itu sendiri (angka order tidak pernah diambil dari peta simbol)."""
    g = lambda name, default=0: getattr(info, name, default)  # noqa: E731
    return {"name": str(g("name", "")), "digits": int(g("digits")), "point": float(g("point")),
            "trade_contract_size": float(g("trade_contract_size")), "trade_tick_value": float(g("trade_tick_value")),
            "trade_tick_size": float(g("trade_tick_size")), "volume_min": float(g("volume_min")),
            "volume_max": float(g("volume_max")), "volume_step": float(g("volume_step")),
            "trade_stops_level": int(g("trade_stops_level")), "trade_freeze_level": int(g("trade_freeze_level")),
            "filling_mode": int(g("filling_mode")), "trade_mode": int(g("trade_mode")),
            "trade_exemode": int(g("trade_exemode")), "currency_profit": str(g("currency_profit", "")),
            "bid": float(g("bid")), "ask": float(g("ask"))}


def run_worker(spec: AccountSpec, cmd_q, evt_q, poll_ms: int = 200, gw_factory: Callable[[], Gateway] | None = None,
               db_path: str | None = None) -> None:
    """Entry point proses worker (multiprocessing spawn). db_path: file SQLite yang sama dengan supervisor."""
    if gw_factory is None:
        from .mt5gw import RealGateway
        gw_factory = RealGateway
    gw = gw_factory()
    store = orders.CommandStore(Path(db_path)) if db_path else None
    core = WorkerCore(spec, gw, evt_q.put, store=store,
                      crash_after_sending=env("TEST_CRASH_AFTER_SENDING") == "1")
    core.start()
    evt_q.put(core.heartbeat())
    if core.state != State.HEALTHY:
        gw.shutdown()
        if store:
            store.close()
        return  # supervisor memutuskan restart atau berhenti berdasarkan status ini
    last_hb = time.time()
    # Bila server dimatikan paksa, worker yatim tetap memegang terminal (dan socket server yang diwarisi di Windows).
    parent = mp.parent_process()
    try:
        while core.running:
            if parent is not None and not parent.is_alive():
                break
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
        if store:
            store.close()
