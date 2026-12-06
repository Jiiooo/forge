"""Demo-only gateway (scripts/demo_server.py): deterministic prices, sane candles, login identity from terminal_path."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("demo_server", Path(__file__).resolve().parents[1] / "scripts" / "demo_server.py")
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)


def test_price_is_deterministic_and_near_base():
    assert demo.price_at("EURUSD", 1_790_000_000) == demo.price_at("EURUSD", 1_790_000_000)
    for sym, (base, _, _) in demo.SYMBOLS.items():
        assert abs(demo.price_at(sym, 1_790_000_000) / base - 1) < 0.02


def test_gateway_identity_candles_and_positions():
    gw = demo.DemoMT5()
    assert gw.initialize("demo:10000001:Demo-Server", True, 5000)
    info = gw.account_info()
    assert (info.login, info.server) == (10000001, "Demo-Server")
    assert gw.positions and gw.orders
    assert gw.symbol_select("XAUUSD", True)
    bars = gw.copy_rates_from_pos("XAUUSD", "M15", 0, 50)
    assert len(bars) == 50 and all(b["low"] <= min(b["open"], b["close"]) <= max(b["open"], b["close"]) <= b["high"] for b in bars)
    tick = gw.symbol_info_tick("XAUUSD")
    assert tick.ask > tick.bid
