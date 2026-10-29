"""Paritas modul lama `indicators.py` (alert) vs `mt5ind` pada data emas (T8A-1).
Nilai bar tutup terakhir dibandingkan untuk n = 9, 14, 50 di 6 file emas. Selisih dibatasi 1e-9 x max(1, |nilai|)."""
import pytest

from tradedesk import indicators
from tradedesk.mt5ind import compute

from test_mt5ind_golden import FILES

TOL = 1e-9
PERIODS = (9, 14, 50)


def _last(type_, bars, inputs, key):
    return compute(type_, bars, inputs)[key][len(bars) - 1]


def _cases(f):
    bars = f["bars"]
    closes = [b["c"] for b in bars]
    for n in PERIODS:
        yield "rsi", n, indicators.rsi(closes, n), _last("MT5_RSI", bars, {"period": n, "price": "CLOSE"}, "RSI")
        yield "sma", n, indicators.sma(closes, n), _last("MT5_MA", bars, {"period": n, "shift": 0, "method": "SMA", "price": "CLOSE"}, "MA")
        yield "ema", n, indicators.ema(closes, n), _last("MT5_MA", bars, {"period": n, "shift": 0, "method": "EMA", "price": "CLOSE"}, "MA")


@pytest.mark.parametrize("f", FILES, ids=lambda f: f["file"])
def test_paritas_indicators_lama(f):
    bad = []
    count = 0
    for name, n, old, new in _cases(f):
        count += 1
        assert old is not None and new is not None, f"{name}({n}) kosong"
        if abs(old - new) > TOL * max(1.0, abs(old)):
            bad.append(f"{name}({n}): lama {old}, mt5ind {new}, delta {new - old}")
    assert count == 9
    assert bad == []
