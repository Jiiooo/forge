"""Oscillator. Port baris per baris dari oscillator.ts."""
from __future__ import annotations

import math

from ._common import applied_price, div, ema, ma, sma


def rsi(bars, i):
    p = i["period"]
    px = applied_price(bars, i["price"])
    out = [None] * len(px)
    if len(px) <= p:
        return {"RSI": out}
    up = dn = 0.0
    for t in range(1, p + 1):
        d = px[t] - px[t - 1]
        if d > 0:
            up += d
        else:
            dn -= d
    up /= p
    dn /= p
    out[p] = 100 if dn == 0 else 100 - 100 / (1 + up / dn)
    for t in range(p + 1, len(px)):
        d = px[t] - px[t - 1]
        up = (up * (p - 1) + (d if d > 0 else 0)) / p
        dn = (dn * (p - 1) + (-d if d < 0 else 0)) / p
        out[t] = 100 if dn == 0 else 100 - 100 / (1 + up / dn)
    return {"RSI": out}


def macd(bars, i):
    px = applied_price(bars, i["price"])
    f, s = ema(px, i["fast"]), ema(px, i["slow"])
    main = [None if f[t] is None or s[t] is None else f[t] - s[t] for t in range(len(px))]
    return {"MAIN": main, "SIGNAL": sma(main, i["signal"])}


def stoch(bars, i):
    kp, sl = i["k"], i["slowing"]
    cc = i["field"] == "CLOSECLOSE"
    n = len(bars)
    hi = [None] * n
    lo = [None] * n
    for t in range(kp - 1, n):
        h = -math.inf
        l = math.inf
        for k in range(kp):
            b = bars[t - k]
            bh, bl = (b["c"], b["c"]) if cc else (b["h"], b["l"])
            if bh > h:
                h = bh
            if bl < l:
                l = bl
        hi[t] = h
        lo[t] = l
    main = [None] * n
    for t in range(kp - 1 + sl - 1, n):
        sum_low = sum_high = 0.0
        for k in range(sl):
            sum_low += bars[t - k]["c"] - lo[t - k]
            sum_high += hi[t - k] - lo[t - k]
        main[t] = 100 if sum_high == 0 else (sum_low / sum_high) * 100
    return {"MAIN": main, "SIGNAL": ma(main, i["d"], i["method"])}


def atr(bars, i):
    # ATR MT5 = SMA dari True Range (bukan Wilder)
    tr = [None if t == 0 else max(b["h"], bars[t - 1]["c"]) - min(b["l"], bars[t - 1]["c"]) for t, b in enumerate(bars)]
    return {"ATR": sma(tr, i["period"])}


def _sub(a, b):
    return [None if x is None or b[t] is None else x - b[t] for t, x in enumerate(a)]


def bears(bars, i):
    e = ema([b["c"] for b in bars], i["period"])
    return {"BEARS": [None if e[t] is None else b["l"] - e[t] for t, b in enumerate(bars)]}


def bulls(bars, i):
    e = ema([b["c"] for b in bars], i["period"])
    return {"BULLS": [None if e[t] is None else b["h"] - e[t] for t, b in enumerate(bars)]}


def acc_dist(bars):
    """A/D kumulatif (dipakai AD dan Chaikin); Real dihitung sebagai Tick."""
    acc = 0.0
    out = []
    for b in bars:
        r = b["h"] - b["l"]
        if r != 0:
            acc += (((b["c"] - b["l"]) - (b["h"] - b["c"])) / r) * b["v"]
        out.append(acc)
    return out


def chaikin(bars, i):
    ad = acc_dist(bars)
    m = i["method"]
    return {"CHAIKIN": _sub(ma(ad, i["fast"], m), ma(ad, i["slow"], m))}


def cci(bars, i):
    p = i["period"]
    px = applied_price(bars, i["price"])
    out = [None] * len(px)
    for t in range(p - 1, len(px)):
        s = 0.0
        for k in range(p):
            s += px[t - k]
        m = s / p
        d = 0.0
        for k in range(p):
            d += abs(px[t - k] - m)
        d *= 0.015 / p
        out[t] = 0 if d == 0 else (px[t] - m) / d
    return {"CCI": out}


def demarker(bars, i):
    n = len(bars)
    mx = [None] * n
    mn = [None] * n
    for t in range(1, n):
        mx[t] = bars[t]["h"] - bars[t - 1]["h"] if bars[t]["h"] > bars[t - 1]["h"] else 0
        mn[t] = bars[t - 1]["l"] - bars[t]["l"] if bars[t]["l"] < bars[t - 1]["l"] else 0
    a, b = sma(mx, i["period"]), sma(mn, i["period"])
    return {"DEMARKER": [None if x is None else (0 if x + b[t] == 0 else x / (x + b[t])) for t, x in enumerate(a)]}


def force(bars, i):
    m = ma([b["c"] for b in bars], i["period"], i["method"])
    return {"FORCE": [None if x is None or t == 0 or m[t - 1] is None else bars[t]["v"] * (x - m[t - 1]) for t, x in enumerate(m)]}


def momentum(bars, i):
    p = i["period"]
    px = applied_price(bars, i["price"])
    return {"MOMENTUM": [None if t < p else div(x, px[t - p]) * 100 for t, x in enumerate(px)]}


def osma(bars, i):
    px = applied_price(bars, i["price"])
    main = _sub(ema(px, i["fast"]), ema(px, i["slow"]))
    return {"OSMA": _sub(main, sma(main, i["signal"]))}


def rvi(bars, i):
    n, p = len(bars), i["period"]
    nu = [None] * n
    de = [None] * n
    for t in range(3, n):
        b = [bars[t], bars[t - 1], bars[t - 2], bars[t - 3]]
        nu[t] = ((b[0]["c"] - b[0]["o"]) + 2 * (b[1]["c"] - b[1]["o"]) + 2 * (b[2]["c"] - b[2]["o"]) + (b[3]["c"] - b[3]["o"])) / 6
        de[t] = ((b[0]["h"] - b[0]["l"]) + 2 * (b[1]["h"] - b[1]["l"]) + 2 * (b[2]["h"] - b[2]["l"]) + (b[3]["h"] - b[3]["l"])) / 6
    a, d = sma(nu, p), sma(de, p)
    main = [None if x is None else (x if d[t] == 0 else x / d[t]) for t, x in enumerate(a)]
    sig = [None] * n
    for t in range(3, n):
        if main[t] is not None and main[t - 1] is not None and main[t - 2] is not None and main[t - 3] is not None:
            sig[t] = (main[t] + 2 * main[t - 1] + 2 * main[t - 2] + main[t - 3]) / 6
    return {"MAIN": main, "SIGNAL": sig}


def trix(bars, i):
    p = i["period"]
    e3 = ema(ema(ema(applied_price(bars, i["price"]), p), p), p)
    return {"TRIX": [None if x is None or t == 0 or e3[t - 1] is None else div(x - e3[t - 1], e3[t - 1]) for t, x in enumerate(e3)]}


def wpr(bars, i):
    p = i["period"]
    out = [None] * len(bars)
    for t in range(p - 1, len(bars)):
        h = -math.inf
        l = math.inf
        for k in range(p):
            if bars[t - k]["h"] > h:
                h = bars[t - k]["h"]
            if bars[t - k]["l"] < l:
                l = bars[t - k]["l"]
        out[t] = 0 if h == l else (-100 * (h - bars[t]["c"])) / (h - l)
    return {"WPR": out}
