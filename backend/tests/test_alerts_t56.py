"""Tes T5-6: alert pada gambar (level di ruang indeks bar) dan indikator (dicek saat bar tutup), migrasi, API."""
from __future__ import annotations

import sqlite3

import pytest

from forge import alerts as al
from forge import indicators as ind
from forge.alerts import AlertError, AlertStore, level_at
from test_alerts import H, Rig, api, body, rig, tick  # noqa: F401  (fixture api/rig dipakai ulang)

TF = 900_000                       # M15
T0 = 1_792_000_000_000 - 1_792_000_000_000 % TF
# 10 bar berurutan, lalu celah akhir pekan 2 hari, lalu 10 bar lagi: indeks 0..19
TIMES = [T0 + i * TF for i in range(10)] + [T0 + 9 * TF + 2 * 86_400_000 + (i + 1) * TF for i in range(10)]


def drow(tool, pts, line="main", kind="drawing"):
    return {"kind": kind, "price": 0.0, "ref": {"drawing_id": "d1d1d1d1", "tool": tool, "tf": "M15",
                                                "points": [{"t": TIMES[i], "p": p} for i, p in pts], "line": line}}


# ---------- indikator murni ----------
def test_indicators_match_manual_values():
    assert ind.sma([10, 11, 12, 13], 3) == 12
    assert ind.ema([10, 11, 12, 13], 3) == 12          # bibit 11, alpha 0.5: 11 + .5*(13-11)... = 12
    assert ind.rsi([10, 11, 10, 12], 2) == pytest.approx(100 - 100 / 6)
    assert ind.sma([1], 3) is None and ind.rsi([1, 2], 2) is None and ind.ema([1], 2) is None
    assert ind.rsi([1, 2, 3, 4], 2) == 100.0 and ind.rsi([5, 5, 5], 2) == 50.0


# ---------- level_at ----------
def test_level_price_and_hline_hray():
    assert level_at({"kind": "price", "price": 4200.0}, 0) == 4200.0
    assert level_at(drow("hline", [(3, 100.0)]), TIMES[15], TIMES) == 100.0
    ray = drow("hray", [(3, 100.0)])
    assert level_at(ray, TIMES[12], TIMES) == 100.0 and level_at(ray, TIMES[1], TIMES) is None


def test_trendline_uses_bar_index_across_weekend():
    row = drow("trendline", [(2, 100.0), (12, 110.0)])
    assert level_at(row, TIMES[7], TIMES) == pytest.approx(105.0)       # kemiringan 1 per bar, celah tidak dihitung
    assert level_at(row, TIMES[10], TIMES) == pytest.approx(108.0)
    assert level_at(row, TIMES[12], TIMES) == pytest.approx(110.0)
    # bila memakai waktu kalender, bar 7 ada di 5/(10 bar + 2 hari) jauh dari 105: memastikan bukan itu
    cal = 100.0 + 10.0 * (TIMES[7] - TIMES[2]) / (TIMES[12] - TIMES[2])
    assert abs(cal - 105.0) > 1.0
    assert level_at(row, TIMES[15], TIMES) is None and level_at(row, TIMES[1], TIMES) is None


def test_ray_goes_right_only_and_future_extrapolates():
    row = drow("ray", [(2, 100.0), (12, 110.0)])
    assert level_at(row, TIMES[15], TIMES) == pytest.approx(113.0)
    assert level_at(row, TIMES[1], TIMES) is None
    assert level_at(row, TIMES[-1] + 3 * TF, TIMES) == pytest.approx(100.0 + (19 + 3 - 2))


def test_parallel_channel_lines_and_range():
    pts = [(2, 100.0), (12, 110.0), (5, 120.0)]
    assert level_at(drow("parallel", pts, "main"), TIMES[8], TIMES) == pytest.approx(106.0)
    assert level_at(drow("parallel", pts, "upper"), TIMES[8], TIMES) == pytest.approx(123.0)
    assert level_at(drow("parallel", pts, "lower"), TIMES[8], TIMES) == pytest.approx(106.0)
    assert level_at(drow("parallel", pts, "upper"), TIMES[14], TIMES) is None


# ---------- store: migrasi ----------
def test_migration_is_idempotent_and_keeps_old_rows(tmp_path):
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.execute(al.SCHEMA[0])
    con.execute("INSERT INTO alerts VALUES ('alert0001','ex1','XAUUSD','cross',4200,-1,'m','active',1,1,1,NULL,NULL)")
    con.commit()
    con.close()
    for _ in range(2):
        s = AlertStore(path)
        row = s.get("alert0001")
        assert row["kind"] == "price" and row["ref"] is None
        s.close()


