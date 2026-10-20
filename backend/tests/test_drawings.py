"""Tes penyimpanan gambar (Tahap 3 T2): CRUD, versi 409, batas, sesi + CSRF, kunci simbol, migrasi R3-15,
D4 (jam server belum diketahui), dan event drawings_changed (D6)."""
from __future__ import annotations

import json
import time

import pytest
from fastapi.testclient import TestClient

from tradedesk import drawings as d
from tradedesk.api import Client, create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.drawings import DrawingConflict, DrawingError, DrawingStore
from tradedesk.registry import Registry
from test_quotes import DummyWS, drain
from test_trade_api import ORIGIN, PASSWORD, TradingHandle

H = {"X-TradeDesk": "1"}
FIB = {"tool": "fibret", "points": [{"t": 1_792_000_000_000, "p": 4100.0}, {"t": 1_792_003_600_000, "p": 4200.0}],
       "style": {"color": "#2962ff", "levels": [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]}}


# ---------- DrawingStore (unit) ----------
@pytest.fixture
def store(tmp_path):
    s = DrawingStore(tmp_path / "td.db", now_ms=lambda: 1000)
    yield s
    s.close()


def test_create_update_version_conflict(store):
    row = store.save("abcdefgh", "ex1", "XAUUSD", FIB, None)
    assert row["version"] == 1 and row["tf_visibility"] == "all" and row["visible"] is True
    row = store.save("abcdefgh", "ex1", "XAUUSD", {**FIB, "locked": True}, 1)
    assert row["version"] == 2 and row["locked"] is True
    with pytest.raises(DrawingConflict, match="diubah"):
        store.save("abcdefgh", "ex1", "XAUUSD", FIB, 1)     # versi lama dari perangkat lain
    with pytest.raises(DrawingConflict, match="akun lain"):
        store.save("abcdefgh", "ic1", "XAUUSD", FIB, 2)
    with pytest.raises(DrawingConflict, match="dihapus"):
        store.save("zzzzzzzz", "ex1", "XAUUSD", FIB, 3)     # objek yang sudah dihapus tidak dibuat ulang diam-diam


@pytest.mark.parametrize("body,msg", [
    ({**FIB, "tool": "Bad Tool"}, "alat"),
    ({**FIB, "points": []}, "Titik"),
    ({**FIB, "points": [{"t": "x", "p": 1}]}, "titik"),
    ({**FIB, "points": [{"t": 1, "p": float("inf")}]}, "titik"),
    ({**FIB, "points": [{"t": 1, "p": 1}] * (d.MAX_POINTS + 1)}, "Titik"),
    ({**FIB, "style": {"x": "y" * 5000}}, "style"),
    ({**FIB, "tf_visibility": ["M1", "X9"]}, "tf_visibility"),
    ({**FIB, "locked": "ya"}, "locked"),
])
def test_validation(store, body, msg):
    with pytest.raises(DrawingError, match=msg):
        store.save("abcdefgh", "ex1", "XAUUSD", body, None)


def test_tf_visibility_list_is_sorted_by_timeframe(store):
    row = store.save("abcdefgh", "ex1", "XAUUSD", {**FIB, "tf_visibility": ["H1", "M15", "H1"]}, None)
    assert row["tf_visibility"] == ["M15", "H1"]


def test_limit_per_symbol(store, monkeypatch):
    monkeypatch.setattr(d, "MAX_PER_SYMBOL", 2)
    store.save("aaaaaaaa", "ex1", "XAUUSD", FIB, None)
    store.save("bbbbbbbb", "ex1", "XAUUSD", FIB, None)
    with pytest.raises(DrawingConflict, match="Batas"):
        store.save("cccccccc", "ex1", "XAUUSD", FIB, None)
    store.save("cccccccc", "ex1", "EURUSD", FIB, None)      # simbol lain tidak terpengaruh


def test_symbol_key_and_migration(store):
    m = [{"broker_symbol": "XAUUSDm", "canonical": "XAUUSD", "status": "proposed"}]
    assert d.symbol_key("ex1", "XAUUSDm", m) == "b:ex1:XAUUSDm"           # usulan belum dihitung
    m[0]["status"] = "confirmed"
    assert d.symbol_key("ex1", "XAUUSDm", m) == "XAUUSD"
    store.save("abcdefgh", "ex1", "b:ex1:XAUUSDm", FIB, None)
    assert store.migrate_key("ex1", "b:ex1:XAUUSDm", "XAUUSD") == 1
    assert store.list("ex1", "b:ex1:XAUUSDm") == [] and store.list("ex1", "XAUUSD")[0]["version"] == 2
    assert store.migrate_key("ex1", "XAUUSD", "XAUUSD") == 0


def test_delete_scoped_to_account_and_symbol(store):
    store.save("aaaaaaaa", "ex1", "XAUUSD", FIB, None)
    store.save("bbbbbbbb", "ex1", "EURUSD", FIB, None)
    store.save("cccccccc", "ic1", "XAUUSD", FIB, None)
    assert store.delete("aaaaaaaa", "ic1") is None          # akun lain tidak bisa menghapus
    assert store.delete_all("ex1", "XAUUSD") == 1
    assert [r["id"] for r in store.list("ex1", "EURUSD")] == ["bbbbbbbb"]
    assert [r["id"] for r in store.list("ic1", "XAUUSD")] == ["cccccccc"]


