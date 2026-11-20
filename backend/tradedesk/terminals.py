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


LEGACY_DIR = r"D:\MT5"
DIR_SETTING = "terminals.dir"
# Dikecualikan saat membuat template: identitas/riwayat akun lama dan data berat yang dibuat ulang terminal.
_SKIP_DIRS = {"bases", "logs", "tester", "mql5\\logs", "profiles\\charts"}
_SKIP_FILES = {"config\\accounts.dat"}


def resolve_dir(registry, db_path: str | os.PathLike, legacy: str | None = None) -> Path:
    """Folder terminal: tersimpan > D:\\MT5 lama (hanya bila sudah ada) > <folder data>\\terminals. Dipilih sekali lalu disimpan."""
    saved = registry.get_setting(DIR_SETTING)
    if isinstance(saved, str) and saved:
        return Path(saved)
    legacy = legacy or LEGACY_DIR
    chosen = Path(legacy) if Path(legacy).is_dir() else Path(db_path).parent / "terminals"
    registry.set_setting(DIR_SETTING, str(chosen))
    return chosen


def template_ready(root: str | os.PathLike) -> bool:
    return not template_problems(Path(root) / TEMPLATE_NAME)


def find_installed(env: dict | None = None) -> list[dict]:
    """MetaTrader 5 yang terpasang di lokasi standar (hanya dibaca). Tiap item: name, path (folder), broker."""
    env = os.environ if env is None else env
    bases = []
    for key in ("ProgramFiles", "ProgramFiles(x86)"):
        if env.get(key):
            bases.append(Path(env[key]))
    if env.get("LOCALAPPDATA"):
        bases.append(Path(env["LOCALAPPDATA"]) / "Programs")
    found: list[dict] = []
    seen: set[str] = set()
    for base in bases:
        try:
            exes = list(base.glob(f"*/{EXE_NAME}"))
        except OSError:
            continue
        for exe in exes:
            folder = exe.parent
            key = norm_path(folder)
            if key in seen or not exe.is_file():
                continue
            seen.add(key)
            broker = re.sub(r"(?i)^metatrader\s*5?\s*", "", folder.name).strip() or "MetaTrader 5"
            found.append({"name": folder.name, "path": str(folder), "broker": broker})
    return found


def _ignore_for(src: Path) -> Callable:
    def ignore(dirpath: str, names: list[str]) -> list[str]:
        rel = os.path.normcase(os.path.relpath(dirpath, src))
        rel = "" if rel == "." else rel + "\\"
        out = []
        for n in names:
            r = rel + n.lower()
            if r in _SKIP_DIRS or r in _SKIP_FILES:
                out.append(n)
        return out
    return ignore


def _blank_login(ini: Path) -> None:
    text = _read_ini(ini)
    lines = []
    for line in text.splitlines():
        m = re.match(r"^\s*(Login|Server)\s*=", line, re.IGNORECASE)
        lines.append(f"{m.group(1)}=" if m else line)
    ini.write_bytes(b"\xff\xfe" + ("\r\n".join(lines) + "\r\n").encode("utf-16-le"))   # MT5 membaca UTF-16 LE ber-BOM


def make_template(source: str | os.PathLike, root: str | os.PathLike, min_free_bytes: int = MIN_FREE_BYTES,
                  disk_usage: Callable = shutil.disk_usage) -> Path:
    """Salin MT5 terpasang jadi `<root>\\_template` bersih (tanpa login lama). Sumber hanya dibaca; hasil lewat `.partial`."""
    src = Path(source)
    root_p = Path(root)
    if not (src / EXE_NAME).is_file():
        raise TerminalError("Aplikasi MetaTrader 5 tidak ditemukan di lokasi itu.")
    dest = root_p / TEMPLATE_NAME
    if dest.exists():
        raise TerminalError("Persiapan sudah pernah dibuat di komputer ini.")
    n_src, n_root = norm_path(src), norm_path(root_p)
    if n_root == n_src or n_root.startswith(n_src + os.sep):
        raise TerminalError("Folder tujuan tidak boleh berada di dalam MetaTrader 5.")
    root_p.mkdir(parents=True, exist_ok=True)
    free = disk_usage(root_p).free
    if free < min_free_bytes:
        raise TerminalError(f"Ruang penyimpanan kurang: tersisa {free // 1024 ** 2} MB, butuh minimal {min_free_bytes // 1024 ** 2} MB.")
    partial = root_p / f".{TEMPLATE_NAME}.partial"
    if partial.exists():
        shutil.rmtree(partial, ignore_errors=True)
    try:
        shutil.copytree(src, partial, ignore=_ignore_for(src))
        ini = partial / "Config" / "common.ini"
        if ini.is_file():
            _blank_login(ini)
        problems = template_problems(partial)
        if problems:
            raise TerminalError("Persiapan gagal karena salinan belum bersih: " + "; ".join(problems))
        partial.rename(dest)
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    return dest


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
