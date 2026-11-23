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


def is_valid(tf: object) -> bool:
    return isinstance(tf, str) and tf in _MS


def tf_ms(tf: str) -> int:
    return _MS[tf]


def tf_list_text() -> str:
    return ", ".join(TIMEFRAMES)
