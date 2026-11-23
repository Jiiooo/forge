"""Penyimpanan gambar chart (Tahap 3): satu baris per gambar, per akun + kunci simbol.

Kunci simbol (R3-15): nama kanonik bila peta simbol akun itu sudah dikonfirmasi, selain itu
"b:<account_id>:<broker_symbol>". Saat peta dikonfirmasi atau diubah, gambar dipindah ke kunci baru.
Titik disimpan sebagai waktu UTC ms + harga, sehingga satu gambar tampil di semua TF (D5).
Setiap simpan menaikkan `version`; simpan dengan versi lama ditolak (409) agar tidak menimpa diam-diam.
"""
from __future__ import annotations

import json
import math
import re
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from .timeframes import is_valid as is_valid_tf, tf_ms

MAX_PER_SYMBOL = 2000
MAX_POINTS = 200
MAX_STYLE_BYTES = 4096
ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
TOOL_RE = re.compile(r"^[a-z0-9_]{1,32}$")

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS drawings (
         id TEXT PRIMARY KEY,
         account_id TEXT NOT NULL,
         symbol_key TEXT NOT NULL,
         tool TEXT NOT NULL,
         points TEXT NOT NULL,
         style TEXT NOT NULL,
         tf_visibility TEXT NOT NULL,
         locked INTEGER NOT NULL DEFAULT 0,
         visible INTEGER NOT NULL DEFAULT 1,
         z INTEGER NOT NULL DEFAULT 0,
         version INTEGER NOT NULL,
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS drawings_account_symbol ON drawings (account_id, symbol_key)",
)


class DrawingError(ValueError):
    """Isi gambar tidak valid (422)."""


class DrawingConflict(Exception):
    """Versi lama, id milik akun lain, atau batas jumlah (409)."""


def broker_key(account_id: str, broker_symbol: str) -> str:
    return f"b:{account_id}:{broker_symbol}"


def symbol_key(account_id: str, broker_symbol: str, symbol_map: list[dict]) -> str:
    """Kanonik bila baris peta untuk simbol ini berstatus confirmed; selain itu kunci broker (R3-15)."""
    for m in symbol_map:
        if m["broker_symbol"] == broker_symbol and m["status"] == "confirmed":
            return m["canonical"]
    return broker_key(account_id, broker_symbol)


def validate(body: dict) -> dict:
    """Bersihkan isi gambar dari browser. Gagal → DrawingError dengan pesan Bahasa Indonesia."""
    tool = body.get("tool")
    if not isinstance(tool, str) or not TOOL_RE.match(tool):
        raise DrawingError("Nama alat tidak valid")
    pts = body.get("points")
    if not isinstance(pts, list) or not 1 <= len(pts) <= MAX_POINTS:
        raise DrawingError(f"Titik harus 1–{MAX_POINTS}")
    points = []
    for p in pts:
        t, v = (p.get("t"), p.get("p")) if isinstance(p, dict) else (None, None)
        if not isinstance(t, int) or isinstance(t, bool) or not isinstance(v, (int, float)) or isinstance(v, bool) \
                or not math.isfinite(v):
            raise DrawingError("Setiap titik wajib {t: UTC ms, p: harga}")
        points.append({"t": t, "p": float(v)})
    style = body.get("style", {})
    if not isinstance(style, dict):
        raise DrawingError("style harus objek")
    style_json = json.dumps(style, sort_keys=True, separators=(",", ":"))
    if len(style_json.encode()) > MAX_STYLE_BYTES:
        raise DrawingError(f"style melebihi {MAX_STYLE_BYTES} byte")
    tfv = body.get("tf_visibility", "all")
    if tfv != "all" and not (isinstance(tfv, list) and tfv and all(is_valid_tf(tf) for tf in tfv)):
        raise DrawingError("tf_visibility harus \"all\" atau daftar timeframe")
    out = {"tool": tool, "points": points, "style": style_json,
           "tf_visibility": "all" if tfv == "all" else json.dumps(sorted(set(tfv), key=lambda x: (tf_ms(x), x)))}
    for flag in ("locked", "visible"):
        v = body.get(flag, flag == "visible")
        if not isinstance(v, bool):
            raise DrawingError(f"{flag} harus true/false")
        out[flag] = int(v)
    z = body.get("z", 0)
    if not isinstance(z, int) or isinstance(z, bool):
        raise DrawingError("z harus bilangan bulat")
    out["z"] = z
    return out


