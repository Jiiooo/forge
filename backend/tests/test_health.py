import pytest
from fastapi.testclient import TestClient

from test_api import ORIGIN, env  # noqa: F401  (fixture)


@pytest.fixture
def local(env):
    client, handles = env
    app = client.app
    with TestClient(app, base_url=ORIGIN, client=("127.0.0.1", 50000)) as c:
        yield c


def test_health_body_has_no_account_data(local):
    r = local.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"ok", "healthy"} and body["ok"] is True and isinstance(body["healthy"], int)
    for secret in ("1001", "Demo-Server", "ex1", "Exness"):
        assert secret not in r.text


def test_health_needs_no_cookie_or_csrf(local):
    assert local.cookies.get("forge_session") is None
    assert local.get("/api/health").status_code == 200


def test_health_ipv6_loopback(env):
    client, _ = env
    with TestClient(client.app, base_url=ORIGIN, client=("::1", 50000)) as c:
        assert c.get("/api/health").status_code == 200


def test_health_non_local_client_404(env):
    client, _ = env   # klien bawaan TestClient = "testclient"
    assert client.get("/api/health").status_code == 404
    with TestClient(client.app, base_url=ORIGIN, client=("100.64.1.2", 5)) as c:
        assert c.get("/api/health").status_code == 404


@pytest.mark.parametrize("hdr", ["X-Forwarded-For", "X-Forwarded-Proto", "X-Forwarded-Host", "Forwarded",
                                 "X-Real-IP", "Tailscale-User-Login"])
def test_health_forwarded_headers_rejected(local, hdr):
    assert local.get("/api/health", headers={hdr: "x"}).status_code == 404