# ---------- pemeriksa: alert gambar ----------
def bars(closes, step=60_000, t0=0):
    return [{"t": t0 + i * step, "c": c} for i, c in enumerate(closes)]


def seed_drawing(rig, times, tf="M15"):
    rig.checker.set_history(("ex1", "XAUUSD", tf), [{"t": t, "c": 1.0} for t in times])


def add_drawing_alert(rig, aid, row, bid, cond="cross"):
    rig.checker.on_tick("ex1", "XAUUSD", bid)
    side = rig.checker.ref_side_for_new("drawing", row["ref"], 0.0, "ex1", "XAUUSD")
    rig.store.create(aid, "ex1", "XAUUSD", cond, 0.0, side, "g", "drawing", row["ref"])
    rig.checker.reload()


def test_drawing_alert_fires_on_trendline_cross_by_bar_index(rig):
    seed_drawing(rig, TIMES[:13])                           # bar berjalan = indeks 12
    row = drow("trendline", [(2, 100.0), (12, 110.0)])
    add_drawing_alert(rig, "alert0001", row, 109.0)          # garis di bar 12 = 110; bid 109 di bawah
    assert ("sub", "ex1", "XAUUSD", "M15") in rig.subs
    rig.checker.on_tick("ex1", "XAUUSD", 109.9)
    assert rig.fired_ids() == []
    rig.checker.on_tick("ex1", "XAUUSD", 110.5)
    assert rig.fired_ids() == ["alert0001"]
    rig.checker.on_tick("ex1", "XAUUSD", 109.0)
    assert rig.fired_ids() == ["alert0001"]                  # sudah terpicu: tidak dobel


def test_drawing_segment_out_of_range_does_not_fire(rig):
    seed_drawing(rig, TIMES[:16])                            # bar berjalan = indeks 15, di luar segmen 2..12
    row = drow("trendline", [(2, 100.0), (12, 110.0)])
    rig.checker.on_tick("ex1", "XAUUSD", 50.0)
    with pytest.raises(AlertError):
        rig.checker.ref_side_for_new("drawing", row["ref"], 0.0, "ex1", "XAUUSD")
    rig.store.create("alert0001", "ex1", "XAUUSD", "cross", 0.0, 1, "", "drawing", row["ref"])
    rig.checker.reload()
    for bid in (50.0, 500.0, 50.0):
        rig.checker.on_tick("ex1", "XAUUSD", bid)
    assert rig.fired_ids() == []


def test_drawing_changed_recomputes_ref_side_and_removed_cancels(rig):
    seed_drawing(rig, TIMES[:13])
    row = drow("hline", [(3, 100.0)])
    add_drawing_alert(rig, "alert0001", row, 105.0)
    assert rig.store.get("alert0001")["ref_side"] == 1
    drawing = {"id": "d1d1d1d1", "tool": "hline", "points": [{"t": TIMES[3], "p": 110.0}]}
    assert rig.checker.drawing_changed(drawing) == {"ex1"}
    new = rig.store.get("alert0001")
    assert new["ref_side"] == -1 and new["ref"]["points"][0]["p"] == 110.0 and new["version"] == 2
    # alat berubah ke yang tidak didukung → cancelled
    assert rig.checker.drawing_changed({**drawing, "tool": "fibret"}) == {"ex1"}
    assert rig.store.get("alert0001")["status"] == "cancelled"
    # hapus gambar
    seed_drawing(rig, TIMES[:13])
    add_drawing_alert(rig, "alert0002", row, 105.0)
    assert rig.checker.drawings_removed(["d1d1d1d1"]) == {"ex1"}
    assert rig.store.get("alert0002")["status"] == "cancelled"
    assert rig.checker.bar_subscribed == set() and ("unsub", "ex1", "XAUUSD", "M15") in rig.subs


# ---------- pemeriksa: indikator ----------
def add_ind(rig, aid, ref, cond="cross"):
    row_ref = al.validate_ref_indicator(ref, cond)
    side = rig.checker.ref_side_for_new("indicator", row_ref, 0.0, "ex1", "XAUUSD")
    rig.store.create(aid, "ex1", "XAUUSD", cond, row_ref.get("value", 0.0), side, "i", "indicator", row_ref)
    rig.checker.reload()


def seed_ind(rig, closes, cur):
    key = ("ex1", "XAUUSD", "M1")
    rig.checker.set_history(key, bars(closes + [cur]))
    return key


