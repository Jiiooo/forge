"""T15-2: salin data lama (folder backend repo) ke folder data baru. Menyalin, tidak memindah; sumber tidak ditulis.

CLI: python -m forge.datacopy <src_backend_dir> <dst_data_dir>  -> satu baris `COPY ok ...` / `COPY error <pesan>`.
"""
from __future__ import annotations

import shutil
import sqlite3
import sys
from pathlib import Path

DB_NAME = "forge.db"
LEGACY_DB_NAME = "tradedesk.db"   # nama sebelum 0.17.0; hanya dibaca
TMP_NAME = ".forge.db.copying"


class CopyError(Exception):
    pass


def _rm(p: Path) -> None:
    try:
        if p.is_dir():
            shutil.rmtree(p, ignore_errors=True)
        else:
            p.unlink(missing_ok=True)
    except OSError:
        pass


def _copy_db(src_db: Path, tmp: Path) -> None:
    # Sumber dibuka baca-saja; backup API sqlite memberi salinan konsisten walau server repo sedang jalan.
    # Tanpa file -wal tidak ada penulis aktif/data tertunda: buka immutable supaya sqlite tidak membuat -wal/-shm
    # di sumber. Ada -wal (server repo jalan): mode=ro, memakai -wal/-shm yang sudah ada.
    mode = "mode=ro" if src_db.with_name(src_db.name + "-wal").exists() else "immutable=1"
    try:
        src = sqlite3.connect(f"file:{src_db.as_posix()}?{mode}", uri=True, timeout=10)
    except sqlite3.Error as e:
        raise CopyError(f"tidak bisa membuka DB sumber: {e}")
    try:
        dst = sqlite3.connect(str(tmp))
        try:
            src.backup(dst)
            res = dst.execute("PRAGMA integrity_check").fetchall()
        finally:
            dst.close()
    except sqlite3.Error as e:
        raise CopyError(f"salin DB gagal: {e}")
    finally:
        src.close()
    if res != [("ok",)]:
        raise CopyError(f"integrity_check gagal: {res[:3]}")


def copy_data(src_backend: Path, dst_data: Path) -> list[str]:
    """Kembalikan daftar item yang disalin. Gagal di titik mana pun -> tidak ada yang tersisa di tujuan."""
    src_backend, dst_data = Path(src_backend), Path(dst_data)
    src_db = src_backend / "data" / DB_NAME
    if not src_db.is_file():
        src_db = src_backend / "data" / LEGACY_DB_NAME
    final_db = dst_data / DB_NAME
    if not src_db.is_file():
        raise CopyError(f"DB sumber tidak ada: {src_db}")
    if final_db.exists():
        raise CopyError(f"tujuan sudah berisi {DB_NAME}; tidak menimpa")
    dst_data.mkdir(parents=True, exist_ok=True)
    tmp = dst_data / TMP_NAME
    _rm(tmp)
    made: list[Path] = []  # item selain DB yang sudah dibuat, untuk dibatalkan bila gagal
    try:
        _copy_db(src_db, tmp)
        done = [DB_NAME]
        others = [
            (src_backend / "data" / "vapid.pem", dst_data / "vapid.pem", False),
            (src_backend / "accounts.json", dst_data / "accounts.json", False),
            (src_backend / "metrics", dst_data / "metrics", True),
        ]
        for s, d, is_dir in others:
            if not s.exists():
                continue
            if d.exists():
                raise CopyError(f"tujuan sudah berisi {d.name}; tidak menimpa")
            made.append(d)
            if is_dir:
                shutil.copytree(s, d)
            else:
                shutil.copy2(s, d)
            done.append(d.name)
        tmp.replace(final_db)  # atomik; paling akhir supaya DB ada hanya bila semuanya berhasil
        return done
    except CopyError:
        raise
    except Exception as e:  # OSError, shutil.Error, dll.
        raise CopyError(f"salin gagal: {e}")
    finally:
        _rm(tmp)
        if not final_db.exists():
            for d in made:
                _rm(d)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("COPY error pemakaian: python -m forge.datacopy <src_backend_dir> <dst_data_dir>")
        return 2
    try:
        done = copy_data(Path(argv[0]), Path(argv[1]))
    except CopyError as e:
        print(f"COPY error {e}")
        return 1
    print("COPY ok " + ", ".join(done))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
