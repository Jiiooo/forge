"""T6-3: SMA cross murni dari bar sintetis."""
from __future__ import annotations

import pytest

from tradedesk.strategies import Context, StrategyError, make, names
from tradedesk.strategies.sma_cross import atr

CTX = Context("demo1", "XAUUSD", "M5")
P = {"fast": 2, "slow": 4, "atr": 3, "sl_atr": 1.0, "tp_atr": 2.0, "risk_pct": 0.5}


def bars(closes, spread=1.0):
    return [{"t": i * 300_000, "o": c, "h": c + spread, "l": c - spread, "c": c, "v": 1} for i, c in enumerate(closes)]


def test_terdaftar():
    assert "sma_cross" in names()


def test_silang_naik_buy_dengan_sl_tp_atr():
    s = make("sma_cross", P)
    b = bars([10, 10, 10, 10, 10, 14])           # cepat naik melewati lambat di bar terakhir
    [i] = s.on_bar(CTX, b)
    a = atr(b, 3)
    assert i.side == "buy" and i.risk_pct == 0.5
    assert i.sl == pytest.approx(14 - 1.0 * a) and i.tp == pytest.approx(14 + 2.0 * a)


def test_silang_turun_sell():
    s = make("sma_cross", P)
    b = bars([10, 10, 10, 10, 10, 6])
    [i] = s.on_bar(CTX, b)
    a = atr(b, 3)
    assert i.side == "sell" and i.sl == pytest.approx(6 + a) and i.tp == pytest.approx(6 - 2 * a)


def test_tanpa_silang_tanpa_intent():
    s = make("sma_cross", P)
    assert s.on_bar(CTX, bars([10, 11, 12, 13, 14, 15])) == []      # sudah di atas sebelum bar terakhir
    assert s.on_bar(CTX, bars([10] * 8)) == []                      # datar


def test_data_kurang_tanpa_intent():
    s = make("sma_cross", P)
    assert s.min_bars() == 5
    assert s.on_bar(CTX, bars([10, 10, 10, 14])) == []


def test_atr_butuh_n_plus_1_bar():
    assert atr(bars([1, 2, 3]), 3) is None
    assert atr(bars([1, 2, 3, 4]), 3) is not None


def test_posisi_berlawanan_tidak_membuka_baru_searah_boleh():
    s = make("sma_cross", P)
    b = bars([10, 10, 10, 10, 10, 14])
    assert s.on_bar(Context("a", "X", "M5", {"sell"}), b) == []
    assert len(s.on_bar(Context("a", "X", "M5", {"buy"}), b)) == 1


def test_tp_nol_berarti_tanpa_tp():
    [i] = make("sma_cross", {**P, "tp_atr": 0}).on_bar(CTX, bars([10, 10, 10, 10, 10, 14]))
    assert i.tp is None


@pytest.mark.parametrize("bad", [{"fast": 5, "slow": 5}, {"fast": 1}, {"sl_atr": 0}, {"x": 1}, {"fast": "9"}, {"risk_pct": 9}])
def test_parameter_tidak_valid(bad):
    with pytest.raises(StrategyError):
        make("sma_cross", {**P, **bad})


def test_bawaan():
    s = make("sma_cross")
    assert (s.params["fast"], s.params["slow"], s.params["atr"], s.params["sl_atr"], s.params["tp_atr"]) == (9, 21, 14, 1.5, 3.0)


def test_strategi_tidak_dikenal():
    with pytest.raises(StrategyError):
        make("nope")
