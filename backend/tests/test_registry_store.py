import threading

from tradedesk.registry import Registry


def test_settings_roundtrip_and_corrupt_fallback(tmp_path):
    reg = Registry(tmp_path / "td.db")
    assert reg.get_setting("ui", {"tf": "M15"}) == {"tf": "M15"}
    reg.set_setting("ui", {"tf": "H1", "indicators": ["VOL"]})
    assert reg.get_setting("ui") == {"tf": "H1", "indicators": ["VOL"]}
    reg._write("UPDATE settings SET value='{rusak' WHERE key='ui'")
    assert reg.get_setting("ui", {"tf": "M15"}) == {"tf": "M15"}


def test_sessions_lifecycle(tmp_path):
    reg = Registry(tmp_path / "td.db")
    reg.create_session("h1", expires=1000)
    assert reg.session_expires("h1") == 1000
    reg.extend_session("h1", 2000)
    assert reg.session_expires("h1") == 2000
    reg.purge_sessions(now=2500)
    assert reg.session_expires("h1") is None
    reg.create_session("h2", expires=5000)
    reg.delete_session("h2")
    assert reg.session_expires("h2") is None


def test_symbol_map_keeps_confirmed(tmp_path):
    reg = Registry(tmp_path / "td.db")
    reg.save_symbol_map("ex1", [{"broker_symbol": "XAUUSDm", "canonical": "XAUUSD", "status": "confirmed"}])
    reg.save_symbol_map("ex1", [{"broker_symbol": "XAUUSDm", "canonical": "GOLD", "status": "proposed"},
                                {"broker_symbol": "EURUSDm", "canonical": "EURUSD", "status": "proposed"}],
                        keep_confirmed=True)
    rows = {r["broker_symbol"]: r for r in reg.symbol_map("ex1")}
    assert rows["XAUUSDm"] == {"broker_symbol": "XAUUSDm", "canonical": "XAUUSD", "status": "confirmed"}
    assert rows["EURUSDm"]["status"] == "proposed"


def test_watchlist_order_and_dedupe(tmp_path):
    reg = Registry(tmp_path / "td.db")
    assert reg.watchlist("ex1") is None
    reg.set_watchlist("ex1", ["XAUUSD", "EURUSD", "XAUUSD", "BTCUSD"])
    assert reg.watchlist("ex1") == ["XAUUSD", "EURUSD", "BTCUSD"]


def test_parallel_access_under_lock(tmp_path):
    reg = Registry(tmp_path / "td.db")
    errors = []

    def work(n):
        try:
            for i in range(50):
                reg.set_setting(f"k{n}", i)
                reg.get_setting(f"k{n}")
                reg.set_watchlist(f"a{n}", [f"S{i}", "X"])
        except Exception as e:  # noqa: BLE001
            errors.append(e)

    threads = [threading.Thread(target=work, args=(n,)) for n in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    assert reg.get_setting("k3") == 49
