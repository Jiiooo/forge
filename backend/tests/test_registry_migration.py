"""T7A-1: registry DB otoritatif, migrasi kolom, impor accounts.json, soft delete."""
import json
import sqlite3

import pytest

from tradedesk.protocol import AccountSpec
from tradedesk.registry import Registry


def spec(i, path=None, login=None, server="Exness-MT5Trial7"):
    return AccountSpec(id=i, broker="Exness", login=login or 1000 + len(i), server=server,
                       terminal_path=path or f"D:\\MT5\\{i}\\terminal64.exe")


OLD_SCHEMA = """CREATE TABLE IF NOT EXISTS accounts (
         id TEXT PRIMARY KEY, broker TEXT NOT NULL, login INTEGER NOT NULL, server TEXT NOT NULL,
         terminal_path TEXT NOT NULL, offset_s INTEGER, offset_updated INTEGER)"""


def cols(db):
    c = sqlite3.connect(db)
    try:
        return {r[1] for r in c.execute("PRAGMA table_info(accounts)")}
    finally:
        c.close()


def test_migrasi_db_lama(tmp_path):
    db = tmp_path / "t.db"
    c = sqlite3.connect(db)
    c.execute(OLD_SCHEMA)
    c.execute("INSERT INTO accounts VALUES ('a1','Exness',11,'S','D:\\a1\\t.exe',10800,1)")
    c.execute("INSERT INTO accounts VALUES ('a2','Exness',22,'S','D:\\a2\\t.exe',NULL,NULL)")
    c.commit(); c.close()
    reg = Registry(db)
    assert {"created_by", "label", "deleted_at"} <= cols(db)
    rows = reg._read("SELECT id, created_by, label, deleted_at, offset_s FROM accounts ORDER BY id")
    assert rows == [("a1", "file", None, None, 10800), ("a2", "file", None, None, None)]
    reg.close()
    Registry(db).close()  # idempoten: buka lagi tidak error


def test_aturan1_insert_baru_dari_file(tmp_path):
    reg = Registry(tmp_path / "t.db")
    run = reg.sync_accounts_file([spec("a1")])
    assert [s.id for s in run] == ["a1"]
    assert reg._read("SELECT created_by FROM accounts")[0][0] == "file"


def test_aturan2_update_dari_file_offset_tetap(tmp_path):
    reg = Registry(tmp_path / "t.db")
    reg.sync_accounts_file([spec("a1")])
    reg.save_offset("a1", 10800)
    run = reg.sync_accounts_file([spec("a1", login=9999)])
    assert run[0].login == 9999 and run[0].offset_s == 10800


def test_aturan3_terhapus_tidak_disentuh(tmp_path, caplog):
    reg = Registry(tmp_path / "t.db")
    reg.sync_accounts_file([spec("a1"), spec("a2")])
    reg.soft_delete("a1")
    with caplog.at_level("WARNING"):
        run = reg.sync_accounts_file([spec("a1", login=777), spec("a2")])
    assert [s.id for s in run] == ["a2"]
    assert reg._read("SELECT login FROM accounts WHERE id='a1'")[0][0] != 777
    assert "sudah dihapus dari aplikasi" in caplog.text


def test_aturan4_app_tidak_disentuh(tmp_path, caplog):
    reg = Registry(tmp_path / "t.db")
    reg.insert_app_account(spec("a1", login=5), "Label")
    with caplog.at_level("WARNING"):
        run = reg.sync_accounts_file([spec("a1", login=777)])
    assert run[0].login == 5
    assert "a1" in caplog.text


def test_akun_app_ikut_jalan_akun_file_hilang_tidak(tmp_path):
    reg = Registry(tmp_path / "t.db")
    reg.sync_accounts_file([spec("f1"), spec("f2")])
    reg.insert_app_account(spec("ap"), None)
    run = reg.sync_accounts_file([spec("f1")])
    assert sorted(s.id for s in run) == ["ap", "f1"]
    assert len(reg._read("SELECT id FROM accounts")) == 3  # baris f2 tetap ada


def test_soft_delete_tidak_hidup_lagi_saat_restart(tmp_path):
    db = tmp_path / "t.db"
    reg = Registry(db)
    reg.sync_accounts_file([spec("a1"), spec("a2")])
    reg.soft_delete("a1")
    reg.close()
    reg2 = Registry(db)
    run = reg2.sync_accounts_file([spec("a1"), spec("a2")])
    assert [s.id for s in run] == ["a2"]
    assert [s.id for s in reg2.list()] == ["a2"]


def test_insert_app_ditolak_id_pernah_dihapus_dan_path_bentrok(tmp_path):
    reg = Registry(tmp_path / "t.db")
    reg.sync_accounts_file([spec("a1"), spec("a2")])
    reg.soft_delete("a1")
    with pytest.raises(ValueError, match="pernah dipakai"):
        reg.insert_app_account(spec("a1"), None)
    with pytest.raises(ValueError, match="terminal_path"):
        reg.insert_app_account(spec("a3", path="D:\\MT5\\a2\\TERMINAL64.exe"), None)
    with pytest.raises(ValueError, match="sudah ada"):
        reg.insert_app_account(spec("a2", path="D:\\x\\t.exe"), None)
    # path akun terhapus boleh dipakai lagi
    reg.insert_app_account(spec("a3", path="D:\\MT5\\a1\\terminal64.exe"), "x")


def test_path_bentrok_gabungan_db_dan_file_gagal_start(tmp_path):
    reg = Registry(tmp_path / "t.db")
    reg.insert_app_account(spec("ap", path="D:\\MT5\\same\\t.exe"), None)
    with pytest.raises(ValueError, match="terminal_path"):
        reg.sync_accounts_file([spec("f1", path="D:\\MT5\\same\\t.exe")])


def test_active_count_abaikan_terhapus(tmp_path):
    reg = Registry(tmp_path / "t.db")
    reg.sync_accounts_file([spec("a1"), spec("a2"), spec("a3")])
    assert reg.active_count() == 3
    reg.soft_delete("a2")
    assert reg.active_count() == 2
    assert reg.soft_delete("a2") is False  # sudah terhapus
    assert reg.soft_delete("zzz") is False


def test_meniru_accounts_json_pengguna_dua_akun(tmp_path):
    f = tmp_path / "accounts.json"
    f.write_text(json.dumps([
        {"id": "exness-demo-1", "broker": "Exness", "login": 111, "server": "Exness-MT5Trial7", "terminal_path": "D:\\MT5\\one\\terminal64.exe"},
        {"id": "exness-demo-2", "broker": "Exness", "login": 222, "server": "Exness-MT5Trial7", "terminal_path": "D:\\MT5\\two\\terminal64.exe"},
    ]), encoding="utf-8")
    from tradedesk.registry import load_accounts_file
    reg = Registry(tmp_path / "t.db")
    file_specs = load_accounts_file(f)
    assert reg.sync_accounts_file(file_specs) == file_specs
    reg.save_offset("exness-demo-1", 10800)
    again = reg.sync_accounts_file(file_specs)  # restart: sama persis, offset terbawa
    assert [(s.id, s.login, s.terminal_path) for s in again] == [(s.id, s.login, s.terminal_path) for s in file_specs]
    assert again[0].offset_s == 10800
