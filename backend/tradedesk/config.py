"""Pengaturan dari variabel lingkungan (bawaan aman untuk Tahap 1a)."""
from __future__ import annotations

import ipaddress
import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _list(env: str, default: str) -> tuple[str, ...]:
    return tuple(x.strip() for x in os.environ.get(env, default).split(",") if x.strip())


@dataclass(frozen=True)
class Settings:
    host: str = field(default_factory=lambda: os.environ.get("TRADEDESK_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.environ.get("TRADEDESK_PORT", "8000")))
    db_path: Path = field(default_factory=lambda: Path(os.environ.get("TRADEDESK_DB", BACKEND_DIR / "data" / "tradedesk.db")))
    accounts_file: Path = field(default_factory=lambda: Path(os.environ.get("TRADEDESK_ACCOUNTS", BACKEND_DIR / "accounts.json")))
    metrics_dir: Path = field(default_factory=lambda: Path(os.environ.get("TRADEDESK_METRICS", BACKEND_DIR / "metrics")))
    allowed_origins: tuple[str, ...] = field(default_factory=lambda: _list(
        "TRADEDESK_ALLOWED_ORIGINS", "http://127.0.0.1:5173,http://localhost:5173"))
    poll_ms: int = field(default_factory=lambda: int(os.environ.get("TRADEDESK_POLL_MS", "200")))

    def check_bind(self) -> None:
        """Tahap 1a belum punya login aplikasi: server hanya boleh bind ke loopback."""
        try:
            loopback = self.host == "localhost" or ipaddress.ip_address(self.host).is_loopback
        except ValueError:
            loopback = False
        if not loopback:
            raise SystemExit(f"TRADEDESK_HOST={self.host} ditolak: Tahap 1a hanya boleh bind ke 127.0.0.1 (belum ada login).")
