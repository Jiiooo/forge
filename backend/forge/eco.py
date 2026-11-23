"""Mode hemat (T16-2): satu sakelar untuk laptop ringan.

Nilainya disimpan di `desktop.json` milik aplikasi desktop (kunci `eco`), karena sebagian efeknya
(jeda pembacaan harga 250 ms) hanya bisa dipasang saat aplikasi dibuka.
Aplikasi desktop memberi tahu lokasi berkasnya lewat env `FORGE_DESKTOP_JSON`; tanpa itu (browser/dev) sakelar tidak tersedia.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

from .config import env

OFFER_BELOW_GB = 8.0


def config_path() -> Path | None:
    p = env("DESKTOP_JSON")
    return Path(p) if p else None


def ram_gb() -> float | None:
    """Total RAM PC (GB), None bila tidak bisa dibaca."""
    if sys.platform != "win32":
        return None
    try:
        import ctypes

        class _Mem(ctypes.Structure):
            _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong),
                        ("avail", ctypes.c_ulonglong), ("pt", ctypes.c_ulonglong), ("pa", ctypes.c_ulonglong),
                        ("vt", ctypes.c_ulonglong), ("va", ctypes.c_ulonglong), ("ve", ctypes.c_ulonglong)]

        m = _Mem()
        m.length = ctypes.sizeof(m)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
            return None
        return round(m.total / 1024 ** 3, 1)
    except Exception:
        return None


def _load(path: Path) -> dict:
    try:
        d = json.loads(path.read_text(encoding="utf-8-sig"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def status(path: Path | None = None, ram: float | None = None, applied: bool | None = None) -> dict:
    """`on` = pilihan sekarang di desktop.json; `applied` = yang dipakai aplikasi yang sedang berjalan (env FORGE_ECO saat start)."""
    path = path or config_path()
    if path is None:
        return {"available": False, "on": False, "applied": False, "offer": False, "ram_gb": None}
    cfg = _load(path)
    on = bool(cfg.get("eco"))
    if applied is None:
        applied = env("ECO") == "1"
    gb = ram_gb() if ram is None else ram
    asked = bool(cfg.get("eco_asked"))
    return {"available": True, "on": on, "applied": applied, "ram_gb": gb,
            "offer": (not on) and (not asked) and gb is not None and gb < OFFER_BELOW_GB}


def update(on: bool | None = None, asked: bool | None = None, path: Path | None = None) -> dict:
    """Gabungkan `eco` / `eco_asked` ke desktop.json (kunci lain, mis. port, dipertahankan); tulis atomik."""
    path = path or config_path()
    if path is None:
        raise FileNotFoundError("lokasi pengaturan aplikasi desktop tidak diketahui")
    cfg = _load(path)
    if on is not None:
        cfg["eco"] = bool(on)
        cfg["eco_asked"] = True       # sudah memilih sendiri: jangan menawarkan lagi
    if asked is not None:
        cfg["eco_asked"] = bool(asked)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".desktop-", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return status(path)
