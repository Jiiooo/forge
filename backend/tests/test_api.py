import json
import queue

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from fake_mt5 import FakeMT5
from tradedesk.api import create_app
from tradedesk.config import Settings
from tradedesk.worker import WorkerCore

ORIGIN = "http://127.0.0.1:5173"


class InProcHandle:
    """Worker di dalam proses tes: WorkerCore + FakeMT5, event lewat queue.Queue."""

    def __init__(self, spec, fake: FakeMT5) -> None:
        self.evt_q: queue.Queue = queue.Queue()
        self.core = WorkerCore(spec, fake, self.evt_q.put)
        self.core.start()
        self.evt_q.put(self.core.heartbeat())

    def alive(self) -> bool:
        return True

    def kill(self) -> None:
        pass

    def send(self, cmd) -> None:
        self.core.handle(cmd)


@pytest.fixture
def env(tmp_path):
    accounts = [
        {"id": "ex1", "broker": "Exness", "login": 1001, "server": "Demo-Server", "terminal_path": str(tmp_path / "a" / "terminal64.exe")},
        {"id": "ic1", "broker": "IC", "login": 2002, "server": "IC-Demo", "terminal_path": str(tmp_path / "b" / "terminal64.exe")},
    ]
    (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
    settings = Settings(host="127.0.0.1", db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", allowed_origins=(ORIGIN,))
    handles: dict[str, InProcHandle] = {}

    def spawn(spec):
        fake = FakeMT5(login=spec.login, server=spec.server)
        handles[spec.id] = InProcHandle(spec, fake)
        return handles[spec.id]

    with TestClient(create_app(settings, spawn=spawn)) as client:
        yield client, handles


def test_accounts_lists_health(env):
    client, _ = env
    r = client.get("/accounts")
    assert r.status_code == 200
    ids = {a["id"] for a in r.json()}
    assert ids == {"ex1", "ic1"}
    assert all("password" not in json.dumps(a).lower() for a in r.json())


def test_symbols_and_candles(env):
    client, _ = env
    r = client.get("/symbols", params={"account_id": "ex1"})
    assert r.status_code == 200 and {s["name"] for s in r.json()} == {"XAUUSD", "EURUSD"}
    r = client.get("/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "M15", "limit": 50})
    assert r.status_code == 200 and len(r.json()["bars"]) == 50


def test_candles_validation(env):
    client, _ = env
    assert client.get("/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "M15", "limit": 5001}).status_code == 422
    assert client.get("/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "X7"}).status_code == 422
    assert client.get("/candles", params={"account_id": "nope", "symbol": "XAUUSD", "tf": "M15"}).status_code == 404


def test_ws_rejects_foreign_origin(env):
    client, _ = env
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws", headers={"origin": "https://evil.example"}) as ws:
            ws.receive_json()
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws") as ws:  # tanpa Origin
            ws.receive_json()


def test_rest_no_wildcard_cors(env):
    client, _ = env
    r = client.get("/accounts", headers={"origin": "https://evil.example"})
    assert r.headers.get("access-control-allow-origin") is None
    r = client.get("/accounts", headers={"origin": ORIGIN})
    assert r.headers.get("access-control-allow-origin") == ORIGIN


def test_ws_health_then_ticks_after_subscribe(env):
    client, handles = env
    with client.websocket_connect("/ws", headers={"origin": ORIGIN}) as ws:
        first = [ws.receive_json(), ws.receive_json()]
        assert {e["type"] for e in first} == {"health"}
        ws.send_json({"type": "subscribe", "account_id": "ex1", "symbol": "XAUUSD", "tf": "M1"})
        got = set()
        for _ in range(20):
            handles["ex1"].core.poll()
            evt = ws.receive_json()
            got.add(evt["type"])
            if {"tick", "bar"} <= got:
                break
        assert {"tick", "bar"} <= got


def test_retry_endpoint(env):
    client, _ = env
    assert client.post("/accounts/ex1/retry").json() == {"ok": True}
    assert client.post("/accounts/nope/retry").status_code == 404
