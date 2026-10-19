"""Tes alert di backend (Tahap 4 T1): store, pemeriksa tick, langganan tick server, D3 (akun tidak dipantau), API."""
from __future__ import annotations

import time

import pytest

from tradedesk import alerts as al
from tradedesk.alerts import AlertChecker, AlertConflict, AlertError, AlertStore
from test_drawings import PASSWORD, make_app

H = {"X-TradeDesk": "1"}


class Rig:
    """Pemeriksa tanpa API: langganan, event, dan notify direkam; jam palsu."""

    def __init__(self, path):
        self.t = 1000.0
        self.subs: list[tuple] = []
        self.events: list[dict] = []
        self.notes: list[tuple[str, dict]] = []
        self.path = path
        self.store = AlertStore(path, now_ms=lambda: 5000)
        self.make_checker()

    def make_checker(self):
        self.checker = AlertChecker(
            self.store, subscribe=lambda a, s, tf: self.subs.append(("sub", a, s, tf)),
            unsubscribe=lambda a, s, tf: self.subs.append(("unsub", a, s, tf)), emit=self.events.append,
            notify=lambda k, p: self.notes.append((k, p)), now=lambda: self.t)

    def add(self, aid, cond, price, bid, acc="ex1", sym="XAUUSD", msg="m"):
        self.checker.on_tick(acc, sym, bid)
        row, _ = self.store.create(aid, acc, sym, cond, price, al.ref_side_for(bid, price), msg)
        self.checker.reload()
        return row

    def fired_ids(self):
        return [e["id"] for e in self.events if e["type"] == "alert_fired"]


@pytest.fixture
def rig(tmp_path):
    r = Rig(tmp_path / "td.db")
    yield r
    r.store.close()


# ---------- store ----------
def test_store_create_idempotent_update_conflict_delete(rig):
    s = rig.store
    row, created = s.create("alert0001", "ex1", "XAUUSD", "cross", 4200.0, -1, "hai")
    assert created and row["version"] == 1 and row["status"] == "active" and row["fired_at"] is None
    again, created = s.create("alert0001", "ex1", "XAUUSD", "up", 1.0, 1, "lain")
    assert not created and again["price"] == 4200.0
    with pytest.raises(AlertConflict, match="akun lain"):
        s.create("alert0001", "ic1", "XAUUSD", "cross", 1.0, 1, "")
    new = s.update("alert0001", 1, {"price": 4300.0}, 1, False)
    assert new["version"] == 2 and new["price"] == 4300.0 and new["ref_side"] == 1
    with pytest.raises(AlertConflict, match="perangkat lain"):
        s.update("alert0001", 1, {"price": 1.0}, None, False)
    assert s.delete("alert0001", "ic1") is None
    assert s.delete("alert0001", "ex1")["id"] == "alert0001"
    assert s.get("alert0001") is None


def test_store_limit_active_and_bad_id(rig, monkeypatch):
    monkeypatch.setattr(al, "MAX_ACTIVE_PER_ACCOUNT", 2)
    rig.store.create("aaaaaaaa", "ex1", "XAUUSD", "cross", 1.0, 1, "")
    rig.store.create("bbbbbbbb", "ex1", "XAUUSD", "cross", 2.0, 1, "")
    with pytest.raises(AlertError, match="Batas"):
        rig.store.create("cccccccc", "ex1", "XAUUSD", "cross", 3.0, 1, "")
    rig.store.create("cccccccc", "ic1", "XAUUSD", "cross", 3.0, 1, "")        # akun lain tidak terpengaruh
    with pytest.raises(AlertError, match="id"):
        rig.store.create("bad id!", "ex1", "XAUUSD", "cross", 3.0, 1, "")


def test_store_fire_is_cas(rig):
    row, _ = rig.store.create("alert0001", "ex1", "XAUUSD", "cross", 10.0, 1, "")
    assert rig.store.fire("alert0001", row["version"], 9.5)["status"] == "fired"
    assert rig.store.fire("alert0001", row["version"], 9.0) is None          # kedua kali tidak menang
    got = rig.store.get("alert0001")
    assert got["fired_price"] == 9.5 and got["fired_at"] == 5000 and got["version"] == 2


def test_validators():
    for bad in (0, -1, "1", None, True, float("nan"), float("inf")):
        with pytest.raises(AlertError):
            al.validate_price(bad)
    with pytest.raises(AlertError):
        al.validate_cond("sideways")
    with pytest.raises(AlertError):
        al.validate_message("x" * (al.MAX_MESSAGE + 1))
    assert al.validate_message("x" * al.MAX_MESSAGE)


