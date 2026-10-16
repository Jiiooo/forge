"""Gerbang tipis ke paket MetaTrader5.

Worker hanya berbicara dengan antarmuka `Gateway`, sehingga tes bisa memakai FakeMT5.
Paket MetaTrader5 (wheel win_amd64 saja) diimpor lazy di `RealGateway`.
"""
from __future__ import annotations

from typing import Any, Protocol

ACCOUNT_TRADE_MODE = {0: "demo", 1: "contest", 2: "real"}


class Gateway(Protocol):
    def initialize(self, path: str, portable: bool, timeout: int) -> bool: ...
    def shutdown(self) -> None: ...
    def last_error(self) -> tuple[int, str]: ...
    def account_info(self) -> Any | None: ...
    def terminal_info(self) -> Any | None: ...
    def symbols_get(self) -> list[Any] | None: ...
    def symbol_select(self, symbol: str, enable: bool) -> bool: ...
    def symbol_info_tick(self, symbol: str) -> Any | None: ...
    def copy_rates_from_pos(self, symbol: str, tf: str, start: int, count: int) -> list[dict] | None: ...
    def copy_rates_from(self, symbol: str, tf: str, date_from_server_s: int, count: int) -> list[dict] | None: ...


class RealGateway:
    """Implementasi nyata di atas paket resmi MetaTrader5 (hanya Windows)."""

    def __init__(self) -> None:
        import MetaTrader5 as mt5  # impor lazy: tidak tersedia di luar Windows

        self._mt5 = mt5

    def _tf(self, tf: str) -> int:
        return getattr(self._mt5, f"TIMEFRAME_{tf}")

    def initialize(self, path: str, portable: bool, timeout: int) -> bool:
        return bool(self._mt5.initialize(path=path, portable=portable, timeout=timeout))

    def shutdown(self) -> None:
        self._mt5.shutdown()

    def last_error(self) -> tuple[int, str]:
        code, msg = self._mt5.last_error()
        return int(code), str(msg)

    def account_info(self):
        return self._mt5.account_info()

    def terminal_info(self):
        return self._mt5.terminal_info()

    def symbols_get(self):
        res = self._mt5.symbols_get()
        return list(res) if res is not None else None

    def symbol_select(self, symbol: str, enable: bool) -> bool:
        return bool(self._mt5.symbol_select(symbol, enable))

    def symbol_info_tick(self, symbol: str):
        return self._mt5.symbol_info_tick(symbol)

    @staticmethod
    def _rows(rates) -> list[dict] | None:
        if rates is None:
            return None
        return [
            {"time": int(r["time"]), "open": float(r["open"]), "high": float(r["high"]),
             "low": float(r["low"]), "close": float(r["close"]), "tick_volume": float(r["tick_volume"])}
            for r in rates
        ]

    def copy_rates_from_pos(self, symbol: str, tf: str, start: int, count: int):
        return self._rows(self._mt5.copy_rates_from_pos(symbol, self._tf(tf), start, count))

    def copy_rates_from(self, symbol: str, tf: str, date_from_server_s: int, count: int):
        return self._rows(self._mt5.copy_rates_from(symbol, self._tf(tf), date_from_server_s, count))
