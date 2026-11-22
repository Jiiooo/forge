"""T16-1: migrasi TradeDesk -> Forge (salin, tidak menimpa, tidak menghapus) + fallback env."""
import sqlite3
from pathlib import Path

from forge import migrate
from forge.config import Settings, env


def _mkdb(p: Path, val: str = "lama") -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(p)
    c.execute("CREATE TABLE t (v TEXT)")
    c.execute("INSERT INTO t VALUES (?)", (val,))
    c.commit()
    c.close()


def _val(p: Path) -> str:
    c = sqlite3.connect(p)
    try:
        return c.execute("SELECT v FROM t").fetchone()[0]
    finally:
        c.close()


def _bundle(tmp_path: Path):
    appdata = tmp_path / "AppData"
    old = appdata / "TradeDesk" / "data"
    new = appdata / "Forge" / "data"
    env_ = {"APPDATA": str(appdata)}
    s = Settings(db_path=new / "forge.db", accounts_file=new / "accounts.json", metrics_dir=new / "metrics")
    return env_, old, new, s


def test_env_prefers_forge_then_legacy():
    assert env("X", "d", {}) == "d"
    assert env("X", "d", {"TRADEDESK_X": "lama"}) == "lama"
    assert env("X", "d", {"TRADEDESK_X": "lama", "FORGE_X": "baru"}) == "baru"


def test_empty_nothing_to_do(tmp_path):
    env_, old, new, s = _bundle(tmp_path)
    s2, msg = migrate.prepare(s, env_)
    assert s2 is s and msg == "skip" and not new.exists()


def test_only_legacy_is_copied_and_old_kept(tmp_path):
    env_, old, new, s = _bundle(tmp_path)
    _mkdb(old / "tradedesk.db")
    (old / "accounts.json").write_text("[]")
    (old / "metrics").mkdir()
    (old / "metrics" / "a.csv").write_text("x")
    (old / "journal-files").mkdir()
    (old / "journal-files" / "s.png").write_text("lampiran")
    (old / "terminals").mkdir()
    (old / "terminals" / "t.bin").write_text("jangan disalin")
    s2, msg = migrate.prepare(s, env_)
    assert s2 is s and msg.startswith("ok")
    assert _val(new / "forge.db") == "lama"
    assert (new / "accounts.json").exists() and (new / "metrics" / "a.csv").exists()
    assert (new / "journal-files" / "s.png").read_text() == "lampiran"
    assert (new / migrate.MARK).exists()
    assert not (new / "terminals").exists()
    assert (old / "tradedesk.db").exists() and (old / "accounts.json").exists()   # lama utuh


def test_both_exist_not_overwritten(tmp_path):
    env_, old, new, s = _bundle(tmp_path)
    _mkdb(old / "tradedesk.db", "lama")
    _mkdb(new / "forge.db", "baru")
    s2, msg = migrate.prepare(s, env_)
    assert msg == "skip" and _val(new / "forge.db") == "baru"


def test_corrupt_copy_falls_back_to_old(tmp_path):
    env_, old, new, s = _bundle(tmp_path)
    old.mkdir(parents=True)
    (old / "tradedesk.db").write_bytes(b"bukan sqlite" * 500)
    (old / "accounts.json").write_text("[]")
    s2, msg = migrate.prepare(s, env_)
    assert msg.startswith("fallback")
    assert s2.db_path == old / "tradedesk.db" and s2.accounts_file == old / "accounts.json"
    assert not (new / "forge.db").exists() and not (new / "accounts.json").exists()   # tidak ada sisa setengah jadi
    assert (old / "tradedesk.db").read_bytes() == b"bukan sqlite" * 500


def test_repo_mode_same_dir_rename_copy(tmp_path):
    d = tmp_path / "backend" / "data"
    _mkdb(d / "tradedesk.db")
    s = Settings(db_path=d / "forge.db")
    s2, msg = migrate.prepare(s, {})
    assert s2 is s and msg.startswith("ok") and _val(d / "forge.db") == "lama"
    assert (d / "tradedesk.db").exists()


def test_real_key_env_forge_and_legacy(monkeypatch):
    """Kunci 1 trading real: FORGE_ALLOW_REAL persis '1'; nama lama tetap bekerja; FORGE menang (0 menutup walau lama '1')."""
    for k in ("FORGE_ALLOW_REAL", "TRADEDESK_ALLOW_REAL"):
        monkeypatch.delenv(k, raising=False)
    assert Settings().allow_real is False
    monkeypatch.setenv("TRADEDESK_ALLOW_REAL", "1")
    assert Settings().allow_real is True
    monkeypatch.setenv("FORGE_ALLOW_REAL", "0")
    assert Settings().allow_real is False
    monkeypatch.setenv("FORGE_ALLOW_REAL", "1")
    assert Settings().allow_real is True
    monkeypatch.setenv("FORGE_ALLOW_REAL", "true")
    assert Settings().allow_real is False
