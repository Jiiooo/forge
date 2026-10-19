"""Tes penyimpanan sesi replay (Tahap 4 T4): upsert idempoten, daftar ringan, detail, hapus, sesi + CSRF, 422."""
from __future__ import annotations

import time

import pytest

from tradedesk import replay_store as rs
from test_drawings import PASSWORD, make_app

H = {"X-TradeDesk": "1"}
TRADE = {"id": "t1", "side": "buy", "lot": 0.1, "open": 100.0, "close": 101.0, "pl": 10.0, "reason": "manual"}


def body(sid="sess0001", acc="ex1", **over):
    return {"id": sid, "account_id": acc, "symbol": "BTCUSD", "tf": "M15", "start_ms": 1_000, "end_ms": 5_000,
            "trades": [TRADE], "result": 10.0, "win_rate": 100.0, "summary": {"n": 1, "pf": None, "dd": 0}, **over}


@pytest.fixture
def api(tmp_path):
    client = make_app(tmp_path, {"ex1": 0, "ic1": 0})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        yield client


def test_routes_require_session_and_csrf(tmp_path):
    client = make_app(tmp_path, {"ex1": 0})
    with client:
        assert client.get("/api/replay-sessions?account_id=ex1").status_code == 401
        assert client.post("/api/replay-sessions", json=body(), headers=H).status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert client.post("/api/replay-sessions", json=body()).status_code == 403
        assert client.delete("/api/replay-sessions/sess0001?account_id=ex1").status_code == 403


def test_upsert_same_id_overwrites_without_duplicating(api):
    first = api.post("/api/replay-sessions", json=body(), headers=H).json()
    assert first["trades"] == [TRADE] and first["summary"]["n"] == 1
    again = api.post("/api/replay-sessions", json=body(result=25.0, trades=[TRADE, TRADE], end_ms=9_000), headers=H).json()
    assert again["created_at"] == first["created_at"] and again["result"] == 25.0 and len(again["trades"]) == 2
    lst = api.get("/api/replay-sessions?account_id=ex1").json()
    assert len(lst) == 1 and lst[0]["n_trades"] == 2 and "trades" not in lst[0] and lst[0]["end_ms"] == 9_000


def test_list_per_account_newest_first_and_detail_delete(api):
    for i in range(3):
        assert api.post("/api/replay-sessions", json=body(sid=f"sess000{i}"), headers=H).status_code == 200
        time.sleep(0.005)
    api.post("/api/replay-sessions", json=body(sid="other001", acc="ic1"), headers=H)
    ids = [r["id"] for r in api.get("/api/replay-sessions?account_id=ex1").json()]
    assert ids == ["sess0002", "sess0001", "sess0000"]
    assert [r["id"] for r in api.get("/api/replay-sessions?account_id=ic1").json()] == ["other001"]
    assert len(api.get("/api/replay-sessions?account_id=ex1&limit=2").json()) == 2
    d = api.get("/api/replay-sessions/sess0001").json()
    assert d["trades"] == [TRADE] and d["symbol"] == "BTCUSD"
    assert api.get("/api/replay-sessions/nosuch01").status_code == 404
    assert api.delete("/api/replay-sessions/sess0001", params={"account_id": "ic1"}, headers=H).json() == {"deleted": False}
    assert api.delete("/api/replay-sessions/sess0001", params={"account_id": "ex1"}, headers=H).json() == {"deleted": True}
    assert api.get("/api/replay-sessions/sess0001").status_code == 404


def test_id_of_other_account_is_409(api):
    api.post("/api/replay-sessions", json=body(), headers=H)
    assert api.post("/api/replay-sessions", json=body(acc="ic1"), headers=H).status_code == 409


@pytest.mark.parametrize("over", [
    {"id": "bad id!"}, {"symbol": ""}, {"tf": "X9"}, {"start_ms": "1"}, {"end_ms": 10, "start_ms": 20}, {"trades": []},
    {"trades": [TRADE] * (rs.MAX_TRADES + 1)}, {"trades": ["x"]}, {"result": "10"}, {"result": True}, {"win_rate": 101},
    {"win_rate": -1}, {"summary": [1]},
])
def test_validation_422(api, over):
    assert api.post("/api/replay-sessions", json=body(**over), headers=H).status_code == 422


def test_unknown_account_404(api):
    assert api.post("/api/replay-sessions", json=body(acc="nope"), headers=H).status_code == 404


def test_body_size_limit(api):
    big = [{**TRADE, "note": "x" * 1000}] * 400            # ±400 KB
    assert api.post("/api/replay-sessions", json=body(trades=big), headers=H).status_code == 422
    assert api.get("/api/replay-sessions?account_id=ex1").json() == []
