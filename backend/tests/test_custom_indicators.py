"""Tes skrip indikator kustom (T7C-1): hanya disimpan (tidak dijalankan), versi/409, batas, validasi, sesi + CSRF."""
from __future__ import annotations

import pytest

from tradedesk import custom_indicators as c
from tradedesk.custom_indicators import CustomIndicatorStore, IndicatorConflict, IndicatorError
from test_drawings import H, api, make_app  # noqa: F401  (fixture `api`)
from test_trade_api import PASSWORD

SRC = "//@version=5\nindicator('x')\nplot(close)\n"


@pytest.fixture
def store(tmp_path):
    s = CustomIndicatorStore(tmp_path / "td.db", now_ms=lambda: 1000)
    yield s
    s.close()


def body(**over):
    return {"name": "Skrip A", "source": SRC, "engine": "pinets", "engine_version": "0.13.1", **over}


def test_create_update_and_version_conflict(store):
    row = store.save("scr-00001", body(), None)
    assert row["version"] == 1 and row["source"] == SRC and row["engine_version"] == "0.13.1"
    row = store.save("scr-00001", body(name="  B  "), 1)
    assert row["version"] == 2 and row["name"] == "B"
    with pytest.raises(IndicatorConflict, match="diubah"):
        store.save("scr-00001", body(), 1)
    with pytest.raises(IndicatorConflict, match="dihapus"):
        store.save("scr-00099", body(), 5)
    assert store.delete("scr-00001") is True and store.delete("scr-00001") is False


def test_source_stored_verbatim_never_executed(store):
    evil = "<script>alert(1)</script>\n//@PineTS\n__import__('os').system('x')\n"
    store.save("scr-00001", body(source=evil), None)
    assert store.get("scr-00001")["source"] == evil
    assert store.list()[0]["source"] == evil


@pytest.mark.parametrize("over,msg", [
    ({"name": "  "}, "Nama"), ({"name": "x" * 61}, "Nama"), ({"source": "   "}, "source"), ({"source": 5}, "source"),
    ({"source": "a" * (64 * 1024 + 1)}, "64 KB"), ({"engine": "lain"}, "engine"), ({"engine_version": "9" * 30}, "engine_version"),
])
def test_validation(store, over, msg):
    with pytest.raises(IndicatorError, match=msg):
        store.save("scr-00001", body(**over), None)


def test_bad_id(store):
    with pytest.raises(IndicatorError, match="id"):
        store.save("a/b", body(), None)


def test_limit(store, monkeypatch):
    monkeypatch.setattr(c, "MAX_SCRIPTS", 2)
    store.save("scr-00001", body(), None)
    store.save("scr-00002", body(), None)
    with pytest.raises(IndicatorConflict, match="Batas"):
        store.save("scr-00003", body(), None)


def test_routes_require_session_and_csrf(tmp_path):
    client = make_app(tmp_path, {"ex1": 0})
    with client:
        assert client.get("/api/custom-indicators").status_code == 401
        assert client.put("/api/custom-indicators/scr-00001", json=body(), headers=H).status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert client.put("/api/custom-indicators/scr-00001", json=body()).status_code == 403
        assert client.delete("/api/custom-indicators/scr-00001").status_code == 403


def test_api_crud_and_conflicts(api):  # noqa: F811
    r = api.put("/api/custom-indicators/scr-00001", json=body(), headers=H)
    assert r.status_code == 200 and r.json()["version"] == 1
    assert api.put("/api/custom-indicators/scr-00001", json=body(version=7), headers=H).status_code == 409
    assert api.put("/api/custom-indicators/scr-00001", json=body(version=1, name="Baru"), headers=H).json()["version"] == 2
    assert api.put("/api/custom-indicators/scr-00002", json=body(name=""), headers=H).status_code == 422
    assert api.put("/api/custom-indicators/scr-00002", json=body(version="x"), headers=H).status_code == 422
    lst = api.get("/api/custom-indicators").json()["scripts"]
    assert [x["name"] for x in lst] == ["Baru"]
    assert api.delete("/api/custom-indicators/scr-00001", headers=H).json() == {"deleted": True}
    assert api.get("/api/custom-indicators").json()["scripts"] == []
