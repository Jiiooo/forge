"""Mode hemat (T16-2): simpan di desktop.json, tawaran sekali untuk RAM kecil, API."""
import json

from test_api import HX, login  # noqa: F401  (fixture `env` ikut dari test_api)
from test_api import env  # noqa: F401

from forge import eco


def test_status_without_desktop_json(monkeypatch):
    monkeypatch.delenv("FORGE_DESKTOP_JSON", raising=False)
    monkeypatch.delenv("TRADEDESK_DESKTOP_JSON", raising=False)
    s = eco.status()
    assert s["available"] is False and s["on"] is False and s["offer"] is False


def test_update_keeps_other_keys_and_marks_asked(tmp_path):
    p = tmp_path / "Forge" / "desktop.json"
    p.parent.mkdir()
    p.write_text('{"port": 8782, "backend_dir": "D:\\\\x"}', encoding="utf-8")
    s = eco.update(on=True, path=p)
    assert s["on"] is True and s["offer"] is False
    cfg = json.loads(p.read_text(encoding="utf-8"))
    assert cfg == {"port": 8782, "backend_dir": "D:\\x", "eco": True, "eco_asked": True}
    assert eco.update(on=False, path=p)["on"] is False
    assert not list(p.parent.glob(".desktop-*"))        # tidak ada berkas sementara tersisa


def test_update_creates_missing_file(tmp_path):
    p = tmp_path / "new" / "desktop.json"
    assert eco.update(on=True, path=p)["on"] is True and p.is_file()


def test_offer_only_for_small_ram_and_only_once(tmp_path):
    p = tmp_path / "desktop.json"
    assert eco.status(p, ram=4.0)["offer"] is True            # RAM kecil, belum pernah ditanya
    assert eco.status(p, ram=16.0)["offer"] is False          # RAM cukup
    assert eco.status(p, ram=None)["offer"] is False          # RAM tidak diketahui: jangan menawarkan
    eco.update(asked=True, path=p)                            # "Nanti"
    assert eco.status(p, ram=4.0)["offer"] is False
    q = tmp_path / "other.json"
    eco.update(on=True, path=q)
    assert eco.status(q, ram=4.0)["offer"] is False           # sudah menyala


def test_applied_follows_env(tmp_path, monkeypatch):
    p = tmp_path / "desktop.json"
    monkeypatch.setenv("FORGE_ECO", "1")
    assert eco.status(p, ram=16.0)["applied"] is True
    monkeypatch.delenv("FORGE_ECO")
    assert eco.status(p, ram=16.0)["applied"] is False


def test_corrupt_file_is_treated_as_empty(tmp_path):
    p = tmp_path / "desktop.json"
    p.write_text("{rusak", encoding="utf-8")
    assert eco.status(p, ram=16.0)["on"] is False
    assert eco.update(on=True, path=p)["on"] is True


def test_api_roundtrip_and_validation(env, tmp_path, monkeypatch):
    client, _ = env
    p = tmp_path / "Forge" / "desktop.json"
    monkeypatch.setenv("FORGE_DESKTOP_JSON", str(p))
    login(client)
    assert client.get("/api/eco").json()["available"] is True
    assert client.put("/api/eco", json={"on": True}).status_code == 403       # tanpa X-Forge
    assert client.put("/api/eco", json={"on": "ya"}, headers=HX).status_code == 422
    r = client.put("/api/eco", json={"on": True}, headers=HX)
    assert r.status_code == 200 and r.json()["on"] is True
    assert json.loads(p.read_text(encoding="utf-8"))["eco"] is True
    assert client.get("/api/eco").json()["on"] is True


def test_api_unavailable_without_desktop(env, monkeypatch):
    client, _ = env
    monkeypatch.delenv("FORGE_DESKTOP_JSON", raising=False)
    monkeypatch.delenv("TRADEDESK_DESKTOP_JSON", raising=False)
    login(client)
    assert client.get("/api/eco").json()["available"] is False
    assert client.put("/api/eco", json={"on": True}, headers=HX).status_code == 404
