r"""T16-1: migrasi sekali dari nama lama TradeDesk ke Forge. SELALU menyalin, tidak memindah atau menghapus data lama.

- `tradedesk.db` -> `forge.db` (sqlite backup + integrity_check + rename atomik; lihat datacopy).
- Mode bundel: folder `%APPDATA%\TradeDesk\data` -> `%APPDATA%\Forge\data` (DB, accounts.json, metrics, backups, vapid.pem).
- File terminal TIDAK dipindah: `terminals.dir` di DB tetap menunjuk lokasi lama.
- Gagal salin -> dicatat di log, server tetap jalan memakai data lama (tanpa jalan buntu).

CLI (dipakai launcher sebelum membaca DB): python -m forge.migrate  -> satu baris `MIGRATE ok|skip|fallback ...`
"""
from __future__ import annotations

import dataclasses
import logging
import os
import shutil
import sys
from pathlib import Path

from .config import Settings
from .datacopy import CopyError, DB_NAME, LEGACY_DB_NAME, TMP_NAME, _copy_db, _rm

log = logging.getLogger("forge.migrate")
MARK = ".migrated-from-tradedesk"
_ITEMS = (("accounts.json", False), ("vapid.pem", False), ("metrics", True), ("backups", True), ("journal-files", True))


def find_legacy_db(db_path: Path, environ=None) -> Path | None:
    """DB lama yang jadi sumber salinan untuk `db_path` (forge.db), atau None."""
    env = os.environ if environ is None else environ
    if db_path.name != DB_NAME:
        return None
    cands = [db_path.with_name(LEGACY_DB_NAME)]
    appdata = env.get("APPDATA")
    if appdata and db_path.parent == Path(appdata) / "Forge" / "data":
        cands.append(Path(appdata) / "TradeDesk" / "data" / LEGACY_DB_NAME)
    return next((c for c in cands if c.is_file()), None)


def _copy(legacy_db: Path, db_path: Path) -> list[str]:
    dst = db_path.parent
    src_dir = legacy_db.parent
    dst.mkdir(parents=True, exist_ok=True)
    tmp = dst / TMP_NAME
    _rm(tmp)
    made: list[Path] = []
    try:
        _copy_db(legacy_db, tmp)
        done = [db_path.name]
        if src_dir != dst:   # sama folder (mode repo): item lain sudah di tempatnya
            for name, is_dir in _ITEMS:
                s, d = src_dir / name, dst / name
                if not s.exists() or d.exists():
                    continue
                made.append(d)
                shutil.copytree(s, d) if is_dir else shutil.copy2(s, d)
                done.append(name)
        (dst / MARK).write_text(f"disalin dari {src_dir}\n", encoding="utf-8")
        made.append(dst / MARK)
        tmp.replace(db_path)   # paling akhir: forge.db ada hanya bila semuanya berhasil
        return done
    except CopyError:
        raise
    except Exception as e:
        raise CopyError(f"salin gagal: {e}")
    finally:
        _rm(tmp)
        if not db_path.exists():
            for d in made:
                _rm(d)


def prepare(settings: Settings, environ=None) -> tuple[Settings, str]:
    """Jalankan migrasi bila perlu. Kembalikan (settings yang dipakai, pesan). Tidak pernah menimpa forge.db yang ada."""
    if settings.db_path.exists():
        return settings, "skip"
    legacy = find_legacy_db(settings.db_path, environ)
    if legacy is None:
        return settings, "skip"
    try:
        done = _copy(legacy, settings.db_path)
    except (CopyError, OSError) as e:
        log.error("migrasi data TradeDesk -> Forge gagal, memakai data lama: %s", e)
        old = legacy.parent
        repl = {"db_path": legacy}
        if not settings.accounts_file.exists() and (old / "accounts.json").exists():
            repl["accounts_file"] = old / "accounts.json"
        if not settings.metrics_dir.exists() and (old / "metrics").exists():
            repl["metrics_dir"] = old / "metrics"
        return dataclasses.replace(settings, **repl), f"fallback {e}"
    log.info("migrasi data TradeDesk -> Forge selesai: %s", ", ".join(done))
    return settings, "ok " + ", ".join(done)


def main() -> int:
    _, msg = prepare(Settings())
    print("MIGRATE " + msg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
