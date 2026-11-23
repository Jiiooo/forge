"""Pesan antara supervisor dan worker (lewat multiprocessing.Queue) serta status akun.

Semua waktu dalam pesan adalah UTC milidetik, kecuali disebut lain.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any


class State(str, Enum):
    STARTING = "STARTING"
    HEALTHY = "HEALTHY"
    DEGRADED = "DEGRADED"
    RESTARTING = "RESTARTING"
    IDENTITY_MISMATCH = "IDENTITY_MISMATCH"
    NEEDS_LOGIN = "NEEDS_LOGIN"
    FAILED = "FAILED"


# Status yang menghentikan loop restart sampai pengguna menekan "Coba lagi".
TERMINAL_STATES = {State.IDENTITY_MISMATCH, State.NEEDS_LOGIN, State.FAILED}

from .timeframes import TIMEFRAMES  # noqa: E402,F401  (satu sumber: shared/timeframes.json)


@dataclass(frozen=True)
class AccountSpec:
    id: str
    broker: str
    login: int
    server: str
    terminal_path: str
    offset_s: int | None = None  # offset server broker terakhir yang diketahui (detik)


# ---- supervisor -> worker ----
@dataclass(frozen=True)
class Subscribe:
    symbol: str
    tf: str | None = None  # None = tick saja


@dataclass(frozen=True)
class Unsubscribe:
    symbol: str
    tf: str | None = None


@dataclass(frozen=True)
class GetSymbols:
    req_id: str


@dataclass(frozen=True)
class GetCandles:
    req_id: str
    symbol: str
    tf: str
    limit: int
    to_ms: int | None = None


@dataclass(frozen=True)
class Shutdown:
    pass


# Tahap 2: isi perintah ada di tabel commands (orders.py); pesan hanya membawa client_id.
@dataclass(frozen=True)
class ExecuteCommand:
    client_id: str


@dataclass(frozen=True)
class Reconcile:
    """Rekonsiliasi semua perintah SENDING milik akun ini (dikirim supervisor setelah worker start)."""
    pass


@dataclass(frozen=True)
class GetSymbolInfo:
    req_id: str
    symbol: str


@dataclass(frozen=True)
class GetPositions:
    """Baca posisi langsung dari terminal (bukan snapshot 500 ms); dipakai Bulk close-by."""
    req_id: str
    symbol: str | None = None


@dataclass(frozen=True)
class GetHistory:
    req_id: str
    from_ms: int  # UTC ms
    to_ms: int


@dataclass(frozen=True)
class GetHistoryOrders:
    """T13B-1: riwayat order (baca saja) untuk SL awal jurnal."""
    req_id: str
    from_ms: int  # UTC ms
    to_ms: int


@dataclass(frozen=True)
class GetTickProfile:
    """Volume profile dari tick nyata; agregasi di worker, hanya ember yang dikirim lewat pipe."""
    req_id: str
    symbol: str
    from_ms: int  # UTC ms
    to_ms: int
    bins: int = 70


@dataclass(frozen=True)
class CalcRisk:
    """Risiko $ untuk lot tertentu, atau lot dari % risiko (order_calc_profit di akun itu sendiri)."""
    req_id: str
    symbol: str
    side: str            # buy | sell
    price: float         # harga entry
    sl: float
    volume: float | None = None
    risk_pct: float | None = None
    risk_money: float | None = None   # mata uang akun
    basis: str = "balance"            # balance | equity (basis untuk risk_pct dan persen aktual)


# ---- worker -> supervisor ----
@dataclass(frozen=True)
class Heartbeat:
    account_id: str
    ts_ms: int
    state: State
    detail: str = ""
    connected: bool = False
    last_tick_age_ms: int | None = None
    offset_s: int | None = None
    offset_known: bool = False
    trade_mode: str | None = None  # "demo" | "contest" | "real"
    poll_samples_ms: tuple[float, ...] = ()      # selang antar-poll sejak heartbeat sebelumnya
    tick_age_samples_ms: tuple[float, ...] = ()  # umur tick saat terdeteksi (informasi)
    busy_until_ms: int | None = None  # D5: worker sedang memanggil order_send sampai jam ini (jam worker)


@dataclass(frozen=True)
class Tick:
    account_id: str
    symbol: str
    bid: float
    ask: float
    time_ms: int       # waktu tick (UTC ms)
    detected_ms: int   # jam lokal saat worker mendeteksi tick (untuk latensi)


@dataclass(frozen=True)
class Bar:
    account_id: str
    symbol: str
    tf: str
    t: int  # waktu buka bar (UTC ms)
    o: float
    h: float
    l: float
    c: float
    v: float


@dataclass(frozen=True)
class Reply:
    req_id: str
    ok: bool
    data: Any = None
    error: str = ""


@dataclass(frozen=True)
class CommandUpdate:
    """Status perintah berubah di tabel commands; isi lengkap dibaca dari DB oleh API."""
    account_id: str
    client_id: str
    status: str


@dataclass(frozen=True)
class AccountSnapshot:
    account_id: str
    balance: float
    equity: float
    margin: float
    margin_free: float
    margin_level: float
    profit: float
    currency: str
    leverage: int
    trade_mode: str | None
    margin_mode: str | None = None  # "hedging" | "netting" | "exchange" (T11: Close by hanya hedging)


@dataclass(frozen=True)
class Positions:
    account_id: str
    items: tuple[dict, ...]  # ticket, symbol, side, volume, price_open, price_current, sl, tp, swap, profit, time_ms, comment


@dataclass(frozen=True)
class Orders:
    account_id: str
    items: tuple[dict, ...]  # ticket, symbol, side, type, volume, price_open, sl, tp, time_setup_ms, comment


@dataclass(frozen=True)
class OffsetUpdate:
    account_id: str
    offset_s: int


@dataclass
class HealthView:
    """Status akun yang dikirim ke browser."""
    account_id: str
    state: State
    detail: str = ""
    restarts: int = 0
    offset_known: bool = False
    trade_mode: str | None = None
    last_tick_age_ms: int | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    def to_json(self) -> dict[str, Any]:
        return {
            "type": "health",
            "account_id": self.account_id,
            "state": self.state.value,
            "detail": self.detail,
            "restarts": self.restarts,
            "offset_known": self.offset_known,
            "trade_mode": self.trade_mode,
            "last_tick_age_ms": self.last_tick_age_ms,
        }
