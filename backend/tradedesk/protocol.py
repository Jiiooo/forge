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

TIMEFRAMES = ("M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN1")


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
