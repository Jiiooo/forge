"""Skrip indikator kustom (Tahap 7, T7C-1): hanya DISIMPAN. Server tidak pernah mem-parse atau menjalankan source.

Source dijalankan di browser dalam iframe sandbox (frontend/src/pine). Simpan dengan versi lama ditolak (409).
"""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

from .drawings import ID_RE

MAX_SOURCE_BYTES = 64 * 1024
MAX_NAME = 60
MAX_SCRIPTS = 50
ENGINES = ("pinets",)

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS custom_indicators (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         source TEXT NOT NULL,
         engine TEXT NOT NULL,
         engine_version TEXT NOT NULL,
         version INTEGER NOT NULL,
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL)""",
)


class IndicatorError(ValueError):
    """Isi skrip tidak valid (422)."""


class IndicatorConflict(Exception):
    """Versi lama atau batas jumlah (409)."""


def validate(body: dict) -> dict:
    name = body.get("name")
    name = name.strip() if isinstance(name, str) else ""
    if not 1 <= len(name) <= MAX_NAME:
        raise IndicatorError(f"Nama skrip harus 1–{MAX_NAME} karakter")
    source = body.get("source")
    if not isinstance(source, str) or not source.strip():
        raise IndicatorError("source harus teks tidak kosong")
    if len(source.encode()) > MAX_SOURCE_BYTES:
        raise IndicatorError(f"source melebihi {MAX_SOURCE_BYTES // 1024} KB")
    engine = body.get("engine", "pinets")
    if engine not in ENGINES:
        raise IndicatorError("engine tidak dikenal")
    ev = body.get("engine_version", "")
    if not isinstance(ev, str) or len(ev) > 20:
        raise IndicatorError("engine_version tidak valid")
    return {"name": name, "source": source, "engine": engine, "engine_version": ev}


_KEYS = ("id", "name", "source", "engine", "engine_version", "version", "created_at", "updated_at")
_COLS = ", ".join(_KEYS)


def _row(r: tuple) -> dict:
    return dict(zip(_KEYS, r))


class CustomIndicatorStore:
    def __init__(self, path: Path | str, now_ms=lambda: int(time.time() * 1000)) -> None:
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.now_ms = now_ms
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def list(self) -> list[dict]:
        with self.lock:
            rows = self.conn.execute(f"SELECT {_COLS} FROM custom_indicators ORDER BY name, id").fetchall()
        return [_row(r) for r in rows]

    def get(self, script_id: str) -> dict | None:
        with self.lock:
            r = self.conn.execute(f"SELECT {_COLS} FROM custom_indicators WHERE id=?", (script_id,)).fetchone()
        return _row(r) if r else None

    def save(self, script_id: str, body: dict, version: int | None) -> dict:
        """Buat (version None/0) atau ubah (version = versi terakhir yang dilihat browser)."""
        if not ID_RE.match(script_id):
            raise IndicatorError("id skrip tidak valid")
        clean = validate(body)
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute("SELECT version FROM custom_indicators WHERE id=?", (script_id,)).fetchone()
                if cur is None:
                    if version not in (None, 0):
                        raise IndicatorConflict("Skrip sudah dihapus di perangkat lain")
                    n = self.conn.execute("SELECT COUNT(*) FROM custom_indicators").fetchone()[0]
                    if n >= MAX_SCRIPTS:
                        raise IndicatorConflict(f"Batas {MAX_SCRIPTS} skrip tercapai")
                    self.conn.execute(
                        "INSERT INTO custom_indicators (id, name, source, engine, engine_version, version, created_at, updated_at) "
                        "VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
                        (script_id, clean["name"], clean["source"], clean["engine"], clean["engine_version"], now, now))
                elif version != cur[0]:
                    raise IndicatorConflict("Skrip sudah diubah di perangkat lain")
                else:
                    self.conn.execute(
                        "UPDATE custom_indicators SET name=?, source=?, engine=?, engine_version=?, version=version+1, "
                        "updated_at=? WHERE id=?",
                        (clean["name"], clean["source"], clean["engine"], clean["engine_version"], now, script_id))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(script_id)
        assert row is not None
        return row

    def delete(self, script_id: str) -> bool:
        with self.lock:
            return self.conn.execute("DELETE FROM custom_indicators WHERE id=?", (script_id,)).rowcount > 0
