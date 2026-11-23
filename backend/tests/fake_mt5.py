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
        # T5-5: tick (time_msc jam server, bid, last, volume_real); argumen copy_ticks_range dicatat
        self.ticks: list = []
        self.tick_calls: list = []
        self.ticks_none = False
        self.margin_mode = 2          # 2 = hedging, 0 = netting (T11)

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
        profit = round(sum(p.profit for p in self.positions), 2)
        return SimpleNamespace(login=self.login, server=self.server, trade_mode=self.trade_mode,
                               balance=10000.0, equity=10000.0 + profit + getattr(self, "equity_bonus", 0.0), margin=0.0,
                               margin_free=10000.0 + profit,
                               margin_level=0.0, profit=profit, currency="USD", leverage=200,
                               margin_mode=self.margin_mode)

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
        from forge.timeframes import tf_ms
        step = 2592000 if tf == "MN1" else tf_ms(tf) // 1000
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

    def copy_ticks_range(self, symbol: str, from_server_s: int, to_server_s: int):
        self.tick_calls.append((symbol, from_server_s, to_server_s))
        if self.ticks_none:
            self.error = (-2, "ticks unavailable")
            return None
        rows = [t for t in self.ticks if from_server_s * 1000 <= t.time_msc <= to_server_s * 1000]
        return [t.last if t.last > 0 else t.bid for t in rows], [t.volume_real for t in rows]

    # ---- Tahap 2: spesifikasi simbol dan order_send ----
    filling_mode = 2   # bitmask simbol: 2 = IOC saja (seperti banyak simbol Exness)

    def symbol_info(self, symbol: str):
        if symbol not in self.prices:
            self.error = (-1, "symbol not found")
            return None
        xau = symbol.startswith("XAU")
        return SimpleNamespace(name=symbol, digits=2 if xau else 5, point=0.01 if xau else 0.00001,
                               trade_contract_size=100.0 if xau else 100000.0, trade_tick_value=1.0,
                               trade_tick_size=0.01 if xau else 0.00001, volume_min=0.01, volume_max=100.0,
                               volume_step=0.01, trade_stops_level=0, trade_freeze_level=0,
                               filling_mode=self.filling_mode, trade_mode=4, trade_exemode=2, currency_profit="USD",
                               bid=self.prices[symbol], ask=round(self.prices[symbol] + 0.0002, 5))

    def _contract(self, symbol: str) -> float:
        return 100.0 if symbol.startswith("XAU") else 100000.0

    def order_calc_profit(self, order_type: int, symbol: str, volume: float, price_open: float, price_close: float):
        sign = 1 if order_type == 0 else -1
        return round((price_close - price_open) * sign * volume * self._contract(symbol), 2)

    def order_calc_margin(self, order_type: int, symbol: str, volume: float, price: float):
        return round(volume * self._contract(symbol) * price / 200, 2)

    # send_mode:
    #   ok        – dieksekusi, retcode 10009
    #   partial   – setengah volume terisi, retcode 10010
    #   reject    – tidak dieksekusi, retcode 10019 (margin tidak cukup)
    #   timeout   – dieksekusi di broker, tetapi hasil retcode 10012 tanpa tiket
    #   none      – dieksekusi di broker, tetapi order_send mengembalikan None
    #   raise     – dieksekusi di broker, lalu order_send melempar exception
    #   lost      – tidak dieksekusi dan order_send mengembalikan None
    # replace_comment: broker mengganti comment (rekonsiliasi harus lewat langkah 3)
    send_mode = "ok"
    replace_comment = False

    def _next(self) -> int:
        self._ticket = getattr(self, "_ticket", 1000) + 1
        return self._ticket

    def order_send(self, request: dict):
        self.sent = getattr(self, "sent", [])
        self.sent.append(dict(request))
        mode = self.send_mode
        if getattr(self, "price_off_left", 0) > 0:  # 10021 sebanyak N kali, lalu normal
            self.price_off_left -= 1
            return SimpleNamespace(retcode=10021, order=0, deal=0, volume=0.0, comment="No prices")
        if mode in ("reject", "lost"):
            self.error = (-2, "IPC send failed") if mode == "lost" else self.error
            return None if mode == "lost" else SimpleNamespace(retcode=10019, order=0, deal=0, volume=0.0,
                                                               comment="No money")
        vol = request.get("volume", 0.0)
        if mode == "partial":
            vol = round(vol / 2, 2)
        order, deal = self._apply(request, vol)
        if mode == "none":
            self.error = (-10005, "IPC timeout")
            return None
        if mode == "raise":
            raise RuntimeError("terminal disconnected")
        if mode == "timeout":
            return SimpleNamespace(retcode=10012, order=0, deal=0, volume=0.0, comment="Timeout")
        return SimpleNamespace(retcode=10010 if mode == "partial" else 10009, order=order, deal=deal, volume=vol,
                               comment="Request executed")

    def _apply(self, req: dict, vol: float) -> tuple[int, int]:
        """Terapkan request ke keadaan terminal palsu. Waktu dalam jam server broker."""
        t_ms = int(self.server_now() * 1000)
        comment = "" if self.replace_comment else req.get("comment", "")
        magic = req.get("magic", 0)
        action = req["action"]
        if action == 1 and "position" not in req:            # market open
            order, deal = self._next(), self._next()
            side = 0 if req["type"] == 0 else 1
            self.hist_orders.append(SimpleNamespace(ticket=order, comment=comment, magic=magic, state=4, type=req["type"],
                                                    time_setup_msc=t_ms, volume_initial=req["volume"],
                                                    volume_current=0.0, symbol=req["symbol"]))
            self.deals.append(SimpleNamespace(ticket=deal, order=order, comment=comment, magic=magic, time_msc=t_ms,
                                              volume=vol, type=side, entry=0, symbol=req["symbol"], position_id=order))
            self.positions.append(SimpleNamespace(ticket=order, symbol=req["symbol"], type=side, volume=vol,
                                                  price_open=req["price"], price_current=req["price"], sl=req["sl"],
                                                  tp=req["tp"], swap=0.0, profit=0.0, time_msc=t_ms, comment=comment,
                                                  magic=magic, identifier=order))
            return order, deal
        if action == 1:                                      # tutup posisi (sebagian/semua)
            order, deal = self._next(), self._next()
            pos = next(p for p in self.positions if p.ticket == req["position"])
            self.deals.append(SimpleNamespace(ticket=deal, order=order, comment=comment, magic=magic, time_msc=t_ms,
                                              volume=vol, type=req["type"], entry=1, symbol=req["symbol"],
                                              position_id=pos.ticket))
            pos.volume = round(pos.volume - vol, 2)
            if pos.volume <= 0:
                self.positions.remove(pos)
            return order, deal
        if action == 10:                                     # close by (T11): dua posisi berlawanan saling menutup
            p1 = next(p for p in self.positions if p.ticket == req["position"])
            p2 = next(p for p in self.positions if p.ticket == req["position_by"])
            if p1.type == p2.type or p1.symbol != p2.symbol:
                raise ValueError("close by butuh dua posisi berlawanan pada simbol sama")
            order, deal = self._next(), self._next()
            v = min(p1.volume, p2.volume)
            for pp in (p1, p2):
                self.deals.append(SimpleNamespace(ticket=deal, order=order, comment=comment, magic=magic, time_msc=t_ms,
                                                  volume=v, type=1 - pp.type, entry=3, symbol=pp.symbol, position_id=pp.ticket))
                pp.volume = round(pp.volume - v, 2)
                if pp.volume <= 0:
                    self.positions.remove(pp)
            return order, deal
        if action == 5:                                      # pending
            order = self._next()
            self.orders.append(SimpleNamespace(ticket=order, symbol=req["symbol"], type=req["type"],
                                               volume_initial=req["volume"], volume_current=req["volume"],
                                               price_open=req["price"], sl=req["sl"], tp=req["tp"], state=1,
                                               time_setup_msc=t_ms, comment=comment, magic=magic))
            return order, 0
        if action == 6:                                      # SL/TP posisi
            pos = next(p for p in self.positions if p.ticket == req["position"])
            pos.sl, pos.tp = req["sl"], req["tp"]
            return 0, 0
        if action == 7:                                      # ubah pending
            o = next(x for x in self.orders if x.ticket == req["order"])
            o.price_open, o.sl, o.tp = req["price"], req["sl"], req["tp"]
            return o.ticket, 0
        if action == 8:                                      # batalkan pending
            self.orders = [x for x in self.orders if x.ticket != req["order"]]
            return req["order"], 0
        raise ValueError(f"action tidak dikenal: {action}")
