"""Skema indikator MT5 dari shared/mt5_specs.json (hasil `npm run export-specs`) + normalisasi input ala frontend."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

SPECS_PATH = Path(__file__).resolve().parents[3] / "shared" / "mt5_specs.json"

SPECS: dict[str, dict] = {s["type"]: s for s in json.loads(SPECS_PATH.read_text(encoding="utf-8"))}


def spec_of(type_: str) -> dict | None:
    return SPECS.get(type_)


def _is_number(v: Any) -> bool:
    # bool adalah subkelas int di Python, tetapi bukan angka di JS (typeof 'boolean')
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _js_round(x: float) -> float:
    """Math.round JS: .5 selalu ke arah +tak hingga (banker's rounding Python salah di 2.5 dan -2.5)."""
    return math.floor(x + 0.5)


def _coerce(d: dict, v: Any) -> Any:
    t = d["type"]
    if t == "bool":
        return v if isinstance(v, bool) else d["default"]
    if t == "string":
        return v if isinstance(v, str) and len(v) <= 200 else d["default"]
    if t == "color":
        ok = isinstance(v, str) and len(v) == 7 and v[0] == "#" and all(c in "0123456789abcdefABCDEF" for c in v[1:])
        return v if ok else d["default"]
    if t == "enum":
        return v if isinstance(v, str) and any(o["value"] == v for o in d.get("options", [])) else d["default"]
    if not _is_number(v) or not math.isfinite(v):
        return d["default"]
    x = _js_round(v) if t == "int" else v
    if "min" in d and x < d["min"]:
        return d["default"]
    if "max" in d and x > d["max"]:
        return d["default"]
    return int(x) if t == "int" else x


def normalize_inputs(spec: dict, raw: Any) -> dict[str, Any]:
    r = raw if isinstance(raw, dict) else {}
    return {d["key"]: _coerce(d, r.get(d["key"])) for d in spec["inputs"]}
