"""Bill Williams. Port baris per baris dari billwilliams.ts."""
from __future__ import annotations

import math

from ._common import applied_price, horizon_of, ma, shift_series, sma


def alligator(bars, i):
    px = applied_price(bars, i["price"])
    m = i["method"]
    h = horizon_of(i["jawShift"], i["teethShift"], i["lipsShift"])
    return {
        "JAW": shift_series(ma(px, i["jawPeriod"], m), i["jawShift"], h),
        "TEETH": shift_series(ma(px, i["teethPeriod"], m), i["teethShift"], h),
        "LIPS": shift_series(ma(px, i["lipsPeriod"], m), i["lipsShift"], h),
    }


def _color_by_change(v, up_is=0):
    """Naik -> up_is, turun -> 1 - up_is, sama -> warna sebelumnya."""
    out = [None] * len(v)
    last = 0
    for t in range(len(v)):
        if v[t] is None:
            continue
        p = v[t - 1] if t > 0 else None
        if p is not None:
            last = up_is if v[t] > p else (1 - up_is if v[t] < p else last)
        out[t] = last
    return out


def _ao_of(bars):
    m = [(b["h"] + b["l"]) / 2 for b in bars]
    a, b = sma(m, 5), sma(m, 34)
    return [None if x is None or b[t] is None else x - b[t] for t, x in enumerate(a)]


def ao(bars, i):
    v = _ao_of(bars)
    return {"AO": v, "COLOR": _color_by_change(v)}


def ac(bars, i):
    v = _ao_of(bars)
    s = sma(v, 5)
    r = [None if x is None or s[t] is None else x - s[t] for t, x in enumerate(v)]
    return {"AC": r, "COLOR": _color_by_change(r)}


def fractals(bars, i):
    n = len(bars)
    up = [None] * n
    lo = [None] * n
    for t in range(2, n - 2):
        b = bars[t]
        if b["h"] >= bars[t - 1]["h"] and b["h"] >= bars[t - 2]["h"] and b["h"] > bars[t + 1]["h"] and b["h"] > bars[t + 2]["h"]:
            up[t] = b["h"]
        if b["l"] <= bars[t - 1]["l"] and b["l"] <= bars[t - 2]["l"] and b["l"] < bars[t + 1]["l"] and b["l"] < bars[t + 2]["l"]:
            lo[t] = b["l"]
    return {"UPPER": up, "LOWER": lo}


_GATOR_TEETH_SHIFT = 5


def _gator_shifts(i):
    js, ts, ls = i["jawShift"], i["teethShift"], i["lipsShift"]
    return _GATOR_TEETH_SHIFT + js - ts, _GATOR_TEETH_SHIFT, _GATOR_TEETH_SHIFT - (ts - ls)


def gator(bars, i):
    px = applied_price(bars, i["price"])
    m = i["method"]
    js, ts, ls = _gator_shifts(i)
    h = horizon_of(js, ts, ls)
    jaw = shift_series(ma(px, i["jawPeriod"], m), js, h)
    teeth = shift_series(ma(px, i["teethPeriod"], m), ts, h)
    lips = shift_series(ma(px, i["lipsPeriod"], m), ls, h)
    upper = [None if x is None or teeth[t] is None else abs(x - teeth[t]) for t, x in enumerate(jaw)]
    lower = [None if x is None or lips[t] is None else -abs(x - lips[t]) for t, x in enumerate(teeth)]
    return {"UPPER": upper, "UPPER_COLOR": _color_by_change(upper), "LOWER": lower, "LOWER_COLOR": _color_by_change(lower, 1)}


def point_of(bars):
    """`_Point` dicari dari jumlah desimal terbanyak pada harga 500 bar terakhir (maks 8)."""
    d = 0
    for t in range(max(0, len(bars) - 500), len(bars)):
        for x in (bars[t]["h"], bars[t]["l"]):
            while d < 8 and abs(x * 10.0 ** d - math.floor(x * 10.0 ** d + 0.5)) > 1e-6:
                d += 1
    return 10.0 ** -d


def bwmfi(bars, i):
    point = point_of(bars)
    mfi = [(b["h"] - b["l"]) / point / b["v"] if b["v"] > 0 else 0 for b in bars]
    color = [None] * len(bars)
    m_up = v_up = True
    for t in range(1, len(bars)):
        if mfi[t] > mfi[t - 1]:
            m_up = True
        elif mfi[t] < mfi[t - 1]:
            m_up = False
        if bars[t]["v"] > bars[t - 1]["v"]:
            v_up = True
        elif bars[t]["v"] < bars[t - 1]["v"]:
            v_up = False
        color[t] = 0 if m_up and v_up else (1 if not m_up and not v_up else (2 if m_up and not v_up else 3))
    return {"BWMFI": mfi, "COLOR": color}
