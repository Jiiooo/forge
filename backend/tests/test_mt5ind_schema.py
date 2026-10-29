"""Skema mt5ind dari shared/mt5_specs.json + kontrak compute (panjang keluaran, buffer, galat)."""
import pytest

from tradedesk.mt5ind import SPECS, _IMPL, compute, normalize_inputs, spec_of

BARS = [{"o": 1 + 0.01 * t, "h": 1.5 + 0.01 * t + (t % 3) * 0.02, "l": 0.5 + 0.01 * t, "c": 1 + 0.01 * t + (t % 5) * 0.01, "v": 100 + t % 7}
        for t in range(120)]


def test_spec_dimuat():
    assert len(SPECS) == 38
    assert spec_of("MT5_MA")["inputs"][0]["key"] == "period"
    assert spec_of("NOPE") is None


def test_semua_spec_terport_punya_skema():
    assert set(_IMPL) <= set(SPECS)


@pytest.mark.parametrize("type_", sorted(_IMPL))
def test_kontrak_compute(type_):
    spec = SPECS[type_]
    defaults = {d["key"]: d["default"] for d in spec["inputs"]}
    assert normalize_inputs(spec, {}) == defaults
    out = compute(type_, BARS, {})
    assert set(out) == {b["key"] for b in spec["buffers"]}
    lens = {len(v) for v in out.values()}
    assert len(lens) == 1
    n = lens.pop()
    kind = spec.get("horizon_kind")
    if kind is None:
        assert n == len(BARS)
    elif kind.startswith("input:"):
        assert n == len(BARS) + max(0, defaults[kind[6:]])
    else:  # custom: Alligator = shift terbesar
        assert n == len(BARS) + max(0, *(defaults[k] for k in ("jawShift", "teethShift", "lipsShift")))


def test_tipe_tak_dikenal():
    with pytest.raises(ValueError):
        compute("MT5_NOPE", BARS, {})
