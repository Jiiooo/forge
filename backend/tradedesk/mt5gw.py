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
    # Tahap 2 (baca saja). Rentang history dalam detik jam server broker.
    def positions_get(self) -> list[Any] | None: ...
    def orders_get(self) -> list[Any] | None: ...
    def history_orders_get(self, from_server_s: int, to_server_s: int) -> list[Any] | None: ...
    def copy_ticks_range(self, symbol: str, from_server_s: int, to_server_s: int) -> tuple[list[float], list[float]] | None: ...
    def history_deals_get(self, from_server_s: int, to_server_s: int) -> list[Any] | None: ...
    def symbol_info(self, symbol: str) -> Any | None: ...
    def order_send(self, request: dict) -> Any | None: ...
    def order_calc_profit(self, order_type: int, symbol: str, volume: float, price_open: float, price_close: float) -> float | None: ...
    def order_calc_margin(self, order_type: int, symbol: str, volume: float, price: float) -> float | None: ...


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

    @staticmethod
    def _list(res):
        return list(res) if res is not None else None

    def positions_get(self):
        return self._list(self._mt5.positions_get())

    def orders_get(self):
        return self._list(self._mt5.orders_get())

    def copy_ticks_range(self, symbol: str, from_server_s: int, to_server_s: int):
        """(harga, volume_real) per tick; harga = last bila > 0, selain itu bid. Tick mentah tidak keluar dari sini."""
        import datetime as dt
        utc = dt.timezone.utc  # epoch detik jam-server dipetakan apa adanya (seperti copy_rates_from)
        arr = self._mt5.copy_ticks_range(symbol, dt.datetime.fromtimestamp(from_server_s, utc),
                                         dt.datetime.fromtimestamp(to_server_s, utc), self._mt5.COPY_TICKS_ALL)
        if arr is None:
            return None
        if len(arr) == 0:
            return [], []
        try:
            import numpy as np
            last, bid = arr["last"], arr["bid"]
            return np.where(last > 0, last, bid).tolist(), arr["volume_real"].tolist()
        except ImportError:  # numpy ikut terpasang bersama MetaTrader5; cadangan Python murni
            return ([float(r["last"]) or float(r["bid"]) for r in arr], [float(r["volume_real"]) for r in arr])

    def history_orders_get(self, from_server_s: int, to_server_s: int):
        return self._list(self._mt5.history_orders_get(int(from_server_s), int(to_server_s)))

    def history_deals_get(self, from_server_s: int, to_server_s: int):
        return self._list(self._mt5.history_deals_get(int(from_server_s), int(to_server_s)))

    def symbol_info(self, symbol: str):
        return self._mt5.symbol_info(symbol)

    def order_send(self, request: dict):
        return self._mt5.order_send(request)

    def order_calc_profit(self, order_type: int, symbol: str, volume: float, price_open: float, price_close: float):
        return self._mt5.order_calc_profit(order_type, symbol, volume, price_open, price_close)

    def order_calc_margin(self, order_type: int, symbol: str, volume: float, price: float):
        return self._mt5.order_calc_margin(order_type, symbol, volume, price)
