"""T8C-0: strategi indicator_rules: kondisi kejadian/keadaan, AND, konflik, exit_on_opposite, SL/TP, validasi."""
from __future__ import annotations

import pytest

from tradedesk import mt5ind
from tradedesk.strategies import Context, Intent, StrategyError, make, names
from tradedesk.strategies import indicator_rules as ir

MA2 = {"type": "MT5_MA", "inputs": {"period": 2}, "buffer": "MA"}
SL = {"kind": "price", "dist": 5}


def bars_of(closes, spread=1.0):
    return [{"t": i * 60_000, "o": c, "h": c + spread, "l": c - spread, "c": c, "v": 1} for i, c in enumerate(closes)]


def flat(n=300, last=()):
    return bars_of([100.0] * n + list(last))


def ctx(sides=()):
    return Context("a", "XAUUSD", "M1", set(sides))


def mk(**kw):
    p = {"sl": SL}
    p.update(kw)
    return make("indicator_rules", p)


def cond(op, **kw):
    return {**MA2, "op": op, **kw}


def res(**bufs):
    """results palsu untuk eval_condition: kunci spec MA2."""
    return {ir._sid("MT5_MA", mt5ind.normalize_inputs(mt5ind.spec_of("MT5_MA"), {"period": 2})): bufs}


def norm(c):
    return ir.validate_condition(c)


def test_registered():
    assert "indicator_rules" in names()


# ---------- kejadian ----------
@pytest.mark.parametrize("d,series,expect", [
    ("up", [9, 10, 11], True), ("up", [9, 11, 12], False), ("up", [11, 12, 13], False), ("up", [10, 10, 11], True),
    ("down", [11, 10, 9], True), ("down", [9, 10, 9], True), ("down", [9, 9, 9], False), ("down", [10, 10, 9], True),
])
def test_cross_value(d, series, expect):
    # level 10; series = nilai di n-3..n-1, hanya n-2 dan n-1 yang dibaca
    c = norm(cond("cross_value", dir=d, value=10))
    assert ir.eval_condition(c, res(MA=series), 3) is expect


@pytest.mark.parametrize("d,a,b,expect", [
    ("up", [1, 3], [2, 2], True), ("up", [3, 4], [2, 2], False), ("up", [2, 3], [2, 2], True),
    ("down", [3, 1], [2, 2], True), ("down", [1, 0], [2, 2], False),
])
def test_cross_buffer_same_indicator(d, a, b, expect):
    spec = {"type": "MT5_MACD", "inputs": {}, "buffer": "MAIN", "op": "cross_buffer", "dir": d, "other": {"buffer": "SIGNAL"}}
    c = norm(spec)
    key = ir._sid("MT5_MACD", c["inputs"])
    assert ir.eval_condition(c, {key: {"MAIN": a, "SIGNAL": b}}, 2) is expect


def test_cross_buffer_other_indicator():
    spec = {**MA2, "op": "cross_buffer", "dir": "up", "other": {"type": "MT5_MA", "inputs": {"period": 5}, "buffer": "MA"}}
    c = norm(spec)
    k1, k2 = ir._sid("MT5_MA", c["inputs"]), ir._sid("MT5_MA", c["other"]["inputs"])
    assert ir.eval_condition(c, {k1: {"MA": [1, 3]}, k2: {"MA": [2, 2]}}, 2) is True
    assert ir.eval_condition(c, {k1: {"MA": [3, 4]}, k2: {"MA": [2, 2]}}, 2) is False


def test_color_change_and_state():
    spec = {"type": "MT5_AO", "inputs": {}, "buffer": "AO", "op": "color_change", "color": 1}
    c = norm(spec)
    assert c["buffer"] == "COLOR"
    key = ir._sid("MT5_AO", c["inputs"])
    assert ir.eval_condition(c, {key: {"COLOR": [0, 1]}}, 2) is True
    assert ir.eval_condition(c, {key: {"COLOR": [1, 1]}}, 2) is False       # sudah warna itu: bukan kejadian
    assert ir.eval_condition(c, {key: {"COLOR": [0, 0]}}, 2) is False
    s = norm({**spec, "op": "color_is"})
    assert ir.eval_condition(s, {key: {"COLOR": [1, 1]}}, 2) is True
    assert ir.eval_condition(s, {key: {"COLOR": [1, 0]}}, 2) is False


