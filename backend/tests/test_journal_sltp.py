"""T15A-2: jurnal memakai riwayat SL/TP (R1 baseline exact, tanda D8/F4, filter, endpoint). Tanpa MT5."""
from __future__ import annotations

import sqlite3

import pytest

from test_drawings import H, api  # noqa: F401  (fixture `api`)
from test_journal import ACC, deal, put_cmd
from tradedesk.journal import JournalStore, sltp_flags


@pytest.fixture
def store(tmp_path):
    s = JournalStore(tmp_path / "td.db")
    yield s
    s.close()


def add(s, pid, t, sl, tp, prev_sl=None, prev_tp=None, source="luar", exact=1, compacted=0, acc=ACC):
    with s.lock:
        s.conn.execute("INSERT INTO journal_sltp (account_id, position_id, time_ms, sl, tp, prev_sl, prev_tp, source, exact, compacted)"
                       " VALUES (?,?,?,?,?,?,?,?,?,?)", (acc, pid, t, sl, tp, prev_sl, prev_tp, source, exact, compacted))


def trade(s, pid=1, side=0, open_p=1.10, acc=ACC, t0=1000, t1=9000):
    s.upsert_deals(acc, [{**deal(pid * 100, pid, 0, side, 1.0, open_p, t0, order=pid * 100), "account_id": acc},
                         {**deal(pid * 100 + 1, pid, 1, 1 - side, 1.0, 1.12, t1, profit=5), "account_id": acc}])


def got(s, pid=1, seq=0):
    return {(t["position_id"], t["seq"]): t for t in s.trades(ACC)}[(pid, seq)]


# ---- R1 ----
def test_r1_exact_baseline_used_as_snapshot(store):
    trade(store)
    add(store, 1, 1500, 1.09, 1.15, source="awal", exact=1)
    store.rebuild_positions(ACC, [1])
    t = got(store)
    assert (t["initial_sl"], t["sl_source"], t["initial_tp"], t["tp_source"]) == (1.09, "snapshot", 1.15, "snapshot")
    assert t["r_multiple"] == pytest.approx(2.0)


def test_r1_inexact_baseline_never_used(store):
    trade(store)
    add(store, 1, 1500, 1.09, 1.15, source="awal", exact=0)
    add(store, 1, 1600, 1.095, 1.15, 1.09, 1.15, source="terdeteksi saat start", exact=0)
    store.rebuild_positions(ACC, [1])
    t = got(store)
    assert (t["initial_sl"], t["sl_source"], t["initial_tp"], t["tp_source"], t["r_multiple"]) == (None, None, None, None, None)


def test_source_priority_commands_history_snapshot_null(store, tmp_path):
    db = tmp_path / "td.db"
    for pid in (1, 2, 3):
        trade(store, pid)
        add(store, pid, 1500, 1.01, 1.30, source="awal", exact=1)
    put_cmd(db, "c1xxxxxx", "FILLED", sl=1.09, pos=1)
    store.rebuild_positions(ACC, [1, 2, 3], {200: 1.08})
    assert [(got(store, p)["initial_sl"], got(store, p)["sl_source"]) for p in (1, 2, 3)] == [
        (1.09, "commands"), (1.08, "history"), (1.01, "snapshot")]
    assert got(store, 3)["tp_source"] == "snapshot"
    trade(store, 5)
    store.rebuild_positions(ACC, [5])
    assert (got(store, 5)["initial_sl"], got(store, 5)["sl_source"]) == (None, None)


def test_r_unchanged_for_trade_with_existing_sl(store):
    trade(store)
    store.rebuild_positions(ACC, [1], {100: 1.05})
    before = got(store)["r_multiple"]
    add(store, 1, 1500, 1.09, None, source="awal", exact=1)   # baseline muncul belakangan: history tetap menang
    store.rebuild_positions(ACC, [1], {100: 1.05})
    assert got(store)["r_multiple"] == pytest.approx(before) and got(store)["sl_source"] == "history"


# ---- tanda D8/F4 ----
def R(sl, prev):
    return {"sl": sl, "prev_sl": prev}