# ---------- pemeriksa ----------
def test_ref_side_and_touch_rule():
    assert al.ref_side_for(99.0, 100.0) == -1 and al.ref_side_for(101.0, 100.0) == 1
    assert al.side_of(100.0, 100.0, -1) == 1 and al.side_of(100.0, 100.0, 1) == -1   # menyentuh = seberang ref


@pytest.mark.parametrize("cond,start,hit,expect", [
    ("up", 99.0, 101.0, True),      # dari bawah ke atas
    ("up", 101.0, 99.0, False),     # arah salah
    ("down", 101.0, 99.0, True),
    ("down", 99.0, 101.0, False),
    ("cross", 99.0, 101.0, True),
    ("cross", 101.0, 99.0, True),
    ("up", 99.0, 100.0, True),      # bid == level dianggap menyentuh
    ("down", 101.0, 100.0, True),
])
def test_conditions(rig, cond, start, hit, expect):
    rig.add("alert0001", cond, 100.0, start)
    rig.checker.on_tick("ex1", "XAUUSD", hit)
    assert (rig.fired_ids() == ["alert0001"]) is expect


def test_same_side_does_not_fire_and_fires_once(rig):
    rig.add("alert0001", "cross", 100.0, 99.0)
    for bid in (99.5, 99.9, 98.0):
        rig.checker.on_tick("ex1", "XAUUSD", bid)
    assert rig.fired_ids() == []
    for bid in (101.0, 102.0, 99.0, 101.0):         # lintas berkali-kali: tetap satu event
        rig.checker.on_tick("ex1", "XAUUSD", bid)
    assert rig.fired_ids() == ["alert0001"]
    row = rig.store.get("alert0001")
    assert row["status"] == "fired" and row["fired_price"] == 101.0
    ev = next(e for e in rig.events if e["type"] == "alert_fired")
    assert ev == {"type": "alert_fired", "id": "alert0001", "account_id": "ex1", "symbol": "XAUUSD", "price": 101.0,
                  "message": "m", "fired_at": 5000}
    assert {"type": "alerts_changed", "account_id": "ex1", "monitored": False} in rig.events
    assert [k for k, _ in rig.notes] == ["fired"]


def test_other_symbol_or_account_ticks_ignored(rig):
    rig.add("alert0001", "cross", 100.0, 99.0)
    rig.checker.on_tick("ex1", "EURUSD", 500.0)
    rig.checker.on_tick("ic1", "XAUUSD", 500.0)
    assert rig.fired_ids() == []


def test_price_gap_after_restart_fires_on_first_tick(rig):
    rig.add("alert0001", "cross", 100.0, 99.0)
    rig.store.close()
    rig.store = AlertStore(rig.path, now_ms=lambda: 6000)        # "restart": pemeriksa baru dari DB yang sama
    rig.make_checker()
    assert rig.checker.last_bid == {}                            # tidak ada harga terakhir di memori
    rig.checker.on_tick("ex1", "XAUUSD", 120.0)                  # pasar buka dengan celah
    assert rig.fired_ids() == ["alert0001"]


def test_two_fast_ticks_race_gives_single_event(rig):
    """Pemeriksa kedua (cache basi) mencoba memicu alert yang sama: CAS menolak, hanya satu event."""
    rig.add("alert0001", "cross", 100.0, 99.0)
    stale = dict(rig.store.get("alert0001"))
    other_events: list[dict] = []
    other = AlertChecker(rig.store, subscribe=lambda *a: None, unsubscribe=lambda *a: None, emit=other_events.append)
    other.cache = {("ex1", "XAUUSD"): [stale]}
    rig.checker.on_tick("ex1", "XAUUSD", 101.0)
    other.on_tick("ex1", "XAUUSD", 101.5)
    assert rig.fired_ids() == ["alert0001"] and not [e for e in other_events if e["type"] == "alert_fired"]


# ---------- langganan tick milik server ----------
def test_sync_subscriptions_no_double_and_release(rig):
    rig.add("alert0001", "cross", 100.0, 99.0)
    rig.add("alert0002", "up", 120.0, 99.0)                       # simbol sama: tidak dobel
    rig.add("alert0003", "up", 1.2, 1.1, sym="EURUSD")
    assert sorted(rig.subs) == [("sub", "ex1", "EURUSD", None), ("sub", "ex1", "XAUUSD", None)]
    rig.checker.reload()
    assert len(rig.subs) == 2                                    # reload tanpa perubahan tidak mengirim ulang
    rig.store.delete("alert0003", "ex1")
    rig.checker.reload()
    assert rig.subs[-1] == ("unsub", "ex1", "EURUSD", None)
    rig.checker.on_tick("ex1", "XAUUSD", 130.0)                  # alert0001 dan 0002 terpicu → tidak ada alert aktif
    assert rig.subs[-1] == ("unsub", "ex1", "XAUUSD", None)


