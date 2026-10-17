"""FakeMT5: pengganti Gateway untuk tes tanpa terminal MT5.

Meniru perilaku paket MetaTrader5 yang relevan:
- waktu tick/bar dalam jam server broker (UTC + offset_s);
- symbol_info_tick mengembalikan None bila simbol belum di Market Watch;
- account_info mengembalikan None bila terminal belum login.
"""
from __future__ import annotations

from types import SimpleNamespace


class FakeMT5:
    def __init__(self, *, login: int = 1001, server: str = "Demo-Server", trade_mode: int = 0,
                 offset_s: int = 7200, logged_in: bool = True, symbols: dict[str, float] | None = None,
                 now_fn=None) -> None:
        self.login = login
        self.server = server
        self.trade_mode = trade_mode
        self.offset_s = offset_s
        self.logged_in = logged_in
        self.prices = dict(symbols or {"XAUUSD": 4180.0, "EURUSD": 1.1625})
        self.selected: set[str] = set()
        self.now_fn = now_fn or (lambda: 1_792_000_000.0)
        self.initialized = False
        self.init_calls: list[tuple[str, bool]] = []
        self.fail_initialize = False
        self.tick_none = False       # paksa symbol_info_tick -> None
        self.tick_zero = False       # tick nol seperti sesaat setelah symbol_select
        self.rates_none = False      # paksa copy_rates -> None
        self.market_closed = False   # tick tidak bergerak (akhir pekan)
        self._last_tick_server_s: float | None = None
        self._seq = 0
        self.error = (1, "Success")
        # Tahap 2: keadaan trading, diisi langsung oleh tes (field seperti paket MetaTrader5;
        # time_msc/time_setup_msc dalam jam server broker)
        self.positions: list = []
        self.orders: list = []
        self.hist_orders: list = []
        self.deals: list = []
        self.history_calls: list = []

    # ---- Gateway ----
    def initialize(self, path: str, portable: bool, timeout: int) -> bool:
        self.init_calls.append((path, portable))
        if self.fail_initialize:
            self.error = (-10005, "IPC timeout")
            return False
        self.initialized = True
        return True

    def shutdown(self) -> None:
        self.initialized = False

    def last_error(self) -> tuple[int, str]:
        return self.error

    def account_info(self):
        if not (self.initialized and self.logged_in):
            return None
        return SimpleNamespace(login=self.login, server=self.server, trade_mode=self.trade_mode,
                               balance=10000.0, currency="USD")

    def terminal_info(self):
        return SimpleNamespace(connected=self.initialized and self.logged_in)

    def symbols_get(self):
        return [SimpleNamespace(name=n, description=f"{n} desc", digits=2 if n.startswith("XAU") else 5,
                                visible=n in self.selected, currency_base=n[:3], currency_profit=n[3:6],
                                path=("Metals\\" if n.startswith("XA") else "Forex\\") + n) for n in self.prices]

    def symbol_select(self, symbol: str, enable: bool) -> bool:
        if symbol not in self.prices:
            self.error = (-1, "symbol not found")
            return False
        if enable:
            self.selected.add(symbol)
        else:
            self.selected.discard(symbol)
        return True

    def server_now(self) -> float:
        return self.now_fn() + self.offset_s

    def symbol_info_tick(self, symbol: str):
        if self.tick_none or symbol not in self.selected:
            self.error = (-4, "symbol not selected" if symbol not in self.selected else "no tick")
            return None
        if self.tick_zero:
            return SimpleNamespace(bid=0.0, ask=0.0, time=0, time_msc=0)
        if self.market_closed:
            # tick terakhir sebelum pasar tutup: Jumat 2 jam yang lalu (tidak bergerak)
            t = self._last_tick_server_s or (self.server_now() - 50 * 3600)
        else:
            self._seq += 1  # pasar buka: tiap poll ada tick baru (waktu bergerak)
            t = self.server_now() + self._seq * 0.05
            self.prices[symbol] = round(self.prices[symbol] * 1.00001, 5)
        self._last_tick_server_s = t
        p = self.prices[symbol]
        return SimpleNamespace(bid=p, ask=round(p + 0.0002, 5), time=int(t), time_msc=int(t * 1000))

    def _bars(self, end_server_s: float, tf: str, count: int) -> list[dict]:
        step = {"M1": 60, "M5": 300, "M15": 900, "M30": 1800, "H1": 3600, "H4": 14400,
                "D1": 86400, "W1": 604800, "MN1": 2592000}[tf]
        last = int(end_server_s // step * step)
        out = []
        for i in range(count):
            t = last - (count - 1 - i) * step
            out.append({"time": t, "open": 1.0 + i, "high": 2.0 + i, "low": 0.5 + i, "close": 1.5 + i,
                        "tick_volume": 10.0})
        return out

    def copy_rates_from_pos(self, symbol: str, tf: str, start: int, count: int):
        if self.rates_none or symbol not in self.prices:
            self.error = (-1, "rates unavailable")
            return None
        return self._bars(self.server_now(), tf, count)

    def copy_rates_from(self, symbol: str, tf: str, date_from_server_s: int, count: int):
        if self.rates_none or symbol not in self.prices:
            self.error = (-1, "rates unavailable")
            return None
        return self._bars(date_from_server_s, tf, count)

    # ---- Tahap 2: keadaan trading ----
    def positions_get(self):
        return list(self.positions)

    def orders_get(self):
        return list(self.orders)

    def history_orders_get(self, from_server_s: int, to_server_s: int):
        self.history_calls.append(("orders", from_server_s, to_server_s))
        return [o for o in self.hist_orders if from_server_s * 1000 <= o.time_setup_msc <= to_server_s * 1000]

    def history_deals_get(self, from_server_s: int, to_server_s: int):
        self.history_calls.append(("deals", from_server_s, to_server_s))
        return [d for d in self.deals if from_server_s * 1000 <= d.time_msc <= to_server_s * 1000]
