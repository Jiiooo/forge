"""T15A-1: pelacak perubahan SL/TP (Tahap 12). Hanya fake_mt5 / DB sementara; tanpa order real."""
from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from fake_mt5 import FakeMT5
from test_drawings import make_app
from tradedesk import sltp as sltp_mod
from tradedesk.bots import BotStore
from tradedesk.journal import JournalStore
from tradedesk.orders import CommandStore
from tradedesk.sltp import SltpTracker, command_lookup_from_db
from tradedesk.worker import WorkerCore

ACC = "ex1"
OPEN_MS = 1_800_000_000_000


class Clock:
    def __init__(self, t: int) -> None:
        self.t = t

    def __call__(self) -> int:
        return self.t


@pytest.fixture
def env(tmp_path):
    path = tmp_path / "td.db"
    js = JournalStore(path)
    cs = CommandStore(path)
    bs = BotStore(path)
    clock = Clock(OPEN_MS + 2000)
    tr = SltpTracker(js, clock, command_lookup_from_db(js))
    yield SimpleNamespace(js=js, cs=cs, bs=bs, clock=clock, tr=tr, path=path)
    js.close()


def pos(ticket=1, sl=0.0, tp=0.0, identifier=None, time_ms=OPEN_MS):
    return {"ticket": ticket, "identifier": identifier if identifier is not None else ticket, "symbol": "XAUUSD",
            "side": "buy", "sl": sl, "tp": tp, "time_ms": time_ms}


def rows(env, pid=1):
    return env.js._q("SELECT * FROM journal_sltp WHERE account_id=? AND position_id=? ORDER BY id", (ACC, pid))


def add_command(env, cid, ticket, sl, tp, finished_at, status="DONE", account=ACC, bot=None):
    env.cs.conn.execute(
        "INSERT INTO commands (client_id, account_id, kind, request, status, created_at, expires_at, finished_at) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (cid, account, "modify_sltp", json.dumps({"ticket": ticket, "sl": sl, "tp": tp}), status,
         finished_at - 100, finished_at + 100000, finished_at))
    if bot:
        env.bs.add_command(cid, bot)


# ---------- baseline (R1) ----------
def test_baseline_exact_when_seen_within_10s(env):
    env.clock.t = OPEN_MS + 10_000
    env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    [r] = rows(env)
    assert (r["source"], r["exact"], r["sl"], r["tp"], r["prev_sl"]) == ("awal", 1, 4000.0, 4100.0, None)


def test_baseline_not_exact_when_seen_late(env):
    env.clock.t = OPEN_MS + 10_001
    env.tr.on_positions(ACC, [pos(sl=4000.0)])
    [r] = rows(env)
    assert r["source"] == "awal" and r["exact"] == 0 and r["tp"] is None


# ---------- perubahan ----------
def test_change_sl_only_tp_only_both_and_zero_to_null(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    env.tr.on_positions(ACC, [pos(sl=4010.0, tp=4100.0)])     # SL saja
    env.tr.on_positions(ACC, [pos(sl=4010.0, tp=4120.0)])     # TP saja
    env.tr.on_positions(ACC, [pos(sl=4020.0, tp=4130.0)])     # keduanya
    env.tr.on_positions(ACC, [pos(sl=0.0, tp=4130.0)])        # 0 -> NULL (SL dihapus)
    rs = rows(env)
    assert [(r["prev_sl"], r["prev_tp"], r["sl"], r["tp"]) for r in rs[1:]] == [
        (4000.0, 4100.0, 4010.0, 4100.0), (4010.0, 4100.0, 4010.0, 4120.0),
        (4010.0, 4120.0, 4020.0, 4130.0), (4020.0, 4130.0, None, 4130.0)]
    assert all(r["source"] == "luar" and r["exact"] == 0 for r in rs[1:])


def test_zero_levels_stored_as_null_in_baseline(env):
    env.tr.on_positions(ACC, [pos()])
    [r] = rows(env)
    assert r["sl"] is None and r["tp"] is None


def test_1000_unchanged_events_write_nothing(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    calls = []
    orig = env.tr._write
    env.tr._write = lambda *a, **k: (calls.append(1), orig(*a, **k))[1]
    for _ in range(1000):
        env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    assert calls == [] and len(rows(env)) == 1


# ---------- restart (D4) ----------
def test_restart_different_writes_detected_row(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0)])
    tr2 = SltpTracker(env.js, env.clock, command_lookup_from_db(env.js))   # server mulai ulang
    env.clock.t += 60_000
    tr2.on_positions(ACC, [pos(sl=4050.0)])
    last = rows(env)[-1]
    assert (last["source"], last["exact"], last["sl"], last["prev_sl"], last["time_ms"]) == (
        "terdeteksi saat start", 0, 4050.0, 4000.0, env.clock.t)


def test_restart_same_writes_nothing(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0)])
    tr2 = SltpTracker(env.js, env.clock, command_lookup_from_db(env.js))
    tr2.on_positions(ACC, [pos(sl=4000.0)])
    assert len(rows(env)) == 1


