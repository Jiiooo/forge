"""T15-5: password pertama lewat UI (hanya loopback langsung), template terminal dari MT5 terpasang, folder terminal aman."""
import json
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fake_mt5 import FakeMT5
from tradedesk import terminals
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.registry import Registry

HX = {"X-TradeDesk": "1"}
ORIGIN = "http://127.0.0.1:8000"
PW = "rahasia-aman-1"


def make_settings(tmp_path, **kw):
    dist = tmp_path / "dist"
    dist.mkdir(exist_ok=True)
    (dist / "index.html").write_text("<html></html>", encoding="utf-8")
    (tmp_path / "accounts.json").write_text("[]", encoding="utf-8")
    return Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                    metrics_dir=tmp_path / "metrics", frontend_dist=dist, **kw)


def client_for(settings, host="127.0.0.1"):
    return TestClient(create_app(settings, spawn=lambda s: None), base_url=ORIGIN, client=(host, 50000))


# ---------- auth setup ----------
def test_state_and_setup_flow(tmp_path):
    with client_for(make_settings(tmp_path, terminals_dir=tmp_path / "t")) as c:
        assert c.get("/api/auth/state").json() == {"has_password": False, "can_setup": True}
        assert c.post("/api/login", json={"password": PW}).status_code == 503
        r = c.post("/api/auth/setup", json={"password": PW}, headers=HX)
        assert r.status_code == 200 and "td_session" in r.cookies
        assert c.get("/api/me").status_code == 200            # langsung masuk
        assert c.get("/api/auth/state").json() == {"has_password": True, "can_setup": False}
        assert c.post("/api/login", json={"password": PW}).status_code == 200


def test_setup_409_when_password_exists(tmp_path):
    s = make_settings(tmp_path, terminals_dir=tmp_path / "t")
    reg = Registry(s.db_path); Auth(reg).set_password(PW); reg.close()
    with client_for(s) as c:
        assert c.get("/api/auth/state").json() == {"has_password": True, "can_setup": False}
        r = c.post("/api/auth/setup", json={"password": "password-lain-1"}, headers=HX)
        assert r.status_code == 409 and "Silakan masuk" in r.json()["detail"]
        assert c.post("/api/login", json={"password": PW}).status_code == 200   # password lama tidak tertimpa


@pytest.mark.parametrize("hdr", ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "x-real-ip", "tailscale-user-login"])
def test_setup_refused_with_proxy_header(tmp_path, hdr):
    with client_for(make_settings(tmp_path, terminals_dir=tmp_path / "t")) as c:
        assert c.get("/api/auth/state", headers={hdr: "1.2.3.4"}).json()["can_setup"] is False
        assert c.post("/api/auth/setup", json={"password": PW}, headers={**HX, hdr: "1.2.3.4"}).status_code == 403
        assert c.get("/api/auth/state").json()["has_password"] is False


def test_setup_refused_non_loopback_client(tmp_path):
    with client_for(make_settings(tmp_path, terminals_dir=tmp_path / "t"), host="100.64.1.2") as c:
        assert c.get("/api/auth/state").json() == {"has_password": False, "can_setup": False}
        assert c.post("/api/auth/setup", json={"password": PW}, headers=HX).status_code == 403


def test_setup_refused_foreign_origin(tmp_path):
    with client_for(make_settings(tmp_path, terminals_dir=tmp_path / "t")) as c:
        h = {**HX, "origin": "https://jahat.example"}
        assert c.post("/api/auth/setup", json={"password": PW}, headers=h).status_code == 403


def test_setup_csrf_and_validation(tmp_path):
    with client_for(make_settings(tmp_path, terminals_dir=tmp_path / "t")) as c:
        assert c.post("/api/auth/setup", json={"password": PW}).status_code == 403          # tanpa X-TradeDesk
        assert c.post("/api/auth/setup", content=b"x", headers={**HX, "content-type": "text/plain"}).status_code == 403
        r = c.post("/api/auth/setup", json={"password": "pendek"}, headers=HX)
        assert r.status_code == 422
        assert c.get("/api/auth/state").json()["has_password"] is False


# ---------- find_installed / make_template ----------
def fake_install(base: Path, name="MetaTrader 5 EXNESS") -> Path:
    d = base / name
    (d / "Config").mkdir(parents=True)
    (d / "terminal64.exe").write_bytes(b"MZ")
    (d / "Config" / "accounts.dat").write_bytes(b"rahasia")
    (d / "Config" / "common.ini").write_bytes(b"\xff\xfe" + "[Common]\r\nLogin=12345\r\nServer=Exness-Real\r\nKeep=1\r\n".encode("utf-16-le"))
    for sub in ("Bases", "logs", "Tester", "MQL5/Logs", "Profiles/Charts"):
        (d / sub).mkdir(parents=True)
        (d / sub / "x.dat").write_bytes(b"data")
    (d / "MQL5" / "Experts").mkdir(parents=True)
    (d / "MQL5" / "Experts" / "a.ex5").write_bytes(b"ex5")
    return d


def test_find_installed(tmp_path):
    pf, local = tmp_path / "pf", tmp_path / "local"
    fake_install(pf)
    fake_install(local / "Programs", "MetaTrader 5")
    (pf / "Kosong").mkdir()
    found = terminals.find_installed({"ProgramFiles": str(pf), "LOCALAPPDATA": str(local)})
    brokers = sorted(i["broker"] for i in found)
    assert brokers == ["EXNESS", "MetaTrader 5"]
    assert all(Path(i["path"]).joinpath("terminal64.exe").is_file() for i in found)
    assert terminals.find_installed({}) == []


