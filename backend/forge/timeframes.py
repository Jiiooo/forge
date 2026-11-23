"""Daftar timeframe resmi MT5: satu sumber `shared/timeframes.json` (dibaca juga frontend)."""
import json
from pathlib import Path

PATH = Path(__file__).resolve().parents[2] / "shared" / "timeframes.json"
_DOC = json.loads(PATH.read_text(encoding="utf-8"))
_ROWS = _DOC["timeframes"]

TIMEFRAMES: tuple[str, ...] = tuple(r["name"] for r in _ROWS)
# MN1 = kalender (bulan tidak sama panjang); untuk batas celah dipakai 31 hari.
_MS: dict[str, int] = {r["name"]: (r["ms"] if r["ms"] is not None else 31 * 86_400_000) for r in _ROWS}
TF_MS = _MS


MIN_MS = 60_000
DAY_MS = 86_400_000
# Batas TF kustom (T17-2): M<n> 1..1439, H<n> 1..23, D<n> 2..7.
_CUSTOM_RANGE = {"M": (1, 1439), "H": (1, 23), "D": (2, 7)}
_UNIT_MS = {"M": MIN_MS, "H": 3_600_000, "D": DAY_MS}
_OFFICIAL_MS = {v for v in _MS.values() if v < DAY_MS}   # D7 sengaja boleh: sejajar epoch, beda dengan W1
# TF resmi yang boleh jadi sumber penggabungan (MN1 kalender, W1 tidak membagi hari).
_SOURCES = sorted(((v, k) for k, v in _MS.items() if k[0] in "MH" and k != "MN1"), reverse=True)
MAX_SOURCE_BARS = 100_000   # lebih dari ini: minta pengguna memilih TF lain


def parse_custom(tf: object) -> tuple[str, int] | None:
    """('M', 45) untuk 'M45'; None bila bukan TF kustom sah (resmi, di luar batas, atau durasinya sama dengan TF resmi)."""
    if not isinstance(tf, str) or tf in _MS or len(tf) < 2 or tf[0] not in _CUSTOM_RANGE:
        return None
    digits = tf[1:]
    if not digits.isascii() or not digits.isdigit() or digits[0] == "0":
        return None
    n = int(digits)
    lo, hi = _CUSTOM_RANGE[tf[0]]
    if not lo <= n <= hi or n * _UNIT_MS[tf[0]] in _OFFICIAL_MS:
        return None
    return tf[0], n


def is_custom(tf: object) -> bool:
    return parse_custom(tf) is not None


def is_valid(tf: object) -> bool:
    """TF resmi atau TF kustom sah."""
    return isinstance(tf, str) and (tf in _MS or parse_custom(tf) is not None)


def tf_ms(tf: str) -> int:
    if tf in _MS:
        return _MS[tf]
    c = parse_custom(tf)
    if c is None:
        raise KeyError(tf)
    return c[1] * _UNIT_MS[c[0]]


def source_tf(tf: str) -> str:
    """TF resmi terbesar yang membagi habis durasi TF kustom (D<n> selalu dari D1)."""
    c = parse_custom(tf)
    if c is None:
        raise KeyError(tf)
    if c[0] == "D":
        return "D1"
    dur = tf_ms(tf)
    for ms, name in _SOURCES:
        if dur % ms == 0:
            return name
    return "M1"   # tak tercapai: M1 membagi semua menit


def tf_error_text() -> str:
    return (f"Timeframe tidak dikenal. Pilih salah satu: {tf_list_text()}, atau buat sendiri "
            "(menit 1-1439, jam 1-23, hari 2-7), mis. M45, H5, D2.")


def tf_list_text() -> str:
    return ", ".join(TIMEFRAMES)
