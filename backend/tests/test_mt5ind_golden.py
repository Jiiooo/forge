"""Tes emas Python (D7/7B.5): buffer mt5ind = CSV dari terminal MT5 demo pada 1000 bar terakhir tiap file.
Aturan identik dengan frontend golden.test.ts: toleransi global 1e-9 x max(1, |nilai MT5|), pengecualian TOL_BY,
AD/OBV dites sebagai bentuk, Chikou boleh kosong satu baris, Gator set E satu baris."""
import csv
import gzip
import io
import json
from pathlib import Path

import pytest

from tradedesk.mt5ind import SPECS, compute

GOLDEN = Path(__file__).resolve().parents[2] / "frontend" / "src" / "indicators" / "mt5" / "__golden__"
TOL = 1e-9
CHECK_LAST = 1000
# Pengecualian per indikator: identik dengan TOL_BY di golden.test.ts (alasan terukur ada di sana).
TOL_BY = {"CCI": 1e-8, "CHAIKIN": 5e-4, "STDDEV": 2e-8}
# Kumulatif: dites sebagai bentuk (selisih terhadap MT5 konstan), seperti OFFSET_INVARIANT di golden.test.ts.
OFFSET_INVARIANT = {"AD", "OBV"}


def _maof(p, method):
    return "MT5_MA", {"period": int(p["ma_period"]), "shift": int(p["ma_shift"]), "method": method, "price": p["applied"]}


def _allig_inputs(p):
    return {
        "jawPeriod": int(p["jaw_period"]), "jawShift": int(p["jaw_shift"]),
        "teethPeriod": int(p["teeth_period"]), "teethShift": int(p["teeth_shift"]),
        "lipsPeriod": int(p["lips_period"]), "lipsShift": int(p["lips_shift"]),
        "method": p["ma_method"], "price": p["applied"],
    }


def _period(t):
    return lambda p: (t, {"period": int(p["period"])})


def _period_price(t):
    return lambda p: (t, {"period": int(p["period"]), "price": p["applied"]})


def _shifted(t):
    return lambda p: (t, {"period": int(p["period"]), "shift": int(p["shift"]), "price": p["applied"]})


def _macd_like(t):
    return lambda p: (t, {"fast": int(p["fast"]), "slow": int(p["slow"]), "signal": int(p["signal"]), "price": p["applied"]})


def _volume(t):
    return lambda p: (t, {"volume": p["volume"]})


FAMILY = {
    "MA_SMA": lambda p: _maof(p, "SMA"), "MA_EMA": lambda p: _maof(p, "EMA"),
    "MA_SMMA": lambda p: _maof(p, "SMMA"), "MA_LWMA": lambda p: _maof(p, "LWMA"),
    "BANDS": lambda p: ("MT5_BANDS", {"period": int(p["period"]), "shift": int(p["shift"]), "deviation": float(p["deviation"]), "price": p["applied"]}),
    "RSI": _period_price("MT5_RSI"),
    "MACD": _macd_like("MT5_MACD"),
    "STOCH": lambda p: ("MT5_STOCH", {"k": int(p["k"]), "d": int(p["d"]), "slowing": int(p["slowing"]), "method": p["ma_method"], "field": p["price_field"]}),
    "ATR": _period("MT5_ATR"),
    "BEARS": _period("MT5_BEARS"),
    "BULLS": _period("MT5_BULLS"),
    "CHAIKIN": lambda p: ("MT5_CHAIKIN", {"fast": int(p["fast"]), "slow": int(p["slow"]), "method": p["ma_method"], "volume": p["volume"]}),
    "CCI": _period_price("MT5_CCI"),
    "DEMARKER": _period("MT5_DEMARKER"),
    "FORCE": lambda p: ("MT5_FORCE", {"period": int(p["period"]), "method": p["ma_method"], "volume": p["volume"]}),
    "MOMENTUM": _period_price("MT5_MOMENTUM"),
    "OSMA": _macd_like("MT5_OSMA"),
    "RVI": _period("MT5_RVI"),
    "TRIX": _period_price("MT5_TRIX"),
    "WPR": _period("MT5_WPR"),
    "AD": _volume("MT5_AD"),
    "MFI": lambda p: ("MT5_MFI", {"period": int(p["period"]), "volume": p["volume"]}),
    "OBV": _volume("MT5_OBV"),
    "AO": lambda p: ("MT5_AO", {}),
    "AC": lambda p: ("MT5_AC", {}),
    "FRACTALS": lambda p: ("MT5_FRACTALS", {}),
    "BWMFI": _volume("MT5_BWMFI"),
    "GATOR": lambda p: ("MT5_GATOR", _allig_inputs(p)),
    "AMA": lambda p: ("MT5_AMA", {"period": int(p["ama_period"]), "fast": int(p["fast"]), "slow": int(p["slow"]), "shift": int(p["shift"]), "price": p["applied"]}),
    "ADX": _period("MT5_ADX"),
    "ADXW": _period("MT5_ADXW"),
    "DEMA": _shifted("MT5_DEMA"),
    "TEMA": _shifted("MT5_TEMA"),
    "ENVELOPES": lambda p: ("MT5_ENVELOPES", {"period": int(p["ma_period"]), "shift": int(p["ma_shift"]), "method": p["ma_method"], "price": p["applied"], "deviation": float(p["deviation"])}),
    "FRAMA": lambda p: ("MT5_FRAMA", {"period": int(p["ma_period"]), "shift": int(p["ma_shift"]), "price": p["applied"]}),
    "VIDYA": lambda p: ("MT5_VIDYA", {"cmo": int(p["cmo_period"]), "ema": int(p["ema_period"]), "shift": int(p["ma_shift"]), "price": p["applied"]}),
    "STDDEV": lambda p: ("MT5_STDDEV", {"period": int(p["ma_period"]), "shift": int(p["ma_shift"]), "method": p["ma_method"], "price": p["applied"]}),
    "SAR": lambda p: ("MT5_SAR", {"step": float(p["step"]), "maximum": float(p["maximum"])}),
    "VOLUMES": _volume("MT5_VOLUMES"),
    "ICHIMOKU": lambda p: ("MT5_ICHIMOKU", {"tenkan": int(p["tenkan"]), "kijun": int(p["kijun"]), "senkouB": int(p["senkou_b"])}),
    "ALLIGATOR": lambda p: ("MT5_ALLIGATOR", _allig_inputs(p)),
}
SKIPPED: set = set()  # semua 38 sudah diport (T8A-1)


