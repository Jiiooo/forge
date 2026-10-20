"""Tes cockpit multi-akun (T5-8): preview risiko lintas akun, bar risiko terbuka, CSRF route pengubah."""
from __future__ import annotations

import time

import pytest

import tradedesk.api as api_mod
from test_trade_api import H, PASSWORD, make_env


def prime(client, handles, accounts, confirm=("XAUUSD",)):
    """Tunggu akun sehat + snapshot akun tersedia; konfirmasi peta simbol di akun yang ditunjuk."""
    for acc in accounts:
        for _ in range(150):
            handles[acc].core.poll()
            if client.get("/api/account-snapshot", params={"account_id": acc}).status_code == 200:
                break
            time.sleep(0.02)
        else:
            raise AssertionError(f"snapshot {acc} tidak datang")
    for acc in confirm and accounts:
        r = client.put(f"/api/symbol-map/{acc}", json={"rows": [{"broker_symbol": "XAUUSD", "canonical": "XAUUSD"}]},
                       headers=H)
        assert r.status_code == 200, r.text


@pytest.fixture
def env(tmp_path):
    client, handles = make_env(tmp_path, {"d1": 0, "d2": 0, "real1": 2})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        for _ in range(150):
            states = {a["id"]: a["health"]["state"] for a in client.get("/api/accounts").json()}
            if all(s == "HEALTHY" for s in states.values()):
                break
            time.sleep(0.02)
        prime(client, handles, ["d1", "d2"])
        yield client, handles


IDEA = {"canonical": "XAUUSD", "side": "buy", "entry_type": "market", "sl": 4170.0, "tp": 4200.0, "risk": {"pct": 1.01}}  # entry = ask (sedikit di atas 4180): 1% jatuh ke 0.09 lot


def preview(client, **over):
    body = {**IDEA, **over}
    return client.post("/api/cockpit/preview", json=body, headers=H)


def rows(r):
    assert r.status_code == 200, r.text
    return {a["account_id"]: a for a in r.json()["accounts"]}


def test_confirmed_map_gives_lot_and_margin(env):
    client, _ = env
    d1 = rows(preview(client))["d1"]
    assert d1["blocked"] is None and d1["broker_symbol"] == "XAUUSD"
    assert d1["lot"] == pytest.approx(0.1) and d1["risk_usd"] == pytest.approx(100.0, rel=0.01)
    assert d1["margin"] > 0 and d1["free_margin_after"] == pytest.approx(10000 - d1["margin"], abs=0.5)
    assert d1["spread_points"] is not None and d1["entry"] > 4000


def test_unconfirmed_map_is_blocked(env):
    client, _ = env
    # real1 tidak punya peta; d1 dibuang petanya ke simbol lain
    r = rows(preview(client, canonical="EURUSD"))
    assert r["d1"]["blocked"] == "peta simbol belum dikonfirmasi"


def test_real_account_is_blocked(env):
    client, _ = env
    r = rows(preview(client))["real1"]
    assert r["blocked"] and "REAL" in r["blocked"].upper() or "diblokir" in r["blocked"]
    assert r["lot"] is None


def test_unhealthy_account_is_blocked(env):
    client, _ = env
    from tradedesk.protocol import State
    app_sup = client.app.state.sup
    app_sup.accounts["d2"].state = State.RESTARTING
    r = rows(preview(client))["d2"]
    assert r["blocked"].startswith("akun tidak siap")


def test_lot_floors_to_step_and_respects_max_lot(env):
    client, _ = env
    # 0.37% dari 10000 = 37 → 0.037 lot → turun ke 0.03? (step 0.01 → 0.03)
    d1 = rows(preview(client, risk={"pct": 0.37}))["d1"]
    assert d1["lot"] == pytest.approx(0.03) and d1["risk_usd"] <= 37.0
    client.put("/api/trade-settings/d1", json={"max_lot": 0.05}, headers=H)
    assert rows(preview(client))["d1"]["lot"] == pytest.approx(0.05)
    assert rows(preview(client))["d2"]["lot"] == pytest.approx(0.1)


def test_usd_risk_converted_per_account_balance(env):
    client, _ = env
    d1 = rows(preview(client, risk={"usd": 50.5}))["d1"]  # balance 10000 → 0.505% → 0.05 lot
    assert d1["lot"] == pytest.approx(0.05) and d1["risk_pct_real"] == pytest.approx(0.5, abs=0.02)


def test_risk_below_min_lot_is_blocked(env):
    client, _ = env
    d1 = rows(preview(client, risk={"usd": 5}))["d1"]  # 0.005 lot < 0.01
    assert d1["blocked"] == "risiko terlalu kecil untuk lot minimum" and d1["lot"] is None


