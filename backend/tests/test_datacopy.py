import hashlib
import sqlite3

import pytest

from forge import datacopy


def _tree_hash(root):
    h = hashlib.sha256()
    for p in sorted(root.rglob("*")):
        h.update(str(p.relative_to(root)).encode())
        if p.is_file():
            h.update(p.read_bytes())
    return h.hexdigest()


@pytest.fixture
def src(tmp_path):
    s = tmp_path / "repo" / "backend"
    (s / "data").mkdir(parents=True)
    con = sqlite3.connect(s / "data" / "forge.db")
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE t(v TEXT)")
    con.executemany("INSERT INTO t VALUES(?)", [("a",), ("b",)])
    con.commit()
    con.close()
    (s / "data" / "vapid.pem").write_text("PEM")
    (s / "data" / "backups").mkdir()
    (s / "data" / "backups" / "old.db").write_text("x")
    (s / "accounts.json").write_text("[]")
    (s / "metrics").mkdir()
    (s / "metrics" / "a-2026-11.csv").write_text("1,2")
    return s


def test_success_copies_everything(src, tmp_path):
    dst = tmp_path / "new" / "data"
    before = _tree_hash(src)
    done = datacopy.copy_data(src, dst)
    assert set(done) == {"forge.db", "vapid.pem", "accounts.json", "metrics"}
    con = sqlite3.connect(dst / "forge.db")
    assert con.execute("SELECT v FROM t ORDER BY v").fetchall() == [("a",), ("b",)]
    con.close()
    assert (dst / "vapid.pem").read_text() == "PEM"
    assert (dst / "accounts.json").read_text() == "[]"
    assert (dst / "metrics" / "a-2026-11.csv").read_text() == "1,2"
    assert not (dst / "backups").exists()
    assert not (dst / datacopy.TMP_NAME).exists()
    assert _tree_hash(src) == before  # sumber tidak berubah


def test_optional_files_missing_ok(src, tmp_path):
    (src / "data" / "vapid.pem").unlink()
    (src / "accounts.json").unlink()
    done = datacopy.copy_data(src, tmp_path / "d")
    assert set(done) == {"forge.db", "metrics"}


def test_existing_destination_refused_untouched(src, tmp_path):
    dst = tmp_path / "d"
    dst.mkdir()
    (dst / "forge.db").write_bytes(b"punya pengguna")
    before = _tree_hash(dst)
    with pytest.raises(datacopy.CopyError):
        datacopy.copy_data(src, dst)
    assert _tree_hash(dst) == before


def test_missing_source_db(tmp_path):
    (tmp_path / "s").mkdir()
    with pytest.raises(datacopy.CopyError):
        datacopy.copy_data(tmp_path / "s", tmp_path / "d")
    assert not (tmp_path / "d" / "forge.db").exists()


def test_corrupt_source_leaves_no_db(src, tmp_path):
    (src / "data" / "forge.db").write_bytes(b"bukan sqlite" * 500)
    dst = tmp_path / "d"
    before = _tree_hash(src)
    with pytest.raises(datacopy.CopyError):
        datacopy.copy_data(src, dst)
    assert not (dst / "forge.db").exists()
    assert not (dst / datacopy.TMP_NAME).exists()
    assert not (dst / "vapid.pem").exists()
    assert _tree_hash(src) == before


def test_integrity_failure_cleans_up(src, tmp_path, monkeypatch):
    real = datacopy._copy_db

    def bad(s, t):
        real(s, t)
        raise datacopy.CopyError("integrity_check gagal: x")

    monkeypatch.setattr(datacopy, "_copy_db", bad)
    dst = tmp_path / "d"
    with pytest.raises(datacopy.CopyError):
        datacopy.copy_data(src, dst)
    assert list(dst.iterdir()) == []


def test_late_failure_rolls_back_db_and_files(src, tmp_path, monkeypatch):
    def boom(*a, **k):
        raise OSError("disk penuh")

    monkeypatch.setattr(datacopy.shutil, "copytree", boom)
    dst = tmp_path / "d"
    with pytest.raises(datacopy.CopyError):
        datacopy.copy_data(src, dst)
    assert list(dst.iterdir()) == []


def test_cli_lines(src, tmp_path, capsys):
    assert datacopy.main([str(src), str(tmp_path / "d")]) == 0
    assert capsys.readouterr().out.startswith("COPY ok")
    assert datacopy.main([str(src), str(tmp_path / "d")]) == 1
    assert capsys.readouterr().out.startswith("COPY error")


def test_live_wal_source_is_consistent(src, tmp_path):
    w = sqlite3.connect(src / "data" / "forge.db")
    w.execute("PRAGMA wal_autocheckpoint=0")
    w.execute("INSERT INTO t VALUES('live')")
    w.commit()  # masih di -wal, server "jalan"
    try:
        datacopy.copy_data(src, tmp_path / "d")
    finally:
        w.close()
    con = sqlite3.connect(tmp_path / "d" / "forge.db")
    assert ("live",) in con.execute("SELECT v FROM t").fetchall()
    con.close()


def test_legacy_db_name_is_read(src, tmp_path):
    (src / "data" / "forge.db").rename(src / "data" / "tradedesk.db")
    dst = tmp_path / "d"
    done = datacopy.copy_data(src, dst)
    assert "forge.db" in done and (dst / "forge.db").is_file()
