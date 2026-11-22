"""Pembantu bersama: applied price, SMA/EMA/SMMA/LWMA, shift. Port baris per baris dari frontend/src/indicators/mt5/common.ts."""
from __future__ import annotations

import math

Series = list  # list[float | None]


def applied_price(bars: list[dict], kind: str) -> list[float]:
    if kind == "OPEN":
        return [b["o"] for b in bars]
    if kind == "HIGH":
        return [b["h"] for b in bars]
    if kind == "LOW":
        return [b["l"] for b in bars]
    if kind == "MEDIAN":
        return [(b["h"] + b["l"]) / 2 for b in bars]
    if kind == "TYPICAL":
        return [(b["h"] + b["l"] + b["c"]) / 3 for b in bars]
    if kind == "WEIGHTED":
        return [(b["h"] + b["l"] + 2 * b["c"]) / 4 for b in bars]
    return [b["c"] for b in bars]


def _first_valid(x: Series) -> int:
    for i, v in enumerate(x):
        if v is not None:
            return i
    return len(x)


def sma(x: Series, p: int) -> Series:
    out: Series = [None] * len(x)
    f = _first_valid(x)
    s = 0.0
    for i in range(f, len(x)):
        s += x[i]
        if i - f >= p:
            s -= x[i - p]
        if i - f >= p - 1:
            out[i] = s / p
    return out


def ema(x: Series, p: int) -> Series:
    """EMA dengan bibit SMA(p) di bar ke-p pertama yang valid."""
    out: Series = [None] * len(x)
    f = _first_valid(x)
    if len(x) - f < p:
        return out
    k = 2 / (p + 1)
    prev = 0.0
    for i in range(f, f + p):
        prev += x[i]
    prev /= p
    out[f + p - 1] = prev
    for i in range(f + p, len(x)):
        prev = x[i] * k + prev * (1 - k)
        out[i] = prev
    return out


def smma(x: Series, p: int) -> Series:
    """SMMA (Wilder): bibit SMA(p), lalu (prev*(p-1)+x)/p."""
    out: Series = [None] * len(x)
    f = _first_valid(x)
    if len(x) - f < p:
        return out
    prev = 0.0
    for i in range(f, f + p):
        prev += x[i]
    prev /= p
    out[f + p - 1] = prev
    for i in range(f + p, len(x)):
        prev = (prev * (p - 1) + x[i]) / p
        out[i] = prev
    return out


def lwma(x: Series, p: int) -> Series:
    out: Series = [None] * len(x)
    f = _first_valid(x)
    wsum = (p * (p + 1)) / 2
    for i in range(f + p - 1, len(x)):
        s = 0.0
        for k in range(p):
            s += x[i - k] * (p - k)
        out[i] = s / wsum
    return out


def ma(x: Series, p: int, method: str) -> Series:
    if method == "EMA":
        return ema(x, p)
    if method == "SMMA":
        return smma(x, p)
    if method == "LWMA":
        return lwma(x, p)
    return sma(x, p)


def shift_series(x: Series, k: int, horizon: int) -> Series:
    """Baris t = x[t - k] (k>0 ke masa depan). Keluaran sepanjang n + horizon."""
    n = len(x)
    out: Series = [None] * (n + horizon)
    for t in range(n + horizon):
        s = t - k
        if 0 <= s < n:
            out[t] = x[s]
    return out


def horizon_of(*shifts: int) -> int:
    return max(0, *shifts)


def div(a: float, b: float) -> float:
    """Pembagian float ala JS: bagi nol memberi inf/nan, bukan ZeroDivisionError."""
    try:
        return a / b
    except ZeroDivisionError:
        if a == 0 or a != a:
            return math.nan
        return math.inf if (a > 0) == (math.copysign(1.0, b) > 0) else -math.inf
