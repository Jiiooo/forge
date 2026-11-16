"""Tes jurnal backend (T13B-1): builder trade, sumber SL, idempoten, E10-1, restart, hapus akun, rate limit."""
from __future__ import annotations

import asyncio
import json
import sqlite3
from types import SimpleNamespace

import pytest

from tradedesk.journal import (CHUNK_MS, DAY_MS, JournalStore, JournalSync, TRADEDESK_MAGIC, build_trades, r_multiple,
                               trade_source)
from tradedesk.orders import CommandStore
from test_drawings import H, api  # noqa: F401  (fixture `api`)

ACC = "a1"


def deal(ticket, pid, entry, typ, vol, price, t, profit=0.0, comm=0.0, swap=0.0, fee=0.0, magic=0, comment="", order=None):
    return {"account_id": ACC, "ticket": ticket, "position_id": pid, "order": order or ticket, "order_ticket": order or ticket, "time_ms": t,
            "type": typ, "entry": entry, "symbol": "EURUSD", "volume": vol, "price": price, "profit": profit,
            "commission": comm, "swap": swap, "fee": fee, "magic": magic, "comment": comment}


# ---------- builder ----------
def test_partial_close_two_outs_with_costs():
    ts = build_trades([
        deal(1, 10, 0, 0, 1.0, 1.1000, 1000, comm=-3),
        deal(2, 10, 1, 1, 0.4, 1.1050, 2000, profit=20, comm=-1, swap=-0.5),
        deal(3, 10, 1, 1, 0.6, 1.1100, 3000, profit=60, comm=-2, fee=-0.1)])
    assert len(ts) == 1
    t = ts[0]
    assert t["status"] == "closed" and t["side"] == "buy" and t["volume"] == 1.0
    assert t["open_ms"] == 1000 and t["close_ms"] == 3000
    assert t["close_price"] == pytest.approx(0.4 * 1.1050 + 0.6 * 1.1100)
    assert t["net"] == pytest.approx(-3 + 20 - 1 - 0.5 + 60 - 2 - 0.1)   # swap + komisi + fee masuk net


def test_out_by_and_open_status():
    ts = build_trades([deal(1, 5, 0, 1, 1.0, 1.2, 1000), deal(2, 5, 3, 0, 1.0, 1.19, 2000, profit=10)])
    assert ts[0]["status"] == "closed" and ts[0]["side"] == "sell" and ts[0]["net"] == 10
    op = build_trades([deal(1, 6, 0, 0, 1.0, 1.2, 1000), deal(2, 6, 1, 1, 0.3, 1.21, 2000, profit=3)])
    assert op[0]["status"] == "open" and op[0]["close_ms"] == 2000 and op[0]["net"] == 3


def test_inout_splits_trade():
    ts = build_trades([deal(1, 7, 0, 0, 1.0, 1.10, 1000),
                       deal(2, 7, 2, 1, 1.5, 1.12, 2000, profit=20, comm=-2),      # tutup 1.0 buy, buka 0.5 sell
                       deal(3, 7, 1, 0, 0.5, 1.11, 3000, profit=5)])
    assert [(t["seq"], t["side"], t["status"], t["volume"]) for t in ts] == [(0, "buy", "closed", 1.0), (1, "sell", "closed", 0.5)]
    assert ts[0]["net"] == 18 and ts[0]["close_price"] == 1.12
    assert ts[1]["open_price"] == 1.12 and ts[1]["net"] == 5 and ts[1]["open_ms"] == 2000


def test_balance_deals_ignored():
    assert build_trades([deal(1, 0, 0, 2, 100, 0, 1000)]) == []


def test_r_multiple_and_source():
    assert r_multiple("buy", 1.10, 1.12, 1.09) == pytest.approx(2.0)
    assert r_multiple("sell", 1.10, 1.12, 1.11) == pytest.approx(-2.0)
    assert r_multiple("buy", 1.10, 1.12, None) is None and r_multiple("buy", 1.10, 1.12, 0) is None
    bots = {"cid1": "bot9"}
    assert trade_source(0, "", bots.get) == "manual"
    assert trade_source(TRADEDESK_MAGIC, "td:cid1", bots.get) == "bot:bot9"
    assert trade_source(TRADEDESK_MAGIC, "td:zzz", bots.get) == "manual"
    assert trade_source(777, "", bots.get) == "lain"