# ---------- API ----------
def make_app(tmp_path, offsets: dict[str, int | None]):
    accounts = [{"id": a, "broker": "Exness", "login": 1000 + i, "server": f"S{i}",
                 "terminal_path": str(tmp_path / a / "terminal64.exe")} for i, a in enumerate(offsets)]
    (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", frontend_dist=tmp_path / "nodist")
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    from tradedesk.registry import load_accounts_file
    for spec in load_accounts_file(settings.accounts_file):
        reg.upsert(spec)
        if offsets[spec.id] is not None:
            reg.save_offset(spec.id, offsets[spec.id])   # offset sudah pernah terdeteksi
    reg.close()

    def spawn(spec):
        from fake_mt5 import FakeMT5
        return TradingHandle(spec, FakeMT5(login=spec.login, server=spec.server, offset_s=offsets[spec.id] or 0),
                             settings.db_path)

    return TestClient(create_app(settings, spawn=spawn), base_url=ORIGIN)


@pytest.fixture
def api(tmp_path):
    client = make_app(tmp_path, {"ex1": 7200, "new1": None})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        for _ in range(100):
            states = {a["id"]: a["health"]["state"] for a in client.get("/api/accounts").json()}
            if states.get("ex1") == "HEALTHY":
                break
            time.sleep(0.02)
        yield client


def put(client, did="abcdefgh", acc="ex1", symbol="XAUUSD", version=None, headers=H, **over):
    return client.put(f"/api/drawings/{did}", json={**FIB, "account_id": acc, "symbol": symbol, "version": version, **over},
                      headers=headers)


def test_routes_require_session_and_csrf(tmp_path):
    client = make_app(tmp_path, {"ex1": 0})
    with client:
        assert client.get("/api/drawings?account_id=ex1&symbol=XAUUSD").status_code == 401
        assert put(client).status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert put(client, headers={}).status_code == 403
        assert client.delete("/api/drawings/abcdefgh?account_id=ex1").status_code == 403
        assert client.post("/api/drawings/delete-all", json={"account_id": "ex1", "symbol": "XAUUSD"}).status_code == 403


def test_put_list_conflict_delete(api):
    r = put(api)
    assert r.status_code == 200 and r.json()["version"] == 1
    lst = api.get("/api/drawings", params={"account_id": "ex1", "symbol": "XAUUSD"}).json()
    assert lst["symbol_key"] == "b:ex1:XAUUSD" and lst["offset_known"] is True and len(lst["drawings"]) == 1
    assert put(api, version=1).json()["version"] == 2
    r = put(api, version=1)
    assert r.status_code == 409 and "perangkat lain" in r.json()["detail"]
    assert put(api, did="bad id!").status_code == 422
    assert put(api, did="otherone", points=[]).status_code == 422
    assert api.delete("/api/drawings/abcdefgh", params={"account_id": "ex1"}, headers=H).json() == {"deleted": True}
    assert api.get("/api/drawings", params={"account_id": "ex1", "symbol": "XAUUSD"}).json()["drawings"] == []


def test_offset_unknown_blocks_saving(api):
    """D4: akun yang jam servernya belum pernah terdeteksi tidak boleh menyimpan gambar (waktu bisa salah)."""
    lst = api.get("/api/drawings", params={"account_id": "new1", "symbol": "XAUUSD"}).json()
    assert lst["offset_known"] is False
    r = put(api, acc="new1")
    assert r.status_code == 503 and "jam server" in r.json()["detail"]
    assert r.headers["Retry-After"] == "2"


def test_confirming_symbol_map_migrates_drawings(api):
    """R3-15: gambar di simbol tanpa peta pindah ke kunci kanonik saat peta dikonfirmasi, lalu ikut bila diubah."""
    put(api, symbol="XAUUSD")
    api.put("/api/symbol-map/ex1", json={"rows": [{"broker_symbol": "XAUUSD", "canonical": "GOLD"}]}, headers=H)
    lst = api.get("/api/drawings", params={"account_id": "ex1", "symbol": "XAUUSD"}).json()
    assert lst["symbol_key"] == "GOLD" and len(lst["drawings"]) == 1
    api.put("/api/symbol-map/ex1", json={"rows": [{"broker_symbol": "XAUUSD", "canonical": "XAUUSD"}]}, headers=H)
    lst = api.get("/api/drawings", params={"account_id": "ex1", "symbol": "XAUUSD"}).json()
    assert lst["symbol_key"] == "XAUUSD" and len(lst["drawings"]) == 1


def test_delete_all_only_this_symbol(api):
    put(api, did="aaaaaaaa", symbol="XAUUSD")
    put(api, did="bbbbbbbb", symbol="EURUSD")
    r = api.post("/api/drawings/delete-all", json={"account_id": "ex1", "symbol": "XAUUSD"}, headers=H)
    assert r.json() == {"deleted": 1}
    assert len(api.get("/api/drawings", params={"account_id": "ex1", "symbol": "EURUSD"}).json()["drawings"]) == 1


def test_large_list_is_gzipped(api):
    for i in range(10):
        put(api, did=f"drawing{i:02d}", style={"color": "#2962ff", "text": "x" * 300})
    r = api.get("/api/drawings", params={"account_id": "ex1", "symbol": "XAUUSD"}, headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip"


# ---------- D6: drawings_changed latest-wins ----------
def test_drawings_changed_is_latest_wins_per_symbol():
    c = Client(DummyWS(), "tok")
    for _ in range(5):
        c.on_event({"type": "drawings_changed", "account_id": "ex1", "symbol_key": "XAUUSD"})
    c.on_event({"type": "drawings_changed", "account_id": "ex1", "symbol_key": "EURUSD"})
    assert drain(c) == []
    c.flush_trade()
    out = drain(c)
    assert sorted(e["symbol_key"] for e in out) == ["EURUSD", "XAUUSD"]
