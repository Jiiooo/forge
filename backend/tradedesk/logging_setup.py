"""Log file harian server (T6-1): logs/server-YYYY-MM-DD.log, cap waktu ISO, ke konsol juga, hapus > N hari."""
from __future__ import annotations

import logging
import re
from datetime import date, timedelta
from typing import Callable
from pathlib import Path

NAME_RE = re.compile(r"^server-(\d{4}-\d{2}-\d{2})\.log$")
FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"


def log_file(log_dir: Path, day: date) -> Path:
    return log_dir / f"server-{day.isoformat()}.log"


def prune_logs(log_dir: Path, keep_days: int, today: date | None = None) -> list[Path]:
    """Hapus hanya file server-YYYY-MM-DD.log yang lebih tua dari keep_days; file lain tidak disentuh."""
    cutoff = (today or date.today()) - timedelta(days=keep_days)
    gone: list[Path] = []
    if not log_dir.is_dir():
        return gone
    for p in log_dir.iterdir():
        m = NAME_RE.match(p.name)
        if m and p.is_file() and date.fromisoformat(m.group(1)) < cutoff:
            try:
                p.unlink()
                gone.append(p)
            except OSError:
                pass
    return gone


class DailyFileHandler(logging.FileHandler):
    """Tulis ke file hari ini; ganti file (dan bersihkan yang lama) saat tanggal berubah."""

    def __init__(self, log_dir: Path, keep_days: int, today: Callable[[], date] = date.today) -> None:
        self.log_dir, self.keep_days, self._today = log_dir, keep_days, today
        self.day = today()
        log_dir.mkdir(parents=True, exist_ok=True)
        prune_logs(log_dir, keep_days, self.day)
        super().__init__(log_file(log_dir, self.day), encoding="utf-8")

    def emit(self, record: logging.LogRecord) -> None:
        day = self._today()
        if day != self.day:
            self.acquire()
            try:
                self.close()
                self.day = day
                self.baseFilename = str(log_file(self.log_dir, day))
                self.stream = None  # dibuka ulang oleh FileHandler.emit
                prune_logs(self.log_dir, self.keep_days, day)
            finally:
                self.release()
        super().emit(record)


def setup_logging(log_dir: Path, keep_days: int = 14) -> DailyFileHandler:
    """Pasang handler file + konsol di root; log uvicorn ikut (propagate ke root)."""
    fmt = logging.Formatter(FORMAT)
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    fh = DailyFileHandler(log_dir, keep_days)
    fh.setFormatter(fmt)
    root.addHandler(fh)
    if not any(type(h) is logging.StreamHandler for h in root.handlers):
        sh = logging.StreamHandler()
        sh.setFormatter(fmt)
        root.addHandler(sh)
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        lg = logging.getLogger(name)
        lg.handlers.clear()
        lg.propagate = True
    return fh
