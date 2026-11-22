"""Strategi contoh: SMA cepat memotong SMA lambat. SL/TP = kelipatan ATR (rata-rata sederhana True Range).

Silang naik (cepat dari ≤ lambat menjadi > lambat pada bar tutup terakhir) → buy; silang turun → sell.
Satu sisi per bot: bila ada posisi/order berlawanan milik bot, tidak membuka yang baru (penutupan otomatis
bukan bagian strategi ini). Entry market; SL/TP dihitung dari close bar terakhir.
"""
from __future__ import annotations

from . import Context, Intent, Strategy, StrategyError, register


def _num(params: dict, key: str, lo: float, hi: float, integer: bool = False) -> float:
    v = params.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi or (integer and int(v) != v):
        raise StrategyError(f"Parameter {key} harus {'bilangan bulat ' if integer else 'angka '}{lo:g}–{hi:g}")
    return int(v) if integer else float(v)


def sma(values: list[float], n: int, end: int) -> float:
    """Rata-rata n nilai yang berakhir di indeks `end` (eksklusif)."""
    return sum(values[end - n:end]) / n


def atr(bars: list[dict], n: int) -> float | None:
    """Rata-rata sederhana True Range n bar terakhir; butuh n+1 bar."""
    if len(bars) < n + 1:
        return None
    trs = []
    for i in range(len(bars) - n, len(bars)):
        b, prev_c = bars[i], bars[i - 1]["c"]
        trs.append(max(b["h"] - b["l"], abs(b["h"] - prev_c), abs(b["l"] - prev_c)))
    return sum(trs) / n


@register
class SmaCross(Strategy):
    name = "sma_cross"
    defaults = {"fast": 9, "slow": 21, "atr": 14, "sl_atr": 1.5, "tp_atr": 3.0}

    @classmethod
    def validate(cls, params: dict) -> dict:
        params = {k: v for k, v in params.items() if k != "risk_pct"}   # bot lama (< T6-4b): ukuran order kini dari batas bot
        p = {k: params[k] for k in cls.defaults if k in params}
        unknown = set(params) - set(cls.defaults)
        if unknown:
            raise StrategyError(f"Parameter tidak dikenal: {sorted(unknown)}")
        out = {"fast": _num(p, "fast", 2, 500, True), "slow": _num(p, "slow", 3, 1000, True),
               "atr": _num(p, "atr", 2, 200, True), "sl_atr": _num(p, "sl_atr", 0.1, 20),
               "tp_atr": _num(p, "tp_atr", 0, 40)}
        if out["fast"] >= out["slow"]:
            raise StrategyError("fast harus lebih kecil dari slow")
        return out

    def min_bars(self) -> int:
        return max(self.params["slow"] + 1, self.params["atr"] + 1)

    def on_bar(self, ctx: Context, bars: list[dict]) -> list[Intent]:
        p = self.params
        if len(bars) < self.min_bars():
            return []
        closes = [b["c"] for b in bars]
        n = len(closes)
        f_now, s_now = sma(closes, p["fast"], n), sma(closes, p["slow"], n)
        f_prev, s_prev = sma(closes, p["fast"], n - 1), sma(closes, p["slow"], n - 1)
        if f_prev <= s_prev and f_now > s_now:
            side = "buy"
        elif f_prev >= s_prev and f_now < s_now:
            side = "sell"
        else:
            return []
        if ctx.open_sides - {side}:
            return []                       # satu sisi per bot
        a = atr(bars, p["atr"])
        if a is None or a <= 0:
            return []
        c = closes[-1]
        sign = 1 if side == "buy" else -1
        tp = c + sign * p["tp_atr"] * a if p["tp_atr"] > 0 else None
        return [Intent(side=side, sl=c - sign * p["sl_atr"] * a, tp=tp)]      # ukuran order: limits.risk_pct bot (BotRunner)
