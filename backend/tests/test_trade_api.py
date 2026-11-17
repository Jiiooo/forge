"""Tes route trading (Tahap 2 T3): sesi, header CSRF, blokir non-demo, validasi, batas lot, idempotensi (D6),
resolve UNKNOWN, one-click hanya demo (D1), snapshot dan riwayat."""
from __future__ import annotations

import json
import queue
import time

import pytest
from fastapi.testclient import TestClient

from fake_mt5 import FakeMT5
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.orders import CommandStore, Outcome
from tradedesk.registry import Registry
from tradedesk.worker import WorkerCore

ORIGIN = "http://127.0.0.1:8000"
PASSWORD = "rahasia-aman"
H = {"X-TradeDesk": "1"}
BUY = {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1, "sl": 4100.0, "tp": 4300.0}


class TradingHandle:
    """Worker di dalam proses tes dengan koneksi SQLite sendiri, seperti proses worker nyata."""

    def __init__(self, spec, fake: FakeMT5, db_path) -> None:
        self.evt_q: queue.Queue = queue.Queue()
        self.fake = fake
        self.core = WorkerCore(spec, fake, self.evt_q.put, store=CommandStore(db_path))
        self.core.start()
        self.evt_q.put(self.core.heartbeat())

    def alive(self) -> bool:
        return True

    def kill(self) -> None:
        pass

    def send(self, cmd) -> None:
        self.core.handle(cmd)


