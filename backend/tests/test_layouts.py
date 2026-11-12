"""Tes layout tersimpan (T13C-1): CRUD, 409 nama/versi, 413, 422 hapus terakhir, batas 50, sesi + CSRF."""
from __future__ import annotations

import pytest

from tradedesk.layouts import LayoutConflict, LayoutError, LayoutStore, LayoutTooLarge
from test_drawings import H, api, make_app  # noqa: F401  (fixture `api`)
from test_trade_api import PASSWORD

DOC = {"v": 1, "grid": "1", "slots": [{"id": "s1", "tf": "H1"}]}


@pytest.fixture
def store(tmp_path):
    s = LayoutStore(tmp_path / "td.db", now_ms=lambda: 1000)
    yield s
    s.close()


def test_create_update_version_and_name(store):
    row = store.create("lay-00001", "Utama", DOC)
    assert row["version"] == 1 and row["doc"] == DOC
    with pytest.raises(LayoutConflict, match="sudah dipakai"):
        store.create("lay-00002", "utama", DOC)          # NOCASE
    row = store.update("lay-00001", 1, doc={**DOC, "grid": "2v"})
    assert row["version"] == 2 and row["doc"]["grid"] == "2v" and row["name"] == "Utama"
    with pytest.raises(LayoutConflict) as ei:
        store.update("lay-00001", 1, name="X")
    assert ei.value.current["version"] == 2
    assert store.update("lay-00099", 1, name="X") is None
    store.create("lay-00002", "Dua", DOC)
    with pytest.raises(LayoutConflict, match="sudah dipakai"):
        store.update("lay-00002", 1, name="UTAMA")


def test_validation_and_size(store):
    with pytest.raises(LayoutError, match="Nama"):
        store.create("lay-00001", "  ", DOC)
    with pytest.raises(LayoutError, match="doc"):
        store.create("lay-00001", "A", [])
    with pytest.raises(LayoutError, match="id"):
        store.create("x", "A", DOC)
    with pytest.raises(LayoutTooLarge):
        store.create("lay-00001", "A", {"x": "y" * 300_000})


def test_cannot_delete_last(store):
    store.create("lay-00001", "A", DOC)
    with pytest.raises(LayoutError, match="terakhir"):
        store.delete("lay-00001")
    store.create("lay-00002", "B", DOC)
    assert store.delete("lay-00001") is True and store.delete("lay-00001") is False


def test_limit_is_50(store):
    for i in range(50):
        store.create(f"lay-{i:05d}", f"n{i}", DOC)
    with pytest.raises(LayoutConflict, match="50"):
        store.create("lay-99999", "lagi", DOC)


# ---------- API ----------
def test_routes_require_session_and_csrf(tmp_path):
    client = make_app(tmp_path, {"ex1": 0})
    with client:
        assert client.get("/api/layouts").status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert client.post("/api/layouts", json={"name": "A", "doc": DOC}).status_code == 403
        assert client.put("/api/layouts/lay-00001", json={"version": 1}).status_code == 403
        assert client.delete("/api/layouts/lay-00001").status_code == 403


def test_api_crud_and_conflicts(api):  # noqa: F811
    r = api.post("/api/layouts", json={"id": "lay-00001", "name": "Utama", "doc": DOC}, headers=H)
    assert r.status_code == 201 and r.json()["version"] == 1
    assert api.post("/api/layouts", json={"name": "UTAMA", "doc": DOC}, headers=H).status_code == 409
    r = api.put("/api/layouts/lay-00001", json={"version": 1, "doc": {**DOC, "grid": "2h"}}, headers=H)
    assert r.status_code == 200 and r.json()["version"] == 2
    r = api.put("/api/layouts/lay-00001", json={"version": 1, "doc": DOC}, headers=H)
    assert r.status_code == 409 and r.json()["detail"]["current"]["version"] == 2
    assert api.put("/api/layouts/lay-00001", json={"version": "x"}, headers=H).status_code == 422
    assert api.put("/api/layouts/lay-00099", json={"version": 1}, headers=H).status_code == 404
    big = {"x": "y" * 300_000}
    assert api.post("/api/layouts", json={"name": "Besar", "doc": big}, headers=H).status_code == 413
    assert api.get("/api/layouts/lay-00001").json()["doc"]["grid"] == "2h"
    lst = api.get("/api/layouts").json()["layouts"]
    assert [x["name"] for x in lst] == ["Utama"] and "doc" not in lst[0]
    assert api.delete("/api/layouts/lay-00001", headers=H).status_code == 422   # terakhir
    api.post("/api/layouts", json={"name": "Dua", "doc": DOC}, headers=H)
    assert api.delete("/api/layouts/lay-00001", headers=H).json() == {"deleted": True}
    assert api.get("/api/layouts/lay-00001").status_code == 404