# ---------- store ----------
@pytest.fixture
def store(tmp_path):
    s = JournalStore(tmp_path / "td.db")
    yield s
    s.close()


def put_cmd(db, cid, status, sl=None, pos=None, order=None, kind="open"):
    CommandStore(db).close()  # pastikan tabel commands ada
    con = sqlite3.connect(db)
    con.execute("INSERT INTO commands (client_id, account_id, kind, request, status, created_at, expires_at, position_ticket, order_ticket)"
                " VALUES (?,?,?,?,?,1,2,?,?)", (cid, ACC, kind, json.dumps({"sl": sl}), status, pos, order))
    con.commit()
    con.close()


def set_status(db, status):
    con = sqlite3.connect(db)
    con.execute("UPDATE commands SET status=?", (status,))
    con.commit()
    con.close()


def test_sl_source_order_commands_history_null(store, tmp_path):
    db = tmp_path / "td.db"
    for pid, order in ((1, 101), (2, 102), (3, 103)):
        store.upsert_deals(ACC, [deal(order, pid, 0, 0, 1.0, 1.10, 1000, order=order),
                                 deal(order + 10, pid, 1, 1, 1.0, 1.12, 2000, profit=20)])
    put_cmd(db, "c1xxxxxx", "FILLED", sl=1.09, pos=1)
    store.rebuild_positions(ACC, [1, 2, 3], {101: 1.05, 102: 1.08})     # pos1: commands menang atas history
    got = {t["position_id"]: t for t in store.trades(ACC)}
    assert (got[1]["initial_sl"], got[1]["sl_source"]) == (1.09, "commands")
    assert (got[2]["initial_sl"], got[2]["sl_source"]) == (1.08, "history")
    assert (got[3]["initial_sl"], got[3]["sl_source"], got[3]["r_multiple"]) == (None, None, None)
    assert got[1]["r_multiple"] == pytest.approx(2.0) and got[2]["r_multiple"] == pytest.approx(1.0)
    store.rebuild_positions(ACC, [2])                                     # rebuild tanpa data order: SL tersimpan dipertahankan
    assert {t["position_id"]: t for t in store.trades(ACC)}[2]["sl_source"] == "history"


def test_upsert_idempotent(store):
    ds = [deal(1, 10, 0, 0, 1.0, 1.1, 1000), deal(2, 10, 1, 1, 1.0, 1.2, 2000, profit=5)]
    for _ in range(2):
        store.rebuild_positions(ACC, store.upsert_deals(ACC, ds))
    assert store.count_deals(ACC) == 2 and len(store.trades(ACC)) == 1


def test_delete_for_account(store):
    store.upsert_deals(ACC, [deal(1, 10, 0, 0, 1.0, 1.1, 1000)])
    store.rebuild_positions(ACC, [10])
    store.save_sync(ACC, last_ms=5)
    store.upsert_deals("other", [deal(1, 10, 0, 0, 1.0, 1.1, 1000)])
    assert store.delete_for_account(ACC) == 3
    assert store.count_deals(ACC) == 0 and store.trades(ACC) == [] and store.sync_row(ACC) is None
    assert store.count_deals("other") == 1


# ---------- sinkron ----------
NOW = 100 * DAY_MS


def make_sync(store, deals, calls, days=30, on_chunk=None, orders=()):
    async def history(acc, f, t):
        calls.append(("deals", f, t))
        if on_chunk:
            on_chunk(len(calls))
        return SimpleNamespace(ok=True, data={"deals": [d for d in deals if f <= d["time_ms"] <= t]}, error="")

    async def history_orders(acc, f, t):
        calls.append(("orders", f, t))
        return SimpleNamespace(ok=True, data={"orders": list(orders)}, error="")

    async def nosleep(_):
        return None
    return JournalSync(store, history=history, history_orders=history_orders, ready=lambda: [ACC], days=days,
                       now_ms=lambda: NOW, sleep=nosleep)


def test_chunks_max_7_days_and_first_sync_window(store):
    calls: list = []
    sync = make_sync(store, [], calls, days=30)
    assert asyncio.run(sync.run_account(ACC)) == "ok"
    dcalls = [c for c in calls if c[0] == "deals"]
    assert dcalls[0][1] == NOW - 30 * DAY_MS and dcalls[-1][2] == NOW
    assert all(t - f <= CHUNK_MS for _, f, t in dcalls) and len(dcalls) == 5
    assert store.sync_row(ACC)["initial_done"] == 1 and store.sync_row(ACC)["last_ms"] == NOW
    calls.clear()
    asyncio.run(sync.run_account(ACC))                                    # sinkron berikutnya: last_ms - 1 hari
    assert calls[0][1] == NOW - DAY_MS