def test_flags_buy():
    assert sltp_flags("buy", 1.10, [R(1.09, None), R(1.08, 1.09)]) == (1, 0)      # turun = melebar
    assert sltp_flags("buy", 1.10, [R(1.09, None), R(1.095, 1.09)]) == (0, 0)     # naik tapi < open
    assert sltp_flags("buy", 1.10, [R(1.09, None), R(1.10, 1.09)]) == (0, 1)      # >= open = BE
    assert sltp_flags("buy", 1.10, [R(1.09, None), R(1.11, 1.09)]) == (0, 1)


def test_flags_sell():
    assert sltp_flags("sell", 1.10, [R(1.11, None), R(1.12, 1.11)]) == (1, 0)     # naik = melebar
    assert sltp_flags("sell", 1.10, [R(1.11, None), R(1.105, 1.11)]) == (0, 0)
    assert sltp_flags("sell", 1.10, [R(1.11, None), R(1.10, 1.11)]) == (0, 1)
    assert sltp_flags("sell", 1.10, [R(1.11, None), R(1.09, 1.11)]) == (0, 1)


def test_flags_f4_null_to_value_not_widened_value_to_null_is():
    assert sltp_flags("buy", 1.10, [R(None, None), R(1.05, None)]) == (0, 0)      # SL dipasang belakangan
    assert sltp_flags("sell", 1.10, [R(None, None), R(1.20, None)]) == (0, 0)
    assert sltp_flags("buy", 1.10, [R(1.09, None), R(None, 1.09)]) == (1, 0)      # dihapus = melebar
    assert sltp_flags("buy", 1.10, []) == (0, 0)


def test_flags_stored_and_filterable_via_rebuild(store):
    trade(store, 1)
    trade(store, 2, side=1)
    trade(store, 3)
    add(store, 1, 1500, 1.09, None, source="awal")
    add(store, 1, 2000, 1.08, None, 1.09, None)
    add(store, 2, 1500, 1.11, None, source="awal")
    add(store, 2, 2000, 1.10, None, 1.11, None)
    store.rebuild_positions(ACC, [1, 2, 3])
    assert (got(store, 1)["sl_widened"], got(store, 1)["sl_to_be"]) == (1, 0)
    assert (got(store, 2)["sl_widened"], got(store, 2)["sl_to_be"]) == (0, 1)
    assert (got(store, 3)["sl_widened"], got(store, 3)["sl_to_be"]) == (0, 0)

    def ids(f):
        return sorted(t["position_id"] for t in store.all_trades({"accounts": [ACC], **f}))
    assert ids({"sl_widened": True}) == [1] and ids({"sl_to_be": True}) == [2] and ids({}) == [1, 2, 3]
    assert ids({"sl_widened": True, "sl_to_be": True}) == []


def test_flag_migration_idempotent_and_backfills(tmp_path):
    s = JournalStore(tmp_path / "td.db")
    trade(s, 1)
    add(s, 1, 1500, 1.09, None, source="awal")
    add(s, 1, 2000, 1.08, None, 1.09, None)
    s.rebuild_positions(ACC, [1])
    s.close()
    con = sqlite3.connect(tmp_path / "td.db")
    con.execute("ALTER TABLE journal_trades DROP COLUMN sl_widened")
    con.execute("ALTER TABLE journal_trades DROP COLUMN sl_to_be")
    con.commit()
    con.close()
    for _ in range(2):
        s = JournalStore(tmp_path / "td.db")
        assert got(s)["sl_widened"] == 1
        s.close()


