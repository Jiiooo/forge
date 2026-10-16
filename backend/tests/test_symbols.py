from tradedesk.symbols import canonical_for, core_name, propose


def row(name, base="", profit=""):
    return {"name": name, "currency_base": base, "currency_profit": profit}


def test_core_name_strips_broker_decorations():
    assert core_name("EURUSDm") == "EURUSD"
    assert core_name("XAUUSD.raw") == "XAUUSD"
    assert core_name("BTCUSD#") == "BTCUSD"
    assert core_name("US30_i") == "US30"
    assert core_name("#USTEC") == "USTEC"


def test_canonical_uses_currencies_for_forex_and_metals():
    assert canonical_for(row("EURUSDm", "EUR", "USD")) == "EURUSD"
    assert canonical_for(row("XAUUSD.raw", "XAU", "USD")) == "XAUUSD"
    assert canonical_for(row("BTCUSDm", "BTC", "USD")) == "BTCUSD"  # bukan FX -> berdasarkan nama


def test_exact_name_wins_over_variant():
    """Data nyata Exness demo: XAUUSD dan XAUUSD247 sama-sama XAU/USD."""
    props, amb = propose([row("XAUUSD", "XAU", "USD"), row("XAUUSD247", "XAU", "USD"), row("EURUSD", "EUR", "USD")])
    by = {p["canonical"]: p["broker_symbol"] for p in props}
    assert by["XAUUSD"] == "XAUUSD" and by["EURUSD"] == "EURUSD"
    assert "XAUUSD247" not in by.values() and amb == []


def test_ambiguous_without_exact_is_not_proposed():
    props, amb = propose([row("EURUSDm", "EUR", "USD"), row("EURUSD.raw", "EUR", "USD")])
    assert props == [] and amb == ["EURUSD"]


def test_suffix_symbols_pair_across_brokers():
    exness, _ = propose([row("XAUUSDm", "XAU", "USD"), row("EURUSDm", "EUR", "USD")])
    other, _ = propose([row("XAUUSD.raw", "XAU", "USD"), row("EURUSD.raw", "EUR", "USD")])
    assert {p["canonical"] for p in exness} == {p["canonical"] for p in other} == {"XAUUSD", "EURUSD"}
