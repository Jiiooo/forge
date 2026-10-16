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