def test_sync_twice_no_duplicates_and_sl_from_orders(store):
    deals = [deal(1, 10, 0, 0, 1.0, 1.10, NOW - 3 * DAY_MS, order=500), deal(2, 10, 1, 1, 1.0, 1.12, NOW - 2 * DAY_MS, profit=20)]
    sync = make_sync(store, deals, [], orders=[{"ticket": 500, "sl": 1.09}])
    for _ in range(2):
        assert asyncio.run(sync.run_account(ACC)) == "ok"
    assert store.count_deals(ACC) == 2
    (t,) = store.trades(ACC)
    assert t["sl_source"] == "history" and t["r_multiple"] == pytest.approx(2.0)


def test_pending_command_defers_sync(store, tmp_path):
    db = tmp_path / "td.db"
    put_cmd(db, "c1xxxxxx", "QUEUED", sl=1.0)
    calls: list = []
    assert asyncio.run(make_sync(store, [], calls).run_account(ACC)) == "deferred"
    assert calls == []                                                    # tidak ada permintaan ke worker
    set_status(db, "SENDING")
    assert asyncio.run(make_sync(store, [], calls).run_account(ACC)) == "deferred"
    set_status(db, "FILLED")
    assert asyncio.run(make_sync(store, [], calls).run_account(ACC)) == "ok"


def test_command_arriving_mid_sync_stops_next_chunk_and_restart_resumes(store, tmp_path):
    db = tmp_path / "td.db"
    deals = [deal(1, 10, 0, 0, 1.0, 1.1, NOW - 25 * DAY_MS), deal(2, 10, 1, 1, 1.0, 1.2, NOW - 2 * DAY_MS, profit=5)]
    calls: list = []

    def on_chunk(n):          # perintah order tiba saat potongan ke-2 diminta (panggilan: deals, orders, deals)
        if n == 3:
            put_cmd(db, "c2xxxxxx", "QUEUED", sl=1.0)
    sync = make_sync(store, deals, calls, on_chunk=on_chunk)
    assert asyncio.run(sync.run_account(ACC)) == "deferred"
    assert len([c for c in calls if c[0] == "deals"]) == 2               # potongan ke-3 tidak diminta sebelum order beres
    last = store.sync_row(ACC)["last_ms"]
    assert last == NOW - 30 * DAY_MS + 2 * CHUNK_MS                       # kemajuan tersimpan per potongan
    set_status(db, "FILLED")                                              # restart: objek sinkron baru lanjut dari last_ms
    calls2: list = []
    assert asyncio.run(make_sync(store, deals, calls2).run_account(ACC)) == "ok"
    assert calls2[0][1] == last - DAY_MS
    assert store.sync_row(ACC)["start_ms"] == NOW - 30 * DAY_MS
    assert len(store.trades(ACC)) == 1 and store.trades(ACC)[0]["status"] == "closed"


def test_error_is_recorded_and_status(store):
    async def bad(acc, f, t):
        return SimpleNamespace(ok=False, data=None, error="boom")
    sync = JournalSync(store, history=bad, history_orders=bad, ready=lambda: [ACC], now_ms=lambda: NOW)
    assert asyncio.run(sync.run_account(ACC)) == "error"
    st = sync.status([ACC])[0]
    assert st["error"] == "boom" and st["initial_done"] is False and st["progress_pct"] == 0


# ---------- API ----------
def test_api_status_and_rate_limit(api):
    r = api.get("/api/journal/sync")
    assert r.status_code == 200 and {a["account_id"] for a in r.json()["accounts"]} == {"ex1", "new1"}
    assert api.post("/api/journal/sync/ex1", json={}).status_code == 403           # tanpa CSRF
    assert api.post("/api/journal/sync/nope", json={}, headers=H).status_code == 404
    ok = api.post("/api/journal/sync/ex1", json={}, headers=H)
    assert ok.status_code == 200 and ok.json()["result"] in ("ok", "deferred", "busy", "error")
    assert api.post("/api/journal/sync/ex1", json={}, headers=H).status_code == 429


