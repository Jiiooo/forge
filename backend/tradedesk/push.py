"""Web Push (Tahap 4 T2): langganan perangkat + pengirim notifikasi alert/D3 tanpa menahan loop utama (A2).

Kunci VAPID dibuat sekali, disimpan sebagai file PEM di folder data (bukan di repo, tidak di-log).
"""
from __future__ import annotations

import base64
import logging
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger("tradedesk.push")

MAX_SUBSCRIPTIONS = 20
SEND_TIMEOUT_S = 10
DEFAULT_SUBJECT = "mailto:tradedesk@localhost"

SCHEMA = """CREATE TABLE IF NOT EXISTS push_subscriptions (
              endpoint TEXT PRIMARY KEY,
              p256dh TEXT NOT NULL,
              auth TEXT NOT NULL,
              label TEXT NOT NULL DEFAULT '',
              created_at INTEGER NOT NULL,
              last_ok_at INTEGER)"""


class PushError(ValueError):
    """Langganan tidak valid atau batas jumlah (422)."""


class PushGone(Exception):
    """Layanan push menjawab 404/410: langganan sudah tidak berlaku."""


def load_or_create_vapid(path: Path) -> tuple[str, str]:
    """Kembalikan (path PEM privat, kunci publik base64url). Membuat file hanya bila belum ada."""
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid

    path = Path(path)
    if path.exists():
        vapid = Vapid.from_file(str(path))
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        vapid = Vapid()
        vapid.generate_keys()
        vapid.save_key(str(path))
    raw = vapid.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return str(path), base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def validate_subscription(body: Any) -> dict:
    if not isinstance(body, dict):
        raise PushError("Body harus objek")
    endpoint, keys = body.get("endpoint"), body.get("keys")
    if not isinstance(endpoint, str) or not endpoint.startswith("https://") or len(endpoint) > 2048:
        raise PushError("endpoint harus URL https://")
    if not isinstance(keys, dict) or not all(isinstance(keys.get(k), str) and keys.get(k) for k in ("p256dh", "auth")):
        raise PushError("keys.p256dh dan keys.auth wajib")
    label = body.get("label", "")
    if not isinstance(label, str) or len(label) > 100:
        raise PushError("label maksimal 100 karakter")
    return {"endpoint": endpoint, "p256dh": keys["p256dh"], "auth": keys["auth"], "label": label}


class PushStore:
    def __init__(self, path: Path | str, now_ms=lambda: int(time.time() * 1000)) -> None:
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.now_ms = now_ms
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            self.conn.execute(SCHEMA)

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def list(self) -> list[dict]:
        with self.lock:
            cur = self.conn.execute("SELECT * FROM push_subscriptions ORDER BY created_at, endpoint")
            cols = [c[0] for c in cur.description]
            return [dict(zip(cols, r)) for r in cur.fetchall()]

    def save(self, sub: dict) -> None:
        """Simpan atau timpa per endpoint. Endpoint baru di atas batas ditolak."""
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                exists = self.conn.execute("SELECT 1 FROM push_subscriptions WHERE endpoint=?",
                                           (sub["endpoint"],)).fetchone()
                if exists:
                    self.conn.execute("UPDATE push_subscriptions SET p256dh=?, auth=?, label=? WHERE endpoint=?",
                                      (sub["p256dh"], sub["auth"], sub["label"], sub["endpoint"]))
                else:
                    if self.conn.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] >= MAX_SUBSCRIPTIONS:
                        raise PushError(f"Batas {MAX_SUBSCRIPTIONS} perangkat tercapai")
                    self.conn.execute(
                        "INSERT INTO push_subscriptions (endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?)",
                        (sub["endpoint"], sub["p256dh"], sub["auth"], sub["label"], self.now_ms()))
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise

    def delete(self, endpoint: str) -> bool:
        with self.lock:
            return self.conn.execute("DELETE FROM push_subscriptions WHERE endpoint=?", (endpoint,)).rowcount > 0

    def mark_ok(self, endpoint: str) -> None:
        with self.lock:
            self.conn.execute("UPDATE push_subscriptions SET last_ok_at=? WHERE endpoint=?", (self.now_ms(), endpoint))


