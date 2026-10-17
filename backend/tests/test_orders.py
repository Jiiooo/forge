"""Tes orders.py: tabel commands, transisi bersyarat, retcode, validasi, request order_send, rekonsiliasi."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fake_mt5 import FakeMT5

from tradedesk import orders as o
from tradedesk.orders import CommandStore, ConflictError, Outcome, ValidationError

NOW = 1_792_000_000_000          # UTC ms
OFF = 7200                       # offset server broker (detik)
MARKET_BUY = {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1, "sl": 4100.0, "tp": 4300.0}
INFO = {"volume_min": 0.01, "volume_max": 100.0, "volume_step": 0.01, "point": 0.01, "trade_stops_level": 10}


@pytest.fixture
def store(tmp_path):
    s = CommandStore(tmp_path / "td.db")
    yield s
    s.close()


def sending(store: CommandStore, cid: str = "abcd1234", req: dict | None = None, kind: str = "open",
            at: int = NOW) -> dict:
    store.create(cid, "ex1", kind, req or MARKET_BUY, at)
    assert store.start_sending(cid, at + 10)
    return store.get(cid)


# ---------- tabel & transisi ----------
def test_create_is_idempotent_and_rejects_reuse_with_other_body(store):
    row, created = store.create("abcd1234", "ex1", "open", MARKET_BUY, NOW)
    assert created and row["status"] == "QUEUED" and row["expires_at"] == NOW + o.EXPIRY_MS
    again, created2 = store.create("abcd1234", "ex1", "open", dict(reversed(list(MARKET_BUY.items()))), NOW + 5)
    assert not created2 and again["created_at"] == NOW  # isi sama (urutan kunci beda) → perintah lama
    with pytest.raises(ConflictError):
        store.create("abcd1234", "ex1", "open", {**MARKET_BUY, "side": "sell"}, NOW + 5)
    with pytest.raises(ConflictError):
        store.create("abcd1234", "ex2", "open", MARKET_BUY, NOW + 5)


@pytest.mark.parametrize("cid", ["ABCD1234", "abc123", "abcd12345", "abcd-123"])
def test_create_rejects_bad_client_id(store, cid):
    with pytest.raises(ValidationError):
        store.create(cid, "ex1", "open", MARKET_BUY, NOW)


def test_cas_only_one_winner_across_two_connections(tmp_path):
    """Worker (koneksi sendiri) vs supervisor: QUEUED→SENDING dan QUEUED→NOT_EXECUTED, hanya satu menang."""
    sup, wrk = CommandStore(tmp_path / "td.db"), CommandStore(tmp_path / "td.db")
    try:
        sup.create("aaaa1111", "ex1", "open", MARKET_BUY, NOW)
        sup.create("bbbb2222", "ex1", "open", MARKET_BUY, NOW)
        assert wrk.start_sending("aaaa1111", NOW + 1)
        assert sup.mark_queued_not_executed("ex1", NOW + 2, expired_only=False) == ["bbbb2222"]
        assert not wrk.start_sending("bbbb2222", NOW + 3)                                # kalah: tidak dikirim
        assert not wrk.start_sending("aaaa1111", NOW + 3)                                # tidak dua kali
        assert sup.get("aaaa1111")["status"] == "SENDING"
        b = sup.get("bbbb2222")
        assert b["status"] == "NOT_EXECUTED" and b["resolved_by"] == "reconcile" and b["send_started_at"] is None
    finally:
        sup.close()
        wrk.close()


def test_expired_queued_is_never_sent(store):
    store.create("abcd1234", "ex1", "open", MARKET_BUY, NOW)
    assert store.mark_queued_not_executed("ex1", NOW + o.EXPIRY_MS - 1, expired_only=True) == []
    assert not store.start_sending("abcd1234", NOW + o.EXPIRY_MS)   # basi walau belum ditandai
    assert store.mark_queued_not_executed("ex1", NOW + o.EXPIRY_MS, expired_only=True) == ["abcd1234"]
    assert store.get("abcd1234")["status"] == "NOT_EXECUTED"


def test_finish_only_from_expected_status(store):
    sending(store)
    assert store.finish("abcd1234", Outcome("FILLED", "ok", 10009, 11, 22, None, 0.1), NOW + 50, resolved_by="worker")
    row = store.get("abcd1234")
    assert (row["status"], row["order_ticket"], row["deal_ticket"], row["filled_volume"]) == ("FILLED", 11, 22, 0.1)
    # hasil rekonsiliasi yang terlambat tidak menimpa status final
    assert not store.finish("abcd1234", Outcome(None, "x"), NOW + 60, resolved_by="reconcile")
    assert store.get("abcd1234")["status"] == "FILLED"


def test_record_attempt_keeps_sending_and_ticket_for_step1(store):
    sending(store)
    store.record_attempt("abcd1234", Outcome(None, "Waktu habis (timeout)", 10012, order_ticket=77), "timeout")
    row = store.get("abcd1234")
    assert (row["status"], row["order_ticket"], row["retcode"], row["last_error"]) == ("SENDING", 77, 10012, "timeout")


def test_unknown_with_candidates_and_user_resolution(store):
    sending(store)
    store.finish("abcd1234", Outcome(None, "Kandidat", candidates=[{"ticket": 5}]), NOW + 50, resolved_by="reconcile")
    row = store.get("abcd1234")
    assert row["status"] == "UNKNOWN" and row["candidates"] == [{"ticket": 5}]
    with pytest.raises(ValidationError):
        store.resolve_by_user("abcd1234", True, None, NOW + 60)       # tiket wajib
    done = store.resolve_by_user("abcd1234", True, 5, NOW + 60)
    assert (done["status"], done["order_ticket"], done["resolved_by"]) == ("FILLED", 5, "user")
    with pytest.raises(ValidationError):
        store.resolve_by_user("abcd1234", False, None, NOW + 70)     # hanya UNKNOWN


def test_user_says_not_executed_and_pending_maps_to_placed(store):
    sending(store)
    store.finish("abcd1234", Outcome(None), NOW + 1, resolved_by="reconcile")
    assert store.resolve_by_user("abcd1234", False, None, NOW + 2)["status"] == "NOT_EXECUTED"
    lim = {**MARKET_BUY, "type": "limit", "price": 4150.0, "sl": 4100.0}
    sending(store, "pend0001", lim)
    store.finish("pend0001", Outcome(None), NOW + 1, resolved_by="reconcile")
    assert store.resolve_by_user("pend0001", True, 9, NOW + 2)["status"] == "PLACED"


def test_linked_tickets_only_from_other_final_commands(store):
    sending(store, "aaaa1111")
    store.finish("aaaa1111", Outcome("FILLED", order_ticket=11, deal_ticket=12, position_ticket=13), NOW, resolved_by="worker")
    sending(store, "bbbb2222")
    assert store.linked_tickets("ex1", exclude="bbbb2222") == {11, 12, 13}
    assert store.linked_tickets("ex1", exclude="aaaa1111") == set()


def test_list_and_in_status(store):
    for i, cid in enumerate(["aaaa1111", "bbbb2222", "cccc3333"]):
        store.create(cid, "ex1", "open", MARKET_BUY, NOW + i)
    store.start_sending("bbbb2222", NOW + 5)
    assert [r["client_id"] for r in store.list("ex1", limit=2)] == ["cccc3333", "bbbb2222"]
    assert [r["client_id"] for r in store.in_status("ex1", ["QUEUED"])] == ["aaaa1111", "cccc3333"]


# ---------- retcode ----------
@pytest.mark.parametrize("kind,req,rc,status", [
    ("open", MARKET_BUY, 10009, "FILLED"),
    ("open", {**MARKET_BUY, "type": "limit"}, 10008, "PLACED"),
    ("open", {**MARKET_BUY, "type": "stop"}, 10009, "PLACED"),
    ("close", MARKET_BUY, 10009, "FILLED"),
    ("open", MARKET_BUY, 10010, "FILLED"),
    ("modify_sltp", {}, 10009, "DONE"),
    ("modify_sltp", {}, 10025, "DONE"),
    ("cancel_pending", {}, 10009, "DONE"),
    ("open", MARKET_BUY, 10025, "REJECTED"),
    ("open", MARKET_BUY, 10018, "REJECTED"),
    ("open", MARKET_BUY, 10019, "REJECTED"),
    ("open", MARKET_BUY, 10011, None),
    ("open", MARKET_BUY, 10012, None),
    ("open", MARKET_BUY, 10031, None),
    ("open", MARKET_BUY, 10999, None),   # tidak dikenal → ambigu, bukan REJECTED
    ("open", MARKET_BUY, None, None),
])
def test_classify_retcode(kind, req, rc, status):
    assert o.classify_retcode(kind, req, rc)[0] == status


def test_outcome_from_result_partial_and_none():
    part = o.outcome_from_result("open", MARKET_BUY, SimpleNamespace(retcode=10010, order=5, deal=6, volume=0.04))
    assert (part.status, part.filled_volume, part.order_ticket, part.deal_ticket) == ("FILLED", 0.04, 5, 6)
    assert "sebagian" in part.text
    assert o.outcome_from_result("open", MARKET_BUY, None).status is None
    rej = o.outcome_from_result("open", MARKET_BUY, SimpleNamespace(retcode=10018, order=0, deal=0, volume=0.0))
    assert (rej.status, rej.text, rej.order_ticket) == ("REJECTED", "Pasar tutup", None)


# ---------- validasi ----------
def test_validate_market_ok_and_lot_rules():
    o.validate("open", MARKET_BUY, INFO, 4180.0, 4180.3, max_lot=1.0)
    for vol, msg in ((0.005, "antara"), (0.015, "kelipatan"), (0, "positif"), (float("nan"), "positif"), (2.0, "batas akun")):
        with pytest.raises(ValidationError, match=msg):
            o.validate("open", {**MARKET_BUY, "volume": vol}, INFO, 4180.0, 4180.3, max_lot=1.0)


@pytest.mark.parametrize("req,msg", [
    ({**MARKET_BUY, "sl": 4200.0}, "SL"),                       # SL di atas harga untuk buy
    ({**MARKET_BUY, "sl": 4179.95}, "SL"),                      # terlalu dekat (stops 10 point = 0.10)
    ({**MARKET_BUY, "tp": 4100.0}, "TP"),
    ({**MARKET_BUY, "side": "sell", "sl": 4100.0, "tp": 4300.0}, "SL"),
    ({**MARKET_BUY, "side": "hold"}, "Arah"),
    ({**MARKET_BUY, "type": "limit", "price": 4200.0}, "sisi yang salah"),   # buy limit di atas ask
    ({**MARKET_BUY, "type": "stop", "price": 4150.0}, "sisi yang salah"),    # buy stop di bawah ask
    ({**MARKET_BUY, "type": "limit"}, "Harga order"),
])
def test_validate_rejects(req, msg):
    with pytest.raises(ValidationError, match=msg):
        o.validate("open", req, INFO, 4180.0, 4180.3, max_lot=None)


def test_validate_pending_and_modify_ok():
    o.validate("open", {**MARKET_BUY, "type": "limit", "price": 4150.0, "sl": 4100.0, "tp": 4200.0},
               INFO, 4180.0, 4180.3, None)
    o.validate("open", {**MARKET_BUY, "side": "sell", "type": "limit", "price": 4250.0, "sl": 4300.0, "tp": 4200.0},
               INFO, 4180.0, 4180.3, None)
    o.validate("modify_sltp", {"ticket": 5, "side": "buy", "sl": 4100.0, "tp": 0}, INFO, 4180.0, 4180.3, None)
    o.validate("cancel_pending", {"ticket": 5}, INFO, None, None, None)
    with pytest.raises(ValidationError, match="Tiket"):
        o.validate("close", {"side": "buy", "volume": 0.1}, INFO, 4180.0, 4180.3, None)
    with pytest.raises(ValidationError, match="SL"):
        o.validate("modify_sltp", {"ticket": 5, "side": "sell", "sl": 4100.0}, INFO, 4180.0, 4180.3, None)


# ---------- request order_send ----------
@pytest.mark.parametrize("mode,filling", [(1, 0), (3, 0), (2, 1), (0, 2)])
def test_pick_filling_bitmask(mode, filling):
    assert o.pick_filling(mode) == filling


def test_build_request_per_kind():
    kw = {"filling_mode": 2, "bid": 4180.0, "ask": 4180.3, "deviation": 10}
    m = o.build_request("abcd1234", "open", MARKET_BUY, **kw)
    assert (m["action"], m["type"], m["price"], m["type_filling"], m["comment"], m["magic"]) == (
        1, 0, 4180.3, 1, "td:abcd1234", o.TRADEDESK_MAGIC)
    s = o.build_request("abcd1234", "open", {**MARKET_BUY, "side": "sell"}, **kw)
    assert (s["type"], s["price"]) == (1, 4180.0)
    p = o.build_request("abcd1234", "open", {**MARKET_BUY, "side": "sell", "type": "stop", "price": 4100.0}, **kw)
    assert (p["action"], p["type"], p["price"]) == (5, 5, 4100.0) and "deviation" not in p
    c = o.build_request("abcd1234", "close", {"symbol": "XAUUSD", "side": "buy", "ticket": 9, "volume": 0.05}, **kw)
    assert (c["action"], c["position"], c["type"], c["price"], c["volume"]) == (1, 9, 1, 4180.0, 0.05)
    t = o.build_request("abcd1234", "modify_sltp", {"symbol": "XAUUSD", "ticket": 9, "sl": 4100.0, "tp": None}, **kw)
    assert (t["action"], t["position"], t["sl"], t["tp"]) == (6, 9, 4100.0, 0.0)
    mp = o.build_request("abcd1234", "modify_pending", {"symbol": "XAUUSD", "ticket": 8, "price": 4150.0}, **kw)
    assert (mp["action"], mp["order"], mp["price"]) == (7, 8, 4150.0)
    r = o.build_request("abcd1234", "cancel_pending", {"symbol": "XAUUSD", "ticket": 8}, **kw)
    assert (r["action"], r["order"]) == (8, 8)
    assert all(x["comment"] == "td:abcd1234" for x in (m, s, p, c, t, mp, r))


# ---------- rekonsiliasi ----------
def srv_ms(utc_ms: int) -> int:
    return utc_ms + OFF * 1000


def deal(ticket, order, *, comment="", magic=o.TRADEDESK_MAGIC, t=NOW + 500, vol=0.1, dtype=0, entry=0,
         symbol="XAUUSD", position_id=None):
    return SimpleNamespace(ticket=ticket, order=order, comment=comment, magic=magic, time_msc=srv_ms(t), volume=vol,
                           type=dtype, entry=entry, symbol=symbol, position_id=position_id or order)


def hist_order(ticket, *, comment="", state=4, t=NOW + 400, vol=0.1, otype=0, magic=o.TRADEDESK_MAGIC):
    return SimpleNamespace(ticket=ticket, comment=comment, state=state, time_setup_msc=srv_ms(t), volume_initial=vol,
                           type=otype, symbol="XAUUSD", magic=magic)


def rec(row, gw, *, known=True, offset=OFF, linked=frozenset(), now=NOW + 5_000):
    return o.reconcile(row, gw, now_ms=now, offset_s=offset, offset_known=known, linked=set(linked))


def test_window_converted_to_server_time_or_widened_when_offset_unknown():
    assert o.history_window_s(NOW, NOW + 1000, OFF, True) == ((NOW - o.LOOKBACK_MS) // 1000 + OFF, (NOW + 1000) // 1000 + 60 + OFF)
    lo, hi = o.history_window_s(NOW, NOW + 1000, None, False)
    assert lo == (NOW - o.LOOKBACK_MS) // 1000 - 14 * 3600 and hi == (NOW + 1000) // 1000 + 60 + 14 * 3600


def test_step1_ticket_from_ambiguous_result(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    row["order_ticket"] = 77
    gw.deals = [deal(500, 77, comment="diganti broker")]
    out = rec(row, gw)
    assert (out.status, out.order_ticket, out.deal_ticket, out.filled_volume) == ("FILLED", 77, 500, 0.1)


def test_step2_comment_match_in_server_time(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.deals = [deal(500, 77, comment="td:abcd1234")]
    out = rec(row, gw)
    assert (out.status, out.order_ticket) == ("FILLED", 77)
    kind, frm, to = gw.history_calls[-1]
    assert frm <= srv_ms(NOW + 500) // 1000 <= to   # rentang memakai jam server (D4)


def test_without_conversion_the_deal_would_be_missed(store):
    """Regresi D4: deal yang waktunya jam server ditemukan karena rentang dikonversi, bukan UTC mentah."""
    gw = FakeMT5(offset_s=-10 * 3600)
    row = sending(store)
    gw.deals = [SimpleNamespace(**{**vars(deal(500, 77, comment="td:abcd1234")), "time_msc": NOW + 500 - 10 * 3600 * 1000})]
    assert rec(row, gw, offset=-10 * 3600).status == "FILLED"


def test_step2_partial_fill_sums_deals_of_one_order(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.deals = [deal(500, 77, comment="td:abcd1234", vol=0.03), deal(501, 77, comment="td:abcd1234", vol=0.02)]
    out = rec(row, gw)
    assert out.status == "FILLED" and out.filled_volume == 0.05 and "sebagian" in out.text


def test_step2_two_orders_with_same_comment_is_unknown(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.deals = [deal(500, 77, comment="td:abcd1234"), deal(600, 88, comment="td:abcd1234")]
    out = rec(row, gw)
    assert out.status is None and [c["ticket"] for c in out.candidates] == [77, 88]


def test_step2_pending_found_in_active_orders(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store, req={**MARKET_BUY, "type": "limit", "price": 4150.0})
    gw.orders = [hist_order(90, comment="td:abcd1234", state=1)]
    assert (rec(row, gw).status, rec(row, gw).order_ticket) == ("PLACED", 90)


def test_step2_market_order_rejected_in_history(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.hist_orders = [hist_order(91, comment="td:abcd1234", state=o.ORDER_STATE_REJECTED)]
    assert rec(row, gw).status == "REJECTED"


def test_step2_position_comment_when_deal_history_missing(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.positions = [SimpleNamespace(ticket=70, comment="td:abcd1234", magic=o.TRADEDESK_MAGIC, symbol="XAUUSD",
                                    type=0, volume=0.1, time_msc=srv_ms(NOW + 500))]
    out = rec(row, gw)
    assert (out.status, out.position_ticket) == ("FILLED", 70)


def test_step3_is_only_a_suggestion_and_excludes_foreign(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.deals = [
        deal(500, 77, comment=""),                              # comment terpotong: kandidat
        deal(501, 78, comment="", magic=0),                     # order manual dari terminal
        deal(502, 79, comment="td:zzzz9999"),                   # milik perintah TradeDesk lain
        deal(503, 80, comment="", t=NOW + 3 * 60_000),          # di luar ±2 menit
        deal(504, 81, comment="", vol=0.2),                     # volume > diminta
        deal(505, 82, comment="", dtype=1),                     # arah lain
        deal(506, 83, comment=""),                              # tiket sudah tertaut
    ]
    out = rec(row, gw, linked={83})
    assert out.status is None and [c["ticket"] for c in out.candidates] == [77]


def test_step3_partial_volume_accepted_and_pending_uses_time_setup(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.deals = [deal(500, 77, comment="", vol=0.04)]
    assert [c["volume"] for c in rec(row, gw).candidates] == [0.04]
    prow = sending(store, "pend0001", {**MARKET_BUY, "type": "limit", "price": 4150.0})
    gw.orders = [hist_order(90, comment="", otype=2, state=1, t=NOW + 1_000),
                 hist_order(91, comment="", otype=2, state=1, t=NOW + 5 * 60_000)]
    assert [c["ticket"] for c in rec(prow, gw).candidates] == [90]


def test_step3_skipped_when_offset_unknown(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store)
    gw.deals = [deal(500, 77, comment="")]
    out = rec(row, gw, known=False, offset=None)
    assert out.status is None and out.candidates == [] and "jam server" in out.text
    # comment tetap ditemukan walau offset belum diketahui (rentang diperlebar)
    gw.deals = [deal(500, 77, comment="td:abcd1234")]
    assert rec(row, gw, known=False, offset=None).status == "FILLED"


def test_close_matches_exit_deal_on_that_position(store):
    gw = FakeMT5(offset_s=OFF)
    row = sending(store, req={"symbol": "XAUUSD", "side": "buy", "ticket": 70, "volume": 0.1}, kind="close")
    gw.deals = [deal(600, 99, comment="", dtype=1, entry=1, position_id=70),
                deal(601, 98, comment="", dtype=1, entry=1, position_id=71)]
    assert [c["ticket"] for c in rec(row, gw).candidates] == [99]
    gw.deals = [deal(600, 99, comment="td:abcd1234", dtype=1, entry=1, position_id=70)]
    assert rec(row, gw).status == "FILLED"


def test_nothing_found_is_unknown(store):
    out = rec(sending(store), FakeMT5(offset_s=OFF))
    assert out.status is None and out.candidates == []


def test_modify_and_cancel_read_current_state(store):
    gw = FakeMT5(offset_s=OFF)
    m = sending(store, "mod00001", {"symbol": "XAUUSD", "side": "buy", "ticket": 70, "sl": 4100.0, "tp": 4300.0},
                kind="modify_sltp")
    gw.positions = [SimpleNamespace(ticket=70, sl=4100.0, tp=4300.0)]
    assert rec(m, gw).status == "DONE"
    gw.positions = [SimpleNamespace(ticket=70, sl=4090.0, tp=4300.0)]
    assert rec(m, gw).status is None
    gw.positions = []
    assert rec(m, gw).status is None
    c = sending(store, "can00001", {"symbol": "XAUUSD", "ticket": 90}, kind="cancel_pending")
    gw.orders = [SimpleNamespace(ticket=90)]
    assert rec(c, gw).status is None
    gw.orders = []
    assert rec(c, gw).status == "DONE"
    mp = sending(store, "mpd00001", {"symbol": "XAUUSD", "side": "buy", "ticket": 90, "price": 4150.0, "sl": 0, "tp": 0},
                 kind="modify_pending")
    gw.orders = [SimpleNamespace(ticket=90, price_open=4150.0, sl=0.0, tp=0.0)]
    assert rec(mp, gw).status == "DONE"
