"""Login aplikasi (satu pengguna): hash argon2, sesi cookie, batas percobaan.

Ini password APLIKASI TradeDesk, bukan password broker (yang tidak pernah disimpan).
Set password:  python -m tradedesk.auth set-password   (dari folder backend/)
"""
from __future__ import annotations

import hashlib
import secrets
import threading
import time
from collections import defaultdict, deque
from typing import Callable

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from .registry import Registry

COOKIE = "td_session"
SESSION_S = 7 * 24 * 3600
EXTEND_AFTER_S = 24 * 3600        # perpanjang sesi bila sudah dipakai > 1 hari sejak perpanjangan terakhir
MAX_FAILS = 5
FAIL_WINDOW_S = 300
MIN_PASSWORD_LEN = 8
PASSWORD_KEY = "auth.password_hash"

_hasher = PasswordHasher()


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class LoginError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class Auth:
    def __init__(self, registry: Registry, now: Callable[[], float] = time.time) -> None:
        self.registry = registry
        self.now = now
        self.fails: dict[str, deque[float]] = defaultdict(deque)
        self._setup_lock = threading.Lock()

    # ---------- password ----------
    def has_password(self) -> bool:
        return bool(self.registry.get_setting(PASSWORD_KEY))

    def set_password(self, password: str) -> None:
        if len(password) < MIN_PASSWORD_LEN:
            raise ValueError(f"Password minimal {MIN_PASSWORD_LEN} karakter")
        self.registry.set_setting(PASSWORD_KEY, _hasher.hash(password))
        self.registry.purge_sessions(now=2**62)  # ganti password = semua sesi lama keluar

    def first_setup(self, password: str) -> str:
        """Password pertama lewat UI. Atomik: hanya bila belum ada password. Mengembalikan token sesi (langsung masuk)."""
        with self._setup_lock:
            if self.has_password():
                raise LoginError(409, "Password sudah dibuat. Silakan masuk.")
            try:
                self.set_password(password)
            except ValueError as e:
                raise LoginError(422, str(e))
            token = secrets.token_urlsafe(32)
            self.registry.create_session(token_hash(token), int(self.now()) + SESSION_S)
            return token

    def _verify(self, password: str) -> bool:
        stored = self.registry.get_setting(PASSWORD_KEY)
        if not stored:
            return False
        try:
            return _hasher.verify(stored, password)
        except (VerificationError, InvalidHashError):
            return False

    # ---------- login / sesi ----------
    def _prune(self, ip: str) -> deque[float]:
        q = self.fails[ip]
        while q and self.now() - q[0] > FAIL_WINDOW_S:
            q.popleft()
        return q

    def login(self, password: str, ip: str) -> str:
        if not self.has_password():
            raise LoginError(503, "Password aplikasi belum dibuat. Buka TradeDesk di PC ini untuk membuatnya.")
        q = self._prune(ip)
        if len(q) >= MAX_FAILS:
            raise LoginError(429, "Terlalu banyak percobaan gagal. Coba lagi dalam 5 menit.")
        if not self._verify(password):
            q.append(self.now())
            raise LoginError(401, "Password salah")
        q.clear()
        token = secrets.token_urlsafe(32)
        self.registry.create_session(token_hash(token), int(self.now()) + SESSION_S)
        return token

    def reauth(self, password: str, ip: str) -> None:
        """Verifikasi ulang password untuk aksi sensitif (T7A-5). Memakai penghitung gagal yang sama dengan login."""
        if not self.has_password():
            raise LoginError(503, "Password aplikasi belum diset")
        q = self._prune(ip)
        if len(q) >= MAX_FAILS:
            raise LoginError(429, "Terlalu banyak percobaan gagal. Coba lagi dalam 5 menit.")
        if not self._verify(password):
            q.append(self.now())
            raise LoginError(401, "Password salah")
        q.clear()

    def session_valid(self, token: str | None) -> bool:
        if not token:
            return False
        h = token_hash(token)
        expires = self.registry.session_expires(h)
        now = int(self.now())
        if expires is None or expires <= now:
            if expires is not None:
                self.registry.delete_session(h)
            return False
        if expires - now < SESSION_S - EXTEND_AFTER_S:
            self.registry.extend_session(h, now + SESSION_S)
        return True

    def logout(self, token: str | None) -> None:
        if token:
            self.registry.delete_session(token_hash(token))


def main(argv: list[str] | None = None) -> int:
    import getpass
    import sys

    from .config import Settings

    args = sys.argv[1:] if argv is None else argv
    if args != ["set-password"]:
        print("Pemakaian: python -m tradedesk.auth set-password")
        return 2
    pw = getpass.getpass("Password aplikasi baru (bukan password broker): ")
    if pw != getpass.getpass("Ulangi password: "):
        print("Password tidak sama.")
        return 1
    reg = Registry(Settings().db_path)
    try:
        Auth(reg).set_password(pw)
    except ValueError as e:
        print(e)
        return 1
    finally:
        reg.close()
    print("Password aplikasi tersimpan (hash argon2). Semua sesi lama dikeluarkan.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
