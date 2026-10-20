"""Tes template gaya gambar (T5-4): CRUD, 409 versi/nama, bawaan tunggal per alat, validasi, batas, sesi + CSRF."""
from __future__ import annotations

import pytest

from tradedesk import templates_store as t
from tradedesk.templates_store import TemplateConflict, TemplateError, TemplateStore
from test_drawings import H, api, make_app  # noqa: F401  (fixture `api`)
from test_trade_api import PASSWORD

STYLE = {"color": "#f23645", "width": 3, "dashed": False}


@pytest.fixture
def store(tmp_path):
    s = TemplateStore(tmp_path / "td.db", now_ms=lambda: 1000)
    yield s
    s.close()


def body(**over):
    return {"tool": "trendline", "name": "Merah tebal", "style": STYLE, **over}


def test_create_update_and_version_conflict(store):
    row = store.save("tpl-00001", body(), None)
    assert row["version"] == 1 and row["style"] == STYLE and row["is_default"] is False
    row = store.save("tpl-00001", body(name="  Merah  "), 1)
    assert row["version"] == 2 and row["name"] == "Merah"
    with pytest.raises(TemplateConflict, match="diubah"):
        store.save("tpl-00001", body(), 1)
    with pytest.raises(TemplateConflict, match="dihapus"):
        store.save("tpl-00099", body(), 5)
    assert store.delete("tpl-00001") is True and store.delete("tpl-00001") is False


def test_duplicate_name_same_tool_conflicts_but_other_tool_ok(store):
    store.save("tpl-00001", body(), None)
    with pytest.raises(TemplateConflict, match="sudah dipakai"):
        store.save("tpl-00002", body(), None)
    store.save("tpl-00003", body(tool="fibret"), None)


def test_single_default_per_tool(store):
    store.save("tpl-00001", body(is_default=True), None)
    store.save("tpl-00002", body(name="Biru", is_default=True), None)
    store.save("tpl-00003", body(tool="fibret", is_default=True), None)
    defaults = {r["id"] for r in store.list() if r["is_default"]}
    assert defaults == {"tpl-00002", "tpl-00003"}


@pytest.mark.parametrize("over,msg", [
    ({"tool": "Bad Tool"}, "alat"),
    ({"name": "   "}, "Nama"),
    ({"name": "x" * 41}, "Nama"),
    ({"style": []}, "style"),
    ({"style": {"x": "y" * 5000}}, "style"),
    ({"is_default": "ya"}, "is_default"),
])
def test_validation(store, over, msg):
    with pytest.raises(TemplateError, match=msg):
        store.save("tpl-00001", body(**over), None)


def test_limit_per_tool(store, monkeypatch):
    monkeypatch.setattr(t, "MAX_PER_TOOL", 2)
    store.save("tpl-00001", body(name="a"), None)
    store.save("tpl-00002", body(name="b"), None)
    with pytest.raises(TemplateConflict, match="Batas"):
        store.save("tpl-00003", body(name="c"), None)
    store.save("tpl-00004", body(tool="fibret", name="a"), None)


def test_limit_is_50(store):
    for i in range(50):
        store.save(f"tpl-{i:05d}", body(name=f"n{i}"), None)
    with pytest.raises(TemplateConflict, match="50"):
        store.save("tpl-99999", body(name="lagi"), None)


# ---------- API ----------
def test_routes_require_session_and_csrf(tmp_path):
    client = make_app(tmp_path, {"ex1": 0})
    with client:
        assert client.get("/api/drawing-templates").status_code == 401
        assert client.put("/api/drawing-templates/tpl-00001", json=body(), headers=H).status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert client.put("/api/drawing-templates/tpl-00001", json=body()).status_code == 403
        assert client.delete("/api/drawing-templates/tpl-00001").status_code == 403


def test_api_crud_and_conflicts(api):  # noqa: F811
    r = api.put("/api/drawing-templates/tpl-00001", json=body(is_default=True), headers=H)
    assert r.status_code == 200 and r.json()["version"] == 1
    r = api.put("/api/drawing-templates/tpl-00002", json=body(), headers=H)
    assert r.status_code == 409 and "sudah dipakai" in r.json()["detail"]
    assert api.put("/api/drawing-templates/tpl-00001", json=body(version=7), headers=H).status_code == 409
    assert api.put("/api/drawing-templates/tpl-00001", json=body(version=1, name="Baru", is_default=True), headers=H).json()["version"] == 2
    assert api.put("/api/drawing-templates/tpl-00003", json=body(tool="Bad Tool"), headers=H).status_code == 422
    assert api.put("/api/drawing-templates/tpl-00003", json=body(version="x"), headers=H).status_code == 422
    lst = api.get("/api/drawing-templates").json()["templates"]
    assert [x["name"] for x in lst] == ["Baru"] and lst[0]["is_default"] is True
    assert api.delete("/api/drawing-templates/tpl-00001", headers=H).json() == {"deleted": True}
    assert api.get("/api/drawing-templates").json()["templates"] == []
