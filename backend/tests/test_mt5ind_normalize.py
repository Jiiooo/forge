"""Tabel bersama shared/normalize_cases.json (sama dengan Vitest normalize.test.ts)."""
import json
from pathlib import Path

import pytest

from tradedesk.mt5ind import normalize_inputs, spec_of

CASES = json.loads((Path(__file__).resolve().parents[2] / "shared" / "normalize_cases.json").read_text(encoding="utf-8"))


def _decode(v):
    if isinstance(v, dict):
        if list(v) == ["$num"]:
            return float(v["$num"])
        return {k: _decode(x) for k, x in v.items()}
    return v


def test_jumlah_kasus():
    assert len(CASES) >= 30
    assert sum(1 for c in CASES if ".5" in c.get("note", "")) >= 4


@pytest.mark.parametrize("c", CASES, ids=lambda c: f"{c['type']}:{c.get('note', '')}")
def test_normalize(c):
    out = normalize_inputs(spec_of(c["type"]), _decode(c["raw"]))
    assert out == c["expected"]
    for k, v in out.items():  # bool/int tidak boleh tertukar tipe
        assert type(v) is type(c["expected"][k])
