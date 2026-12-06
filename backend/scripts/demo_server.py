"""DEMO ONLY: jalankan Forge tanpa terminal MT5, dengan gateway palsu dan data karangan.

Dipakai untuk mengambil screenshot dan mencoba UI di Linux/macOS. TIDAK terhubung ke broker mana pun,
tidak mengirim order sungguhan, dan tidak boleh dipakai untuk trading. Semua harga, akun, dan posisi
di sini karangan (akun 10000001 dan 10000002 hanya placeholder).

    cd backend
    python scripts/demo_server.py --password "<password demo, min 8 karakter>"
    # lalu buka http://127.0.0.1:8000  (build frontend dulu: cd frontend && npm run build)

Data demo ditaruh di folder sementara (--data-dir), bukan di data asli pengguna. Server hanya mau
bind ke loopback.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
sys.path.insert(0, str(BACKEND / "tests"))   # fake_mt5.py

from fake_mt5 import FakeMT5  # noqa: E402

# nama -> (harga dasar, spread, digit)
SYMBOLS = {
    "XAUUSD": (2650.0, 0.30, 2),
    "EURUSD": (1.0850, 0.00012, 5),
    "GBPUSD": (1.2700, 0.00015, 5),
    "AUDUSD": (0.6600, 0.00014, 5),
    "USDCHF": (0.8800, 0.00016, 5),
    "USDCAD": (1.3650, 0.00016, 5),
}
ACCOUNTS = [
    {"id": "demo-a", "broker": "Demo Broker", "login": 10000001, "server": "Demo-Server"},
    {"id": "demo-b", "broker": "Demo Broker", "login": 10000002, "server": "Demo-Server"},
]
TF_S = {"M1": 60, "M2": 120, "M3": 180, "M4": 240, "M5": 300, "M6": 360, "M10": 600, "M12": 720, "M15": 900,
        "M20": 1200, "M30": 1800, "H1": 3600, "H2": 7200, "H3": 10800, "H4": 14400, "H6": 21600, "H8": 28800,
        "H12": 43200, "D1": 86400, "W1": 604800}


def _noise(seed: int, k: int) -> float:
    """Derau deterministik -0.5..0.5 per (seed, k)."""
    x = (k * 2654435761 + seed * 40503) & 0xFFFFFFFF
    x ^= x >> 15
    x = (x * 2246822519) & 0xFFFFFFFF
    x ^= x >> 13
    return (x % 10000) / 10000 - 0.5


def price_at(symbol: str, utc_s: float) -> float:
    """Harga karangan yang mulus dan deterministik terhadap waktu (gelombang sinus + derau per menit)."""
    base = SYMBOLS[symbol][0]
    seed = sum(map(ord, symbol))
    t = utc_s
    wave = (0.0055 * math.sin(t / 61000 + seed) + 0.0028 * math.sin(t / 13000 + seed * 2)
            + 0.0011 * math.sin(t / 2900 + seed * 3) + 0.0004 * math.sin(t / 700 + seed))
    m = int(t // 60)
    jitter = 0.00022 * (_noise(seed, m) * (1 - (t / 60 - m)) + _noise(seed, m + 1) * (t / 60 - m))
    return base * (1 + wave + jitter)


class DemoMT5(FakeMT5):
    """FakeMT5 + harga bergerak, candle karangan, dan beberapa posisi/order contoh."""

    def __init__(self) -> None:
        super().__init__(now_fn=time.time, symbols={s: v[0] for s, v in SYMBOLS.items()})
        self._seeded = False

    def initialize(self, path: str, portable: bool, timeout: int) -> bool:
        # terminal_path demo berbentuk "demo:<login>:<server>"
        _, login, server = path.split(":", 2)
        self.login, self.server = int(login), server
        ok = super().initialize(path, portable, timeout)
        if ok and not self._seeded:
            self._seed_trading()
            self._seeded = True
        return ok

    def _seed_trading(self) -> None:
        now_ms = int(self.server_now() * 1000)
        base_t = now_ms - 95 * 60 * 1000
        px = lambda s: price_at(s, self.server_now() - self.offset_s)   # noqa: E731
        # (simbol, sisi 0=buy/1=sell, lot, jarak SL, jarak TP, selisih harga buka terhadap harga sekarang)
        rows = [("XAUUSD", 0, 0.10, 6.0, 9.0, -3.0), ("EURUSD", 1, 0.20, 0.0022, 0.0030, +0.0008)]
        if self.login % 2 == 0:
            rows = [("GBPUSD", 0, 0.30, 0.0025, 0.0040, -0.0008)]
        for i, (sym, side, vol, sl_d, tp_d, shift) in enumerate(rows):
            d = SYMBOLS[sym][2]
            opened = round(px(sym) + shift, d)
            sgn = 1 if side == 0 else -1
            tk = 5000 + i
            self.positions.append(SimpleNamespace(
                ticket=tk, symbol=sym, type=side, volume=vol, price_open=opened, price_current=opened,
                sl=round(opened - sgn * sl_d, d), tp=round(opened + sgn * tp_d, d), swap=0.0, profit=0.0,
                time_msc=base_t + i * 600_000, comment="", magic=0, identifier=tk))
        sym = "EURUSD" if self.login % 2 else "AUDUSD"
        lim = round(px(sym) - 0.0030, 5)
        self.orders.append(SimpleNamespace(
            ticket=6001, symbol=sym, type=2, volume_initial=0.10, volume_current=0.10, price_open=lim,
            sl=round(lim - 0.0025, 5), tp=round(lim + 0.0050, 5), state=1, time_setup_msc=base_t, comment="", magic=0))

    def _spread(self, symbol: str) -> float:
        return SYMBOLS[symbol][1]

    def _refresh(self, symbol: str) -> float:
        p = round(price_at(symbol, time.time() + 0.0), SYMBOLS[symbol][2])
        self.prices[symbol] = p
        for pos in self.positions:
            if pos.symbol == symbol:
                cur = p if pos.type == 0 else round(p + self._spread(symbol), SYMBOLS[symbol][2])
                pos.price_current = cur
                sign = 1 if pos.type == 0 else -1
                pos.profit = round((cur - pos.price_open) * sign * pos.volume * self._contract(symbol), 2)
        return p

    def symbol_info_tick(self, symbol: str):
        if symbol not in self.selected or symbol not in SYMBOLS:
            self.error = (-4, "symbol not selected")
            return None
        p = self._refresh(symbol)
        t = self.server_now()
        return SimpleNamespace(bid=p, ask=round(p + self._spread(symbol), SYMBOLS[symbol][2]),
                               time=int(t), time_msc=int(t * 1000))

    def symbol_info(self, symbol: str):
        info = super().symbol_info(symbol)
        if info is not None:
            info.bid = self._refresh(symbol)
            info.ask = round(info.bid + self._spread(symbol), SYMBOLS[symbol][2])
        return info

    def _bars(self, end_server_s: float, tf: str, count: int) -> list[dict]:
        from forge.timeframes import tf_ms
        step = 2592000 if tf == "MN1" else tf_ms(tf) // 1000
        last = int(end_server_s // step * step)
        out = []
        return out if not count else self._bars_for(self._cur_symbol, last, step, count, end_server_s)

    def _bars_for(self, symbol: str, last: int, step: int, count: int, end_s: float) -> list[dict]:
        digits = SYMBOLS[symbol][2]
        seed = sum(map(ord, symbol))
        out = []
        for i in range(count):
            t0 = last - (count - 1 - i) * step
            t1 = min(t0 + step, end_s)
            n = max(2, min(24, int((t1 - t0) // 60) + 1))
            pts = [price_at(symbol, t0 - self.offset_s + (t1 - t0) * k / (n - 1)) for k in range(n)]
            hi, lo = max(pts), min(pts)
            wick = SYMBOLS[symbol][0] * 0.00008 * (1 + abs(_noise(seed, t0 // 60)))
            out.append({"time": t0, "open": round(pts[0], digits), "high": round(hi + wick, digits),
                        "low": round(lo - wick, digits), "close": round(pts[-1], digits),
                        "tick_volume": float(80 + int(abs(_noise(seed + 7, t0 // 60)) * 900))})
        return out

    def copy_rates_from_pos(self, symbol: str, tf: str, start: int, count: int):
        if symbol not in SYMBOLS:
            self.error = (-1, "rates unavailable")
            return None
        self._cur_symbol = symbol
        return self._bars(self.server_now(), tf, count)

    def copy_rates_from(self, symbol: str, tf: str, date_from_server_s: int, count: int):
        if symbol not in SYMBOLS:
            self.error = (-1, "rates unavailable")
            return None
        self._cur_symbol = symbol
        return self._bars(min(date_from_server_s, self.server_now()), tf, count)


def demo_gateway() -> DemoMT5:
    """Pabrik gateway untuk proses worker (harus top-level agar bisa di-pickle oleh multiprocessing spawn)."""
    return DemoMT5()


def demo_worker(spec, cmd_q, evt_q, db_path=None) -> None:
    from forge.worker import run_worker
    run_worker(spec, cmd_q, evt_q, gw_factory=demo_gateway, db_path=db_path)


def main() -> int:
    ap = argparse.ArgumentParser(description="Forge DEMO: gateway palsu + data karangan (bukan untuk trading)")
    ap.add_argument("--password", required=True, help="password aplikasi demo (min 8 karakter); bukan password nyata")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--data-dir", type=Path, default=None, help="folder data demo (default: folder sementara baru)")
    args = ap.parse_args()

    import multiprocessing as mp

    import uvicorn

    from forge.api import create_app
    from forge.auth import Auth
    from forge.config import Settings
    from forge.registry import Registry
    from forge.supervisor import ProcessHandle

    data = args.data_dir or Path(tempfile.mkdtemp(prefix="forge-demo-"))
    data.mkdir(parents=True, exist_ok=True)
    accounts = data / "accounts.json"
    accounts.write_text(json.dumps([{**a, "terminal_path": f"demo:{a['login']}:{a['server']}"} for a in ACCOUNTS]),
                        encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=args.port, db_path=data / "forge.db", accounts_file=accounts,
                        metrics_dir=data / "metrics", terminals_dir=data / "terminals", backup_dir=data / "backups",
                        log_dir=data / "logs", vapid_file=data / "vapid.pem", allow_real=False)
    reg = Registry(settings.db_path)
    Auth(reg).set_password(args.password)
    reg.close()

    ctx = mp.get_context("spawn")
    spawn = lambda spec: ProcessHandle(spec, ctx, demo_worker, str(settings.db_path))   # noqa: E731
    print(f"[DEMO] data di {data}; http://127.0.0.1:{args.port} (gateway palsu, tanpa broker)")
    uvicorn.run(create_app(settings, spawn=spawn), host="127.0.0.1", port=args.port, log_level="warning")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
