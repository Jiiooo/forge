"""Tes Web Push backend (Tahap 4 T2): pengirim palsu, hapus 404/410, tidak menahan notify, kunci VAPID, route, Origin https."""
from __future__ import annotations

import json
import threading
import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from tradedesk import push
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.push import PushError, PushGone, PushStore, Pusher
from tradedesk.registry import Registry, load_accounts_file
from test_trade_api import PASSWORD, TradingHandle

H = {"X-TradeDesk": "1"}
DNS = "https://pc.tail1234.ts.net"


def sub_body(n=1, **over):
    return {"endpoint": f"https://push.example/send/{n}", "keys": {"p256dh": "P" * 20, "auth": "A" * 10}, **over}


def wait_for(cond, t=2.0):
    end = time.time() + t
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.01)
    return cond()


class Recorder:
    def __init__(self):
        self.sent: list[tuple[str, dict]] = []
        self.lock = threading.Lock()
        self.raises: dict[str, Exception] = {}
        self.delay = 0.0

    def __call__(self, sub, data, vapid_file, subject):
        time.sleep(self.delay)
        if sub["endpoint"] in self.raises:
            raise self.raises[sub["endpoint"]]
        with self.lock:
            self.sent.append((sub["endpoint"], json.loads(data)))


@pytest.fixture
def env(tmp_path):
    store = PushStore(tmp_path / "td.db")
    rec = Recorder()
    p = Pusher(store, tmp_path / "vapid.pem", sender=rec)
    yield store, rec, p
    p.close()
    store.close()


# ---------- store + validasi ----------
def test_store_save_overwrite_delete_and_limit(env, monkeypatch):
    store, _, _ = env
    store.save(push.validate_subscription(sub_body(1, label="HP")))
    store.save(push.validate_subscription(sub_body(1, label="HP baru")))      # endpoint sama: ditimpa
    assert [s["label"] for s in store.list()] == ["HP baru"]
    monkeypatch.setattr(push, "MAX_SUBSCRIPTIONS", 2)
    store.save(push.validate_subscription(sub_body(2)))
    with pytest.raises(PushError, match="Batas"):
        store.save(push.validate_subscription(sub_body(3)))
    store.save(push.validate_subscription(sub_body(2, label="ok")))           # timpa tetap boleh di batas
    assert store.delete("https://push.example/send/1") and not store.delete("https://push.example/send/1")


@pytest.mark.parametrize("bad", [
    None, {}, {"endpoint": "http://x/y", "keys": {"p256dh": "a", "auth": "b"}},
    {"endpoint": "https://x/y"}, {"endpoint": "https://x/y", "keys": {"p256dh": "a"}},
    {"endpoint": "https://x/y", "keys": {"p256dh": "a", "auth": ""}},
    {"endpoint": "https://x/y", "keys": {"p256dh": "a", "auth": "b"}, "label": "x" * 101},
])
def test_validate_subscription_rejects(bad):
    with pytest.raises(PushError):
        push.validate_subscription(bad)


# ---------- notify ----------
def test_notify_texts_go_to_all_subscriptions(env):
    store, rec, p = env
    for n in (1, 2):
        store.save(push.validate_subscription(sub_body(n)))
    assert p.notify("fired", {"id": "alert0001", "account_id": "ex1", "symbol": "XAUUSD", "price": 4170.0,
                              "message": "tembus"}) == 2
    p.notify("unmonitored", {"account_id": "ex1"})
    p.notify("monitored", {"account_id": "ex1"})
    assert wait_for(lambda: len(rec.sent) == 6)
    by_kind = {}
    for ep, msg in rec.sent:
        by_kind.setdefault(msg["kind"], []).append((ep, msg))
    fired = by_kind["fired"][0][1]
    assert fired["title"] == "⏰ XAUUSD 4170.00" and fired["body"] == "tembus"
    assert by_kind["unmonitored"][0][1]["title"] == "Alert akun ex1 tidak dipantau"
    assert by_kind["monitored"][0][1]["title"] == "Alert akun ex1 dipantau lagi"
    assert {ep for ep, _ in by_kind["fired"]} == {"https://push.example/send/1", "https://push.example/send/2"}


def test_gone_deletes_other_errors_keep(env):
    store, rec, p = env
    for n in (1, 2, 3):
        store.save(push.validate_subscription(sub_body(n)))
    rec.raises["https://push.example/send/1"] = PushGone("410")
    rec.raises["https://push.example/send/2"] = RuntimeError("jaringan putus")
    p.notify("test", {})
    assert wait_for(lambda: len(rec.sent) == 1 and len(store.list()) == 2)
    assert {s["endpoint"] for s in store.list()} == {"https://push.example/send/2", "https://push.example/send/3"}
    assert next(s for s in store.list() if s["endpoint"].endswith("/3"))["last_ok_at"] is not None


def test_slow_sender_does_not_block_notify(env):
    store, rec, p = env
    for n in (1, 2, 3):
        store.save(push.validate_subscription(sub_body(n)))
    rec.delay = 1.0
    t0 = time.time()
    assert p.notify("test", {}) == 3
    assert time.time() - t0 < 0.5
    assert wait_for(lambda: len(rec.sent) == 3, 4)


def test_notify_never_raises(env):
    store, _, p = env
    store.close = lambda: None
    p.store = None                                   # rusak sengaja
    assert p.notify("test", {}) == 0


