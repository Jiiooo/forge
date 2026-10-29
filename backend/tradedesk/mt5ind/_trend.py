"""Trend. Port baris per baris dari trend.ts."""
from __future__ import annotations

import math

from ._common import applied_price, ema, horizon_of, ma, shift_series, sma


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


def _shift_of(i):
    return horizon_of(i["shift"])


def ama(bars, i):
    p = i["period"]
    px = applied_price(bars, i["price"])
    n = len(px)
    fast_sc = 2 / (i["fast"] + 1)
    slow_sc = 2 / (i["slow"] + 1)
    out = [None] * n
    if n > p:
        prev = px[p - 1]
        for t in range(p, n):
            noise = 0.0
            for k in range(p):
                noise += abs(px[t - k] - px[t - k - 1])
            er = 0 if noise == 0 else abs(px[t] - px[t - p]) / noise
            sc = (er * (fast_sc - slow_sc) + slow_sc) ** 2
            prev = prev + sc * (px[t] - prev)
            out[t] = prev
    return {"AMA": shift_series(out, i["shift"], _shift_of(i))}


def _dm(bars, t):
    pdm = bars[t]["h"] - bars[t - 1]["h"]
    ndm = bars[t - 1]["l"] - bars[t]["l"]
    if pdm < 0:
        pdm = 0
    if ndm < 0:
        ndm = 0
    if pdm > ndm:
        ndm = 0
    elif pdm < ndm:
        pdm = 0
    else:
        pdm = 0
        ndm = 0
    tr = max(bars[t]["h"] - bars[t]["l"], abs(bars[t]["h"] - bars[t - 1]["c"]), abs(bars[t]["l"] - bars[t - 1]["c"]))
    return pdm, ndm, tr


def adx(bars, i):
    p, n = i["period"], len(bars)
    k = 2 / (1 + p)
    main = [None] * n
    pl = [None] * n
    mi = [None] * n
    pd = nd = a = 0.0
    for t in range(1, n):
        pdm, ndm, tr = _dm(bars, t)
        rp = (100 * pdm) / tr if tr != 0 else 0
        rn = (100 * ndm) / tr if tr != 0 else 0
        pd = rp * k + pd * (1 - k)
        nd = rn * k + nd * (1 - k)
        s = pd + nd
        dx = 100 * abs((pd - nd) / s) if s != 0 else 0
        a = dx * k + a * (1 - k)
        pl[t] = pd
        mi[t] = nd
        main[t] = a
    return {"MAIN": main, "PLUSDI": pl, "MINUSDI": mi}


def adxw(bars, i):
    p, n = i["period"], len(bars)
    main = [None] * n
    pl = [None] * n
    mi = [None] * n
    ps = ns = ts = a = 0.0
    for t in range(1, n):
        pdm, ndm, tr = _dm(bars, t)
        if t <= p:
            ps += pdm
            ns += ndm
            ts += tr
        else:
            ps = ps - ps / p + pdm
            ns = ns - ns / p + ndm
            ts = ts - ts / p + tr
        pdi = (100 * ps) / ts if ts != 0 else 0
        ndi = (100 * ns) / ts if ts != 0 else 0
        s = pdi + ndi
        dx = (100 * abs(pdi - ndi)) / s if s != 0 else 0
        if t <= p:
            a += dx / p
        else:
            a = ((p - 1) * a + dx) / p
        pl[t] = pdi
        mi[t] = ndi
        main[t] = a
    return {"MAIN": main, "PLUSDI": pl, "MINUSDI": mi}


def dema(bars, i):
    e1 = ema(applied_price(bars, i["price"]), i["period"])
    e2 = ema(e1, i["period"])
    v = [None if x is None or e2[t] is None else 2 * x - e2[t] for t, x in enumerate(e1)]
    return {"DEMA": shift_series(v, i["shift"], _shift_of(i))}


def tema(bars, i):
    p = i["period"]
    e1 = ema(applied_price(bars, i["price"]), p)
    e2 = ema(e1, p)
    e3 = ema(e2, p)
    v = [None if x is None or e2[t] is None or e3[t] is None else 3 * x - 3 * e2[t] + e3[t] for t, x in enumerate(e1)]
    return {"TEMA": shift_series(v, i["shift"], _shift_of(i))}


