import json
import os
import socket
import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

from test_api import PASSWORD, InProcHandle
from fake_mt5 import FakeMT5
from tradedesk import backup
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.registry import Registry

NOW = 1_800_000_000.0


def _mkdb(path, rows=()):
    con = sqlite3.connect(path)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA wal_autocheckpoint=0")
    con.execute("CREATE TABLE IF NOT EXISTS t(v TEXT)")
    con.executemany("INSERT INTO t VALUES (?)", [(r,) for r in rows])
    con.commit()
    return con


def _values(path):
    con = sqlite3.connect(path)
    try:
        return [r[0] for r in con.execute("SELECT v FROM t ORDER BY rowid")]
    finally:
        con.close()


def test_backup_includes_uncheckpointed_wal(tmp_path):
    db = tmp_path / "d.db"
    con = _mkdb(db, ["a", "b"])           # tetap terbuka: baris ada di -wal, belum di-checkpoint
    assert (tmp_path / "d.db-wal").stat().st_size > 0
    f = backup.make_backup(db, tmp_path / "bk", NOW)
    con.close()
    assert f.name == "tradedesk-20270115-080000.db"
    assert _values(f) == ["a", "b"] and backup._integrity(f)
    assert not list((tmp_path / "bk").glob("*.tmp"))


def test_prune_keeps_newest_and_ignores_others(tmp_path):
    d = tmp_path / "bk"
    d.mkdir()
    for i in range(5):
        (d / f"tradedesk-2027010{i}-000000.db").write_text("x")
    (d / "catatan.txt").write_text("x")
    (d / "pre-restore-1").mkdir()
    gone = backup.prune(d, 2)
    assert [p.name for p in backup.list_backups(d)] == ["tradedesk-20270103-000000.db", "tradedesk-20270104-000000.db"]
    assert len(gone) == 3 and (d / "catatan.txt").exists() and (d / "pre-restore-1").exists()


def test_due_logic(tmp_path):
    d = tmp_path / "bk"
    d.mkdir()
    assert backup.due(d, NOW)
    f = d / "tradedesk-20270101-000000.db"
    f.write_text("x")
    os.utime(f, (NOW - 2 * 3600, NOW - 2 * 3600))
    assert not backup.due(d, NOW)
    os.utime(f, (NOW - 30 * 3600, NOW - 30 * 3600))
    assert backup.due(d, NOW)


def _settings(tmp_path, **kw):
    return Settings(host="127.0.0.1", port=kw.pop("port", 8000), db_path=tmp_path / "td.db",
                    accounts_file=tmp_path / "accounts.json", metrics_dir=tmp_path / "metrics",
                    frontend_dist=tmp_path / "dist", backup_dir=tmp_path / "bk", backup_keep=14, **kw)


def test_failure_records_error_and_leaves_no_tmp(tmp_path):
    s = _settings(tmp_path)                # DB tidak ada -> gagal
    st = backup.BackupState()
    assert backup.run_once(s, st, NOW) is False
    assert st.last_error and st.last_ok_at is None
    assert not list((tmp_path / "bk").glob("*.tmp"))
    _mkdb(s.db_path, ["z"]).close()
    assert backup.run_once(s, st, NOW) is True and st.last_error is None and st.last_ok_at == NOW


def test_unwritable_backup_dir(tmp_path):
    (tmp_path / "bk").write_text("file, bukan folder")
    _mkdb(tmp_path / "td.db", ["z"]).close()
    st = backup.BackupState()
    assert backup.run_once(_settings(tmp_path), st, NOW) is False and st.last_error


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_restore_refused_when_server_listening(tmp_path):
    _mkdb(tmp_path / "td.db", ["now"]).close()
    src = backup.make_backup(tmp_path / "td.db", tmp_path / "bk", NOW)
    with socket.socket() as srv:
        srv.bind(("127.0.0.1", 0))
        srv.listen()
        s = _settings(tmp_path, port=srv.getsockname()[1])
        with pytest.raises(backup.BackupError, match="hidup"):
            backup.restore(src, s, NOW)


def test_restore_ok_makes_pre_restore(tmp_path):
    db = tmp_path / "td.db"
    _mkdb(db, ["lama"]).close()
    src = backup.make_backup(db, tmp_path / "bk", NOW)
    con = sqlite3.connect(db)
    con.execute("INSERT INTO t VALUES ('baru')")
    con.commit()
    con.close()
    s = _settings(tmp_path, port=_free_port())
    safe = backup.restore(src, s, NOW + 5)
    assert _values(db) == ["lama"]
    assert _values(safe / "td.db") == ["lama", "baru"]
    assert not (tmp_path / "td.db-wal").exists()


def test_restore_corrupt_source_rejected_before_overwrite(tmp_path):
    db = tmp_path / "td.db"
    _mkdb(db, ["aman"]).close()
    bad = tmp_path / "bk" / "tradedesk-20270101-000000.db"
    bad.parent.mkdir()
    bad.write_bytes(b"ini bukan sqlite" * 100)
    with pytest.raises(backup.BackupError, match="integrity"):
        backup.restore(bad, _settings(tmp_path, port=_free_port()), NOW)
    assert _values(db) == ["aman"] and not list((tmp_path / "bk").glob("pre-restore-*"))


def test_cli_list_and_now(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("TRADEDESK_DB", str(tmp_path / "td.db"))
    monkeypatch.setenv("TRADEDESK_BACKUP_DIR", str(tmp_path / "bk"))
    _mkdb(tmp_path / "td.db", ["x"]).close()
    assert backup.main(["now"]) == 0
    assert backup.main(["list"]) == 0
    assert "1 backup" in capsys.readouterr().out


@pytest.fixture
def client(tmp_path):
    accounts = [{"id": "ex1", "broker": "Exness", "login": 1001, "server": "Demo-Server",
                 "terminal_path": str(tmp_path / "a" / "terminal64.exe")}]
    (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>TradeDesk</html>", encoding="utf-8")
    settings = _settings(tmp_path)
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    reg.close()
    spawn = lambda spec: InProcHandle(spec, FakeMT5(login=spec.login, server=spec.server))  # noqa: E731
    with TestClient(create_app(settings, spawn=spawn, now=time.time), base_url="http://127.0.0.1:8000") as c:
        yield c


def test_status_requires_session_and_reports_startup_backup(client):
    assert client.get("/api/backup/status").status_code == 401
    assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
    for _ in range(50):                    # backup start berjalan di thread
        r = client.get("/api/backup/status")
        if r.json()["last_ok_at"]:
            break
        time.sleep(0.1)
    assert r.status_code == 200 and r.json()["last_ok_at"] and r.json()["count"] == 1


def test_backup_is_standalone_file(tmp_path):
    con = _mkdb(tmp_path / "d.db", ["a"])
    f = backup.make_backup(tmp_path / "d.db", tmp_path / "bk", NOW)
    con.close()
    assert sorted(p.name for p in (tmp_path / "bk").iterdir()) == [f.name]