def test_wrong_side_sl_is_blocked(env):
    client, _ = env
    d1 = rows(preview(client, sl=4170.0, side="sell", tp=4150.0))["d1"]  # SELL dengan SL di bawah entry
    assert d1["blocked"] and "SL" in d1["blocked"]
    d1 = rows(preview(client, tp=4100.0))["d1"]  # BUY dengan TP di bawah entry
    assert d1["blocked"] and "TP" in d1["blocked"]


def test_limit_entry_used(env):
    client, _ = env
    d1 = rows(preview(client, entry_type="limit", entry=4150.0, sl=4140.0, tp=4170.0))["d1"]
    assert d1["entry"] == 4150.0 and d1["lot"] == pytest.approx(0.1)


def test_slow_account_does_not_hold_others(env, monkeypatch):
    client, handles = env
    monkeypatch.setattr(api_mod, "COCKPIT_ACCOUNT_TIMEOUT_S", 0.4)
    real_send = handles["d2"].send
    handles["d2"].send = lambda cmd: None if type(cmd).__name__ == "CalcRisk" else real_send(cmd)
    t0 = time.monotonic()
    r = rows(preview(client))
    assert time.monotonic() - t0 < 3
    assert r["d1"]["lot"] == pytest.approx(0.1)
    assert r["d2"]["blocked"] and "waktu habis" in r["d2"]["blocked"]


def test_preview_creates_no_commands(env):
    client, handles = env
    assert preview(client).status_code == 200
    for acc in ("d1", "d2"):
        assert client.get("/api/commands", params={"account_id": acc}).json() == []
        assert getattr(handles[acc].fake, "sent", []) == []


def test_preview_requires_session_and_csrf(env, tmp_path):
    client, _ = env
    assert client.post("/api/cockpit/preview", json=IDEA).status_code == 403
    assert client.post("/api/cockpit/preview", json=IDEA, headers={"X-TradeDesk": "0"}).status_code == 403
    client.cookies.clear()
    assert client.post("/api/cockpit/preview", json=IDEA, headers=H).status_code == 401
    assert client.get("/api/cockpit/open-risk").status_code == 401


@pytest.mark.parametrize("bad", [{"side": "x"}, {"sl": -1}, {"risk": {"pct": 1, "usd": 2}}, {"risk": {"pct": 150}},
                                 {"entry_type": "limit"}, {"canonical": "bad name"}])
def test_preview_validates_body(env, bad):
    client, _ = env
    assert preview(client, **bad).status_code == 422


@pytest.mark.parametrize("method,path,body", [
    ("put", "/api/symbol-map/d1", {"rows": [{"broker_symbol": "XAUUSD", "canonical": "X"}]}),
    ("put", "/api/watchlist/d1", {"symbols": ["XAUUSD"]}),
    ("put", "/api/settings/ui", {"a": 1}),
    ("post", "/api/accounts/d1/retry", {}),
])
def test_other_mutating_routes_require_csrf_header(env, method, path, body):
    client, _ = env
    assert client.request(method.upper(), path, json=body).status_code == 403
    assert client.request(method.upper(), path, json=body, headers=H).status_code == 200


def test_open_risk_sums_positions_and_flags_no_sl(env):
    from types import SimpleNamespace
    client, handles = env
    fake = handles["d1"].fake
    fake.positions = [
        SimpleNamespace(ticket=1, symbol="XAUUSD", type=0, volume=0.1, price_open=4180.0, price_current=4180.0,
                        sl=4170.0, tp=0.0, swap=0.0, profit=0.0, time_msc=1_792_000_000_000 + 7200_000,
                        comment="", magic=0),
        SimpleNamespace(ticket=2, symbol="XAUUSD", type=0, volume=0.1, price_open=4180.0, price_current=4180.0,
                        sl=0.0, tp=0.0, swap=0.0, profit=0.0, time_msc=1_792_000_000_000 + 7200_000,
                        comment="", magic=0),
    ]
    for _ in range(150):
        handles["d1"].core.poll()
        if client.get("/api/positions", params={"account_id": "d1"}).json():
            break
        time.sleep(0.02)
    d1 = {a["account_id"]: a for a in client.get("/api/cockpit/open-risk").json()["accounts"]}["d1"]
    assert d1["risk_usd"] == pytest.approx(100.0, rel=0.01) and d1["no_sl_count"] == 1
    assert any(i["no_sl"] and i["risk_usd"] is None for i in d1["items"])