def snapshot(d: Path) -> dict:
    return {str(p.relative_to(d)): p.read_bytes() for p in d.rglob("*") if p.is_file()}


def test_make_template_clean_and_source_untouched(tmp_path):
    src = fake_install(tmp_path / "pf")
    before = snapshot(src)
    root = tmp_path / "root"
    dest = terminals.make_template(src, root)
    assert dest == root / "_template" and terminals.template_ready(root)
    assert snapshot(src) == before                                    # sumber tidak berubah
    got = snapshot(dest)
    assert "Config\\accounts.dat" not in got
    for gone in ("Bases", "logs", "Tester", "MQL5\\Logs", "Profiles\\Charts"):
        assert not (dest / gone).exists()
    assert (dest / "MQL5" / "Experts" / "a.ex5").is_file()
    ini = terminals._read_ini(dest / "Config" / "common.ini")
    assert "Login=\r" in ini and "Server=\r" in ini and "Keep=1" in ini and "12345" not in ini
    assert not (root / ".{}.partial".format("_template")).exists()


def test_make_template_failure_leaves_no_partial(tmp_path, monkeypatch):
    src = fake_install(tmp_path / "pf")
    root = tmp_path / "root"
    monkeypatch.setattr(terminals, "_blank_login", lambda ini: (_ for _ in ()).throw(OSError("disk penuh")))
    with pytest.raises(OSError):
        terminals.make_template(src, root)
    assert not (root / "_template").exists() and not list(root.glob(".*partial"))


def test_make_template_refusals(tmp_path):
    src = fake_install(tmp_path / "pf")
    with pytest.raises(terminals.TerminalError):
        terminals.make_template(tmp_path / "tidak-ada", tmp_path / "r")
    with pytest.raises(terminals.TerminalError):
        terminals.make_template(src, src / "dalam")                    # tujuan di dalam sumber
    with pytest.raises(terminals.TerminalError, match="Ruang"):
        terminals.make_template(src, tmp_path / "r2", min_free_bytes=10 ** 18)
    terminals.make_template(src, tmp_path / "r3")
    with pytest.raises(terminals.TerminalError, match="sudah"):
        terminals.make_template(src, tmp_path / "r3")


# ---------- resolve_dir ----------
def test_resolve_dir(tmp_path):
    reg = Registry(tmp_path / "td.db")
    legacy = tmp_path / "legacy"
    # D: tidak ada -> folder data, lalu tersimpan
    assert terminals.resolve_dir(reg, tmp_path / "td.db", legacy=str(legacy)) == tmp_path / "terminals"
    legacy.mkdir()
    assert terminals.resolve_dir(reg, tmp_path / "td.db", legacy=str(legacy)) == tmp_path / "terminals"   # tidak berpindah
    reg2 = Registry(tmp_path / "td2.db")
    assert terminals.resolve_dir(reg2, tmp_path / "td2.db", legacy=str(legacy)) == legacy                   # pengguna lama
    assert reg2.get_setting(terminals.DIR_SETTING) == str(legacy)


def test_env_dir_wins(tmp_path, monkeypatch):
    monkeypatch.setenv("TRADEDESK_TERMINALS_DIR", str(tmp_path / "dari-env"))
    assert Settings().terminals_dir == tmp_path / "dari-env"
    monkeypatch.delenv("TRADEDESK_TERMINALS_DIR")
    assert Settings().terminals_dir is None


def test_server_picks_data_dir_when_unset(tmp_path, monkeypatch):
    monkeypatch.setattr(terminals, "LEGACY_DIR", str(tmp_path / "tidak-ada"))
    with client_for(make_settings(tmp_path)) as c:
        r = c.post("/api/auth/setup", json={"password": PW}, headers=HX)
        assert r.status_code == 200
        assert c.get("/api/terminals/setup").json()["template_ok"] is False


# ---------- API setup terminal ----------
def test_terminals_setup_api(tmp_path, monkeypatch):
    pf = tmp_path / "pf"
    src = fake_install(pf)
    monkeypatch.setenv("ProgramFiles", str(pf))
    monkeypatch.delenv("ProgramFiles(x86)", raising=False)
    monkeypatch.delenv("LOCALAPPDATA", raising=False)
    root = tmp_path / "root"
    with client_for(make_settings(tmp_path, terminals_dir=root)) as c:
        assert c.get("/api/terminals/setup").status_code == 401                  # wajib login
        c.post("/api/auth/setup", json={"password": PW}, headers=HX)
        st = c.get("/api/terminals/setup").json()
        assert st["template_ok"] is False and [i["path"] for i in st["installed"]] == [str(src)]
        assert c.post("/api/terminals/setup", json={"source": str(src)}).status_code == 403   # CSRF
        assert c.post("/api/terminals/setup", json={"source": str(tmp_path)}, headers=HX).status_code == 422  # bukan hasil pencarian
        assert c.post("/api/terminals/setup", json={"source": str(src)}, headers={**HX, "x-forwarded-for": "9.9.9.9"}).status_code == 403
        r = c.post("/api/terminals/setup", json={"source": str(src)}, headers=HX)
        assert r.status_code == 200 and r.json()["template_ok"] is True
        assert c.get("/api/terminals/setup").json() == {"template_ok": True, "installed": []}
        assert c.post("/api/terminals/setup", json={"source": str(src)}, headers=HX).status_code == 409   # sudah ada
