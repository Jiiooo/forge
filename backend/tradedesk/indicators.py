"""Indikator murni untuk alert indikator (Tahap 5, T5-6): SMA, EMA, dan RSI Wilder dari daftar close.

Semua fungsi mengembalikan nilai di bar terakhir, atau None bila data belum cukup. Tanpa ketergantungan lain.
"""
from __future__ import annotations

from typing import Sequence

INDICATORS = ("rsi", "sma", "ema")


def sma(closes: Sequence[float], n: int) -> float | None:
    if n < 1 or len(closes) < n:
        return None
    return sum(closes[-n:]) / n


def ema(closes: Sequence[float], n: int) -> float | None:
    """EMA(n) dengan bibit SMA dari n close pertama, lalu alpha = 2/(n+1)."""
    if n < 1 or len(closes) < n:
        return None
    value = sum(closes[:n]) / n
    alpha = 2.0 / (n + 1)
    for c in closes[n:]:
        value += alpha * (c - value)
    return value


def rsi(closes: Sequence[float], n: int) -> float | None:
    """RSI Wilder(n): rata-rata awal sederhana dari n perubahan pertama, lalu perataan Wilder."""
    if n < 1 or len(closes) < n + 1:
        return None
    gain = loss = 0.0
    for i in range(1, n + 1):
        d = closes[i] - closes[i - 1]
        gain += max(d, 0.0)
        loss += max(-d, 0.0)
    gain /= n
    loss /= n
    for i in range(n + 1, len(closes)):
        d = closes[i] - closes[i - 1]
        gain = (gain * (n - 1) + max(d, 0.0)) / n
        loss = (loss * (n - 1) + max(-d, 0.0)) / n
    if loss == 0:
        return 100.0 if gain > 0 else 50.0
    return 100.0 - 100.0 / (1.0 + gain / loss)


def compute(ind: str, closes: Sequence[float], n: int) -> float | None:
    return {"rsi": rsi, "sma": sma, "ema": ema}[ind](closes, n)
