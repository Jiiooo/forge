"""Probe: nyalakan terminal baru, tunggu pengguna login, baca identitas akun.

Hanya membaca. Probe memakai gateway sempit `ProbeGateway` dan tidak punya jalur kirim apa pun ke broker.
Pada FAILED / TIMED_OUT / CANCELLED probe TIDAK menutup terminal; pemanggil yang membersihkan.
"""
from __future__ import annotations

import queue
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Protocol

from .mt5gw import ACCOUNT_TRADE_MODE

WAITING_LOGIN = "WAITING_LOGIN"
IDENTIFIED = "IDENTIFIED"
FAILED = "FAILED"
TIMED_OUT = "TIMED_OUT"
CANCELLED = "CANCELLED"
RETRY_GAP_S = 2.0


class ProbeGateway(Protocol):
    def initialize(self, path: str, portable: bool, timeout: int) -> bool: ...
    def shutdown(self) -> None: ...
    def last_error(self) -> tuple[int, str]: ...
    def account_info(self) -> Any | None: ...


@dataclass(frozen=True)
class ProbeEvent:
    status: str
    attempts: int = 0
    detail: str = ""
    identity: dict | None = None
    pid: int | None = None


class ProbeCore:
    def __init__(self, path: str, gw: ProbeGateway, launch: Callable[[str], None], alive: Callable[[str], bool],
                 now: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep,
                 wait_s: float = 900, init_timeout_ms: int = 5000,
                 emit: Callable[[ProbeEvent], None] | None = None,
                 poll_cancel: Callable[[], bool] | None = None) -> None:
        self.path, self.gw, self.launch, self.alive = path, gw, launch, alive
        self.now, self.sleep = now, sleep
        self.wait_s, self.init_timeout_ms = wait_s, init_timeout_ms
        self.emit = emit or (lambda e: None)
        self.poll_cancel = poll_cancel
        self.attempt_log: list[tuple[int, float, int | None]] = []   # (percobaan, detik, kode error) untuk uji nyata
        self._cancelled = False

    def cancel(self) -> None:
        self._cancelled = True

    def _end(self, status: str, attempts: int, detail: str = "", identity: dict | None = None) -> ProbeEvent:
        try:
            self.gw.shutdown()   # hanya melepas koneksi paket; terminal sengaja dibiarkan
        except Exception:
            pass
        ev = ProbeEvent(status, attempts, detail, identity)
        self.emit(ev)
        return ev

    def run(self) -> ProbeEvent:
        if not self.alive(self.path):
            self.launch(self.path)
        start = self.now()
        attempts = 0
        while True:
            if self._cancelled or (self.poll_cancel and self.poll_cancel()):
                return self._end(CANCELLED, attempts, "Dibatalkan")
            if self.now() - start >= self.wait_s:
                return self._end(TIMED_OUT, attempts, "Waktu menunggu login habis")
            if not self.alive(self.path):
                return self._end(FAILED, attempts, "Terminal ditutup sebelum login")
            attempts += 1
            self.emit(ProbeEvent(WAITING_LOGIN, attempts, "Menunggu login di terminal"))
            t0 = self.now()
            ok = self.gw.initialize(self.path, portable=True, timeout=self.init_timeout_ms)
            if ok:
                ai = self.gw.account_info()
                self.attempt_log.append((attempts, self.now() - t0, None))
                if ai is not None:
                    identity = {
                        "login": int(ai.login), "server": str(ai.server), "company": str(getattr(ai, "company", "")),
                        "name": str(getattr(ai, "name", "")),
                        "trade_mode": ACCOUNT_TRADE_MODE.get(int(ai.trade_mode), "unknown"),
                        "currency": str(getattr(ai, "currency", "")),
                    }
                    return self._end(IDENTIFIED, attempts, "", identity)
            else:
                self.attempt_log.append((attempts, self.now() - t0, self.gw.last_error()[0]))
            self.sleep(RETRY_GAP_S)


def _launch_real(path: str) -> subprocess.Popen:
    return subprocess.Popen([path, "/portable"], cwd=str(Path(path).parent))


def run_probe(path: str, cmd_q, evt_q, wait_s: float = 900, init_timeout_ms: int = 5000) -> None:
    """Entry proses probe (multiprocessing spawn). Perintah 'cancel' (string) di cmd_q membatalkan."""
    from . import terminals
    from .mt5gw import RealGateway

    gw = RealGateway()
    popen: list[subprocess.Popen] = []

    def launch(p: str) -> None:
        popen.append(_launch_real(p))
        evt_q.put(ProbeEvent(WAITING_LOGIN, 0, "Terminal dinyalakan", pid=popen[0].pid))

    def alive(p: str) -> bool:
        if popen and popen[0].poll() is None:
            return True
        return bool(terminals.find_processes(p))

    def cancelled() -> bool:
        try:
            while True:
                if cmd_q.get_nowait() == "cancel":
                    return True
        except queue.Empty:
            return False

    ProbeCore(path, gw, launch, alive, wait_s=wait_s, init_timeout_ms=init_timeout_ms,
              emit=evt_q.put, poll_cancel=cancelled).run()
