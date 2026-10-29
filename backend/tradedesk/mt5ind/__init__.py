"""Indikator MT5 untuk server (Tahap 8): hasil sama dengan frontend/src/indicators/mt5 dan CSV emas MT5."""
from __future__ import annotations

from . import _billwilliams, _oscillator, _trend, _volume
from ._schema import SPECS, normalize_inputs, spec_of

_IMPL = {
    "MT5_MA": _trend.ma_, "MT5_BANDS": _trend.bands, "MT5_ICHIMOKU": _trend.ichimoku,
    "MT5_AMA": _trend.ama, "MT5_ADX": _trend.adx, "MT5_ADXW": _trend.adxw, "MT5_DEMA": _trend.dema, "MT5_TEMA": _trend.tema,
    "MT5_ENVELOPES": _trend.envelopes, "MT5_FRAMA": _trend.frama, "MT5_VIDYA": _trend.vidya, "MT5_STDDEV": _trend.stddev, "MT5_SAR": _trend.sar,
    "MT5_RSI": _oscillator.rsi, "MT5_MACD": _oscillator.macd, "MT5_STOCH": _oscillator.stoch, "MT5_ATR": _oscillator.atr,
    "MT5_BEARS": _oscillator.bears, "MT5_BULLS": _oscillator.bulls, "MT5_CHAIKIN": _oscillator.chaikin, "MT5_CCI": _oscillator.cci,
    "MT5_DEMARKER": _oscillator.demarker, "MT5_FORCE": _oscillator.force, "MT5_MOMENTUM": _oscillator.momentum, "MT5_OSMA": _oscillator.osma,
    "MT5_RVI": _oscillator.rvi, "MT5_TRIX": _oscillator.trix, "MT5_WPR": _oscillator.wpr,
    "MT5_VOLUMES": _volume.volumes, "MT5_AD": _volume.ad, "MT5_OBV": _volume.obv, "MT5_MFI": _volume.mfi,
    "MT5_ALLIGATOR": _billwilliams.alligator, "MT5_AO": _billwilliams.ao, "MT5_AC": _billwilliams.ac,
    "MT5_FRACTALS": _billwilliams.fractals, "MT5_GATOR": _billwilliams.gator, "MT5_BWMFI": _billwilliams.bwmfi,
}

__all__ = ["compute", "SPECS", "spec_of", "normalize_inputs"]


def compute(type: str, bars: list[dict], inputs: dict) -> dict[str, list[float | None]]:
    """bars `{o,h,l,c,v}` urut lama ke baru; keluaran per buffer sepanjang len(bars)+horizon (seperti TS)."""
    spec = spec_of(type)
    if spec is None or type not in _IMPL:
        raise ValueError(f"indikator MT5 tidak dikenal atau belum diport: {type}")
    return _IMPL[type](bars, normalize_inputs(spec, inputs))
