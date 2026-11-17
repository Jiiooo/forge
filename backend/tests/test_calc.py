"""T14A-1: /api/calc dengan risk_money, basis equity, isfinite, tepat-satu, dan batas Lot maks (R2, R3)."""
from __future__ import annotations

import random

import pytest

from tests.test_trade_api import H, env  # noqa: F401  (fixture env)

BASE = {"account_id": "demo1", "symbol": "XAUUSD", "side": "buy", "price": 4180.0, "sl": 4170.0}  # 1000 per lot


def calc(client, **kw):
    return client.post("/api/calc", json={**BASE, **kw}, headers=H)


def test_risk_money_mode(env):
    client, _ = env
    r = calc(client, risk_money=250)
    d = r.json()
    assert r.status_code == 200 and d["volume"] == 0.25 and d["risk_money"] == 250.0 and d["risk_pct"] == 2.5
    assert d["loss_per_lot"] == 1000.0 and d["basis"] == "balance" and d["basis_value"] == 10000.0
    assert "capped_by" not in d


def test_basis_equity(env):
    client, handles = env
    handles["demo1"].fake.equity_bonus = 10000.0   # equity 20000, balance 10000
    d = calc(client, risk_pct=1, basis="equity").json()
    assert d["volume"] == 0.2 and d["basis"] == "equity" and d["basis_value"] == 20000.0
    d = calc(client, risk_pct=1).json()
    assert d["volume"] == 0.1 and d["basis"] == "balance"
    assert calc(client, risk_pct=1, basis="margin").status_code == 422


def test_risk_money_over_100_percent_and_too_small(env):
    client, _ = env
    d = calc(client, risk_money=20000).json()
    assert d["volume"] == 0.0 and "100%" in d["note"]
    d = calc(client, risk_money=5).json()
    assert d["volume"] == 0.0 and "lot minimum" in d["note"]


@pytest.mark.parametrize("field", ["volume", "risk_pct", "risk_money", "price", "sl"])
@pytest.mark.parametrize("bad", [float("inf"), float("nan"), True, "1", 0, -1])
def test_non_finite_and_invalid_rejected(env, field, bad):
    client, _ = env
    body = {**BASE, "risk_pct": 1} if field in ("price", "sl") else dict(BASE)
    body[field] = bad
    if field not in ("price", "sl"):
        body.pop("risk_pct", None)
    # httpx menolak NaN/inf di json=, jadi kirim lewat teks JSON mentah
    import json
    raw = json.dumps(body, allow_nan=True)
    r = client.post("/api/calc", content=raw, headers={"Content-Type": "application/json", **H})
    assert r.status_code == 422


def test_exactly_one_mode(env):
    client, _ = env
    assert calc(client).status_code == 422
    assert calc(client, volume=0.1, risk_pct=1).status_code == 422
    assert calc(client, risk_pct=1, risk_money=10).status_code == 422
    assert calc(client, volume=0.1, risk_money=10).status_code == 422
    assert calc(client, risk_pct=101).status_code == 422


def test_capped_by_max_lot(env):
    client, _ = env
    d = calc(client, risk_pct=50).json()          # mentah 5 lot, Lot maks bawaan 1.0
    assert d["volume"] == 1.0 and d["capped_by"] == "max_lot"
    assert d["risk_money"] == 1000.0 and d["risk_pct"] == 10.0 and d["margin"] is not None
    assert client.put("/api/trade-settings/demo1", json={"max_lot": 0.33}, headers=H).status_code == 200
    d = calc(client, risk_money=5000).json()
    assert d["volume"] == 0.33 and d["capped_by"] == "max_lot" and d["risk_money"] == 330.0


def test_capped_by_volume_max(env, monkeypatch):
    client, handles = env
    orig = handles["demo1"].fake.symbol_info

    def info(sym):
        i = orig(sym)
        i.volume_max = 0.5
        return i
    monkeypatch.setattr(handles["demo1"].fake, "symbol_info", info)
    assert client.put("/api/trade-settings/demo1", json={"max_lot": 5}, headers=H).status_code == 200
    d = calc(client, risk_pct=50).json()
    assert d["volume"] == 0.5 and d["capped_by"] == "volume_max"


def test_property_actual_risk_not_above_target(env):
    client, handles = env
    assert client.put("/api/trade-settings/demo1", json={"max_lot": 100}, headers=H).status_code == 200
    rnd = random.Random(14)
    h = handles["demo1"]
    for _ in range(500):
        h.evt_q.put(h.core.heartbeat())   # jaga akun tetap HEALTHY selama loop panjang
        sl_dist = rnd.choice([0.37, 1.0, 2.5, 7.0, 13.3, 40.0])
        target = round(rnd.uniform(3, 900), 2)
        side = rnd.choice(["buy", "sell"])
        sl = 4180.0 - sl_dist if side == "buy" else 4180.0 + sl_dist
        body = {**BASE, "side": side, "sl": round(sl, 2)}
        if rnd.random() < 0.5:
            d = calc(client, **{k: v for k, v in body.items()}, risk_money=target).json() if False else \
                client.post("/api/calc", json={**body, "risk_money": target}, headers=H).json()
        else:
            pct = round(target / 100, 2) or 0.01
            d = client.post("/api/calc", json={**body, "risk_pct": pct}, headers=H).json()
            target = 10000 * pct / 100
        assert "risk_money" in d, (body, target, d)
        assert d["risk_money"] <= target + 0.01, (body, target, d)


def test_legacy_volume_response_fields(env):
    client, _ = env
    d = calc(client, volume=0.1).json()
    for k in ("volume", "risk_money", "risk_pct", "margin", "currency", "note"):
        assert k in d
    assert d["volume"] == 0.1 and "capped_by" not in d