# ---------- hilang lalu muncul ----------
def test_vanish_then_reappear_same_values_writes_nothing(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    env.tr.on_positions(ACC, [])                              # snapshot kosong sementara
    assert (ACC, 1) not in env.tr.mem
    env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    assert len(rows(env)) == 1


# ---------- batas 500 ----------
def test_cap_500_rows_overwrites_last_and_marks_compacted(env):
    sl = 4000.0
    env.tr.on_positions(ACC, [pos(sl=sl)])
    for i in range(1, 520):
        env.tr.on_positions(ACC, [pos(sl=sl + i)])
    rs = rows(env)
    assert len(rs) == sltp_mod.MAX_ROWS_PER_POSITION
    assert rs[-1]["sl"] == sl + 519 and rs[-1]["compacted"] == 1 and rs[-2]["compacted"] == 0
    assert rs[0]["source"] == "awal"      # baseline tidak ikut terhapus


# ---------- atribusi (D5) ----------
def test_attribution_tradedesk_bot_and_luar(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0, tp=4100.0)])
    now = env.clock.t = OPEN_MS + 30_000
    add_command(env, "cmd00001", 1, 4010.0, 4100.0, now - 2000)
    env.tr.on_positions(ACC, [pos(sl=4010.0, tp=4100.0)])
    add_command(env, "cmd00002", 1, 4020.0, 4100.0, now - 1000, bot="bot-a")
    env.tr.on_positions(ACC, [pos(sl=4020.0, tp=4100.0)])
    env.tr.on_positions(ACC, [pos(sl=4030.0, tp=4100.0)])    # tanpa perintah = dari luar
    r = rows(env)
    assert [(x["source"], x["client_id"]) for x in r[1:]] == [
        ("tradedesk", "cmd00001"), ("bot", "cmd00002"), ("luar", None)]


def test_attribution_ignores_stale_wrong_values_failed_and_other_account(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0)])
    now = env.clock.t = OPEN_MS + 60_000
    add_command(env, "old00001", 1, 4010.0, 0, now - 10_001)                 # terlalu lama
    add_command(env, "bad00001", 1, 4099.0, 0, now - 1000)                   # nilai beda
    add_command(env, "fail0001", 1, 4010.0, 0, now - 1000, status="REJECTED")
    add_command(env, "othr0001", 1, 4010.0, 0, now - 1000, account="ic1")
    env.tr.on_positions(ACC, [pos(sl=4010.0)])
    assert rows(env)[-1]["source"] == "luar"


# ---------- identifier != ticket (R2) ----------
def test_keyed_by_identifier_not_ticket(env):
    env.tr.on_positions(ACC, [pos(ticket=77, identifier=5, sl=4000.0)])
    env.tr.on_positions(ACC, [pos(ticket=77, identifier=5, sl=4001.0)])
    assert len(rows(env, 5)) == 2 and rows(env, 77) == []


def test_worker_position_has_identifier_with_fallback():
    core = SimpleNamespace(to_utc_ms=lambda x: x)
    base = dict(ticket=9, symbol="XAUUSD", type=0, volume=0.1, price_open=1.0, price_current=1.0, sl=0.0, tp=0.0,
                profit=0.0, time_msc=1)
    assert WorkerCore._position(core, SimpleNamespace(**base, identifier=4))["identifier"] == 4
    assert WorkerCore._position(core, SimpleNamespace(**base, identifier=0))["identifier"] == 9
    assert WorkerCore._position(core, SimpleNamespace(**base))["identifier"] == 9


def test_fake_mt5_position_has_identifier():
    m = FakeMT5(login=1, server="S")
    m.prices = {"XAUUSD": (4000.0, 4000.5)} if not m.prices else m.prices
    res = m.order_send({"action": 1, "symbol": "XAUUSD", "type": 0, "volume": 0.1, "price": 4000.5, "sl": 0.0,
                        "tp": 0.0, "magic": 1, "comment": "t"})
    [p] = m.positions_get()
    assert p.identifier == p.ticket == res.order


# ---------- hapus akun ----------
def test_delete_account_removes_rows(env):
    env.tr.on_positions(ACC, [pos(sl=4000.0)])
    env.tr.on_positions("ic1", [pos(sl=4000.0)])
    env.js.delete_for_account(ACC)
    assert rows(env) == []
    assert env.js._q("SELECT * FROM journal_sltp WHERE account_id='ic1'", ())


def test_migration_idempotent(env):
    JournalStore(env.path).close()
    JournalStore(env.path).close()
    assert env.js._q("SELECT name FROM sqlite_master WHERE name='journal_sltp_pos'", ())


# ---------- tracker gagal tidak memutus event ----------
def test_tracker_exception_does_not_break_event_flow(tmp_path, monkeypatch):
    client = make_app(tmp_path, {"ex1": 7200})
    with client:
        app = client.app

        def boom(*a, **k):
            raise RuntimeError("tracker rusak")

        monkeypatch.setattr(app.state.sltp, "on_positions", boom)
        app.state.sup.on_event({"type": "positions", "account_id": "ex1", "items": [pos(sl=1.0)]})   # tidak boleh melempar