def test_indicator_fires_only_on_bar_close(rig):
    seed_ind(rig, [10, 10, 10, 9], 9)                         # bar berjalan = indeks 4
    add_ind(rig, "alert0001", {"ind": "sma", "n": 2, "tf": "M1"})
    assert ("sub", "ex1", "XAUUSD", "M1") in rig.subs
    t4 = 4 * 60_000
    rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": t4, "c": 11.0})   # bar berjalan melintas
    assert rig.fired_ids() == []
    rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 5 * 60_000, "c": 11.5})   # bar 4 tutup
    assert rig.fired_ids() == ["alert0001"]
    assert rig.store.get("alert0001")["fired_price"] == 11.0


def test_rsi_alert_down_condition(rig):
    closes = [10, 11, 10, 12, 13, 14]
    seed_ind(rig, closes, 14)
    v = ind.rsi(closes, 2)
    add_ind(rig, "alert0001", {"ind": "rsi", "n": 2, "tf": "M1", "value": 60.0}, cond="down")
    assert v > 60
    for k, c in enumerate([13.0, 12.0, 11.0], start=7):       # tiga bar turun; tiap bar baru menutup bar sebelumnya
        rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": k * 60_000, "c": c})
    assert rig.fired_ids() == ["alert0001"]


def test_indicator_bar_subscription_released_when_last_alert_goes(rig):
    key = seed_ind(rig, [10, 10, 10, 9], 9)
    add_ind(rig, "alert0001", {"ind": "ema", "n": 3, "tf": "M1"})
    assert key in rig.checker.bar_subscribed
    rig.store.delete("alert0001", "ex1")
    rig.checker.reload()
    assert rig.checker.bar_subscribed == set() and ("unsub", "ex1", "XAUUSD", "M1") in rig.subs
    assert key not in rig.checker.hist


def test_bar_gap_drops_history_for_reload(rig):
    key = seed_ind(rig, [10, 10, 10, 9], 8.5)
    add_ind(rig, "alert0001", {"ind": "sma", "n": 2, "tf": "M1"})
    rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 40 * 60_000, "c": 9.0})
    assert key not in rig.checker.hist and rig.checker.missing_history() == [key]


def test_history_reload_mid_bar_does_not_fire(rig):
    """T5-10 (b): muat ulang riwayat di tengah bar tidak boleh memicu alert indikator."""
    key = seed_ind(rig, [10, 10, 10, 9], 8)
    add_ind(rig, "alert0001", {"ind": "sma", "n": 2, "tf": "M1"})
    rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 5 * 60_000, "c": 9.4})
    assert rig.fired_ids() == []
    # riwayat dimuat ulang saat bar 5 masih berjalan; close akhir bar 4 di broker ternyata 11 (beda dari yang terlihat)
    rig.checker.set_history(key, bars([10, 10, 10, 9, 11, 9.4]))
    assert rig.fired_ids() == []


def test_history_reload_after_missed_closed_bar_still_evaluates(rig):
    """Bar tutup baru yang belum pernah dievaluasi (server mati) tetap dievaluasi saat riwayat dimuat."""
    key = seed_ind(rig, [10, 10, 10, 9], 9)
    add_ind(rig, "alert0001", {"ind": "sma", "n": 2, "tf": "M1"})
    rig.checker.set_history(key, bars([10, 10, 10, 9, 12, 12, 12]))      # bar 4..5 tutup selagi mati
    assert rig.fired_ids() == ["alert0001"]


# ---------- API ----------
def ibody(**over):
    return body(**{"kind": "indicator", "price": None, "ref": {"ind": "sma", "n": 2, "tf": "M1"}, **over})


def seed_api(api, closes=(10, 10, 10, 9), cur=9, tf="M1"):
    chk = api.app.state.alerts
    chk.set_history(("ex1", "XAUUSD", tf), bars(list(closes) + [cur]))


def test_api_indicator_create_and_validation(api):
    seed_api(api)
    r = api.post("/api/alerts", json=ibody(), headers=H)
    assert r.status_code == 200
    a = r.json()["alert"]
    assert a["kind"] == "indicator" and a["ref"] == {"ind": "sma", "n": 2, "tf": "M1"} and a["ref_side"] == -1
    bad = [
        {"ref": {"ind": "macd", "n": 2, "tf": "M1"}}, {"ref": {"ind": "sma", "n": 1, "tf": "M1"}},
        {"ref": {"ind": "sma", "n": 501, "tf": "M1"}}, {"ref": {"ind": "sma", "n": 2, "tf": "X7"}},
        {"ref": {"ind": "rsi", "n": 14, "tf": "M1"}}, {"ref": {"ind": "rsi", "n": 14, "tf": "M1", "value": "30"}},
        {"ref": "x"}, {"kind": "aneh"},
    ]
    for i, over in enumerate(bad):
        r = api.post("/api/alerts", json=ibody(id=f"alertbad{i}", **over), headers=H)
        assert r.status_code == 422, over
    assert api.post("/api/alerts", json=ibody(id="alertcsrf"), headers={}).status_code == 403


