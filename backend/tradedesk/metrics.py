"""Metrics uji beban Tahap 1a: satu baris CSV per akun per menit."""
from __future__ import annotations

import contextlib
import csv
import re
import statistics
import time
from collections import defaultdict
from pathlib import Path

from .protocol import Heartbeat

FIELDS = ["minute_utc", "account_id", "state", "poll_n", "poll_median_ms", "poll_p95_ms", "latency_n",
          "latency_median_ms", "latency_p95_ms", "tick_age_median_ms", "terminal_rss_mb", "terminal_cpu_pct",
          "restarts", "status_counts"]


def p95(xs: list[float]) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    return round(s[min(len(s) - 1, int(round(0.95 * (len(s) - 1))))], 1)


def median(xs: list[float]) -> float | None:
    return round(statistics.median(xs), 1) if xs else None


def terminal_usage(terminal_path: str) -> tuple[float | None, float | None]:
    """RSS (MB) dan CPU% proses terminal64.exe yang path-nya cocok (terminal portable milik akun)."""
    try:
        import psutil
    except ImportError:
        return None, None
    target = str(Path(terminal_path).resolve()).lower()
    for p in psutil.process_iter(["exe"]):
        exe = (p.info.get("exe") or "").lower()
        if exe and exe == target:
            try:
                return round(p.memory_info().rss / 1_048_576, 1), p.cpu_percent(interval=None)
            except psutil.Error:
                return None, None
    return None, None


class MetricsLogger:
    def __init__(self, out_dir: Path, terminal_paths: dict[str, str], now=time.time, usage=terminal_usage,
                 keep_months: int = 3) -> None:
        self.out_dir = out_dir
        self.terminal_paths = terminal_paths
        self.now = now
        self.usage = usage
        self.keep_months = keep_months
        self.reset()
        self.minute = int(now() // 60)
        self.restarts: dict[str, int] = defaultdict(int)
        self.month = self._month(self.minute)
        self.prune()

    def reset(self) -> None:
        self.poll: dict[str, list[float]] = defaultdict(list)
        self.latency: dict[str, list[float]] = defaultdict(list)
        self.tick_age: dict[str, list[float]] = defaultdict(list)
        self.states: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        self.last_state: dict[str, str] = {}

    def on_heartbeat(self, hb: Heartbeat) -> None:
        self.maybe_flush()
        self.poll[hb.account_id].extend(hb.poll_samples_ms)
        self.tick_age[hb.account_id].extend(hb.tick_age_samples_ms)
        self.states[hb.account_id][hb.state.value] += 1
        self.last_state[hb.account_id] = hb.state.value

    def on_latency(self, account_id: str, ms: float) -> None:
        if 0 <= ms < 60_000:
            self.latency[account_id].append(float(ms))

    def set_restarts(self, account_id: str, n: int) -> None:
        self.restarts[account_id] = n

    @staticmethod
    def _month(minute: int) -> str:
        return time.strftime("%Y-%m", time.gmtime(minute * 60))

    def maybe_flush(self) -> None:
        minute = int(self.now() // 60)
        if minute != self.minute:
            self.flush()
            self.minute = minute
            if self._month(minute) != self.month:
                self.month = self._month(minute)
                self.prune()

    def prune(self) -> None:
        """Hapus `<akun>-YYYY-MM.csv` yang lebih tua dari keep_months bulan; file lama tanpa bulan tidak disentuh."""
        y, m = (int(x) for x in self.month.split("-"))
        cutoff = y * 12 + (m - 1) - (self.keep_months - 1)   # bulan tertua yang disimpan
        for f in self.out_dir.glob("*-????-??.csv") if self.out_dir.is_dir() else ():
            mm = re.search(r"-(\d{4})-(\d{2})\.csv$", f.name)
            if mm and int(mm.group(1)) * 12 + int(mm.group(2)) - 1 < cutoff:
                with contextlib.suppress(OSError):
                    f.unlink()

    def rows(self) -> list[dict]:
        out = []
        for acc in sorted(set(self.poll) | set(self.latency) | set(self.states)):
            rss, cpu = self.usage(self.terminal_paths.get(acc, ""))
            out.append({
                "minute_utc": time.strftime("%Y-%m-%dT%H:%M", time.gmtime(self.minute * 60)), "account_id": acc,
                "state": self.last_state.get(acc, ""), "poll_n": len(self.poll[acc]),
                "poll_median_ms": median(self.poll[acc]), "poll_p95_ms": p95(self.poll[acc]),
                "latency_n": len(self.latency[acc]), "latency_median_ms": median(self.latency[acc]),
                "latency_p95_ms": p95(self.latency[acc]), "tick_age_median_ms": median(self.tick_age[acc]),
                "terminal_rss_mb": rss, "terminal_cpu_pct": cpu, "restarts": self.restarts.get(acc, 0),
                "status_counts": ";".join(f"{k}={v}" for k, v in sorted(self.states[acc].items())),
            })
        return out

    def flush(self) -> None:
        rows = self.rows()
        if rows:
            self.out_dir.mkdir(parents=True, exist_ok=True)
            for row in rows:
                path = self.out_dir / f"{row['account_id']}-{time.strftime('%Y-%m', time.gmtime(self.minute * 60))}.csv"
                new = not path.exists()
                with path.open("a", newline="", encoding="utf-8") as f:
                    w = csv.DictWriter(f, fieldnames=FIELDS)
                    if new:
                        w.writeheader()
                    w.writerow(row)
        self.reset()
