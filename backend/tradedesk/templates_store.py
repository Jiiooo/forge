"""Template gaya alat gambar (Tahap 5, T5-4): global, bernama, satu bawaan per alat.

Bentuk `style` sama dengan kolom drawings.style, jadi gambar lama tidak dimigrasi. Simpan dengan versi lama
ditolak (409); nama kembar di alat yang sama juga 409. Menjadikan bawaan melepas bawaan lama dalam satu transaksi.
"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from pathlib import Path

from .drawings import ID_RE, MAX_STYLE_BYTES, TOOL_RE

MAX_PER_TOOL = 50
MAX_NAME = 40

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS drawing_templates (
         id TEXT PRIMARY KEY,
         tool TEXT NOT NULL,
         name TEXT NOT NULL,
         style TEXT NOT NULL,
         is_default INTEGER NOT NULL DEFAULT 0,
         version INTEGER NOT NULL,
         updated_at INTEGER NOT NULL,
         UNIQUE (tool, name))""",
)


class TemplateError(ValueError):
    """Isi template tidak valid (422)."""


class TemplateConflict(Exception):
    """Versi lama, nama kembar, atau batas jumlah (409)."""


def validate(body: dict) -> dict:
    tool = body.get("tool")
    if not isinstance(tool, str) or not TOOL_RE.match(tool):
        raise TemplateError("Nama alat tidak valid")
    name = body.get("name")
    name = name.strip() if isinstance(name, str) else ""
    if not 1 <= len(name) <= MAX_NAME:
        raise TemplateError(f"Nama template harus 1–{MAX_NAME} karakter")
    style = body.get("style")
    if not isinstance(style, dict):
        raise TemplateError("style harus objek")
    style_json = json.dumps(style, sort_keys=True, separators=(",", ":"))
    if len(style_json.encode()) > MAX_STYLE_BYTES:
        raise TemplateError(f"style melebihi {MAX_STYLE_BYTES} byte")
    is_default = body.get("is_default", False)
    if not isinstance(is_default, bool):
        raise TemplateError("is_default harus true/false")
    return {"tool": tool, "name": name, "style": style_json, "is_default": int(is_default)}


def _row(r: tuple) -> dict:
    return {"id": r[0], "tool": r[1], "name": r[2], "style": json.loads(r[3]), "is_default": bool(r[4]),
            "version": r[5], "updated_at": r[6]}


class TemplateStore:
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

    _COLS = "id, tool, name, style, is_default, version, updated_at"

    def list(self) -> list[dict]:
        with self.lock:
            rows = self.conn.execute(f"SELECT {self._COLS} FROM drawing_templates ORDER BY tool, name").fetchall()
        return [_row(r) for r in rows]

    def get(self, template_id: str) -> dict | None:
        with self.lock:
            r = self.conn.execute(f"SELECT {self._COLS} FROM drawing_templates WHERE id=?", (template_id,)).fetchone()
        return _row(r) if r else None

    def save(self, template_id: str, body: dict, version: int | None) -> dict:
        """Buat (version None/0) atau ubah (version = versi terakhir yang dilihat browser)."""
        if not ID_RE.match(template_id):
            raise TemplateError("id template tidak valid")
        clean = validate(body)
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute("SELECT tool, version FROM drawing_templates WHERE id=?",
                                        (template_id,)).fetchone()
                if cur is None:
                    if version not in (None, 0):
                        raise TemplateConflict("Template sudah dihapus di perangkat lain")
                    n = self.conn.execute("SELECT COUNT(*) FROM drawing_templates WHERE tool=?",
                                          (clean["tool"],)).fetchone()[0]
                    if n >= MAX_PER_TOOL:
                        raise TemplateConflict(f"Batas {MAX_PER_TOOL} template per alat tercapai")
                elif version != cur[1]:
                    raise TemplateConflict("Template sudah diubah di perangkat lain")
                elif cur[0] != clean["tool"]:
                    raise TemplateError("Alat template tidak boleh diganti")
                dup = self.conn.execute("SELECT 1 FROM drawing_templates WHERE tool=? AND name=? AND id<>?",
                                        (clean["tool"], clean["name"], template_id)).fetchone()
                if dup:
                    raise TemplateConflict(f"Nama \"{clean['name']}\" sudah dipakai di alat ini")
                if clean["is_default"]:
                    self.conn.execute("UPDATE drawing_templates SET is_default=0, version=version+1, updated_at=? "
                                      "WHERE tool=? AND is_default=1 AND id<>?", (now, clean["tool"], template_id))
                if cur is None:
                    self.conn.execute(
                        "INSERT INTO drawing_templates (id, tool, name, style, is_default, version, updated_at) "
                        "VALUES (?, ?, ?, ?, ?, 1, ?)",
                        (template_id, clean["tool"], clean["name"], clean["style"], clean["is_default"], now))
                else:
                    self.conn.execute(
                        "UPDATE drawing_templates SET name=?, style=?, is_default=?, version=version+1, updated_at=? "
                        "WHERE id=?", (clean["name"], clean["style"], clean["is_default"], now, template_id))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(template_id)
        assert row is not None
        return row

    def delete(self, template_id: str) -> bool:
        with self.lock:
            return self.conn.execute("DELETE FROM drawing_templates WHERE id=?", (template_id,)).rowcount > 0