def compose(kind: str, payload: dict) -> dict:
    """Pesan Bahasa Indonesia untuk satu jenis notifikasi."""
    acc = payload.get("account_id", "?")
    if kind == "fired":
        price = payload.get("price")
        shown = f"{price:.2f}" if isinstance(price, (int, float)) else str(price)
        return {"title": f"⏰ {payload.get('symbol', '?')} {shown}", "body": payload.get("message") or "Alert harga terpicu",
                "tag": f"alert-{payload.get('id', '')}", "kind": kind, "account_id": acc}
    if kind == "unmonitored":
        return {"title": f"Alert akun {acc} tidak dipantau",
                "body": "Akun terputus dari terminal; alert tidak diperiksa sampai pulih.",
                "tag": f"monitor-{acc}", "kind": kind, "account_id": acc}
    if kind == "monitored":
        return {"title": f"Alert akun {acc} dipantau lagi", "body": "Akun tersambung kembali.",
                "tag": f"monitor-{acc}", "kind": kind, "account_id": acc}
    if kind == "test":
        return {"title": "TradeDesk: notifikasi uji", "body": "Notifikasi berfungsi di perangkat ini.",
                "tag": "test", "kind": kind, "account_id": acc}
    return {"title": f"TradeDesk: {kind}", "body": "", "tag": kind, "kind": kind, "account_id": acc}


def default_sender(sub: dict, data: str, vapid_file: str, subject: str) -> None:
    from pywebpush import WebPushException, webpush

    try:
        webpush({"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}}, data,
                vapid_private_key=vapid_file, vapid_claims={"sub": subject}, timeout=SEND_TIMEOUT_S)
    except WebPushException as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        if status in (404, 410):
            raise PushGone(str(e)) from e
        raise


class Pusher:
    """notify(kind, payload) kembali segera; pengiriman ke tiap langganan berjalan di thread pool."""

    def __init__(self, store: PushStore, vapid_file: Path | str, *, subject: str = DEFAULT_SUBJECT,
                 sender: Callable[[dict, str, str, str], None] = default_sender) -> None:
        self.store = store
        self.vapid_file = Path(vapid_file)
        self.subject = subject
        self.sender = sender
        self._key: tuple[str, str] | None = None
        self._key_lock = threading.Lock()
        self.pool = ThreadPoolExecutor(max_workers=MAX_SUBSCRIPTIONS, thread_name_prefix="push")

    def keys(self) -> tuple[str, str]:
        """(file PEM, kunci publik); dibuat sekali saat pertama dibutuhkan."""
        with self._key_lock:
            if self._key is None:
                self._key = load_or_create_vapid(self.vapid_file)
            return self._key

    def public_key(self) -> str:
        return self.keys()[1]

    def notify(self, kind: str, payload: dict) -> int:
        """Antrekan pengiriman ke semua langganan; kembalikan jumlah langganan. Tidak pernah melempar."""
        try:
            subs = self.store.list()
            if not subs:
                return 0
            import json
            data = json.dumps(compose(kind, payload), ensure_ascii=False)
            vapid_file = self.keys()[0]
            for sub in subs:
                self.pool.submit(self._send_one, sub, data, vapid_file)
            return len(subs)
        except Exception:
            log.exception("push notify(%s) gagal", kind)
            return 0

    def _send_one(self, sub: dict, data: str, vapid_file: str) -> None:
        try:
            self.sender(sub, data, vapid_file, self.subject)
            self.store.mark_ok(sub["endpoint"])
        except PushGone:
            self.store.delete(sub["endpoint"])
            log.info("Langganan push kedaluwarsa dihapus")
        except Exception as e:
            log.warning("Push gagal (%s): %s", type(e).__name__, e)   # langganan tetap; jangan log isi/kunci

    def close(self) -> None:
        self.pool.shutdown(wait=False, cancel_futures=True)
