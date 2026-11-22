"""Layout chart tersimpan (Tahap 10, T13C-1): dokumen JSON per layout, nama unik (NOCASE), kunci optimistis.

Server hanya memeriksa bentuk kasar dan ukuran; normalisasi isi dilakukan klien (normalizeLayout).
Layout aktif dan layout default per perangkat tidak ada di sini (localStorage / ui_settings).
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path

from .drawings import ID_RE

MAX_LAYOUTS = 50
MAX_NAME = 60
MAX_DOC_BYTES = 256 * 1024

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS layouts (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL COLLATE NOCASE UNIQUE,
         doc TEXT NOT NULL,
         version INTEGER NOT NULL,
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL)""",
)


class LayoutError(ValueError):
    """Isi tidak valid (422)."""


class LayoutTooLarge(LayoutError):
    """doc melebihi batas (413)."""


class LayoutConflict(Exception):
    """Nama kembar, versi lama, atau batas jumlah (409). `current` = baris terbaru bila ada."""

    def __init__(self, msg: str, current: dict | None = None) -> None:
        super().__init__(msg)
        self.current = current


def _clean_name(name) -> str:
    name = name.strip() if isinstance(name, str) else ""
    if not 1 <= len(name) <= MAX_NAME:
        raise LayoutError(f"Nama layout harus 1–{MAX_NAME} karakter")
    return name


def _clean_doc(doc) -> str:
    if not isinstance(doc, dict):
        raise LayoutError("doc harus objek")
    text = json.dumps(doc, separators=(",", ":"))
    if len(text.encode()) > MAX_DOC_BYTES:
        raise LayoutTooLarge(f"doc melebihi {MAX_DOC_BYTES} byte")
    return text


def _meta(r: tuple) -> dict:
    return {"id": r[0], "name": r[1], "version": r[2], "updated_at": r[3]}


def _full(r: tuple) -> dict:
    return {"id": r[0], "name": r[1], "doc": json.loads(r[2]), "version": r[3],
            "created_at": r[4], "updated_at": r[5]}


class LayoutStore:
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

    _COLS = "id, name, doc, version, created_at, updated_at"

    def list(self) -> list[dict]:
        with self.lock:
            rows = self.conn.execute(
                "SELECT id, name, version, updated_at FROM layouts ORDER BY created_at, name").fetchall()
        return [_meta(r) for r in rows]

    def get(self, layout_id: str) -> dict | None:
        with self.lock:
            r = self.conn.execute(f"SELECT {self._COLS} FROM layouts WHERE id=?", (layout_id,)).fetchone()
        return _full(r) if r else None

    def create(self, layout_id: str, name, doc) -> dict:
        if not ID_RE.match(layout_id):
            raise LayoutError("id layout tidak valid")
        name = _clean_name(name)
        text = _clean_doc(doc)
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                if self.conn.execute("SELECT COUNT(*) FROM layouts").fetchone()[0] >= MAX_LAYOUTS:
                    raise LayoutConflict(f"Batas {MAX_LAYOUTS} layout tercapai")
                if self.conn.execute("SELECT 1 FROM layouts WHERE id=?", (layout_id,)).fetchone():
                    raise LayoutConflict("Id layout sudah dipakai")
                if self.conn.execute("SELECT 1 FROM layouts WHERE name=?", (name,)).fetchone():
                    raise LayoutConflict(f"Nama \"{name}\" sudah dipakai")
                self.conn.execute("INSERT INTO layouts (id, name, doc, version, created_at, updated_at) "
                                  "VALUES (?, ?, ?, 1, ?, ?)", (layout_id, name, text, now, now))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(layout_id)
        assert row is not None
        return row

    def update(self, layout_id: str, version, name=None, doc=None) -> dict | None:
        """None bila id tidak ada. Versi beda → LayoutConflict(current=baris terbaru)."""
        new_name = _clean_name(name) if name is not None else None
        text = _clean_doc(doc) if doc is not None else None
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute(f"SELECT {self._COLS} FROM layouts WHERE id=?", (layout_id,)).fetchone()
                if cur is None:
                    self.conn.execute("ROLLBACK")
                    return None
                if version != cur[3]:
                    raise LayoutConflict("Layout sudah diubah di perangkat lain", _full(cur))
                if new_name is not None and self.conn.execute(
                        "SELECT 1 FROM layouts WHERE name=? AND id<>?", (new_name, layout_id)).fetchone():
                    raise LayoutConflict(f"Nama \"{new_name}\" sudah dipakai")
                self.conn.execute(
                    "UPDATE layouts SET name=?, doc=?, version=version+1, updated_at=? WHERE id=?",
                    (new_name if new_name is not None else cur[1], text if text is not None else cur[2], now,
                     layout_id))
                self.conn.execute("COMMIT")
            except BaseException:
                with _suppress():
                    self.conn.execute("ROLLBACK")
                raise
        return self.get(layout_id)

    def delete(self, layout_id: str) -> bool:
        """False bila tidak ada. Layout terakhir → LayoutError (422)."""
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                if not self.conn.execute("SELECT 1 FROM layouts WHERE id=?", (layout_id,)).fetchone():
                    self.conn.execute("ROLLBACK")
                    return False
                if self.conn.execute("SELECT COUNT(*) FROM layouts").fetchone()[0] <= 1:
                    raise LayoutError("Layout terakhir tidak bisa dihapus")
                self.conn.execute("DELETE FROM layouts WHERE id=?", (layout_id,))
                self.conn.execute("COMMIT")
                return True
            except BaseException:
                with _suppress():
                    self.conn.execute("ROLLBACK")
                raise


def _suppress():
    import contextlib
    return contextlib.suppress(sqlite3.Error)
