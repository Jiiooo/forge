"""RSI, MACD, Stochastic, ATR. Port dari oscillator.ts."""
from __future__ import annotations

import math

from ._common import applied_price, ema, ma, sma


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
