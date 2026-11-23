import json
import queue

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from fake_mt5 import FakeMT5
from forge.api import create_app
from forge.auth import Auth
from forge.config import Settings
from forge.registry import Registry
from forge.worker import WorkerCore

HX = {"X-Forge": "1"}
ORIGIN = "http://127.0.0.1:8000"
PASSWORD = "rahasia-aman"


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
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>Forge</html>", encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", frontend_dist=dist)
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    reg.close()
    handles: dict[str, InProcHandle] = {}

    def spawn(spec):
        fake = FakeMT5(login=spec.login, server=spec.server)
        handles[spec.id] = InProcHandle(spec, fake)
        return handles[spec.id]

    with TestClient(create_app(settings, spawn=spawn), base_url=ORIGIN) as client:
        yield client, handles


def login(client):
    r = client.post("/api/login", json={"password": PASSWORD})
    assert r.status_code == 200
    return r


ROUTES = [("get", "/api/me"), ("get", "/api/accounts"), ("post", "/api/accounts/ex1/retry"),
          ("get", "/api/symbols?account_id=ex1"), ("get", "/api/symbol-map?account_id=ex1"),
          ("put", "/api/symbol-map/ex1"), ("get", "/api/watchlist/ex1"), ("put", "/api/watchlist/ex1"),
          ("get", "/api/settings/ui"), ("put", "/api/settings/ui"), ("post", "/api/logout"),
          ("get", "/api/candles?account_id=ex1&symbol=XAUUSD&tf=M15")]


@pytest.mark.parametrize("method,path", ROUTES)
def test_every_api_route_requires_session(env, method, path):
    client, _ = env
    r = client.request(method.upper(), path, json={})
    assert r.status_code == 401


def test_login_sets_httponly_strict_cookie(env):
    client, _ = env
    r = login(client)
    cookie = r.headers["set-cookie"].lower()
    assert "forge_session=" in cookie and "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/api/me").status_code == 200
    assert client.post("/api/login", json={"password": "salah"}).status_code == 401


def test_logout_ends_session(env):
    client, _ = env
    login(client)
    assert client.post("/api/logout", json={}, headers={"X-Forge": "1"}).status_code == 200
    assert client.get("/api/me").status_code == 401


def test_frontend_served_without_session(env):
    client, _ = env
    r = client.get("/")
    assert r.status_code == 200 and "Forge" in r.text


def test_no_cors_headers(env):
    client, _ = env
    login(client)
    r = client.get("/api/accounts", headers={"origin": "https://evil.example"})
    assert r.headers.get("access-control-allow-origin") is None


def test_accounts_symbols_and_candles(env):
    client, _ = env
    login(client)
    assert {a["id"] for a in client.get("/api/accounts").json()} == {"ex1", "ic1"}
    syms = client.get("/api/symbols", params={"account_id": "ex1"}).json()
    by = {s["name"]: s for s in syms}
    assert by["XAUUSD"]["canonical"] == "XAUUSD" and by["XAUUSD"]["map_status"] == "proposed"
    r = client.get("/api/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "M15", "limit": 50})
    assert r.status_code == 200 and len(r.json()["bars"]) == 50


def test_candles_validation(env):
    client, _ = env
    login(client)
    assert client.get("/api/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "M15", "limit": 5001}).status_code == 422
    assert client.get("/api/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "X7"}).status_code == 422
    assert client.get("/api/candles", params={"account_id": "nope", "symbol": "XAUUSD", "tf": "M15"}).status_code == 404
    # T17-2: TF kustom sah lolos, yang duplikat TF resmi / di luar batas ditolak dengan pesan ramah
    ok = client.get("/api/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": "M45", "limit": 12})
    assert ok.status_code == 200 and len(ok.json()["bars"]) == 12
    for bad in ("M60", "H24", "D8", "m45"):
        r = client.get("/api/candles", params={"account_id": "ex1", "symbol": "XAUUSD", "tf": bad})
        assert r.status_code == 422 and "menit 1-1439" in r.json()["detail"]


def test_symbol_map_confirm_and_validation(env):
    client, _ = env
    login(client)
    r = client.put("/api/symbol-map/ex1", json={"rows": [{"broker_symbol": "XAUUSD", "canonical": "xauusd"}]}, headers=HX)
    assert r.status_code == 200
    rows = {m["broker_symbol"]: m for m in r.json()["rows"]}
    assert rows["XAUUSD"]["status"] == "confirmed" and rows["XAUUSD"]["canonical"] == "XAUUSD"
    assert client.put("/api/symbol-map/ex1", json={"rows": [{"broker_symbol": "NOPE", "canonical": "X"}]}, headers=HX).status_code == 422
    assert client.put("/api/symbol-map/ex1", json={"rows": [{"broker_symbol": "XAUUSD", "canonical": "bad name!"}]}, headers=HX).status_code == 422


def test_watchlist_default_and_update(env):
    client, _ = env
    login(client)
    assert client.get("/api/watchlist/ex1").json() == {"symbols": ["XAUUSD", "EURUSD"]}  # bawaan yang ada di akun
    r = client.put("/api/watchlist/ex1", json={"symbols": ["EURUSD", "XAUUSD", "EURUSD"]}, headers=HX)
    assert r.json() == {"symbols": ["EURUSD", "XAUUSD"]}
    assert client.put("/api/watchlist/ex1", json={"symbols": ["X"] * 51}, headers=HX).status_code == 422


def test_ui_settings_roundtrip(env):
    client, _ = env
    login(client)
    assert client.get("/api/settings/ui").json() == {}
    client.put("/api/settings/ui", json={"account": "ex1", "tf": "H1"}, headers=HX)
    assert client.get("/api/settings/ui").json() == {"account": "ex1", "tf": "H1"}
    assert client.put("/api/settings/ui", json={"x": "a" * 30_000}, headers=HX).status_code == 413


def test_ws_requires_session_and_origin(env):
    client, _ = env
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/ws", headers={"origin": ORIGIN}) as ws:  # belum login
            ws.receive_json()
    login(client)
    cookie = f"forge_session={client.cookies['forge_session']}"
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/ws", headers={"origin": "https://evil.example", "cookie": cookie}) as ws:
            ws.receive_json()


def test_ws_health_bars_and_coalesced_quotes(env):
    client, handles = env
    login(client)
    # Browser mengirim cookie sesi pada handshake WS ke origin yang sama; TestClient perlu diberi eksplisit.
    cookie = f"forge_session={client.cookies['forge_session']}"
    with client.websocket_connect("/api/ws", headers={"origin": ORIGIN, "cookie": cookie}) as ws:
        assert {ws.receive_json()["type"], ws.receive_json()["type"]} == {"health"}
        ws.send_json({"type": "subscribe", "account_id": "ex1", "symbol": "XAUUSD", "tf": "M1"})
        ws.send_json({"type": "subscribe", "account_id": "ex1", "symbol": "EURUSD", "tf": None})
        got = {}
        for _ in range(40):
            handles["ex1"].core.poll()
            evt = ws.receive_json()
            got.setdefault(evt["type"], evt)
            if {"bar", "quote"} <= set(got):
                break
        assert {"bar", "quote"} <= set(got)
        q = got["quote"]
        assert q["symbol"] == "EURUSD" and q["bid"] > 0 and q["held_ms"] >= 0
