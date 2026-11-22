"""Backup database terjadwal (online, konsisten walau WAL aktif) + pemulihan lewat CLI.

    python -m forge.backup now | list | restore <file>
"""
from __future__ import annotations

import logging
import shutil
import socket
import sqlite3
import sys
import time
from pathlib import Path

from .config import Settings

log = logging.getLogger("forge.backup")
PREFIX, SUFFIX = "forge-", ".db"
LEGACY_PREFIX = "tradedesk-"   # backup sebelum 0.17.0 tetap dikenali
INTERVAL_S = 24 * 3600


class BackupError(RuntimeError):
    pass


def _stamp(now: float) -> str:
    return time.strftime("%Y%m%d-%H%M%S", time.gmtime(now))


def _integrity(path: Path) -> bool:
    try:
        con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
        try:
            return con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        finally:
            con.close()
    except sqlite3.Error:
        return False


def list_backups(backup_dir: Path) -> list[Path]:
    """`forge-*.db` dan `tradedesk-*.db` lama (bukan .tmp), terlama dulu (menurut cap waktu di nama)."""
    if not backup_dir.is_dir():
        return []
    files = [p for pre in (LEGACY_PREFIX, PREFIX) for p in backup_dir.glob(f"{pre}*{SUFFIX}") if p.is_file()]
    return sorted(files, key=lambda p: (p.name.split("-", 1)[1], p.name))


FILES_DIRNAME = "journal-files"


def mirror_files(src: Path, dst: Path, prune_extra: bool) -> int:
    """Salin lampiran jurnal (nama berisi id acak, isi tak berubah) yang belum ada di tujuan. prune_extra: hapus yang
    sudah tak ada di sumber (cermin backup mengikuti penghapusan lampiran/akun). Kegagalan satu file hanya di-log."""
    n = 0
    if src.is_dir():
        dst.mkdir(parents=True, exist_ok=True)
        for f in src.iterdir():
            if f.is_file() and not (dst / f.name).exists():
                try:
                    shutil.copy2(f, dst / f.name)
                    n += 1
                except OSError as e:
                    log.warning("salin lampiran %s gagal: %s", f.name, e)
    if prune_extra and dst.is_dir():
        have = {f.name for f in src.iterdir()} if src.is_dir() else set()
        for f in dst.iterdir():
            if f.is_file() and f.name not in have:
                f.unlink(missing_ok=True)
    return n


def make_backup(db_path: Path, backup_dir: Path, now: float) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    final = backup_dir / f"{PREFIX}{_stamp(now)}{SUFFIX}"
    tmp = final.with_name(final.name + ".tmp")
    try:
        src = sqlite3.connect(f"file:{Path(db_path).as_posix()}?mode=ro", uri=True, timeout=30)
        try:
            dst = sqlite3.connect(tmp)
            try:
                src.backup(dst)
                dst.execute("PRAGMA journal_mode=DELETE")   # salinan mandiri: tanpa -wal/-shm
            finally:
                dst.close()
        finally:
            src.close()
        if not _integrity(tmp):
            raise BackupError("integrity_check salinan gagal")
        tmp.replace(final)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise
    try:   # lampiran jurnal (T13B-2, Q3): cermin di folder backup yang sama; gagal tidak menggagalkan backup DB
        mirror_files(Path(db_path).parent / FILES_DIRNAME, backup_dir / FILES_DIRNAME, prune_extra=True)
    except OSError as e:
        log.warning("cermin lampiran jurnal gagal: %s", e)
    return final


def prune(backup_dir: Path, keep: int) -> list[Path]:
    old = list_backups(backup_dir)[:-max(1, keep)]
    for p in old:
        p.unlink(missing_ok=True)
    return old


def latest_age_s(backup_dir: Path, now: float) -> float | None:
    files = list_backups(backup_dir)
    return max(0.0, now - files[-1].stat().st_mtime) if files else None


class BackupState:
    """Status terakhir untuk GET /api/backup/status."""

    def __init__(self) -> None:
        self.last_ok_at: float | None = None
        self.last_error: str | None = None
        self.last_file: str | None = None

    def as_dict(self, backup_dir: Path, now: float) -> dict:
        age = latest_age_s(backup_dir, now)
        return {"last_ok_at": self.last_ok_at, "last_error": self.last_error, "last_file": self.last_file,
                "latest_age_s": age, "count": len(list_backups(backup_dir))}


def run_once(settings: Settings, state: BackupState, now: float) -> bool:
    """Satu backup + prune; tidak pernah melempar (error masuk log dan state)."""
    try:
        f = make_backup(settings.db_path, settings.backup_path, now)
        prune(settings.backup_path, settings.backup_keep)
        state.last_ok_at, state.last_error, state.last_file = now, None, f.name
        log.info("backup ok: %s", f)
        return True
    except Exception as e:  # noqa: BLE001 - backup gagal tidak boleh menjatuhkan server
        state.last_error = f"{type(e).__name__}: {e}"
        log.error("backup gagal: %s", state.last_error)
        return False


def due(backup_dir: Path, now: float) -> bool:
    age = latest_age_s(backup_dir, now)
    return age is None or age > INTERVAL_S


def server_alive(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=1):
            return True
    except OSError:
        return False


def restore(src: Path, settings: Settings, now: float) -> Path:
    if server_alive(settings.host, settings.port):
        raise BackupError(f"Server tampak hidup di {settings.host}:{settings.port}. Matikan server dulu.")
    if not src.is_file():
        raise BackupError(f"File tidak ada: {src}")
    if not _integrity(src):
        raise BackupError(f"integrity_check file sumber gagal, pemulihan dibatalkan: {src}")
    db = Path(settings.db_path)
    side = [db, db.with_name(db.name + "-wal"), db.with_name(db.name + "-shm")]
    safe = settings.backup_path / f"pre-restore-{_stamp(now)}"
    if any(p.exists() for p in side):
        safe.mkdir(parents=True, exist_ok=True)
        for p in side:
            if p.exists():
                shutil.copy2(p, safe / p.name)
    db.parent.mkdir(parents=True, exist_ok=True)
    for p in side[1:]:
        p.unlink(missing_ok=True)
    shutil.copy2(src, db)
    mirror_files(src.parent / FILES_DIRNAME, db.parent / FILES_DIRNAME, prune_extra=False)   # lampiran jurnal
    return safe


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    settings = Settings()
    if not argv or argv[0] not in ("now", "list", "restore"):
        print("Pemakaian: python -m forge.backup now | list | restore <file>")
        return 2
    cmd = argv[0]
    try:
        if cmd == "now":
            f = make_backup(settings.db_path, settings.backup_path, time.time())
            gone = prune(settings.backup_path, settings.backup_keep)
            print(f"Backup dibuat: {f} ({f.stat().st_size} byte); dihapus karena rotasi: {len(gone)}")
        elif cmd == "list":
            files = list_backups(settings.backup_path)
            for p in files:
                print(f"{p.name}\t{p.stat().st_size} byte")
            print(f"{len(files)} backup di {settings.backup_path}")
        else:
            if len(argv) < 2:
                print("Pemakaian: python -m forge.backup restore <file>")
                return 2
            src = Path(argv[1])
            if not src.is_file() and (settings.backup_path / argv[1]).is_file():
                src = settings.backup_path / argv[1]
            safe = restore(src, settings, time.time())
            print(f"Dipulihkan dari {src} ke {settings.db_path}. Salinan lama: {safe if safe.exists() else '(tidak ada DB lama)'}")
    except (BackupError, sqlite3.Error, OSError) as e:
        print(f"GAGAL: {e}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
