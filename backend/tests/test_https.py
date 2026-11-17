import json

import pytest
from fastapi.testclient import TestClient

from test_api import PASSWORD, InProcHandle
from fake_mt5 import FakeMT5
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.registry import Registry

PUBLIC = "https://pc.tail1234.ts.net"


@pytest.fixture
def client(tmp_path):
    accounts = [{"id": "ex1", "broker": "Exness", "login": 1001, "server": "Demo-Server",
                 "terminal_path": str(tmp_path / "a" / "terminal64.exe")}]
    (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>TradeDesk</html>", encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", frontend_dist=dist, public_origins=(PUBLIC,))
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    reg.close()
    spawn = lambda spec: InProcHandle(spec, FakeMT5(login=spec.login, server=spec.server))  # noqa: E731
    with TestClient(create_app(settings, spawn=spawn), base_url="http://127.0.0.1:8000") as c:
        yield c


def _login(c, origin):
    headers = {"Origin": origin} if origin else {}
    return c.post("/api/login", json={"password": PASSWORD}, headers=headers)


def test_https_registered_origin_sets_secure(client):
    assert "secure" in _login(client, PUBLIC).headers["set-cookie"].lower()


def test_http_origin_not_secure(client):
    assert "secure" not in _login(client, "http://127.0.0.1:8000").headers["set-cookie"].lower()


def test_no_origin_not_secure(client):
    assert "secure" not in _login(client, None).headers["set-cookie"].lower()


def test_unregistered_https_origin_not_secure(client):
    r = _login(client, "https://evil.example")
    assert "secure" not in r.headers["set-cookie"].lower()


def test_forwarded_proto_ignored(client):
    r = client.post("/api/login", json={"password": PASSWORD}, headers={"X-Forwarded-Proto": "https"})
    assert "secure" not in r.headers["set-cookie"].lower()


def test_logout_deletes_cookie_with_same_attributes(client):
    token = _login(client, PUBLIC).cookies.get("td_session") or client.cookies.get("td_session")
    r = client.post("/api/logout", json={}, headers={"Origin": PUBLIC, "Cookie": f"td_session={token}", "X-TradeDesk": "1"})
    assert r.status_code == 200
    c = r.headers["set-cookie"].lower()
    assert "td_session=" in c and "secure" in c and "httponly" in c and "samesite=strict" in c and "max-age=0" in c


def test_public_https_origin_allowed_with_loopback_host():
    s = Settings(host="127.0.0.1", port=8000, public_origins=(PUBLIC,))
    assert PUBLIC in s.allowed_origins
    assert "http://127.0.0.1:8000" in s.allowed_origins
