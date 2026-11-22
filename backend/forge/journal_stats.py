"""Statistik jurnal (T13B-2): fungsi murni atas trade CLOSED. Tanpa I/O, tanpa MT5.

Semua angka uang dipisah per mata uang akun (tidak pernah dijumlahkan lintas mata uang).
Sesi (UTC, jam buka): Asia 00-08, London 07-16, NY 12-21; jam yang tumpang tindih dihitung di semua sesi yang memuatnya.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Callable
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

SESSIONS = {"asia": (0, 8), "london": (7, 16), "newyork": (12, 21)}   # [mulai, selesai) jam UTC


def resolve_tz(name: str | None):
    if not name or name.upper() == "UTC":
        return timezone.utc
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError, KeyError):
        raise ValueError(f"Zona waktu tidak valid: {name}")


def sessions_of(open_ms: int) -> list[str]:
    h = datetime.fromtimestamp(open_ms / 1000, timezone.utc).hour
    return [k for k, (a, b) in SESSIONS.items() if a <= h < b]


def _summary(trades: list[dict], start_balance: float) -> dict:
    n = len(trades)
    nets = [t["net"] or 0.0 for t in trades]
    wins = [x for x in nets if x > 0]
    losses = [x for x in nets if x <= 0]
    gross_win, gross_loss = sum(wins), -sum(x for x in nets if x < 0)
    rs = [t["r_multiple"] for t in trades if t.get("r_multiple") is not None]
    net = sum(nets)
    avg_r = sum(rs) / len(rs) if rs else None
    # kurva equity realisasi: kumulatif net per trade urut close_ms
    ordered = sorted(trades, key=lambda t: (t["close_ms"] or 0, t["position_id"], t["seq"]))
    eq, cum, peak, max_dd, max_dd_pct = [], 0.0, start_balance, 0.0, None
    for t in ordered:
        cum += t["net"] or 0.0
        eq.append([t["close_ms"], round(cum, 2)])
        level = start_balance + cum
        if level > peak:
            peak = level
        dd = peak - level
        if dd > max_dd:
            max_dd = dd
            max_dd_pct = (dd / peak * 100.0) if peak > 0 else None
    return {
        "count": n, "wins": len(wins), "losses": len(losses),
        "win_rate": len(wins) / n if n else None,
        "profit_factor": (gross_win / gross_loss) if gross_loss > 0 else None,   # tanpa kalah -> null (tampil "—")
        "avg_win": gross_win / len(wins) if wins else None,
        "avg_loss": (sum(losses) / len(losses)) if losses else None,
        "net": net, "expectancy": net / n if n else None,
        "avg_r": avg_r, "expectancy_r": avg_r, "r_count": len(rs),
        "start_balance": start_balance, "max_drawdown": max_dd, "max_drawdown_pct": max_dd_pct,
        "equity": eq,
    }


def _group(trades: list[dict], keys: Callable[[dict], list[Any]]) -> list[dict]:
    buckets: dict[Any, list[dict]] = {}
    for t in trades:
        for k in keys(t):
            buckets.setdefault(k, []).append(t)
    out = []
    for k, ts in buckets.items():
        nets = [t["net"] or 0.0 for t in ts]
        rs = [t["r_multiple"] for t in ts if t.get("r_multiple") is not None]
        wins = sum(1 for x in nets if x > 0)
        out.append({"key": k, "count": len(ts), "wins": wins, "win_rate": wins / len(ts), "net": sum(nets),
                    "avg_r": sum(rs) / len(rs) if rs else None, "r_count": len(rs)})
    return sorted(out, key=lambda r: r["key"])


def compute(trades: list[dict], currency_of: Callable[[str], str], balances: dict[str, float], tz_name: str | None = None) -> dict:
    """trades: baris journal_trades (boleh campur open/closed; hanya closed dihitung).
    balances: saldo awal per akun (jumlah deal BALANCE sebelum trade pertama), default 0."""
    tz = resolve_tz(tz_name)
    closed = [t for t in trades if t.get("status") == "closed" and t.get("close_ms") is not None]
    by_cur: dict[str, list[dict]] = {}
    for t in closed:
        by_cur.setdefault(currency_of(t["account_id"]) or "", []).append(t)
    out: dict[str, dict] = {}
    for cur, ts in sorted(by_cur.items()):
        accounts = {t["account_id"] for t in ts}
        start = sum(balances.get(a, 0.0) for a in accounts)

        def local(t: dict) -> datetime:
            return datetime.fromtimestamp(t["open_ms"] / 1000, tz)

        out[cur] = {
            "summary": _summary(ts, start),
            "groups": {
                "symbol": _group(ts, lambda t: [t["symbol"]]),
                "hour": _group(ts, lambda t: [local(t).hour]),
                "weekday": _group(ts, lambda t: [local(t).weekday()]),   # 0 = Senin
                "session": _group(ts, lambda t: sessions_of(t["open_ms"])),
            },
        }
    return {"tz": getattr(tz, "key", "UTC"), "currencies": out,
            "sessions": {k: list(v) for k, v in SESSIONS.items()}}
