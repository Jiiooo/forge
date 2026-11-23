"""Sesi replay trading simulasi (Tahap 4 T4): satu baris per sesi, upsert per id dari browser.

Simulasi tidak pernah menyentuh MT5; tabel ini hanya catatan hasil untuk tab Jurnal.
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

from .timeframes import is_valid as is_valid_tf

MAX_TRADES = 500
MAX_BODY_BYTES = 256 * 1024
MAX_SUMMARY_BYTES = 4096
ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS replay_sessions (
         id TEXT PRIMARY KEY,
         account_id TEXT NOT NULL,
         symbol TEXT NOT NULL,
         tf TEXT NOT NULL,
         start_ms INTEGER NOT NULL,
         end_ms INTEGER NOT NULL,
         trades TEXT NOT NULL,
         result REAL NOT NULL,
         win_rate REAL,
         summary TEXT NOT NULL DEFAULT '{}',
         created_at INTEGER NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS replay_sessions_account ON replay_sessions (account_id, created_at)",
)


class ReplayError(ValueError):
    """Isi sesi tidak valid (422)."""


class ReplayConflict(Exception):
    """id sudah dipakai akun lain (409)."""


def _num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def validate(body: Any) -> dict:
    if not isinstance(body, dict):
        raise ReplayError("Body harus objek")
    if len(json.dumps(body, separators=(",", ":"))) > MAX_BODY_BYTES:
        raise ReplayError(f"Body melebihi {MAX_BODY_BYTES // 1024} KB")
    sid = body.get("id")
    if not isinstance(sid, str) or not ID_RE.match(sid):
        raise ReplayError("id sesi tidak valid")
    symbol = body.get("symbol")
    if not isinstance(symbol, str) or not 0 < len(symbol) <= 32:
        raise ReplayError("symbol wajib diisi")
    if not is_valid_tf(body.get("tf")):
        raise ReplayError("tf tidak valid")
    if not _int(body.get("start_ms")) or not _int(body.get("end_ms")) or body["start_ms"] < 0 or body["end_ms"] < body["start_ms"]:
        raise ReplayError("start_ms/end_ms harus UTC ms dan end_ms >= start_ms")
    trades = body.get("trades")
    if not isinstance(trades, list) or not 1 <= len(trades) <= MAX_TRADES or not all(isinstance(t, dict) for t in trades):
        raise ReplayError(f"trades harus daftar 1–{MAX_TRADES} objek")
    if not _num(body.get("result")):
        raise ReplayError("result harus angka")
    wr = body.get("win_rate")
    if wr is not None and (not _num(wr) or not 0 <= wr <= 100):
        raise ReplayError("win_rate harus 0–100")
    summary = body.get("summary", {})
    if not isinstance(summary, dict) or len(json.dumps(summary)) > MAX_SUMMARY_BYTES:
        raise ReplayError("summary harus objek kecil")
    return {"id": sid, "symbol": symbol, "tf": body["tf"], "start_ms": body["start_ms"], "end_ms": body["end_ms"],
            "trades": json.dumps(trades, separators=(",", ":")), "result": float(body["result"]),
            "win_rate": None if wr is None else float(wr), "summary": json.dumps(summary, separators=(",", ":"))}


class ReplayStore:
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
            rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        for r in rows:
            r["summary"] = json.loads(r["summary"])
            if "trades" in r:
                r["trades"] = json.loads(r["trades"])
        return rows

    def upsert(self, account_id: str, clean: dict) -> dict:
        """Simpan sesi; id sama menimpa isi (idempoten), created_at tetap yang pertama."""
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.conn.execute("SELECT account_id FROM replay_sessions WHERE id=?", (clean["id"],)).fetchone()
                if cur is None:
                    self.conn.execute(
                        """INSERT INTO replay_sessions (id, account_id, symbol, tf, start_ms, end_ms, trades, result,
                             win_rate, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (clean["id"], account_id, clean["symbol"], clean["tf"], clean["start_ms"], clean["end_ms"],
                         clean["trades"], clean["result"], clean["win_rate"], clean["summary"], self.now_ms()))
                else:
                    if cur[0] != account_id:
                        raise ReplayConflict("id sesi milik akun lain")
                    self.conn.execute(
                        """UPDATE replay_sessions SET symbol=?, tf=?, start_ms=?, end_ms=?, trades=?, result=?, win_rate=?,
                             summary=? WHERE id=?""",
                        (clean["symbol"], clean["tf"], clean["start_ms"], clean["end_ms"], clean["trades"], clean["result"],
                         clean["win_rate"], clean["summary"], clean["id"]))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
        row = self.get(clean["id"])
        assert row is not None
        return row

    def get(self, session_id: str) -> dict | None:
        rows = self._query("SELECT * FROM replay_sessions WHERE id=?", (session_id,))
        return rows[0] if rows else None

    def list(self, account_id: str, limit: int = 50) -> list[dict]:
        """Terbaru dulu, tanpa isi trades (ringan); n_trades dihitung di SQL."""
        return self._query(
            """SELECT id, account_id, symbol, tf, start_ms, end_ms, result, win_rate, summary, created_at,
                      json_array_length(trades) AS n_trades
               FROM replay_sessions WHERE account_id=? ORDER BY created_at DESC, id DESC LIMIT ?""", (account_id, limit))

    def delete_for_account(self, account_id: str) -> int:
        with self.lock:
            return self.conn.execute("DELETE FROM replay_sessions WHERE account_id=?", (account_id,)).rowcount

    def delete(self, session_id: str, account_id: str) -> bool:
        with self.lock:
            return self.conn.execute("DELETE FROM replay_sessions WHERE id=? AND account_id=?",
                                     (session_id, account_id)).rowcount > 0
