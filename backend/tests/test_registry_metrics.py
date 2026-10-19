import csv
import json

import pytest

from tradedesk.metrics import MetricsLogger
from tradedesk.protocol import AccountSpec, Heartbeat, State
from tradedesk.registry import Registry, load_accounts_file

SPEC = AccountSpec(id="ex1", broker="Exness", login=1001, server="Demo-Server", terminal_path=r"D:\MT5\a\terminal64.exe")


def test_registry_upsert_keeps_offset(tmp_path):
    reg = Registry(tmp_path / "td.db")
    reg.upsert(SPEC)
    reg.save_offset("ex1", 7200)
    reg.upsert(AccountSpec(**{**SPEC.__dict__, "broker": "Exness Pro"}))
    reg.close()
    reg = Registry(tmp_path / "td.db")  # bertahan setelah restart
    [spec] = reg.list()
    assert spec.broker == "Exness Pro" and spec.offset_s == 7200


def test_accounts_file_rejects_password(tmp_path):
    p = tmp_path / "accounts.json"
    p.write_text(json.dumps([{**SPEC.__dict__, "password": "x"}]), encoding="utf-8")
    with pytest.raises(ValueError, match="Password"):
        load_accounts_file(p)


def test_accounts_file_rejects_shared_terminal(tmp_path):
    p = tmp_path / "accounts.json"
    row = {k: v for k, v in SPEC.__dict__.items() if k != "offset_s"}
    p.write_text(json.dumps([row, {**row, "id": "ex2", "login": 1002}]), encoding="utf-8")
    with pytest.raises(ValueError, match="1 terminal = 1 akun"):
        load_accounts_file(p)




def test_metrics_csv_row_per_minute(tmp_path):
    t = [120.0]
    m = MetricsLogger(tmp_path, {"ex1": SPEC.terminal_path}, now=lambda: t[0], usage=lambda p: (210.5, 3.0))
    m.on_heartbeat(Heartbeat("ex1", 0, State.HEALTHY, poll_samples_ms=(200.0, 210.0, 400.0)))
    m.on_latency("ex1", 12.0)
    m.on_latency("ex1", -5)  # sampel tidak masuk akal dibuang
    t[0] = 185.0
    m.on_heartbeat(Heartbeat("ex1", 0, State.HEALTHY))  # menit berganti -> flush
    rows = list(csv.DictReader((tmp_path / "ex1-1970-01.csv").open(encoding="utf-8")))
    assert len(rows) == 1
    r = rows[0]
    assert r["poll_n"] == "3" and r["poll_median_ms"] == "210.0" and r["poll_p95_ms"] == "400.0"
    assert r["latency_n"] == "1" and r["terminal_rss_mb"] == "210.5" and r["status_counts"] == "HEALTHY=1"


def _ts(y, mo):
    import calendar
    return float(calendar.timegm((y, mo, 15, 0, 0, 0)))


def test_metrics_monthly_file_header_and_prune(tmp_path):
    for name in ("ex1-2026-05.csv", "ex1-2026-06.csv", "ex1-2026-07.csv", "ex1-2026-08.csv", "ex1.csv", "catatan.txt"):
        (tmp_path / name).write_text("x", encoding="utf-8")
    t = [_ts(2026, 8)]
    m = MetricsLogger(tmp_path, {"ex1": SPEC.terminal_path}, now=lambda: t[0], usage=lambda p: (None, None), keep_months=3)
    assert not (tmp_path / "ex1-2026-05.csv").exists()          # lebih tua dari 3 bulan (Jun–Agu disimpan)
    assert (tmp_path / "ex1-2026-06.csv").exists() and (tmp_path / "ex1-2026-08.csv").exists()
    assert (tmp_path / "ex1.csv").exists() and (tmp_path / "catatan.txt").exists()
    m.on_heartbeat(Heartbeat("ex1", 0, State.HEALTHY))
    t[0] += 3600 * 24 * 20                                       # pindah ke September -> flush bulan Agustus
    m.on_heartbeat(Heartbeat("ex1", 0, State.HEALTHY))
    assert (tmp_path / "ex1-2026-08.csv").read_text(encoding="utf-8").startswith("x")  # file lama ditambah, bukan ditimpa
    assert not (tmp_path / "ex1-2026-06.csv").exists()          # pergantian bulan memangkas lagi
    assert (tmp_path / "ex1-2026-07.csv").exists()


def test_metrics_new_month_file_gets_header(tmp_path):
    t = [_ts(2026, 9)]
    m = MetricsLogger(tmp_path, {"ex1": SPEC.terminal_path}, now=lambda: t[0], usage=lambda p: (None, None))
    m.on_heartbeat(Heartbeat("ex1", 0, State.HEALTHY))
    t[0] += 120
    m.on_heartbeat(Heartbeat("ex1", 0, State.HEALTHY))
    first = (tmp_path / "ex1-2026-09.csv").read_text(encoding="utf-8").splitlines()[0]
    assert first.startswith("minute_utc,account_id")