def put_drawing(api, did="d1d1d1d1", tool="hline", pts=((3, 100.0),), version=None):
    return api.put(f"/api/drawings/{did}", headers=H, json={
        "account_id": "ex1", "symbol": "XAUUSD", "tool": tool, "version": version,
        "points": [{"t": TIMES[i], "p": p} for i, p in pts]})


def test_api_drawing_alert_follows_drawing(api):
    tick(api, 105.0)
    assert put_drawing(api).status_code == 200
    seed_api(api, tf="M15")
    chk = api.app.state.alerts
    chk.set_history(("ex1", "XAUUSD", "M15"), [{"t": t, "c": 1.0} for t in TIMES[:13]])
    mk = lambda **o: body(id="alert0001", kind="drawing", price=None,  # noqa: E731
                          ref={"drawing_id": "d1d1d1d1", "tf": "M15", "line": "main", **o})
    assert api.post("/api/alerts", json={**mk(), "ref": {"drawing_id": "nosuchdrw", "tf": "M15"}}, headers=H).status_code == 422
    r = api.post("/api/alerts", json=mk(), headers=H)
    assert r.status_code == 200 and r.json()["alert"]["ref_side"] == 1 and r.json()["alert"]["ref"]["tool"] == "hline"
    assert put_drawing(api, pts=((3, 110.0),), version=1).status_code == 200            # geser garis
    a = api.get("/api/alerts?account_id=ex1").json()["alerts"][0]
    assert a["ref_side"] == -1 and a["ref"]["points"][0]["p"] == 110.0 and a["status"] == "active"
    assert api.delete("/api/drawings/d1d1d1d1", params={"account_id": "ex1"}, headers=H).json() == {"deleted": True}
    a = api.get("/api/alerts?account_id=ex1").json()["alerts"][0]
    assert a["status"] == "cancelled"
    r = api.put("/api/alerts/alert0001", json={"version": a["version"], "reactivate": True}, headers=H)
    assert r.status_code == 422


def test_api_drawing_unsupported_tool_and_other_account(api):
    tick(api, 105.0)
    assert put_drawing(api, did="fibfibfib", tool="fibret", pts=((3, 100.0), (4, 110.0))).status_code == 200
    chk = api.app.state.alerts
    chk.set_history(("ex1", "XAUUSD", "M15"), [{"t": t, "c": 1.0} for t in TIMES[:13]])
    r = api.post("/api/alerts", json=body(kind="drawing", price=None,
                                          ref={"drawing_id": "fibfibfib", "tf": "M15"}), headers=H)
    assert r.status_code == 422
    assert put_drawing(api).status_code == 200
    r = api.post("/api/alerts", json=body(account_id="ic1", kind="drawing", price=None,
                                          ref={"drawing_id": "d1d1d1d1", "tf": "M15"}), headers=H)
    assert r.status_code == 422


def test_t17_3_alert_indikator_tf_kustom_diterima(api):
    seed_api(api)
    r = api.post("/api/alerts", json=ibody(id="alertcust1", ref={"ind": "sma", "n": 2, "tf": "M45"}), headers=H)
    assert r.status_code == 200, r.text
    assert r.json()["alert"]["ref"]["tf"] == "M45"


def test_t17_3_indicator_fires_on_custom_tf_m45(rig):
    step = 45 * 60_000
    closes = [10, 10, 10, 9, 9]
    rig.checker.set_history(("ex1", "XAUUSD", "M45"),
                            [{"t": i * step, "o": c, "h": c + 1, "l": c - 1, "c": c, "v": 1} for i, c in enumerate(closes)])
    add_ind(rig, "alert0001", {"ind": "sma", "n": 2, "tf": "M45"})
    assert ("sub", "ex1", "XAUUSD", "M45") in rig.subs
    rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M45", "t": 4 * step, "c": 11.0})
    assert rig.fired_ids() == []
    rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M45", "t": 5 * step, "c": 11.5})
    assert rig.fired_ids() == ["alert0001"]