def envelopes(bars, i):
    m = ma(applied_price(bars, i["price"]), i["period"], i["method"])
    d = i["deviation"] / 100
    sh, h = i["shift"], _shift_of(i)
    return {
        "UPPER": shift_series([None if x is None else x * (1 + d) for x in m], sh, h),
        "LOWER": shift_series([None if x is None else x * (1 - d) for x in m], sh, h),
    }


def frama(bars, i):
    p = i["period"]
    px = applied_price(bars, i["price"])
    n = len(px)
    out = [None] * n

    def rng(end, ln):
        h = -math.inf
        l = math.inf
        for k in range(ln):
            if bars[end - k]["h"] > h:
                h = bars[end - k]["h"]
            if bars[end - k]["l"] < l:
                l = bars[end - k]["l"]
        return h - l

    prev = px[0] if n else 0.0
    d = 1.0
    for t in range(n):
        if t < 2 * p - 1:
            prev = px[t]
            out[t] = prev
            continue
        n1 = rng(t, p) / p
        n2 = rng(t - p, p) / p
        n3 = rng(t, 2 * p) / (2 * p)
        if n1 > 0 and n2 > 0 and n3 > 0:
            d = (math.log(n1 + n2) - math.log(n3)) / math.log(2)
        try:
            a = math.exp(-4.6 * (d - 1))
        except OverflowError:
            a = math.inf
        if a < 0.01:
            a = 0.01
        if a > 1:
            a = 1
        prev = a * px[t] + (1 - a) * prev
        out[t] = prev
    return {"FRAMA": shift_series(out, i["shift"], _shift_of(i))}


def vidya(bars, i):
    c = i["cmo"]
    px = applied_price(bars, i["price"])
    n = len(px)
    alpha = 2 / (i["ema"] + 1)
    out = [None] * n
    if n > c:
        prev = px[c - 1]
        out[c - 1] = prev
        for t in range(c, n):
            up = dn = 0.0
            for k in range(c):
                d = px[t - k] - px[t - k - 1]
                if d > 0:
                    up += d
                else:
                    dn -= d
            cmo = 0 if up + dn == 0 else abs((up - dn) / (up + dn))
            prev = px[t] * alpha * cmo + prev * (1 - alpha * cmo)
            out[t] = prev
    return {"VIDYA": shift_series(out, i["shift"], _shift_of(i))}


def stddev(bars, i):
    p = i["period"]
    px = applied_price(bars, i["price"])
    m = ma(px, p, i["method"])
    out = [None] * len(px)
    for t in range(p - 1, len(px)):
        if m[t] is None:
            continue
        s = 0.0
        for k in range(p):
            d = px[t - k] - m[t]
            s += d * d
        out[t] = math.sqrt(s / p)
    return {"STDDEV": shift_series(out, i["shift"], _shift_of(i))}


def sar(bars, i):
    step, mx, n = i["step"], i["maximum"], len(bars)
    out = [None] * n
    if n < 2:
        return {"SAR": out}
    long = bars[1]["c"] >= bars[0]["c"]
    ep = bars[1]["h"] if long else bars[1]["l"]
    sr = bars[0]["l"] if long else bars[0]["h"]
    af = step
    out[1] = sr
    for t in range(2, n):
        adv = sr + af * (ep - sr)
        cl = min(adv, bars[t - 1]["l"], bars[t - 2]["l"]) if long else max(adv, bars[t - 1]["h"], bars[t - 2]["h"])
        lo_, hi_ = bars[t]["l"], bars[t]["h"]
        crossed_cl = cl > lo_ if long else cl < hi_
        crossed_sr = sr > lo_ if long else sr < hi_
        if crossed_cl or crossed_sr:
            long = not long
            sr = ep
            ep = hi_ if long else lo_
            af = step
        else:
            sr = cl
            if (hi_ > ep) if long else (lo_ < ep):
                ep = hi_ if long else lo_
                af = min(af + step, mx)
        out[t] = sr
    return {"SAR": out}
