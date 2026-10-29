"""Tes emas Python (D7/7B.5): buffer mt5ind = CSV dari terminal MT5 demo pada 1000 bar terakhir tiap file.
Aturan sama dengan frontend golden.test.ts: toleransi 1e-9 x max(1, |nilai MT5|); Chikou boleh kosong satu baris."""
import csv
import gzip
import io
import json
from pathlib import Path

import pytest

from tradedesk.mt5ind import compute

GOLDEN = Path(__file__).resolve().parents[2] / "frontend" / "src" / "indicators" / "mt5" / "__golden__"
TOL = 1e-9
CHECK_LAST = 1000


def _maof(p, method):
    return "MT5_MA", {"period": int(p["ma_period"]), "shift": int(p["ma_shift"]), "method": method, "price": p["applied"]}


def _allig(p):
    return "MT5_ALLIGATOR", {
        "jawPeriod": int(p["jaw_period"]), "jawShift": int(p["jaw_shift"]),
        "teethPeriod": int(p["teeth_period"]), "teethShift": int(p["teeth_shift"]),
        "lipsPeriod": int(p["lips_period"]), "lipsShift": int(p["lips_shift"]),
        "method": p["ma_method"], "price": p["applied"],
    }


# Hanya batch 1; meniru FAMILY di golden.test.ts
FAMILY = {
    "MA_SMA": lambda p: _maof(p, "SMA"), "MA_EMA": lambda p: _maof(p, "EMA"),
    "MA_SMMA": lambda p: _maof(p, "SMMA"), "MA_LWMA": lambda p: _maof(p, "LWMA"),
    "BANDS": lambda p: ("MT5_BANDS", {"period": int(p["period"]), "shift": int(p["shift"]), "deviation": float(p["deviation"]), "price": p["applied"]}),
    "RSI": lambda p: ("MT5_RSI", {"period": int(p["period"]), "price": p["applied"]}),
    "MACD": lambda p: ("MT5_MACD", {"fast": int(p["fast"]), "slow": int(p["slow"]), "signal": int(p["signal"]), "price": p["applied"]}),
    "STOCH": lambda p: ("MT5_STOCH", {"k": int(p["k"]), "d": int(p["d"]), "slowing": int(p["slowing"]), "method": p["ma_method"], "field": p["price_field"]}),
    "ATR": lambda p: ("MT5_ATR", {"period": int(p["period"])}),
    "VOLUMES": lambda p: ("MT5_VOLUMES", {"volume": p["volume"]}),
    "ICHIMOKU": lambda p: ("MT5_ICHIMOKU", {"tenkan": int(p["tenkan"]), "kijun": int(p["kijun"]), "senkouB": int(p["senkou_b"])}),
    "ALLIGATOR": _allig,
}
# Belum diport (T8A-1); dilewati eksplisit. Indikator di luar FAMILY dan SKIPPED membuat tes gagal.
SKIPPED = {
    "BEARS", "BULLS", "CHAIKIN", "CCI", "DEMARKER", "FORCE", "MOMENTUM", "OSMA", "RVI", "TRIX", "WPR", "AD", "MFI", "OBV",
    "AO", "AC", "FRACTALS", "BWMFI", "GATOR", "AMA", "ADX", "ADXW", "DEMA", "TEMA", "ENVELOPES", "FRAMA", "VIDYA", "STDDEV", "SAR",
}


def _parse_params(s):
    return dict(kv.split("=", 1) for kv in s.split(";") if "=" in kv)


def _load(manifest_name, entry):
    with gzip.open(GOLDEN / f"{entry['file']}.gz", "rt", encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(io.StringIO(fh.read())))
    bars = [{"o": float(r["open"]), "h": float(r["high"]), "l": float(r["low"]), "c": float(r["close"]),
             "v": float(r["tick_volume"]), "rv": float(r["real_volume"])} for r in rows]
    cols = [{**c, "params": _parse_params(c["params"])} for c in entry["columns"]]
    values = {c["name"]: [None if r[c["name"]] in ("", None) else float(r[c["name"]]) for r in rows] for c in cols}
    return {"file": entry["file"], "bars": bars, "columns": cols, "values": values}


def _files():
    m = json.loads((GOLDEN / "manifest.json").read_text(encoding="utf-8"))
    return [_load("manifest", e) for e in m["files"]]


def _gator():
    return _load("gator", json.loads((GOLDEN / "gator_manifest.json").read_text(encoding="utf-8")))


FILES = _files()


def _check(f, cols):
    cache = {}
    bad = []
    for c in cols:
        type_, inputs = FAMILY[c["indicator"]](c["params"])
        key = (type_, json.dumps(inputs, sort_keys=True))
        if key not in cache:
            cache[key] = compute(type_, f["bars"], inputs)
        assert c["buffer"] in cache[key], f"{c['name']}: buffer {c['buffer']} tidak ada"
        mine = cache[key][c["buffer"]]
        gold = f["values"][c["name"]]
        n = len(gold)
        missing = 0
        for t in range(n - CHECK_LAST, n):
            g, m = gold[t], mine[t]
            if g is None:
                if m is not None:
                    bad.append(f"{c['name']} t={t}: MT5 kosong, hitung {m}")
                continue
            if m is None:
                missing += 1
                continue
            if abs(m - g) > TOL * max(1.0, abs(g)):
                bad.append(f"{c['name']} t={t}: MT5 {g}, hitung {m}, delta {m - g}")
        if missing > (1 if c["indicator"] == "ICHIMOKU" and c["buffer"] == "CHIKOU" else 0):
            bad.append(f"{c['name']}: {missing} bar MT5 ada nilai, hitung kosong")
    return bad


def test_manifest_lengkap():
    assert len(FILES) == 6
    for f in FILES:
        assert len(f["bars"]) == 2000
        known = {c["indicator"] for c in f["columns"]}
        assert known <= set(FAMILY) | SKIPPED, f"indikator tak terdaftar: {known - set(FAMILY) - SKIPPED}"


@pytest.mark.parametrize("f", FILES, ids=lambda f: f["file"])
def test_cocok_emas(f):
    cols = [c for c in f["columns"] if c["indicator"] in FAMILY]
    assert len(cols) >= 8
    assert _check(f, cols)[:10] == []


def test_alligator_emas_khusus():
    g = _gator()
    cols = [c for c in g["columns"] if c["indicator"] == "ALLIGATOR"]
    assert {c["indicator"] for c in g["columns"]} <= {"ALLIGATOR", "GATOR"}
    assert len(cols) == 3 * 7
    bad = []
    for c in cols:  # GATOR dilewati eksplisit (T8A-1)
        type_, inputs = FAMILY["ALLIGATOR"](c["params"])
        mine = compute(type_, g["bars"], inputs)[c["buffer"]]
        gold = g["values"][c["name"]]
        n = len(gold)
        for t in range(n - CHECK_LAST, n):
            gv, m = gold[t], mine[t]
            if gv is None:
                if m is not None:
                    bad.append(f"{c['name']} t={t}: MT5 kosong, hitung {m}")
            elif m is None or abs(m - gv) > TOL * max(1.0, abs(gv)):
                bad.append(f"{c['name']} t={t}: MT5 {gv}, hitung {m}")
    assert bad[:10] == []