# ---------- T14B-1: TP awal + deal per trade ----------
def put_cmd_levels(db, cid, pos, sl=None, tp=None):
    CommandStore(db).close()
    con = sqlite3.connect(db)
    con.execute("INSERT INTO commands (client_id, account_id, kind, request, status, created_at, expires_at, position_ticket, order_ticket)"
                " VALUES (?,?,?,?,?,1,2,?,?)", (cid, ACC, "open", json.dumps({"sl": sl, "tp": tp}), "FILLED", pos, None))
    con.commit()
    con.close()


def test_tp_source_priority(store, tmp_path):
    db = tmp_path / "td.db"
    for pid, order in ((1, 101), (2, 102), (3, 103)):
        store.upsert_deals(ACC, [deal(order, pid, 0, 0, 1.0, 1.10, 1000, order=order),
                                 deal(order + 10, pid, 1, 1, 1.0, 1.12, 2000, profit=20)])
    put_cmd_levels(db, "c1xxxxxx", 1, sl=1.09, tp=1.15)
    store.rebuild_positions(ACC, [1, 2, 3], {101: 1.05}, {101: 1.30, 102: 1.20})
    got = {t["position_id"]: t for t in store.trades(ACC)}
    assert (got[1]["initial_tp"], got[1]["tp_source"]) == (1.15, "commands")      # commands menang atas history
    assert (got[2]["initial_tp"], got[2]["tp_source"]) == (1.20, "history")
    assert (got[3]["initial_tp"], got[3]["tp_source"]) == (None, None)
    store.rebuild_positions(ACC, [2])                                             # tanpa data order: TP tersimpan dipertahankan
    assert {t["position_id"]: t for t in store.trades(ACC)}[2]["tp_source"] == "history"


def test_migration_twice_backfills_from_commands_only(tmp_path):
    db = tmp_path / "old.db"
    s = JournalStore(db)
    s.upsert_deals(ACC, [deal(1, 1, 0, 0, 1.0, 1.10, 1000), deal(2, 1, 1, 1, 1.0, 1.12, 2000)])
    s.upsert_deals(ACC, [deal(3, 2, 0, 0, 1.0, 1.10, 1000), deal(4, 2, 1, 1, 1.0, 1.12, 2000)])
    s.rebuild_positions(ACC, [1, 2])
    s.close()
    con = sqlite3.connect(db)                       # jadikan skema lama: buang kolom TP
    con.execute("ALTER TABLE journal_trades DROP COLUMN initial_tp")
    con.execute("ALTER TABLE journal_trades DROP COLUMN tp_source")
    con.commit()
    con.close()
    put_cmd_levels(db, "c1xxxxxx", 1, tp=1.15)
    for _ in range(2):                              # idempoten
        s = JournalStore(db)
        got = {t["position_id"]: t for t in s.trades(ACC)}
        assert (got[1]["initial_tp"], got[1]["tp_source"]) == (1.15, "commands")
        assert (got[2]["initial_tp"], got[2]["tp_source"]) == (None, None)
        s.close()


def test_deals_endpoint_partial_close_and_404(api, tmp_path):
    s = JournalStore(tmp_path / "td.db")
    d = lambda *a, **k: {**deal(*a, **k), "account_id": "ex1"}   # noqa: E731
    s.upsert_deals("ex1", [d(1, 10, 0, 0, 1.0, 1.10, 1000), d(3, 10, 1, 1, 0.6, 1.12, 3000, profit=12),
                           d(2, 10, 1, 1, 0.4, 1.11, 2000, profit=4), d(9, 10, 2, 2, 100, 0, 500)])
    s.rebuild_positions("ex1", [10])
    s.close()
    r = api.get("/api/journal/trades/ex1/10/deals")
    assert r.status_code == 200
    ds = r.json()["deals"]
    assert [(x["time_ms"], x["entry"], x["side"], x["volume"]) for x in ds] == [
        (1000, "in", "buy", 1.0), (2000, "out", "sell", 0.4), (3000, "out", "sell", 0.6)]
    assert api.get("/api/journal/trades/ex1/10/deals?seq=5").status_code == 404
    assert api.get("/api/journal/trades/ex1/99/deals").status_code == 404
    assert api.get("/api/journal/trades/nope/10/deals").status_code == 404
    assert "initial_tp" in api.get("/api/journal/trades?accounts=ex1").json()["trades"][0]
