"""Indikator MT5 untuk server (Tahap 8): hasil sama dengan frontend/src/indicators/mt5 dan CSV emas MT5."""
from __future__ import annotations

from . import _billwilliams, _oscillator, _trend, _volume
from ._schema import SPECS, normalize_inputs, spec_of

_IMPL = {
    "MT5_MA": _trend.ma_, "MT5_BANDS": _trend.bands, "MT5_ICHIMOKU": _trend.ichimoku,
    "MT5_RSI": _oscillator.rsi, "MT5_MACD": _oscillator.macd, "MT5_STOCH": _oscillator.stoch, "MT5_ATR": _oscillator.atr,
    "MT5_VOLUMES": _volume.volumes,
    "MT5_ALLIGATOR": _billwilliams.alligator,
}

__all__ = ["compute", "SPECS", "spec_of", "normalize_inputs"]


def compute(type: str, bars: list[dict], inputs: dict) -> dict[str, list[float | None]]:
    """bars `{o,h,l,c,v}` urut lama ke baru; keluaran per buffer sepanjang len(bars)+horizon (seperti TS)."""
    spec = spec_of(type)
    if spec is None or type not in _IMPL:
        raise ValueError(f"indikator MT5 tidak dikenal atau belum diport: {type}")
    return _IMPL[type](bars, normalize_inputs(spec, inputs))
