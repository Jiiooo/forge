"""MA, Bollinger Bands, Ichimoku. Port dari trend.ts."""
from __future__ import annotations

import math

from ._common import applied_price, horizon_of, ma, shift_series, sma


def ma_(bars, i):
    v = ma(applied_price(bars, i["price"]), i["period"], i["method"])
    return {"MA": shift_series(v, i["shift"], horizon_of(i["shift"]))}


def bands(bars, i):
    p, dev, sh = i["period"], i["deviation"], i["shift"]
    px = applied_price(bars, i["price"])
    base = sma(px, p)
    up = [None] * len(px)
    lo = [None] * len(px)
    for t in range(p - 1, len(px)):
        m = base[t]
        s = 0.0
        for k in range(p):
            d = px[t - k] - m
            s += d * d
        sd = math.sqrt(s / p)
        up[t] = m + dev * sd
        lo[t] = m - dev * sd
    h = horizon_of(sh)
    return {"BASE": shift_series(base, sh, h), "UPPER": shift_series(up, sh, h), "LOWER": shift_series(lo, sh, h)}


def _high_low(bars, p):
    n = len(bars)
    hi = [None] * n
    lo = [None] * n
    for t in range(p - 1, n):
        h = -math.inf
        l = math.inf
        for k in range(p):
            if bars[t - k]["h"] > h:
                h = bars[t - k]["h"]
            if bars[t - k]["l"] < l:
                l = bars[t - k]["l"]
        hi[t] = h
        lo[t] = l
    return hi, lo


def ichimoku(bars, i):
    tp, kp, sp = i["tenkan"], i["kijun"], i["senkouB"]
    n = len(bars)
    th, tl = _high_low(bars, tp)
    kh, kl = _high_low(bars, kp)
    sh_, sl = _high_low(bars, sp)

    def mid(a, b):
        return [None if x is None else (x + b[j]) / 2 for j, x in enumerate(a)]

    tenkan, kijun = mid(th, tl), mid(kh, kl)
    sen_a = [None if x is None or kijun[j] is None else (x + kijun[j]) / 2 for j, x in enumerate(tenkan)]
    sen_b = mid(sh_, sl)
    chikou = shift_series([b["c"] for b in bars], -kp, kp)
    return {
        "TENKAN": shift_series(tenkan, 0, kp), "KIJUN": shift_series(kijun, 0, kp),
        "SENKOUA": shift_series(sen_a, kp, kp), "SENKOUB": shift_series(sen_b, kp, kp),
        "CHIKOU": [x if j < n else None for j, x in enumerate(chikou)],
    }