@pytest.mark.parametrize("d,vals,expect", [
    ("up", [5, 3, 4], True), ("up", [5, 3, 2], False), ("up", [3, 4, 5], False),
    ("down", [3, 5, 4], True), ("down", [3, 4, 5], False),
])
def test_direction_change(d, vals, expect):
    c = norm({"type": "MT5_AO", "inputs": {}, "buffer": "AO", "op": "direction_change", "dir": d})
    assert ir.eval_condition(c, {ir._sid("MT5_AO", c["inputs"]): {"AO": vals}}, 3) is expect


# ---------- keadaan ----------
def test_state_ops():
    r = res(MA=[0, 12])
    assert ir.eval_condition(norm(cond("above_value", value=10)), r, 2)
    assert not ir.eval_condition(norm(cond("below_value", value=10)), r, 2)
    assert ir.eval_condition(norm(cond("below_value", value=13)), r, 2)
    assert not ir.eval_condition(norm(cond("above_value", value=12)), r, 2)       # ketat
    spec = {"type": "MT5_MACD", "inputs": {}, "buffer": "MAIN", "op": "above_buffer", "other": {"buffer": "SIGNAL"}}
    c = norm(spec)
    key = ir._sid("MT5_MACD", c["inputs"])
    assert ir.eval_condition(c, {key: {"MAIN": [0, 2], "SIGNAL": [0, 1]}}, 2)
    c2 = norm({**spec, "op": "below_buffer"})
    assert not ir.eval_condition(c2, {key: {"MAIN": [0, 2], "SIGNAL": [0, 1]}}, 2)


def test_none_is_false():
    r = res(MA=[None, None])
    for c in (cond("cross_value", dir="up", value=1), cond("above_value", value=1)):
        assert not ir.eval_condition(norm(c), r, 2)
    assert not ir.eval_condition(norm(cond("above_value", value=1)), {}, 2)


# ---------- on_bar ----------
def test_buy_entry_sl_tp_price():
    s = mk(entry_buy=[cond("cross_value", dir="up", value=100.5)], tp={"kind": "price", "dist": 10})
    out = s.on_bar(ctx(), flat(last=[110.0]))
    assert out == [Intent(side="buy", sl=105.0, tp=120.0)]
    assert out[0].action == "open"


def test_sell_entry_atr():
    s = mk(entry_sell=[cond("cross_value", dir="down", value=99.5)], sl={"kind": "atr", "period": 14, "mult": 2},
           tp={"kind": "atr", "period": 14, "mult": 3})
    bars = flat(last=[90.0])
    out = s.on_bar(ctx(), bars)
    assert len(out) == 1 and out[0].side == "sell"
    from tradedesk.strategies.sma_cross import atr
    a = atr(bars, 14)
    assert out[0].sl == pytest.approx(90.0 + 2 * a) and out[0].tp == pytest.approx(90.0 - 3 * a)


def test_no_tp():
    s = mk(entry_buy=[cond("cross_value", dir="up", value=100.5)])
    assert s.on_bar(ctx(), flat(last=[110.0]))[0].tp is None


def test_and_two_conditions():
    both = [cond("cross_value", dir="up", value=100.5), cond("above_value", value=50)]
    assert mk(entry_buy=both).on_bar(ctx(), flat(last=[110.0]))
    nope = [cond("cross_value", dir="up", value=100.5), cond("above_value", value=500)]
    assert mk(entry_buy=nope).on_bar(ctx(), flat(last=[110.0])) == []


def test_no_signal_and_short_history():
    s = mk(entry_buy=[cond("cross_value", dir="up", value=100.5)])
    assert s.on_bar(ctx(), flat()) == []
    assert s.on_bar(ctx(), flat(n=50, last=[110.0])) == []


def test_both_sides_conflict():
    s = mk(entry_buy=[cond("above_value", value=50)], entry_sell=[cond("below_value", value=500)])
    assert s.on_bar(ctx(), flat()) == []
    assert s.last_conflict is True
    assert mk(entry_buy=[cond("above_value", value=50)]).on_bar(ctx(), flat())     # satu sisi saja: masuk
    s2 = mk(entry_buy=[cond("above_value", value=50)])
    s2.on_bar(ctx(), flat())
    assert s2.last_conflict is False


