"""Volume. Port baris per baris dari volume.ts."""
from __future__ import annotations

from ._common import applied_price
from ._oscillator import acc_dist


def volumes(bars, i):
    # Real dihitung sebagai Tick bila tidak ada bar dengan `rv` > 0
    use_real = i["volume"] == "REAL" and any((b.get("rv") or 0) > 0 for b in bars)
    vol = [(b.get("rv") or 0) if use_real else b["v"] for b in bars]
    color: list = []
    for t in range(len(vol)):
        if t == 0:
            color.append(0)
        elif vol[t] > vol[t - 1]:
            color.append(0)
        elif vol[t] < vol[t - 1]:
            color.append(1)
        else:
            color.append(color[t - 1])
    return {"VOLUMES": vol, "COLOR": color}


def ad(bars, i):
    return {"AD": acc_dist(bars)}


def obv(bars, i):
    acc = 0.0
    out = []
    for t, b in enumerate(bars):
        if t == 0:
            acc = b["v"]
        elif b["c"] > bars[t - 1]["c"]:
            acc += b["v"]
        elif b["c"] < bars[t - 1]["c"]:
            acc -= b["v"]
        out.append(acc)
    return {"OBV": out}


def mfi(bars, i):
    p = i["period"]
    tp = applied_price(bars, "TYPICAL")
    out = [None] * len(bars)
    for t in range(p, len(bars)):
        pos = neg = 0.0
        for k in range(p):
            j = t - k
            flow = tp[j] * bars[j]["v"]
            if tp[j] > tp[j - 1]:
                pos += flow
            elif tp[j] < tp[j - 1]:
                neg += flow
        out[t] = 100 - 100 / (1 + pos / neg) if neg != 0 else 100
    return {"MFI": out}
