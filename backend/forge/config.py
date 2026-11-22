"""Pengaturan dari variabel lingkungan, dengan bawaan yang aman."""
from __future__ import annotations

import ipaddress
import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
FRONTEND_DIST = BACKEND_DIR.parent / "frontend" / "dist"
TAILSCALE_NET = ipaddress.ip_network("100.64.0.0/10")  # rentang CGNAT yang dipakai Tailscale
DEV_ORIGINS = ("http://127.0.0.1:5173", "http://localhost:5173")


def env(name: str, default: str | None = None, environ=None) -> str | None:
    """Baca FORGE_<name>, lalu fallback ke TRADEDESK_<name> lama (skrip/Task Scheduler lama tetap jalan)."""
    e = os.environ if environ is None else environ
    v = e.get(f"FORGE_{name}")
    if v is None:
        v = e.get(f"TRADEDESK_{name}")
    return default if v is None else v


def _list(name: str, default: str = "") -> tuple[str, ...]:
    return tuple(x.strip().rstrip("/") for x in env(name, default).split(",") if x.strip())


class BindError(SystemExit):
    pass


@dataclass(frozen=True)
class Settings:
    host: str = field(default_factory=lambda: env("HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(env("PORT", "8000")))
    db_path: Path = field(default_factory=lambda: Path(env("DB", BACKEND_DIR / "data" / "forge.db")))
    accounts_file: Path = field(default_factory=lambda: Path(env("ACCOUNTS", BACKEND_DIR / "accounts.json")))
    # None = dipilih otomatis saat server start (terminals.resolve_dir); env FORGE_TERMINALS_DIR selalu menang.
    terminals_dir: Path | None = field(default_factory=lambda: Path(v) if (v := env("TERMINALS_DIR")) else None)
    metrics_dir: Path = field(default_factory=lambda: Path(env("METRICS", BACKEND_DIR / "metrics")))
    frontend_dist: Path = field(default_factory=lambda: Path(env("FRONTEND", FRONTEND_DIST)))
    public_origins: tuple[str, ...] = field(default_factory=lambda: _list("PUBLIC_ORIGINS"))
    vapid_file: Path | None = field(default_factory=lambda: Path(v) if (v := env("VAPID_FILE")) else None)
    vapid_subject: str = field(default_factory=lambda: env("VAPID_SUBJECT", "mailto:forge@localhost"))
    allow_remote: bool = field(default_factory=lambda: env("ALLOW_REMOTE") == "1")
    allow_real: bool = field(default_factory=lambda: env("ALLOW_REAL") == "1")   # kunci 1 (T7A-5): persis "1"
    backup_dir: Path | None = field(default_factory=lambda: Path(v) if (v := env("BACKUP_DIR")) else None)
    backup_keep: int = field(default_factory=lambda: max(1, int(env("BACKUP_KEEP", "14"))))
    metrics_keep_months: int = field(default_factory=lambda: max(1, int(env("METRICS_KEEP_MONTHS", "3"))))
    log_dir: Path | None = field(default_factory=lambda: Path(v) if (v := env("LOG_DIR")) else None)
    log_keep_days: int = field(default_factory=lambda: max(1, int(env("LOG_KEEP_DAYS", "14"))))
    journal_days: int = field(default_factory=lambda: max(1, int(env("JOURNAL_DAYS", "365"))))
    poll_ms: int = field(default_factory=lambda: int(env("POLL_MS", "200")))

    @property
    def backup_path(self) -> Path:
        return self.backup_dir or self.db_path.parent / "backups"

    @property
    def log_path(self) -> Path:
        return self.log_dir or self.db_path.parent / "logs"

    @property
    def allowed_origins(self) -> tuple[str, ...]:
        """Origin halaman yang boleh memakai API/WS: alamat bind sendiri, origin publik (mis. MagicDNS), dev Vite."""
        own = [f"http://{self.host}:{self.port}"]
        if self.host in ("127.0.0.1", "localhost"):
            own += [f"http://127.0.0.1:{self.port}", f"http://localhost:{self.port}"]
        return tuple(dict.fromkeys([*own, *self.public_origins, *DEV_ORIGINS]))

    def is_loopback(self) -> bool:
        if self.host == "localhost":
            return True
        try:
            return ipaddress.ip_address(self.host).is_loopback
        except ValueError:
            return False

    def check_bind(self, has_password: bool) -> None:
        """Loopback selalu boleh. Selain itu hanya IP Tailscale, dengan password aplikasi + izin eksplisit."""
        if self.is_loopback():
            return
        try:
            ip = ipaddress.ip_address(self.host)
        except ValueError:
            raise BindError(f"FORGE_HOST={self.host} ditolak: pakai alamat IP Tailscale (100.x.y.z), bukan nama host.")
        if ip.is_unspecified:
            raise BindError("FORGE_HOST=0.0.0.0 ditolak: server tidak boleh terbuka di semua jaringan.")
        if ip not in TAILSCALE_NET:
            raise BindError(
                f"FORGE_HOST={self.host} ditolak: akses jarak jauh hanya lewat Tailscale (100.64.0.0/10), "
                "karena HTTP di LAN tidak terenkripsi. Pasang Tailscale lalu pakai IP Tailscale PC ini.")
        if not has_password:
            raise BindError("Akses jarak jauh butuh password aplikasi. Jalankan: python -m forge.auth set-password")
        if not self.allow_remote:
            raise BindError("Akses jarak jauh harus diizinkan eksplisit: set FORGE_ALLOW_REMOTE=1")