def make_env(tmp_path, trade_modes: dict[str, int]):
    accounts = [{"id": acc, "broker": "Exness", "login": 1000 + i, "server": f"S{i}",
                 "terminal_path": str(tmp_path / acc / "terminal64.exe")} for i, acc in enumerate(trade_modes)]
    (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", frontend_dist=tmp_path / "nodist")
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    reg.close()
    handles: dict[str, TradingHandle] = {}

    def spawn(spec):
        fake = FakeMT5(login=spec.login, server=spec.server, trade_mode=trade_modes[spec.id])
        handles[spec.id] = TradingHandle(spec, fake, settings.db_path)
        return handles[spec.id]

    return TestClient(create_app(settings, spawn=spawn), base_url=ORIGIN), handles


@pytest.fixture
def env(tmp_path):
    client, handles = make_env(tmp_path, {"demo1": 0, "real1": 2})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        wait_ready(client)
        yield client, handles


def wait_ready(client, acc="demo1"):
    for _ in range(100):  # supervisor membaca heartbeat pertama di loop latar
        if any(a["id"] == acc and a["health"]["state"] == "HEALTHY" for a in client.get("/api/accounts").json()):
            return
        time.sleep(0.02)
    raise AssertionError("akun tidak siap")


def post_cmd(client, cid="abcd1234", acc="demo1", kind="open", req=None, headers=H):
    return client.post("/api/commands", json={"client_id": cid, "account_id": acc, "kind": kind, "request": req or BUY},
                       headers=headers)


TRADE_ROUTES = [("post", "/api/commands"), ("get", "/api/commands?account_id=demo1"),
                ("post", "/api/commands/abcd1234/resolve"), ("get", "/api/positions?account_id=demo1"),
                ("get", "/api/orders?account_id=demo1"), ("get", "/api/account-snapshot?account_id=demo1"),
                ("get", "/api/history?account_id=demo1&from=1&to=2"), ("get", "/api/symbol-info?account_id=demo1&symbol=X"),
                ("post", "/api/calc"), ("get", "/api/trade-settings/demo1"), ("put", "/api/trade-settings/demo1")]


@pytest.mark.parametrize("method,path", TRADE_ROUTES)
def test_trade_routes_require_session(tmp_path, method, path):
    client, _ = make_env(tmp_path, {"demo1": 0})
    with client:
        assert client.request(method.upper(), path, json={}, headers=H).status_code == 401


@pytest.mark.parametrize("headers", [{}, {"X-TradeDesk": "0"}])
def test_mutating_routes_require_csrf_header(env, headers):
    client, handles = env
    assert post_cmd(client, headers=headers).status_code == 403
    assert client.post("/api/commands/abcd1234/resolve", json={"executed": False}, headers=headers).status_code == 403
    assert client.put("/api/trade-settings/demo1", json={"max_lot": 2}, headers=headers).status_code == 403
    assert getattr(handles["demo1"].fake, "sent", []) == []


def test_csrf_requires_json_content_type(env):
    client, _ = env
    r = client.post("/api/commands", content="client_id=abcd1234", headers={**H, "content-type": "text/plain"})
    assert r.status_code == 403


def test_market_order_end_to_end(env):
    client, handles = env
    r = post_cmd(client)
    assert r.status_code == 200 and r.json()["created"] is True
    fake = handles["demo1"].fake
    assert len(fake.sent) == 1 and fake.sent[0]["comment"] == "td:abcd1234" and fake.sent[0]["deviation"] == 10
    cmds = client.get("/api/commands", params={"account_id": "demo1"}).json()
    assert cmds[0]["client_id"] == "abcd1234" and cmds[0]["status"] == "FILLED"
    for _ in range(100):
        pos = client.get("/api/positions", params={"account_id": "demo1"}).json()
        if pos:
            break
        handles["demo1"].core.poll()
        time.sleep(0.02)
    assert pos[0]["symbol"] == "XAUUSD" and pos[0]["volume"] == 0.1
    assert client.get("/api/account-snapshot", params={"account_id": "demo1"}).json()["balance"] == 10000.0


def test_resend_same_body_returns_existing_and_other_body_is_409(env):
    client, handles = env
    assert post_cmd(client).status_code == 200
    again = post_cmd(client)
    assert again.status_code == 200 and again.json()["created"] is False
    assert len(handles["demo1"].fake.sent) == 1
    r = post_cmd(client, req={**BUY, "side": "sell", "sl": 4300.0, "tp": 4100.0})
    assert r.status_code == 409 and "client_id" in r.json()["detail"]
    assert len(handles["demo1"].fake.sent) == 1


def test_real_account_blocked_at_first_layer(env):
    client, handles = env
    wait_ready(client, "real1")
    for _ in range(100):
        r = post_cmd(client, "real0001", acc="real1")
        if "REAL" in r.json().get("detail", ""):
            break
        time.sleep(0.02)
    assert r.status_code == 403 and "REAL" in r.json()["detail"]
    assert getattr(handles["real1"].fake, "sent", []) == []
    assert client.get("/api/commands", params={"account_id": "real1"}).json() == []


@pytest.mark.parametrize("req,msg", [
    ({**BUY, "volume": 0.015}, "kelipatan"),
    ({**BUY, "sl": 4200.0}, "SL"),
    ({**BUY, "volume": 5.0}, "batas akun"),
    ({**BUY, "magic": 1}, "Field tidak dikenal"),
    ({**BUY, "volume": "0.1"}, "angka"),
    ({k: v for k, v in BUY.items() if k != "symbol"}, "symbol"),
])
def test_validation_errors_are_422_and_nothing_stored(env, req, msg):
    client, handles = env
    r = post_cmd(client, req=req)
    assert r.status_code == 422 and msg in r.json()["detail"]
    assert client.get("/api/commands", params={"account_id": "demo1"}).json() == []


def test_unknown_kind_and_bad_client_id(env):
    client, _ = env
    assert post_cmd(client, kind="hedge").status_code == 422
    assert post_cmd(client, cid="BAD").status_code == 422


def test_lot_limit_follows_trade_settings(env):
    client, _ = env
    assert client.put("/api/trade-settings/demo1", json={"max_lot": 0.05}, headers=H).json()["max_lot"] == 0.05
    r = post_cmd(client)
    assert r.status_code == 422 and "batas akun" in r.json()["detail"]
    assert client.put("/api/trade-settings/demo1", json={"max_lot": 0}, headers=H).status_code == 422
    assert client.put("/api/trade-settings/demo1", json={"deviation": 5.5}, headers=H).status_code == 422


def test_one_click_only_for_demo(env):
    client, _ = env
    wait_ready(client, "real1")
    assert client.put("/api/trade-settings/demo1", json={"one_click": True}, headers=H).json()["one_click"] is True
    r = client.put("/api/trade-settings/real1", json={"one_click": True}, headers=H)
    assert r.status_code == 403 and "demo" in r.json()["detail"]
    assert client.get("/api/trade-settings/real1").json()["one_click"] is False


def test_resolve_only_unknown(env, tmp_path):
    client, handles = env
    store: CommandStore = handles["demo1"].core.store
    store.create("unkn0001", "demo1", "open", BUY, int(time.time() * 1000))
    store.start_sending("unkn0001", int(time.time() * 1000))
    r = client.post("/api/commands/unkn0001/resolve", json={"executed": False}, headers=H)
    assert r.status_code == 422   # masih SENDING
    store.finish("unkn0001", Outcome(None, "x"), int(time.time() * 1000), resolved_by="reconcile")
    r = client.post("/api/commands/unkn0001/resolve", json={"executed": True, "ticket": 55}, headers=H)
    assert r.status_code == 200 and r.json()["command"]["status"] == "FILLED"
    assert r.json()["command"]["resolved_by"] == "user"
    assert client.post("/api/commands/unkn0001/resolve", json={"executed": "ya"}, headers=H).status_code == 422


def test_calc_risk_and_lot_from_percent(env):
    client, _ = env
    r = client.post("/api/calc", json={"account_id": "demo1", "symbol": "XAUUSD", "side": "buy", "price": 4180.0,
                                       "sl": 4170.0, "volume": 0.1}, headers=H)
    assert r.status_code == 200 and r.json()["risk_money"] == 100.0 and r.json()["risk_pct"] == 1.0
    r = client.post("/api/calc", json={"account_id": "demo1", "symbol": "XAUUSD", "side": "buy", "price": 4180.0,
                                       "sl": 4170.0, "risk_pct": 2}, headers=H)
    assert r.json()["volume"] == 0.2
    assert client.post("/api/calc", json={"account_id": "demo1", "symbol": "XAUUSD", "side": "buy", "price": 4180.0,
                                          "sl": 4170.0}, headers=H).status_code == 422


def test_history_range_limits(env):
    client, _ = env
    now = int(time.time() * 1000)
    assert client.get("/api/history", params={"account_id": "demo1", "from": now - 1000, "to": now}).json()["deals"] == []
    r = client.get("/api/history", params={"account_id": "demo1", "from": 0, "to": 91 * 86_400_000})
    assert r.status_code == 422


def test_symbol_info_has_trading_spec(env):
    client, _ = env
    info = client.get("/api/symbol-info", params={"account_id": "demo1", "symbol": "XAUUSD"}).json()
    assert info["volume_step"] == 0.01 and info["filling_mode"] == 2 and info["bid"] > 0