def test_startup_subscribes_existing_active_alerts(rig):
    rig.add("alert0001", "cross", 100.0, 99.0)
    rig.subs.clear()
    rig.make_checker()
    assert rig.subs == [("sub", "ex1", "XAUUSD", None)]


def test_unknown_account_does_not_crash_sync(tmp_path):
    store = AlertStore(tmp_path / "td.db")
    store.create("alert0001", "gone", "XAUUSD", "cross", 1.0, 1, "")

    def sub(a, s, tf):
        raise KeyError(a)

    AlertChecker(store, subscribe=sub, unsubscribe=lambda *a: None, emit=lambda e: None)
    store.close()


# ---------- D3: akun tidak dipantau ----------
def health(acc, state):
    return {"type": "health", "account_id": acc, "state": state}


def test_unmonitored_notify_after_60s_and_recovery_once(rig):
    c = rig.checker
    c.on_health(health("ex1", "HEALTHY"))
    rig.add("alert0001", "cross", 100.0, 99.0)
    assert c.monitored("ex1")
    c.on_health(health("ex1", "RESTARTING"))
    assert not c.monitored("ex1") and rig.events[-1] == {"type": "alerts_changed", "account_id": "ex1", "monitored": False}
    rig.t += 59
    c.check_monitoring()
    assert rig.notes == []                                       # belum 60 dtk
    rig.t += 2
    c.check_monitoring()
    c.check_monitoring()
    assert rig.notes == [("unmonitored", {"account_id": "ex1", "state": "RESTARTING"})]   # sekali saja
    c.on_health(health("ex1", "HEALTHY"))
    c.on_health(health("ex1", "HEALTHY"))
    assert [k for k, _ in rig.notes] == ["unmonitored", "monitored"]
    assert rig.events[-1] == {"type": "alerts_changed", "account_id": "ex1", "monitored": True}


def test_short_outage_never_notifies_and_no_alerts_no_tracking(rig):
    c = rig.checker
    c.on_health(health("ex1", "HEALTHY"))
    c.on_health(health("ic1", "FAILED"))                         # akun tanpa alert: diabaikan
    rig.add("alert0001", "cross", 100.0, 99.0)
    c.on_health(health("ex1", "DEGRADED"))
    rig.t += 30
    c.check_monitoring()
    c.on_health(health("ex1", "HEALTHY"))
    rig.t += 600
    c.check_monitoring()
    assert rig.notes == []


def test_notify_exception_is_swallowed(rig):
    rig.checker._notify = lambda k, p: 1 / 0
    rig.add("alert0001", "cross", 100.0, 99.0)
    rig.checker.on_tick("ex1", "XAUUSD", 101.0)
    assert rig.fired_ids() == ["alert0001"]


# ---------- API ----------
@pytest.fixture
def api(tmp_path):
    client = make_app(tmp_path, {"ex1": 7200, "ic1": 7200})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        for _ in range(100):
            states = {a["id"]: a["health"]["state"] for a in client.get("/api/accounts").json()}
            if states == {"ex1": "HEALTHY", "ic1": "HEALTHY"}:
                break
            time.sleep(0.02)
        yield client


def body(**over):
    return {"id": "alert0001", "account_id": "ex1", "symbol": "XAUUSD", "cond": "cross", "price": 4200.0,
            "message": "tembus", **over}


def tick(api, bid, acc="ex1", sym="XAUUSD"):
    api.app.state.alerts.on_tick(acc, sym, bid)


def test_routes_require_session_and_csrf(tmp_path):
    client = make_app(tmp_path, {"ex1": 0})
    with client:
        assert client.get("/api/alerts?account_id=ex1").status_code == 401
        assert client.post("/api/alerts", json=body(), headers=H).status_code == 401
        client.post("/api/login", json={"password": PASSWORD})
        assert client.post("/api/alerts", json=body()).status_code == 403
        assert client.put("/api/alerts/alert0001", json={"version": 1}).status_code == 403
        assert client.delete("/api/alerts/alert0001?account_id=ex1").status_code == 403


def test_create_without_tick_is_503(api):
    r = api.post("/api/alerts", json=body(), headers=H)
    assert r.status_code == 503 and "Menunggu harga" in r.json()["detail"]
    assert api.get("/api/alerts?account_id=ex1").json()["alerts"] == []