def _row(cols: list[str], r: tuple) -> dict:
    d = dict(zip(cols, r))
    d["points"] = json.loads(d["points"])
    d["style"] = json.loads(d["style"])
    d["tf_visibility"] = d["tf_visibility"] if d["tf_visibility"] == "all" else json.loads(d["tf_visibility"])
    d["locked"], d["visible"] = bool(d["locked"]), bool(d["visible"])
    return d


class DrawingStore:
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

    def _query(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            cur = self.conn.execute(sql, params)
            cols = [c[0] for c in cur.description]
            return [_row(cols, r) for r in cur.fetchall()]

    def delete_for_account(self, account_id: str) -> int:
        with self.lock:
            return self.conn.execute("DELETE FROM drawings WHERE account_id=?", (account_id,)).rowcount

    def list(self, account_id: str, key: str) -> list[dict]:
        return self._query("SELECT * FROM drawings WHERE account_id=? AND symbol_key=? ORDER BY z, created_at",
                           (account_id, key))

    def get(self, drawing_id: str) -> dict | None:
        rows = self._query("SELECT * FROM drawings WHERE id=?", (drawing_id,))
        return rows[0] if rows else None

    def save(self, drawing_id: str, account_id: str, key: str, body: dict, version: int | None) -> dict:
        """Buat (version None/0) atau ubah (version = versi terakhir yang dilihat browser).

        Satu transaksi BEGIN IMMEDIATE: cek versi + tulis tidak bisa diselip proses/tab lain.
        """
        if not ID_RE.match(drawing_id):
            raise DrawingError("id gambar tidak valid")
        clean = validate(body)
        now = self.now_ms()
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute("SELECT account_id, version FROM drawings WHERE id=?", (drawing_id,)).fetchone()
                if cur is None:
                    if version not in (None, 0):
                        raise DrawingConflict("Gambar sudah dihapus di perangkat lain")
                    n = self.conn.execute("SELECT COUNT(*) FROM drawings WHERE account_id=? AND symbol_key=?",
                                          (account_id, key)).fetchone()[0]
                    if n >= MAX_PER_SYMBOL:
                        raise DrawingConflict(f"Batas {MAX_PER_SYMBOL} gambar per simbol tercapai")
                    self.conn.execute(
                        """INSERT INTO drawings (id, account_id, symbol_key, tool, points, style, tf_visibility,
                             locked, visible, z, version, created_at, updated_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
                        (drawing_id, account_id, key, clean["tool"], json.dumps(clean["points"]), clean["style"],
                         clean["tf_visibility"], clean["locked"], clean["visible"], clean["z"], now, now))
                else:
                    owner, cur_version = cur
                    if owner != account_id:
                        raise DrawingConflict("id gambar milik akun lain")
                    if version != cur_version:
                        raise DrawingConflict("Gambar sudah diubah di perangkat lain")
                    self.conn.execute(
                        """UPDATE drawings SET tool=?, points=?, style=?, tf_visibility=?, locked=?, visible=?, z=?,
                             version=version+1, updated_at=? WHERE id=?""",
                        (clean["tool"], json.dumps(clean["points"]), clean["style"], clean["tf_visibility"],
                         clean["locked"], clean["visible"], clean["z"], now, drawing_id))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(drawing_id)
        assert row is not None
        return row

    def delete(self, drawing_id: str, account_id: str) -> dict | None:
        """Hapus satu gambar milik akun ini. Mengembalikan baris yang dihapus (untuk event), None bila tidak ada."""
        row = self.get(drawing_id)
        if row is None or row["account_id"] != account_id:
            return None
        with self.lock:
            self.conn.execute("DELETE FROM drawings WHERE id=? AND account_id=?", (drawing_id, account_id))
        return row

    def delete_all(self, account_id: str, key: str) -> int:
        with self.lock:
            return self.conn.execute("DELETE FROM drawings WHERE account_id=? AND symbol_key=?",
                                     (account_id, key)).rowcount

    def migrate_key(self, account_id: str, old_key: str, new_key: str) -> int:
        """Pindahkan gambar ke kunci baru (peta simbol dikonfirmasi/diubah, R3-15)."""
        if old_key == new_key:
            return 0
        with self.lock:
            return self.conn.execute(
                "UPDATE drawings SET symbol_key=?, updated_at=?, version=version+1 WHERE account_id=? AND symbol_key=?",
                (new_key, self.now_ms(), account_id, old_key)).rowcount
