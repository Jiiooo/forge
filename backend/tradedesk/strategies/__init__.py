"""Kerangka strategi bot (T6-3): murni, tanpa MT5 dan tanpa I/O.

Strategi menerima bar TUTUP (urut naik; elemen terakhir = bar yang baru tutup) dan mengembalikan daftar `Intent`.
Semua pengaman (rem) dijalankan BotRunner di server sebelum intent menjadi perintah; strategi tidak bisa melewatinya.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable


class StrategyError(ValueError):
    """Parameter strategi tidak valid."""


@dataclass(frozen=True)
class Intent:
    """Niat membuka posisi MARKET. SL wajib (rem 4.4 menolak bila kosong); TP opsional.
    Isi salah satu: `risk_pct` (% equity, lot dihitung server) atau `lot`."""
    side: str                 # "buy" | "sell"
    sl: float | None
    tp: float | None = None
    risk_pct: float | None = None
    lot: float | None = None
    action: str = "open"      # "open" (bawaan) | "close": tutup posisi bot di sisi `side` (T8C-0)


@dataclass
class Context:
    account_id: str
    symbol: str
    tf: str
    open_sides: set[str] = field(default_factory=set)   # sisi posisi/order terbuka milik bot ini


class Strategy:
    name = ""
    defaults: dict[str, Any] = {}

    def __init__(self, params: dict[str, Any] | None = None) -> None:
        self.params = self.validate({**self.defaults, **(params or {})})

    @classmethod
    def validate(cls, params: dict[str, Any]) -> dict[str, Any]:
        return params

    def min_bars(self) -> int:
        raise NotImplementedError

    def on_bar(self, ctx: Context, bars: list[dict]) -> list[Intent]:
        raise NotImplementedError


REGISTRY: dict[str, Callable[[dict[str, Any] | None], Strategy]] = {}


def register(cls):
    REGISTRY[cls.name] = cls
    return cls


def make(name: str, params: dict[str, Any] | None = None) -> Strategy:
    from . import indicator_rules, sma_cross  # noqa: F401  (mendaftarkan strategi bawaan)
    if name not in REGISTRY:
        raise StrategyError(f"Strategi tidak dikenal: {name}")
    return REGISTRY[name](params)


def names() -> list[str]:
    from . import indicator_rules, sma_cross  # noqa: F401
    return sorted(REGISTRY)