def test_create_list_put_delete_flow(api):
    tick(api, 4100.0)
    r = api.post("/api/alerts", json=body(), headers=H)
    assert r.status_code == 200 and r.json()["created"] is True
    a = r.json()["alert"]
    assert a["ref_side"] == -1 and a["status"] == "active" and a["version"] == 1
    again = api.post("/api/alerts", json=body(price=9999.0), headers=H).json()      # id sama: idempoten
    assert again["created"] is False and again["alert"]["price"] == 4200.0
    lst = api.get("/api/alerts?account_id=ex1").json()
    assert len(lst["alerts"]) == 1 and lst["monitored"] is True
    assert api.get("/api/alerts?account_id=ic1").json()["alerts"] == []
    # geser level ke bawah bid → ref_side dihitung ulang dari bid terakhir
    r = api.put("/api/alerts/alert0001", json={"version": 1, "price": 4000.0}, headers=H)
    assert r.json()["alert"]["ref_side"] == 1 and r.json()["alert"]["version"] == 2
    assert api.put("/api/alerts/alert0001", json={"version": 1, "price": 4300.0}, headers=H).status_code == 409
    r = api.put("/api/alerts/alert0001", json={"version": 2, "message": "baru"}, headers=H)
    assert r.json()["alert"]["message"] == "baru" and r.json()["alert"]["ref_side"] == 1    # hanya pesan: ref tetap
    assert api.put("/api/alerts/nosuchid1", json={"version": 1}, headers=H).status_code == 404
    assert api.delete("/api/alerts/alert0001", params={"account_id": "ic1"}, headers=H).json() == {"deleted": False}
    assert api.delete("/api/alerts/alert0001", params={"account_id": "ex1"}, headers=H).json() == {"deleted": True}
    assert api.get("/api/alerts?account_id=ex1").json()["alerts"] == []


@pytest.mark.parametrize("over", [
    {"cond": "sideways"}, {"price": 0}, {"price": -5}, {"price": "4200"}, {"price": True}, {"message": "x" * 201},
    {"id": "bad id!"}, {"symbol": ""}, {"message": 5},
])
def test_validation_422(api, over):
    tick(api, 4100.0)
    assert api.post("/api/alerts", json=body(**over), headers=H).status_code == 422


def test_active_limit_422_and_put_validation(api, monkeypatch):
    monkeypatch.setattr(al, "MAX_ACTIVE_PER_ACCOUNT", 1)
    tick(api, 4100.0)
    assert api.post("/api/alerts", json=body(), headers=H).status_code == 200
    assert api.post("/api/alerts", json=body(id="alert0002"), headers=H).status_code == 422
    assert api.put("/api/alerts/alert0001", json={"version": 1, "cond": "nope"}, headers=H).status_code == 422
    assert api.put("/api/alerts/alert0001", json={"version": "1"}, headers=H).status_code == 422
    assert api.put("/api/alerts/alert0001", json={"version": 1, "price": 0}, headers=H).status_code == 422


def test_fired_event_and_reactivate(api):
    checker = api.app.state.alerts
    tick(api, 4100.0)
    api.post("/api/alerts", json=body(), headers=H)
    got: list[dict] = []
    orig = checker.emit
    checker.emit = lambda e: (got.append(e), orig(e))
    tick(api, 4250.0)
    fired = [e for e in got if e["type"] == "alert_fired"]
    assert len(fired) == 1 and fired[0]["price"] == 4250.0 and fired[0]["symbol"] == "XAUUSD"
    row = api.get("/api/alerts?account_id=ex1").json()["alerts"][0]
    assert row["status"] == "fired" and row["fired_price"] == 4250.0
    # aktifkan ulang: ref_side dihitung dari bid terakhir (4250 di atas level 4200)
    r = api.put("/api/alerts/alert0001", json={"version": row["version"], "reactivate": True}, headers=H).json()["alert"]
    assert r["status"] == "active" and r["ref_side"] == 1 and r["fired_at"] is None
    tick(api, 4150.0)
    assert len([e for e in got if e["type"] == "alert_fired"]) == 2


def test_monitored_flag_follows_account_health(api):
    tick(api, 4100.0)
    api.post("/api/alerts", json=body(), headers=H)
    api.app.state.alerts.on_health({"type": "health", "account_id": "ex1", "state": "RESTARTING"})
    assert api.get("/api/alerts?account_id=ex1").json()["monitored"] is False
    api.app.state.alerts.on_health({"type": "health", "account_id": "ex1", "state": "HEALTHY"})
    assert api.get("/api/alerts?account_id=ex1").json()["monitored"] is True


def test_lifespan_subscribes_existing_alerts_on_start(tmp_path):
    client = make_app(tmp_path, {"ex1": 7200})
    store = AlertStore(tmp_path / "td.db")
    store.create("alert0001", "ex1", "XAUUSD", "cross", 4200.0, -1, "")
    store.close()
    with client:
        assert client.app.state.alerts.subscribed == {("ex1", "XAUUSD")}