# ---- netting ----
def test_netting_range_per_seq(store):
    s = store
    s.upsert_deals(ACC, [deal(1, 7, 0, 0, 1.0, 1.10, 1000), deal(2, 7, 1, 1, 1.0, 1.11, 2000, profit=1),
                         deal(3, 7, 0, 0, 1.0, 1.10, 5000), deal(4, 7, 1, 1, 1.0, 1.11, 6000, profit=1)])
    add(s, 7, 1500, 1.09, None, source="awal")
    add(s, 7, 1800, 1.08, None, 1.09, None)     # melebar, trade seq 0
    add(s, 7, 5500, 1.095, None, 1.09, None)    # trade seq 1, naik tapi < open
    s.rebuild_positions(ACC, [7])
    assert [r["time_ms"] for r in s.sltp_for_trade(ACC, 7, 0)] == [1500, 1800]
    assert [r["time_ms"] for r in s.sltp_for_trade(ACC, 7, 1)] == [5500]
    assert (got(s, 7, 0)["sl_widened"], got(s, 7, 1)["sl_widened"]) == (1, 0)
    assert s.sltp_for_trade(ACC, 7, 9) == []


def test_open_trade_range_to_now(store):
    store.upsert_deals(ACC, [deal(1, 8, 0, 0, 1.0, 1.10, 1000)])
    add(store, 8, 1500, 1.09, None, source="awal")
    add(store, 8, 10**12, 1.08, None, 1.09, None)
    store.rebuild_positions(ACC, [8])
    assert len(store.sltp_for_trade(ACC, 8, 0)) == 2


# ---- endpoint / filter / CSV / stats ----
def test_endpoint_404_rows_filters_csv_stats(api, tmp_path):
    s = JournalStore(tmp_path / "td.db")
    trade(s, 10, acc="ex1")
    trade(s, 11, acc="ex1")
    add(s, 10, 1500, 1.09, None, source="awal", acc="ex1")
    add(s, 10, 2000, 1.08, None, 1.09, None, compacted=1, acc="ex1")
    s.rebuild_positions("ex1", [10, 11])
    s.close()
    r = api.get("/api/journal/trades/ex1/10/sltp")
    assert r.status_code == 200
    body = r.json()
    assert [c["sl"] for c in body["changes"]] == [1.09, 1.08] and body["compacted"] is True
    assert api.get("/api/journal/trades/ex1/11/sltp").json() == {"changes": [], "compacted": False}
    assert api.get("/api/journal/trades/ex1/99/sltp").status_code == 404
    assert api.get("/api/journal/trades/ex1/10/sltp?seq=4").status_code == 404
    assert api.get("/api/journal/trades/nope/10/sltp").status_code == 404
    assert len(api.get("/api/journal/trades?accounts=ex1").json()["trades"]) == 2
    w = api.get("/api/journal/trades?accounts=ex1&sl_widened=true").json()["trades"]
    assert [t["position_id"] for t in w] == [10] and w[0]["sl_widened"] == 1
    assert api.get("/api/journal/trades?accounts=ex1&sl_to_be=true").json()["trades"] == []
    st = api.get("/api/journal/stats?accounts=ex1").json()
    assert st["discipline"] == {"sl_widened": 1, "sl_to_be": 0}
    assert api.get("/api/journal/stats?accounts=ex1&sl_widened=true").json()["discipline"]["sl_widened"] == 1
    lines = api.get("/api/journal/export.csv?accounts=ex1").content.decode("utf-8-sig").splitlines()
    assert lines[0].endswith(";sl_widened;sl_to_be")
    assert sorted(";".join(x.split(";")[-2:]) for x in lines[1:]) == ["0;0", "1;0"]
    assert len(api.get("/api/journal/export.csv?accounts=ex1&sl_widened=true").content.decode("utf-8-sig").splitlines()) == 2


def test_baseline_slightly_before_open_ms_still_listed(store):
    """Temuan T15-QA: jam broker lebih cepat dari PC, baseline 'awal' (jam PC) bisa < open_ms deal."""
    store.upsert_deals(ACC, [deal(1, 9, 0, 0, 1.0, 1.10, 100_000)])
    add(store, 9, 99_776, 1.09, 1.15, source="awal")          # 224 ms sebelum open_ms
    add(store, 9, 50_000, 1.0, None, source="awal")           # terlalu awal (> 10 dtk): bukan milik trade ini
    add(store, 9, 105_000, 1.08, 1.15, 1.09, 1.15)
    store.rebuild_positions(ACC, [9])
    rows = store.sltp_for_trade(ACC, 9, 0)
    assert [r["time_ms"] for r in rows] == [99_776, 105_000]
