"""Terminal MT5 portable per akun: salin dari template, cari/tutup proses, hapus folder permanen.

Hanya fungsi file/proses, tanpa MT5. Semua perbandingan path memakai `norm_path`.
Hapus folder bersifat PERMANEN (keputusan pengguna D3), jadi `delete_terminal_folder` menolak
apa pun yang tidak jelas milik aplikasi.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Callable

TEMPLATE_NAME = "_template"
EXE_NAME = "terminal64.exe"
MIN_FREE_BYTES = 2 * 1024 ** 3
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,31}$")


class TerminalError(Exception):
    """Operasi terminal ditolak atau gagal; pesan dalam Bahasa Indonesia."""


class UnsafeDeleteError(TerminalError):
    """Penghapusan folder ditolak oleh pengaman path; folder tidak disentuh."""


def norm_path(p: str | os.PathLike) -> str:
    return os.path.normcase(str(Path(p).resolve()))


def validate_new_id(account_id: str) -> None:
    if not isinstance(account_id, str) or not ID_RE.match(account_id):
        raise TerminalError("Id akun harus 3-32 karakter: huruf kecil, angka, atau tanda hubung, dan diawali huruf/angka.")
    if account_id == TEMPLATE_NAME:
        raise TerminalError(f"Id '{TEMPLATE_NAME}' dicadangkan.")


def _read_ini(path: Path) -> str:
    raw = path.read_bytes()
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return raw.decode("utf-16", errors="replace")
    try:
        return raw.decode("utf-16-le") if b"\x00" in raw[:64] else raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("utf-8", errors="replace")


def template_problems(template_dir: str | os.PathLike) -> list[str]:
    """Daftar masalah template; kosong = bersih (tanpa kredensial/login akun lama)."""
    d = Path(template_dir)
    problems: list[str] = []
    if not (d / EXE_NAME).is_file():
        problems.append(f"{EXE_NAME} tidak ada di template")
    if (d / "Config" / "accounts.dat").exists():
        problems.append("Config\\accounts.dat ada (kredensial akun lama)")
    ini = d / "Config" / "common.ini"
    if ini.is_file():
        text = _read_ini(ini)
        for key in ("Login", "Server"):
            for m in re.finditer(rf"^\s*{key}\s*=(.*)$", text, re.MULTILINE | re.IGNORECASE):
                if m.group(1).strip():
                    problems.append(f"Config\\common.ini: {key}= tidak kosong")
                    break
    return problems


def copy_template(root: str | os.PathLike, account_id: str, min_free_bytes: int = MIN_FREE_BYTES,
                  disk_usage: Callable = shutil.disk_usage) -> Path:
    """Salin `<root>\\_template` ke `<root>\\<id>` lewat `.partial`; kembalikan path terminal64.exe ter-resolve."""
    validate_new_id(account_id)
    root_p = Path(root)
    template = root_p / TEMPLATE_NAME
    problems = template_problems(template)
    if problems:
        raise TerminalError("Template terminal tidak bersih: " + "; ".join(problems))
    dest = root_p / account_id
    if dest.exists():
        raise TerminalError(f"Folder terminal {account_id} sudah ada.")
    free = disk_usage(root_p).free
    if free < min_free_bytes:
        raise TerminalError(f"Ruang disk kurang: bebas {free // 1024 ** 2} MB, butuh minimal {min_free_bytes // 1024 ** 2} MB.")
    partial = root_p / f".{account_id}.partial"
    if partial.exists():
        shutil.rmtree(partial, ignore_errors=True)
    try:
        shutil.copytree(template, partial)
        partial.rename(dest)
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    return (dest / EXE_NAME).resolve()


def find_processes(terminal_path: str | os.PathLike) -> list:
    """Proses yang exe-nya persis terminal_path (terminal portable milik satu akun)."""
    try:
        import psutil
    except ImportError:
        return []
    target = norm_path(terminal_path)
    found = []
    for p in psutil.process_iter(["exe"]):
        exe = p.info.get("exe") or ""
        if exe and norm_path(exe) == target:
            found.append(p)
    return found


def close_terminal(terminal_path: str | os.PathLike, grace_s: float = 5.0,
                   find: Callable = find_processes, run: Callable = subprocess.run,
                   now: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep) -> bool:
    """Tutup terminal dengan permintaan tutup jendela (taskkill tanpa /F), lalu kill bila masih hidup. True bila semua mati."""
    procs = find(terminal_path)
    for p in procs:
        run(["taskkill", "/PID", str(p.pid)], capture_output=True, check=False)
    deadline = now() + grace_s
    while now() < deadline and any(p.is_running() for p in procs):
        sleep(0.25)
    for p in procs:
        if p.is_running():
            try:
                p.kill()
            except Exception:
                pass
    sleep(0.1)
    return not any(p.is_running() for p in procs)


def _inside(child: Path, parent: Path) -> bool:
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False


def _unlink_links(folder: Path) -> None:
    """Hapus symlink/junction di dalam folder (hanya tautannya) supaya rmtree tidak pernah mengikutinya."""
    for dirpath, dirnames, filenames in os.walk(folder, topdown=True, followlinks=False):
        for name in list(dirnames):
            p = Path(dirpath) / name
            if p.is_symlink() or p.is_junction():
                os.rmdir(p) if p.is_junction() else p.unlink()
                dirnames.remove(name)
        for name in filenames:
            p = Path(dirpath) / name
            if p.is_symlink():
                p.unlink()


def delete_terminal_folder(root: str | os.PathLike, terminal_path: str | os.PathLike, active_paths,
                           find: Callable = find_processes) -> None:
    """Hapus permanen folder terminal. Menolak (UnsafeDeleteError) bila salah satu dari enam pengaman gagal."""
    exe = Path(terminal_path)
    folder_raw = exe.parent
    folder = Path(norm_path(folder_raw))
    root_n = Path(norm_path(root))
    # 1. harus di dalam root, bukan root sendiri
    if folder == root_n or not _inside(folder, root_n):
        raise UnsafeDeleteError(f"Folder {folder_raw} bukan di dalam {root}; tidak dihapus.")
    # 2. bukan template / folder tersembunyi
    if folder.name == TEMPLATE_NAME or folder.name.startswith("."):
        raise UnsafeDeleteError(f"Folder {folder.name} dilindungi; tidak dihapus.")
    # 3. harus berisi terminal64.exe
    if not (folder_raw / EXE_NAME).is_file() or exe.name.lower() != EXE_NAME:
        raise UnsafeDeleteError(f"{EXE_NAME} tidak ada di {folder_raw}; bukan folder terminal.")
    # 4. folder itu sendiri bukan symlink/junction (cek path mentah dan semua induknya sampai root)
    p = folder_raw
    while True:
        if p.is_symlink() or p.is_junction():
            raise UnsafeDeleteError(f"{p} adalah symlink/junction; tidak dihapus.")
        if norm_path(p) == str(root_n) or p == p.parent:
            break
        p = p.parent
    # 5. tidak ada path aktif di dalam folder
    for a in active_paths:
        if _inside(Path(norm_path(a)), folder):
            raise UnsafeDeleteError(f"Folder {folder.name} masih dipakai akun aktif ({a}); tidak dihapus.")
    # 6. tidak ada proses terminal dari folder ini
    if find(terminal_path):
        raise UnsafeDeleteError("Terminal masih berjalan; tutup dulu sebelum menghapus folder.")
    _unlink_links(folder_raw.resolve())
    shutil.rmtree(folder_raw.resolve())