def test_default_sender_maps_410_to_gone(monkeypatch):
    import pywebpush

    class Resp:
        status_code = 410

    def boom(*a, **k):
        raise pywebpush.WebPushException("gone", response=Resp())

    monkeypatch.setattr(pywebpush, "webpush", boom)
    with pytest.raises(PushGone):
        push.default_sender({"endpoint": "https://x/y", "p256dh": "a", "auth": "b"}, "{}", "f.pem", "mailto:a@b.c")


# ---------- VAPID ----------
def test_vapid_created_once_and_reused(tmp_path):
    f = tmp_path / "sub" / "vapid.pem"
    path, pub = push.load_or_create_vapid(f)
    assert f.exists() and len(pub) == 87                    # titik P-256 tak terkompresi (65 byte) → 87 karakter base64url
    mtime, pem = f.stat().st_mtime_ns, f.read_bytes()
    path2, pub2 = push.load_or_create_vapid(f)
    assert pub2 == pub and f.read_bytes() == pem and f.stat().st_mtime_ns == mtime
    store = PushStore(tmp_path / "td.db")
    p = Pusher(store, f)
    assert p.public_key() == pub
    p.close()
    store.close()


def test_default_vapid_file_is_ignored_by_git():
    import subprocess
    from pathlib import Path
    root = Path(__file__).resolve().parents[2]
    r = subprocess.run(["git", "check-ignore", "-q", "backend/data/vapid.pem"], cwd=root)
    assert r.returncode == 0


# ---------- API ----------
def make_client(tmp_path, public_origins=(), base=DNS, notify=None):
    (tmp_path / "accounts.json").write_text(json.dumps([
        {"id": "ex1", "broker": "Exness", "login": 1000, "server": "S0", "terminal_path": str(tmp_path / "t.exe")}]),
        encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", frontend_dist=tmp_path / "nodist", public_origins=public_origins,
                        vapid_file=tmp_path / "vapid.pem")
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    for spec in load_accounts_file(settings.accounts_file):
        reg.upsert(spec)
    reg.close()

    def spawn(spec):
        from fake_mt5 import FakeMT5
        return TradingHandle(spec, FakeMT5(login=spec.login, server=spec.server), settings.db_path)

    return TestClient(create_app(settings, spawn=spawn, notify=notify), base_url=base)


@pytest.fixture
def api(tmp_path, monkeypatch):
    import pywebpush
    monkeypatch.setattr(pywebpush, "webpush", lambda *a, **k: None)     # tidak ada jaringan nyata
    client = make_client(tmp_path)
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        yield client


def test_push_routes_require_session_and_csrf(tmp_path):
    client = make_client(tmp_path)
    with client:
        assert client.get("/api/push/key").status_code == 401
        assert client.post("/api/push/subscriptions", json=sub_body(), headers=H).status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert client.post("/api/push/subscriptions", json=sub_body()).status_code == 403
        assert client.request("DELETE", "/api/push/subscriptions", json={"endpoint": "x"}).status_code == 403
        assert client.post("/api/push/test").status_code == 403


def test_push_key_subscribe_unsubscribe_test(api):
    key = api.get("/api/push/key").json()["public_key"]
    assert len(key) == 87 and key == api.get("/api/push/key").json()["public_key"]
    assert api.post("/api/push/subscriptions", json=sub_body(label="HP"), headers=H).json() == {"ok": True, "count": 1}
    assert api.post("/api/push/subscriptions", json=sub_body(), headers=H).json()["count"] == 1
    for bad in ({"endpoint": "http://x/y", "keys": {"p256dh": "a", "auth": "b"}}, {"endpoint": "https://x/y"}):
        assert api.post("/api/push/subscriptions", json=bad, headers=H).status_code == 422
    r = api.post("/api/push/test", json={}, headers=H)
    assert r.status_code == 200 and r.json() == {"sent_to": 1}
    ep = sub_body()["endpoint"]
    assert api.request("DELETE", "/api/push/subscriptions", json={"endpoint": ep}, headers=H).json() == {"deleted": True}
    assert api.request("DELETE", "/api/push/subscriptions", json={}, headers=H).status_code == 422
    assert api.post("/api/push/test", json={}, headers=H).json() == {"sent_to": 0}


def test_alert_checker_uses_pusher_by_default_and_explicit_notify_overrides(tmp_path):
    client = make_client(tmp_path)
    with client:
        n = client.app.state.alerts._notify
        assert getattr(n, "__self__", None).__class__ is Pusher
    got = []
    (tmp_path / "x").mkdir()
    client = make_client(tmp_path / "x", notify=lambda k, p: got.append(k))
    with client:
        client.app.state.alerts.notify("fired", {})
        assert got == ["fired"]


def test_https_magicdns_origin_login_csrf_and_ws(tmp_path):
    client = make_client(tmp_path, public_origins=(DNS,))
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}, headers={"Origin": DNS}).status_code == 200
        assert client.post("/api/push/subscriptions", json=sub_body(), headers={**H, "Origin": DNS}).status_code == 200
        cookie = f"td_session={client.cookies['td_session']}"
        with client.websocket_connect("/api/ws", headers={"origin": DNS, "cookie": cookie}) as ws:
            assert ws.receive_json()["type"] == "health"
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/api/ws", headers={"origin": "https://evil.example", "cookie": cookie}) as ws:
                ws.receive_json()


def test_https_origin_rejected_when_not_in_public_origins(tmp_path):
    client = make_client(tmp_path)
    with client:
        client.post("/api/login", json={"password": PASSWORD})
        cookie = f"td_session={client.cookies['td_session']}"
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/api/ws", headers={"origin": DNS, "cookie": cookie}) as ws:
                ws.receive_json()
