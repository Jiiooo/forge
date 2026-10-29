"""Volumes. Port dari volume.ts."""
from __future__ import annotations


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
