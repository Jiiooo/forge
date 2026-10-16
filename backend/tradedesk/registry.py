"""Registry akun di SQLite (sqlite3 bawaan). Tidak pernah menyimpan password."""
from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path

from .protocol import AccountSpec

ALLOWED_KEYS = {"id", "broker", "login", "server", "terminal_path"}
FORBIDDEN_KEYS = {"password", "pass", "pwd", "investor"}


def load_accounts_file(path: Path) -> list[AccountSpec]:
    """Baca daftar akun dari JSON. Kunci berbau password ditolak keras."""
    if not path.exists():
        return []
    rows = json.loads(path.read_text(encoding="utf-8"))
    specs = []
    for i, row in enumerate(rows):
        bad = {k for k in row if k.lower() in FORBIDDEN_KEYS}
        if bad:
            raise ValueError(f"{path.name} baris {i}: kunci {sorted(bad)} dilarang. Password tidak pernah disimpan aplikasi.")
        unknown = set(row) - ALLOWED_KEYS
        missing = ALLOWED_KEYS - set(row)
        if unknown or missing:
            raise ValueError(f"{path.name} baris {i}: kunci tidak dikenal {sorted(unknown)}, kurang {sorted(missing)}")
        specs.append(AccountSpec(id=str(row["id"]), broker=str(row["broker"]), login=int(row["login"]),
                                 server=str(row["server"]), terminal_path=str(row["terminal_path"])))
    ids = [s.id for s in specs]
    if len(ids) != len(set(ids)):
        raise ValueError(f"{path.name}: id akun ganda")
    paths = [s.terminal_path.lower() for s in specs]
    if len(paths) != len(set(paths)):
        raise ValueError(f"{path.name}: satu terminal_path dipakai lebih dari satu akun (1 terminal = 1 akun)")
    return specs


class Registry:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.execute(
            """CREATE TABLE IF NOT EXISTS accounts (
                 id TEXT PRIMARY KEY, broker TEXT NOT NULL, login INTEGER NOT NULL, server TEXT NOT NULL,
                 terminal_path TEXT NOT NULL, offset_s INTEGER, offset_updated INTEGER)"""
        )
        self.conn.commit()

    def upsert(self, spec: AccountSpec) -> None:
        """Simpan/ubah data akun, offset yang sudah diketahui dipertahankan."""
        self.conn.execute(
            """INSERT INTO accounts (id, broker, login, server, terminal_path) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET broker=excluded.broker, login=excluded.login,
                 server=excluded.server, terminal_path=excluded.terminal_path""",
            (spec.id, spec.broker, spec.login, spec.server, spec.terminal_path),
        )
        self.conn.commit()

    def save_offset(self, account_id: str, offset_s: int) -> None:
        self.conn.execute("UPDATE accounts SET offset_s=?, offset_updated=? WHERE id=?",
                          (offset_s, int(time.time()), account_id))
        self.conn.commit()

    def list(self, only: set[str] | None = None) -> list[AccountSpec]:
        rows = self.conn.execute(
            "SELECT id, broker, login, server, terminal_path, offset_s FROM accounts ORDER BY id").fetchall()
        return [AccountSpec(*r) for r in rows if only is None or r[0] in only]

    def close(self) -> None:
        self.conn.close()
