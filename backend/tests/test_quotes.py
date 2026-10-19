"""Penggabungan quote per klien: maksimal satu pesan per simbol per flush (tiap 250 ms), tick terakhir menang."""
from tradedesk.api import Client


class DummyWS:
    pass


def tick(sym, bid, detected):
    return {"type": "tick", "account_id": "ex1", "symbol": sym, "bid": bid, "ask": bid + 0.1,
            "time_ms": detected, "detected_ms": detected}


def drain(c: Client) -> list[dict]:
    out = []
    while not c.queue.empty():
        out.append(c.queue.get_nowait())
    return out


def test_latest_tick_wins_and_one_quote_per_symbol_per_flush():
    c = Client(DummyWS(), "tok")
    c.quote_subs = {("ex1", "XAUUSD"), ("ex1", "EURUSD")}
    for i in range(10):
        c.on_event(tick("XAUUSD", 4170.0 + i, 1000 + i))
    c.on_event(tick("EURUSD", 1.12, 1005))
    assert drain(c) == []  # belum dikirim sebelum flush
    c.flush_quotes(now_ms=1200)
    quotes = drain(c)
    assert len(quotes) == 2
    xau = next(q for q in quotes if q["symbol"] == "XAUUSD")
    assert xau["bid"] == 4179.0 and xau["type"] == "quote" and xau["held_ms"] == 1200 - 1009
    c.flush_quotes(now_ms=1450)
    assert drain(c) == []  # tidak ada tick baru -> tidak ada quote


def test_unsubscribed_ticks_ignored_and_bars_not_held():
    c = Client(DummyWS(), "tok")
    c.bar_subs = {("ex1", "XAUUSD", "M1")}
    c.on_event(tick("XAUUSD", 4170.0, 1000))  # tidak berlangganan quote
    c.on_event({"type": "bar", "account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 0})
    c.on_event({"type": "health", "account_id": "ex1"})
    assert [e["type"] for e in drain(c)] == ["bar", "health"]
    c.flush_quotes(now_ms=2000)
    assert drain(c) == []


def test_four_flushes_per_second_bound():
    """10 tick/dtk masuk, flush tiap 250 ms -> paling banyak 4 quote/dtk untuk simbol itu."""
    c = Client(DummyWS(), "tok")
    c.quote_subs = {("ex1", "XAUUSD")}
    sent = 0
    for ms in range(0, 1000, 100):
        c.on_event(tick("XAUUSD", 4170.0, ms))
        if ms % 250 == 0 and ms:
            c.flush_quotes(now_ms=ms)
            sent += len(drain(c))
    c.flush_quotes(now_ms=1000)
    sent += len(drain(c))
    assert sent <= 4


# ---------- Tahap 2 (D7): event trading latest-wins + resync ----------
def cmd_evt(cid, status):
    return {"type": "command", "account_id": "ex1", "command": {"client_id": cid, "status": status}}


def test_trade_events_are_latest_wins_per_key_and_flushed_together():
    c = Client(DummyWS(), "tok")
    for i in range(5):
        c.on_event({"type": "positions", "account_id": "ex1", "items": [{"ticket": 1, "profit": i}]})
    c.on_event({"type": "positions", "account_id": "ic1", "items": []})
    c.on_event(cmd_evt("aaaa1111", "SENDING"))
    c.on_event(cmd_evt("aaaa1111", "FILLED"))
    c.on_event(cmd_evt("bbbb2222", "QUEUED"))
    assert drain(c) == []           # belum dikirim sebelum flush
    out = drain_after(c.flush_trade, c)
    pos = [e for e in out if e["type"] == "positions"]
    assert len(pos) == 2 and next(p for p in pos if p["account_id"] == "ex1")["items"][0]["profit"] == 4
    assert sorted((e["command"]["client_id"], e["command"]["status"]) for e in out if e["type"] == "command") == [
        ("aaaa1111", "FILLED"), ("bbbb2222", "QUEUED")]
    c.flush_trade()
    assert drain(c) == []


def drain_after(fn, c):
    fn()
    return drain(c)


def test_overflow_sends_resync_once_queue_has_room():
    from tradedesk.api import CLIENT_QUEUE

    c = Client(DummyWS(), "tok")
    for i in range(CLIENT_QUEUE + 5):    # klien lambat: antrian meluap, event tertua terbuang
        c.push({"type": "health", "n": i})
    assert c.needs_resync
    c.flush_trade()
    assert c.needs_resync                 # antrian masih penuh: resync ditunda
    for _ in range(CLIENT_QUEUE // 2 + 2):
        c.queue.get_nowait()              # browser mulai membaca lagi
    c.on_event(cmd_evt("aaaa1111", "FILLED"))
    c.flush_trade()
    rest = drain(c)
    assert rest[-1] == {"type": "resync"} and not c.needs_resync
    assert sum(1 for e in rest if e["type"] == "resync") == 1


def test_no_resync_without_overflow():
    c = Client(DummyWS(), "tok")
    c.on_event(cmd_evt("aaaa1111", "FILLED"))
    c.flush_trade()
    c.flush_quotes(now_ms=0)
    assert [e["type"] for e in drain(c)] == ["command"]


def test_alert_fired_latest_wins_per_id_and_alerts_changed_per_account():
    c = Client(DummyWS(), "tok")
    fired = lambda i, price: {"type": "alert_fired", "id": i, "account_id": "ex1", "symbol": "XAUUSD", "price": price,
                              "message": "", "fired_at": 1}
    c.on_event(fired("alert001", 1.0))
    c.on_event(fired("alert001", 2.0))
    c.on_event(fired("alert002", 3.0))          # alert lain tidak boleh tergeser
    c.on_event({"type": "alerts_changed", "account_id": "ex1", "monitored": True})
    c.on_event({"type": "alerts_changed", "account_id": "ex1", "monitored": False})
    c.on_event({"type": "alerts_changed", "account_id": "ic1", "monitored": True})
    c.flush_trade()
    out = drain(c)
    assert sorted((e["id"], e["price"]) for e in out if e["type"] == "alert_fired") == [("alert001", 2.0), ("alert002", 3.0)]
    ch = {e["account_id"]: e["monitored"] for e in out if e["type"] == "alerts_changed"}
    assert ch == {"ex1": False, "ic1": True}
