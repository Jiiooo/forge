"""Penyimpanan SQLite (sqlite3 bawaan): akun, settings, sesi, peta simbol, watchlist.
Tabel commands (order) ada di orders.py dan memakai file database yang sama.

Tidak pernah menyimpan password broker. Password aplikasi hanya sebagai hash argon2 (lihat auth.py).
"""
from __future__ import annotations

import json
import logging
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from .protocol import AccountSpec

log = logging.getLogger(__name__)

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


SCHEMA = (
    """CREATE TABLE IF NOT EXISTS accounts (
         id TEXT PRIMARY KEY, broker TEXT NOT NULL, login INTEGER NOT NULL, server TEXT NOT NULL,
         terminal_path TEXT NOT NULL, offset_s INTEGER, offset_updated INTEGER)""",
    "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    """CREATE TABLE IF NOT EXISTS sessions (
         token_hash TEXT PRIMARY KEY, created INTEGER NOT NULL, expires INTEGER NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS symbol_map (
         account_id TEXT NOT NULL, broker_symbol TEXT NOT NULL, canonical TEXT NOT NULL,
         status TEXT NOT NULL CHECK (status IN ('proposed', 'confirmed')),
         PRIMARY KEY (account_id, broker_symbol))""",
    """CREATE TABLE IF NOT EXISTS watchlists (
         account_id TEXT NOT NULL, symbol TEXT NOT NULL, position INTEGER NOT NULL,
         PRIMARY KEY (account_id, symbol))""",
    """CREATE TABLE IF NOT EXISTS account_events (
         id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, t INTEGER NOT NULL, kind TEXT NOT NULL,
         detail TEXT NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS account_events_acc ON account_events (account_id, id)",
)


class Registry:
    """Pemilik tunggal koneksi SQLite. Semua akses lewat satu kunci (dipanggil dari threadpool FastAPI)."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path, timeout=5.0, check_same_thread=False)
        self.lock = threading.Lock()
        with self.lock:
            # WAL: proses worker ikut menulis tabel commands lewat koneksinya sendiri (orders.CommandStore)
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)
            self._migrate_accounts()
            self.conn.commit()

    def _migrate_accounts(self) -> None:
        """Tambah kolom T7A-1 pada DB lama (idempoten). Dipanggil di bawah self.lock."""
        have = {r[1] for r in self.conn.execute("PRAGMA table_info(accounts)")}
        for col, ddl in (("created_by", "TEXT NOT NULL DEFAULT 'file'"), ("label", "TEXT"), ("deleted_at", "INTEGER"),
                          ("real_enabled_at", "INTEGER"), ("real_login", "INTEGER"), ("real_server", "TEXT")):
            if col not in have:
                self.conn.execute(f"ALTER TABLE accounts ADD COLUMN {col} {ddl}")

    def _write(self, sql: str, params: tuple = ()) -> None:
        with self.lock:
            self.conn.execute(sql, params)
            self.conn.commit()

    def _read(self, sql: str, params: tuple = ()) -> list[tuple]:
        with self.lock:
            return self.conn.execute(sql, params).fetchall()

    # ---------- akun ----------
    def upsert(self, spec: AccountSpec) -> None:
        """Simpan/ubah data akun, offset yang sudah diketahui dipertahankan."""
        self._write(
            """INSERT INTO accounts (id, broker, login, server, terminal_path) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET broker=excluded.broker, login=excluded.login,
                 server=excluded.server, terminal_path=excluded.terminal_path""",
            (spec.id, spec.broker, spec.login, spec.server, spec.terminal_path),
        )

    def save_offset(self, account_id: str, offset_s: int) -> None:
        self._write("UPDATE accounts SET offset_s=?, offset_updated=? WHERE id=?",
                    (offset_s, int(time.time()), account_id))

    def list(self, only: set[str] | None = None) -> list[AccountSpec]:
        """Akun aktif saja (deleted_at kosong)."""
        rows = self._read("SELECT id, broker, login, server, terminal_path, offset_s FROM accounts "
                          "WHERE deleted_at IS NULL ORDER BY id")
        return [AccountSpec(*r) for r in rows if only is None or r[0] in only]

    def active_count(self) -> int:
        return self._read("SELECT COUNT(*) FROM accounts WHERE deleted_at IS NULL")[0][0]

    def sync_accounts_file(self, file_specs: list[AccountSpec]) -> list[AccountSpec]:
        """Impor accounts.json menurut aturan T7A-1, lalu kembalikan akun yang harus dijalankan:
        semua akun aktif dari aplikasi + akun aktif dari file yang id-nya masih ada di file."""
        with self.lock:
            for sp in file_specs:
                row = self.conn.execute("SELECT created_by, deleted_at, broker, login, server, terminal_path "
                                        "FROM accounts WHERE id=?", (sp.id,)).fetchone()
                if row is None:
                    self.conn.execute("INSERT INTO accounts (id, broker, login, server, terminal_path, created_by) "
                                      "VALUES (?, ?, ?, ?, ?, 'file')",
                                      (sp.id, sp.broker, sp.login, sp.server, sp.terminal_path))
                elif row[1] is not None:
                    log.warning("akun %s sudah dihapus dari aplikasi; baris di accounts.json diabaikan", sp.id)
                elif row[0] == "app":
                    if row[2:] != (sp.broker, sp.login, sp.server, sp.terminal_path):
                        log.warning("akun %s dibuat dari aplikasi; isi accounts.json berbeda dan diabaikan", sp.id)
                else:
                    self.conn.execute("UPDATE accounts SET broker=?, login=?, server=?, terminal_path=? WHERE id=?",
                                      (sp.broker, sp.login, sp.server, sp.terminal_path, sp.id))
            self.conn.commit()
            file_ids = {sp.id for sp in file_specs}
            rows = self.conn.execute(
                "SELECT id, broker, login, server, terminal_path, offset_s, created_by FROM accounts "
                "WHERE deleted_at IS NULL ORDER BY id").fetchall()
        run = [AccountSpec(*r[:6]) for r in rows if r[6] == "app" or r[0] in file_ids]
        seen: dict[str, str] = {}
        for a in run:
            key = a.terminal_path.lower()
            if key in seen:
                raise ValueError(f"akun {seen[key]} dan {a.id} memakai terminal_path yang sama (1 terminal = 1 akun)")
            seen[key] = a.id
        return run

    def insert_app_account(self, spec: AccountSpec, label: str | None) -> None:
        """Simpan akun baru dari aplikasi. Id yang pernah dipakai (termasuk yang sudah dihapus) ditolak."""
        with self.lock:
            row = self.conn.execute("SELECT deleted_at FROM accounts WHERE id=?", (spec.id,)).fetchone()
            if row is not None:
                raise ValueError(f"id akun {spec.id} pernah dipakai" if row[0] is not None
                                 else f"id akun {spec.id} sudah ada")
            for (path,) in self.conn.execute("SELECT terminal_path FROM accounts WHERE deleted_at IS NULL"):
                if path.lower() == spec.terminal_path.lower():
                    raise ValueError("terminal_path sudah dipakai akun lain (1 terminal = 1 akun)")
            self.conn.execute("INSERT INTO accounts (id, broker, login, server, terminal_path, created_by, label) "
                              "VALUES (?, ?, ?, ?, ?, 'app', ?)",
                              (spec.id, spec.broker, spec.login, spec.server, spec.terminal_path, label))
            self.conn.commit()

    def soft_delete(self, account_id: str) -> bool:
        """Tandai akun terhapus (baris tetap ada supaya id tidak dipakai ulang). False bila tidak ada/sudah terhapus."""
        with self.lock:
            cur = self.conn.execute("UPDATE accounts SET deleted_at=? WHERE id=? AND deleted_at IS NULL",
                                    (int(time.time()), account_id))
            self.conn.commit()
            return cur.rowcount > 0

    # ---------- settings (JSON) ----------
    def get_setting(self, key: str, default: Any = None) -> Any:
        rows = self._read("SELECT value FROM settings WHERE key=?", (key,))
        if not rows:
            return default
        try:
            return json.loads(rows[0][0])
        except ValueError:
            return default  # data rusak: kembali ke bawaan

    def set_setting(self, key: str, value: Any) -> None:
        self._write("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (key, json.dumps(value)))

    # ---------- sesi (hanya hash token yang disimpan) ----------
    def create_session(self, token_hash: str, expires: int) -> None:
        self._write("INSERT INTO sessions (token_hash, created, expires) VALUES (?, ?, ?)",
                    (token_hash, int(time.time()), expires))

    def session_expires(self, token_hash: str) -> int | None:
        rows = self._read("SELECT expires FROM sessions WHERE token_hash=?", (token_hash,))
        return rows[0][0] if rows else None

    def extend_session(self, token_hash: str, expires: int) -> None:
        self._write("UPDATE sessions SET expires=? WHERE token_hash=?", (expires, token_hash))

    def delete_session(self, token_hash: str) -> None:
        self._write("DELETE FROM sessions WHERE token_hash=?", (token_hash,))

    def purge_sessions(self, now: int) -> None:
        self._write("DELETE FROM sessions WHERE expires<=?", (now,))

    # ---------- peta simbol ----------
    def symbol_map(self, account_id: str) -> list[dict]:
        rows = self._read("SELECT broker_symbol, canonical, status FROM symbol_map WHERE account_id=? ORDER BY broker_symbol",
                          (account_id,))
        return [{"broker_symbol": b, "canonical": c, "status": s} for b, c, s in rows]

    def save_symbol_map(self, account_id: str, rows: list[dict], *, keep_confirmed: bool = False) -> None:
        """Simpan baris peta. keep_confirmed=True: usulan baru tidak menimpa baris yang sudah dikonfirmasi."""
        with self.lock:
            for r in rows:
                if keep_confirmed:
                    self.conn.execute(
                        """INSERT INTO symbol_map (account_id, broker_symbol, canonical, status) VALUES (?, ?, ?, ?)
                           ON CONFLICT(account_id, broker_symbol) DO UPDATE SET canonical=excluded.canonical,
                             status=excluded.status WHERE symbol_map.status <> 'confirmed'""",
                        (account_id, r["broker_symbol"], r["canonical"], r["status"]))
                else:
                    self.conn.execute(
                        """INSERT INTO symbol_map (account_id, broker_symbol, canonical, status) VALUES (?, ?, ?, ?)
                           ON CONFLICT(account_id, broker_symbol) DO UPDATE SET canonical=excluded.canonical,
                             status=excluded.status""",
                        (account_id, r["broker_symbol"], r["canonical"], r["status"]))
            self.conn.commit()

    # ---------- watchlist ----------
    def watchlist(self, account_id: str) -> list[str] | None:
        rows = self._read("SELECT symbol FROM watchlists WHERE account_id=? ORDER BY position", (account_id,))
        return [r[0] for r in rows] if rows else None

    def set_watchlist(self, account_id: str, symbols: list[str]) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM watchlists WHERE account_id=?", (account_id,))
            self.conn.executemany("INSERT INTO watchlists (account_id, symbol, position) VALUES (?, ?, ?)",
                                  [(account_id, s, i) for i, s in enumerate(dict.fromkeys(symbols))])
            self.conn.commit()

    def delete_account_data(self, account_id: str) -> None:
        """T7A-3: hapus watchlist, peta simbol, dan setelan trade milik satu akun (baris `accounts` tidak disentuh)."""
        with self.lock:
            self.conn.execute("DELETE FROM watchlists WHERE account_id=?", (account_id,))
            self.conn.execute("DELETE FROM symbol_map WHERE account_id=?", (account_id,))
            self.conn.execute("DELETE FROM settings WHERE key=?", (f"trade:{account_id}",))
            self.conn.commit()

    # ---------- kunci trading real (T7A-5, kunci 2) ----------
    def real_state(self, account_id: str) -> dict | None:
        """Kunci akun: {enabled_at, login, server} bila menyala, None bila mati/tidak ada."""
        rows = self._read("SELECT real_enabled_at, real_login, real_server FROM accounts WHERE id=? AND deleted_at IS NULL",
                          (account_id,))
        if not rows or rows[0][0] is None:
            return None
        return {"enabled_at": rows[0][0], "login": rows[0][1], "server": rows[0][2]}

    def set_real(self, account_id: str, login: int, server: str, t_ms: int) -> None:
        self._write("UPDATE accounts SET real_enabled_at=?, real_login=?, real_server=? WHERE id=?",
                    (t_ms, login, server, account_id))

    def clear_real(self, account_id: str) -> None:
        self._write("UPDATE accounts SET real_enabled_at=NULL, real_login=NULL, real_server=NULL WHERE id=?", (account_id,))

    def add_account_event(self, account_id: str, kind: str, detail: dict | None = None, t_ms: int | None = None) -> None:
        self._write("INSERT INTO account_events (account_id, t, kind, detail) VALUES (?,?,?,?)",
                    (account_id, t_ms if t_ms is not None else int(time.time() * 1000), kind,
                     json.dumps(detail or {}, ensure_ascii=False, default=str)))

    def account_events(self, account_id: str, limit: int = 100) -> list[dict]:
        rows = self._read("SELECT id, t, kind, detail FROM account_events WHERE account_id=? ORDER BY id DESC LIMIT ?",
                          (account_id, limit))
        return [{"id": r[0], "t": r[1], "kind": r[2], "detail": json.loads(r[3])} for r in rows]

    def created_by(self, account_id: str) -> str | None:
        rows = self._read("SELECT created_by FROM accounts WHERE id=?", (account_id,))
        return rows[0][0] if rows else None

    def exists(self, account_id: str) -> bool:
        """Id pernah dipakai (aktif maupun terhapus)."""
        return bool(self._read("SELECT 1 FROM accounts WHERE id=?", (account_id,)))

    def close(self) -> None:
        with self.lock:
            self.conn.close()