def _parse_params(s):
    return dict(kv.split("=", 1) for kv in s.split(";") if "=" in kv)


def _load(entry):
    with gzip.open(GOLDEN / f"{entry['file']}.gz", "rt", encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(io.StringIO(fh.read())))
    bars = [{"o": float(r["open"]), "h": float(r["high"]), "l": float(r["low"]), "c": float(r["close"]),
             "v": float(r["tick_volume"]), "rv": float(r["real_volume"])} for r in rows]
    cols = [{**c, "params": _parse_params(c["params"])} for c in entry["columns"]]
    values = {c["name"]: [None if r[c["name"]] in ("", None) else float(r[c["name"]]) for r in rows] for c in cols}
    return {"file": entry["file"], "bars": bars, "columns": cols, "values": values}


def _files():
    m = json.loads((GOLDEN / "manifest.json").read_text(encoding="utf-8"))
    return [_load(e) for e in m["files"]]


def _gator():
    return _load(json.loads((GOLDEN / "gator_manifest.json").read_text(encoding="utf-8")))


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
        tol = TOL_BY.get(c["indicator"], TOL)
        inv = c["indicator"] in OFFSET_INVARIANT
        off = gold[n - CHECK_LAST] - mine[n - CHECK_LAST] if inv else 0
        for t in range(n - CHECK_LAST, n):
            g = gold[t]
            m = mine[t] if mine[t] is None else mine[t] + off
            if g is None:
                if m is not None:
                    bad.append(f"{c['name']} t={t}: MT5 kosong, hitung {m}")
                continue
            if m is None:
                missing += 1
                continue
            if abs(m - g) > tol * max(1.0, abs(m) if inv else abs(g)):
                bad.append(f"{c['name']} t={t}: MT5 {g}, hitung {m}, delta {m - g}")
        if missing > (1 if c["indicator"] == "ICHIMOKU" and c["buffer"] == "CHIKOU" else 0):
            bad.append(f"{c['name']}: {missing} bar MT5 ada nilai, hitung kosong")
    return bad


def test_manifest_lengkap():
    assert len(FILES) == 6
    assert SKIPPED == set()
    for f in FILES:
        assert len(f["bars"]) == 2000
        known = {c["indicator"] for c in f["columns"]}
        assert known <= set(FAMILY), f"indikator tak terdaftar: {known - set(FAMILY)}"


def test_38_spec_tercakup():
    cols = [c for f in FILES for c in f["columns"]] + _gator()["columns"]
    covered = {FAMILY[c["indicator"]](c["params"])[0] for c in cols}
    assert covered == set(SPECS)


@pytest.mark.parametrize("f", FILES, ids=lambda f: f["file"])
def test_cocok_emas(f):
    cols = [c for c in f["columns"] if c["indicator"] in FAMILY]
    assert len(cols) >= 15
    assert _check(f, cols)[:10] == []


@pytest.mark.parametrize("sset", list("ABCDEFG"))
def test_gator_emas_khusus(sset):
    g = _gator()
    cols = [c for c in g["columns"] if c["name"].startswith(f"{sset}_")]
    assert len(cols) == 7
    bad = []
    for c in cols:
        type_, inputs = FAMILY[c["indicator"]](c["params"])
        mine = compute(type_, g["bars"], inputs)[c["buffer"]]
        gold = g["values"][c["name"]]
        n = len(gold)
        for t in range(n - CHECK_LAST, n):
            gv = gold[t]
            m = mine[t] if t < len(mine) else None
            if gv is None:
                if m is not None:
                    bad.append(f"{c['name']} t={t}: MT5 kosong, hitung {m}")
                continue
            # set E: Lips digeser -1; baris terakhir butuh bar 0 (tak diekspor), seperti Chikou
            if m is None and t == n - 1 and sset == "E" and c["buffer"].startswith("LOWER"):
                continue
            if m is None:
                bad.append(f"{c['name']} t={t}: MT5 {gv}, hitung kosong")
            elif abs(m - gv) > TOL * max(1.0, abs(gv)):
                bad.append(f"{c['name']} t={t}: MT5 {gv}, hitung {m}")
    assert bad[:10] == []