def test_exit_on_opposite_close_only():
    s = mk(entry_buy=[cond("above_value", value=500)], entry_sell=[cond("below_value", value=500)], exit_on_opposite=True)
    assert s.on_bar(ctx({"buy"}), flat()) == [Intent(action="close", side="buy", sl=None)]


def test_opposite_without_exit_flag_does_nothing():
    s = mk(entry_sell=[cond("below_value", value=500)])
    assert s.on_bar(ctx({"buy"}), flat()) == []


def test_one_side_per_bot_and_no_open_when_position():
    s = mk(entry_buy=[cond("above_value", value=50)], exit_on_opposite=True)
    assert s.on_bar(ctx({"buy"}), flat()) == []     # sudah punya posisi: tidak menambah
    out = mk(entry_buy=[cond("above_value", value=50)], exit_on_opposite=True).on_bar(ctx({"sell"}), flat())
    assert out == [Intent(action="close", side="sell", sl=None)]


def test_one_compute_per_type_inputs(monkeypatch):
    calls = []
    real = mt5ind.compute
    monkeypatch.setattr(mt5ind, "compute", lambda t, b, i: (calls.append((t, dict(i))), real(t, b, i))[1])
    s = mk(entry_buy=[cond("above_value", value=50), cond("below_value", value=500)],
           entry_sell=[cond("cross_value", dir="down", value=100)])
    s.on_bar(ctx(), flat())
    assert len(calls) == 1


def test_uses_last_closed_index_with_shifted_indicator():
    # MA geser +1: nilai di n-1 = MA(n-2). Bar terakhir lompat → belum terlihat di n-1, baru bar berikutnya
    ma = {"type": "MT5_MA", "inputs": {"period": 2, "shift": 1}, "buffer": "MA"}
    s = mk(entry_buy=[{**ma, "op": "above_value", "value": 104}])
    assert s.on_bar(ctx(), flat(last=[110.0])) == []
    assert s.on_bar(ctx(), flat(last=[110.0, 110.0]))


# ---------- validasi ----------
@pytest.mark.parametrize("params", [
    {},                                                                              # tanpa entry
    {"entry_buy": []},
    {"entry_buy": [cond("above_value", value=1)] * 3},
    {"entry_buy": [cond("above_value", value=1)]},                                   # tanpa sl
    {"entry_buy": [cond("above_value", value=1)], "sl": {"kind": "atr", "period": 1, "mult": 1}},
    {"entry_buy": [cond("above_value", value=1)], "sl": SL, "tp": {"kind": "foo"}},
    {"entry_buy": [cond("above_value", value=1)], "sl": SL, "exit_on_opposite": "ya"},
    {"entry_buy": [cond("above_value", value=1)], "sl": SL, "lain": 1},
])
def test_invalid_params(params):
    with pytest.raises(StrategyError):
        make("indicator_rules", params)


@pytest.mark.parametrize("c", [
    {"type": "MT5_NOPE", "inputs": {}, "buffer": "X", "op": "above_value", "value": 1},
    {**MA2, "op": "foo"},
    {**MA2, "buffer": "XX", "op": "above_value", "value": 1},
    {**MA2, "op": "cross_value", "value": 1},                                        # dir hilang
    {**MA2, "op": "cross_value", "dir": "up"},                                       # value hilang
    {**MA2, "op": "above_buffer", "other": {"buffer": "MA"}},                        # buffer sama
    {**MA2, "op": "color_is", "color": 1},                                           # bukan buffer warna
    {"type": "MT5_AD", "inputs": {}, "buffer": "AD", "op": "above_value", "value": 1},
    {"type": "MT5_OBV", "inputs": {}, "buffer": "OBV", "op": "cross_value", "dir": "up", "value": 1},
    {"type": "MT5_AD", "inputs": {}, "buffer": "AD", "op": "above_buffer",
     "other": {"type": "MT5_MA", "inputs": {}, "buffer": "MA"}},
])
def test_invalid_conditions(c):
    with pytest.raises(StrategyError):
        ir.validate_condition(c)


def test_ad_direction_change_allowed_and_inputs_normalized():
    c = ir.validate_condition({"type": "MT5_AD", "inputs": {}, "buffer": "AD", "op": "direction_change", "dir": "up"})
    assert c["inputs"] == {"volume": "TICK"}
