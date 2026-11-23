"""T8B-0: alert indikator MT5 di server: validasi, empat op, indeks bar tutup, satu compute per (type, inputs),
timeout → eval_error, loop event tidak tertahan."""
from __future__ import annotations

import asyncio
import time

import pytest

from forge import alerts as al
from forge import mt5ind
from forge.alerts import AlertChecker, AlertError, AlertStore
from test_alerts import H, api, body, tick  # noqa: F401  (fixture api)

KEY = ("ex1", "XAUUSD", "M1")
STEP = 60_000
MA = {"period": 2, "shift": 0, "method": "SMA", "price": "CLOSE"}


def bars_of(closes):
    return [{"t": i * STEP, "c": c} for i, c in enumerate(closes)]


class Rig:
    def __init__(self, path, timeout=5.0):
        self.subs: list = []
        self.events: list[dict] = []
        self.notes: list[tuple[str, dict]] = []
        self.store = AlertStore(path, now_ms=lambda: 5000)
        self.checker = AlertChecker(
            self.store, subscribe=lambda a, s, tf: self.subs.append(("sub", a, s, tf)),
            unsubscribe=lambda a, s, tf: self.subs.append(("unsub", a, s, tf)), emit=self.events.append,
            notify=lambda k, p: self.notes.append((k, p)), mt5_timeout_s=timeout)

    def fired_ids(self):
        return [e["id"] for e in self.events if e["type"] == "alert_fired"]

    async def add(self, aid, ref, cond="cross"):
        ref = al.validate_ref_mt5(ref, cond)
        side = await self.checker.ref_side_for_new_mt5(ref, "ex1", "XAUUSD")
        self.store.create(aid, "ex1", "XAUUSD", cond, float(ref.get("value", 0.0)), side, "m", "indicator", ref)
        self.checker.reload()

    def seed(self, closes):
        self.checker.history.acquire(KEY, "alerts")
        self.checker.set_history(KEY, bars_of(closes))


@pytest.fixture
def rig(tmp_path):
    r = Rig(tmp_path / "td.db")
    yield r
    r.store.close()
    r.checker.pool.shutdown(wait=False)


class Fake:
    """mt5ind.compute palsu: tiga nilai terakhir bar tutup dikendalikan, elemen horizon = 999 (jebakan)."""

    def __init__(self):
        self.calls: list[tuple] = []
        self.series: dict[str, dict[str, list]] = {}      # type -> buffer -> [n-3, n-2, n-1]
        self.sleep = 0.0

    def __call__(self, type_, bars, inputs):
        self.calls.append((type_, tuple(sorted(inputs.items()))))
        if self.sleep:
            time.sleep(self.sleep)
        n = len(bars)
        return {buf: [None] * (n - 3) + list(v) + [999.0] * 2 for buf, v in self.series.get(type_, {}).items()}


@pytest.fixture
def fake(monkeypatch):
    f = Fake()
    monkeypatch.setattr(mt5ind, "compute", f)
    return f


# ---------- validasi ----------
def ref(**over):
    return {"type": "MT5_MACD", "inputs": {}, "tf": "M1", "buffer": "MAIN", "op": "cross_value", "value": 0.5, **over}


def test_validate_ok_and_normalizes_inputs():
    out = al.validate_ref_mt5(ref(inputs={"fast": 5, "slow": 9999}), "cross")
    assert out["inputs"]["fast"] == 5 and out["inputs"]["slow"] == 26 and out["value"] == 0.5
    cb = al.validate_ref_mt5(ref(op="cross_buffer", other={"buffer": "SIGNAL"}, value=None), "up")
    assert cb["other"] == {"buffer": "SIGNAL"} and "value" not in cb
    other = al.validate_ref_mt5(ref(op="cross_buffer", other={"type": "MT5_MA", "inputs": {"period": 3}, "buffer": "MA"}), "cross")
    assert other["other"]["type"] == "MT5_MA" and other["other"]["inputs"]["period"] == 3
    assert al.validate_ref_mt5(ref(op="direction_change"), "up")["op"] == "direction_change"


def test_validate_color_buffer_resolution():
    ao = {"type": "MT5_AO", "inputs": {}, "tf": "M5", "op": "color_change", "color": 0}
    assert al.validate_ref_mt5({**ao, "buffer": "COLOR"}, "cross")["buffer"] == "COLOR"
    assert al.validate_ref_mt5({**ao, "buffer": "AO"}, "cross")["buffer"] == "COLOR"     # buffer nilai → pasangan warnanya
    g = {**ao, "type": "MT5_GATOR", "buffer": "UPPER"}
    assert al.validate_ref_mt5(g, "cross")["buffer"] == "UPPER_COLOR"


@pytest.mark.parametrize("over", [
    {"type": "MT5_NOPE"}, {"type": 5}, {"buffer": "XYZ"}, {"op": "aneh"}, {"tf": "X7"}, {"inputs": "x"},
    {"value": "1"}, {"value": float("nan")}, {"value": True}, {"buffer": "COLOR"},
    {"op": "cross_buffer", "other": None}, {"op": "cross_buffer", "other": {"buffer": "MAIN"}},
    {"op": "cross_buffer", "other": {"buffer": "NOPE"}}, {"op": "cross_buffer", "other": {"type": "MT5_NOPE", "buffer": "X"}},
    {"op": "color_change"}, {"op": "color_change", "buffer": "MAIN", "color": 0},
])
def test_validate_rejects(over):
    with pytest.raises(AlertError):
        al.validate_ref_mt5(ref(**over), "cross")


def test_validate_color_must_be_non_negative_int():
    ao = {"type": "MT5_AO", "inputs": {}, "tf": "M5", "op": "color_change", "buffer": "COLOR"}
    for c in (None, -1, 1.5, True, "0"):
        with pytest.raises(AlertError):
            al.validate_ref_mt5({**ao, "color": c}, "cross")


@pytest.mark.parametrize("t,buf", [("MT5_AD", "AD"), ("MT5_OBV", "OBV")])
def test_ad_obv_absolute_levels_rejected_r6(t, buf):
    with pytest.raises(AlertError, match="AD/OBV"):
        al.validate_ref_mt5(ref(type=t, buffer=buf, value=100.0), "cross")
    with pytest.raises(AlertError, match="AD/OBV"):       # indikator lain
        al.validate_ref_mt5(ref(type=t, buffer=buf, op="cross_buffer",
                                other={"type": "MT5_MA", "inputs": {}, "buffer": "MA"}, value=None), "cross")
    with pytest.raises(AlertError, match="AD/OBV"):       # AD/OBV sebagai pembanding
        al.validate_ref_mt5(ref(type="MT5_MA", buffer="MA", op="cross_buffer",
                                other={"type": t, "inputs": {}, "buffer": buf}, value=None), "cross")
    # perubahan arah boleh
    assert al.validate_ref_mt5(ref(type=t, buffer=buf, op="direction_change"), "up")["type"] == t


def test_ad_obv_cross_with_itself_is_not_the_absolute_rule_but_rejected_as_same_buffer():
    with pytest.raises(AlertError, match="berbeda"):
        al.validate_ref_mt5(ref(type="MT5_AD", buffer="AD", op="cross_buffer",
                                other={"type": "MT5_AD", "inputs": {}, "buffer": "AD"}, value=None), "cross")


def test_cap_100_mt5_alerts_per_account(tmp_path):
    s = AlertStore(tmp_path / "c.db")
    r = al.validate_ref_mt5(ref(), "cross")
    for i in range(100):
        s.create(f"alertm{i:04d}", "ex1", "XAUUSD", "cross", 0.5, 1, "", "indicator", r)
    with pytest.raises(AlertError, match="MT5"):
        s.create("alertm9999", "ex1", "XAUUSD", "cross", 0.5, 1, "", "indicator", r)
    s.create("alertm9998", "ic1", "XAUUSD", "cross", 0.5, 1, "", "indicator", r)       # akun lain bebas
    s.create("alertlama1", "ex1", "XAUUSD", "cross", 0.0, 1, "", "indicator", {"ind": "sma", "n": 2, "tf": "M1"})  # alert lama tidak dihitung
    s.cancel("alertm0000")
    s.create("alertm9999", "ex1", "XAUUSD", "cross", 0.5, 1, "", "indicator", r)
    with pytest.raises(AlertError, match="MT5"):
        s.update("alertm0000", 2, {}, None, True)                                       # aktifkan ulang melewati batas
    s.close()


# ---------- empat op ----------
def series(fake, type_, **bufs):
    fake.series[type_] = bufs


def run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize("start,end,cond,expect", [
    (4.0, 6.0, "cross", True), (4.0, 6.0, "up", True), (4.0, 6.0, "down", False),
    (6.0, 4.0, "cross", True), (6.0, 4.0, "down", True), (6.0, 4.0, "up", False),
    (4.0, 4.5, "cross", False), (4.0, 5.0, "cross", True),          # menyentuh level = melewati
])
def test_cross_value_conditions(rig, fake, start, end, cond, expect):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[start] * 3)
        await rig.add("alert0001", ref(value=5.0), cond)
        series(fake, "MT5_MACD", MAIN=[start, start, end])
        return await rig.checker.evaluate_mt5(KEY)
    fired = run(go())
    assert bool(fired) is expect and (rig.fired_ids() == ["alert0001"]) is expect
    if expect:
        assert rig.store.get("alert0001")["status"] == "fired"


@pytest.mark.parametrize("a0,b0,a1,b1,cond,expect", [
    (1.0, 2.0, 3.0, 2.0, "cross", True), (1.0, 2.0, 3.0, 2.0, "up", True), (1.0, 2.0, 3.0, 2.0, "down", False),
    (3.0, 2.0, 1.0, 2.0, "down", True), (3.0, 2.0, 1.0, 2.0, "up", False), (1.0, 2.0, 1.5, 2.0, "cross", False),
])
def test_cross_buffer_same_indicator(rig, fake, a0, b0, a1, b1, cond, expect):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[a0] * 3, SIGNAL=[b0] * 3)
        await rig.add("alert0001", ref(op="cross_buffer", other={"buffer": "SIGNAL"}, value=None), cond)
        series(fake, "MT5_MACD", MAIN=[a0, a0, a1], SIGNAL=[b0, b0, b1])
        return await rig.checker.evaluate_mt5(KEY)
    assert bool(run(go())) is expect


def test_cross_buffer_other_indicator_computed_once_each(rig, fake):
    other = {"type": "MT5_MA", "inputs": {"period": 21}, "buffer": "MA"}

    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MA", MA=[10.0] * 3)
        series(fake, "MT5_MACD", MAIN=[1.0] * 3)
        await rig.add("alert0001", ref(op="cross_buffer", other=other, value=None), "up")     # MACD main × MA
        fake.calls.clear()
        series(fake, "MT5_MACD", MAIN=[1.0, 1.0, 12.0])
        return await rig.checker.evaluate_mt5(KEY)
    assert len(run(go())) == 1
    assert sorted(c[0] for c in fake.calls) == ["MT5_MA", "MT5_MACD"]


def test_color_change_fires_on_transition_only(rig, fake):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_AO", AO=[1.0] * 3, COLOR=[1.0, 1.0, 1.0])
        await rig.add("alert0001", {"type": "MT5_AO", "inputs": {}, "tf": "M1", "buffer": "COLOR", "op": "color_change", "color": 0})
        series(fake, "MT5_AO", COLOR=[0.0, 0.0, 0.0])             # sudah warna 0 sebelumnya: bukan perubahan
        a = await rig.checker.evaluate_mt5(KEY)
        series(fake, "MT5_AO", COLOR=[1.0, 1.0, 2.0])             # warna lain
        b = await rig.checker.evaluate_mt5(KEY)
        series(fake, "MT5_AO", COLOR=[1.0, 1.0, 0.0])             # berubah ke warna tujuan
        c = await rig.checker.evaluate_mt5(KEY)
        return a, b, c
    a, b, c = run(go())
    assert a == [] and b == [] and len(c) == 1


@pytest.mark.parametrize("vals,cond,expect", [
    ((1.0, 2.0, 1.5), "down", True), ((1.0, 2.0, 1.5), "up", False), ((1.0, 2.0, 1.5), "cross", True),
    ((3.0, 2.0, 2.5), "up", True), ((3.0, 2.0, 2.5), "down", False), ((3.0, 2.0, 2.5), "cross", True),
    ((1.0, 2.0, 3.0), "cross", False), ((2.0, 2.0, 3.0), "up", False),
])
def test_direction_change(rig, fake, vals, cond, expect):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_AO", AO=[0.0, 1.0, 2.0])
        await rig.add("alert0001", {"type": "MT5_AO", "inputs": {}, "tf": "M1", "buffer": "AO", "op": "direction_change"}, cond)
        series(fake, "MT5_AO", AO=list(vals))
        return await rig.checker.evaluate_mt5(KEY)
    assert bool(run(go())) is expect


def test_none_values_are_not_evaluated(rig, fake):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[4.0] * 3)
        await rig.add("alert0001", ref(value=5.0))
        series(fake, "MT5_MACD", MAIN=[4.0, 4.0, None])
        return await rig.checker.evaluate_mt5(KEY)
    assert run(go()) == []


def test_ref_side_for_new_needs_enough_data(rig, fake):
    async def go():
        rig.seed([1.0, 1.0])
        with pytest.raises(AlertError, match="belum cukup"):
            await rig.checker.ref_side_for_new_mt5(al.validate_ref_mt5(ref(), "cross"), "ex1", "XAUUSD")
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[None, None, None])
        with pytest.raises(AlertError, match="belum cukup"):
            await rig.checker.ref_side_for_new_mt5(al.validate_ref_mt5(ref(), "cross"), "ex1", "XAUUSD")
    run(go())


# ---------- indeks bar tutup (n-1), bukan elemen horizon ----------
def test_shifted_ma_reads_closed_bar_not_future(rig):
    """MA(1) shift 3: nilai di indeks n-1 = close bar n-4. Elemen terakhir array (n+2) = close bar n-1."""
    shifted = {"period": 1, "shift": 3, "method": "SMA", "price": "CLOSE"}
    r = {"type": "MT5_MA", "inputs": shifted, "tf": "M1", "buffer": "MA", "op": "cross_value", "value": 100.0}

    async def go():
        rig.seed([90.0] * 7)
        await rig.add("alert0001", r, "up")
        rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 6 * STEP, "c": 120.0})
        await rig.checker.wait_idle()
        early = rig.fired_ids()
        for k in (7, 8, 9, 10):
            rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": k * STEP, "c": 120.0})
            await rig.checker.wait_idle()
            if k == 9:
                mid = rig.fired_ids()
        return early, mid
    early, mid = run(go())
    assert early == [] and mid == []              # close 120 sudah ada di array (horizon) tetapi belum "terbaca"
    assert rig.fired_ids() == ["alert0001"]       # baru berbunyi saat close 120 mencapai indeks n-1


def test_alligator_reads_closed_bar_not_horizon(rig):
    closes = [100.0 + i for i in range(80)]
    bars = [{"t": i * STEP, "o": c, "h": c + 1, "l": c - 1, "c": c, "v": 1} for i, c in enumerate(closes)]
    full = mt5ind.compute("MT5_ALLIGATOR", bars[:-1], {})
    n = len(bars) - 1
    assert len(full["JAW"]) > n
    at_closed, at_end = full["JAW"][n - 1], full["JAW"][-1]
    assert at_end > at_closed
    level = (at_closed + at_end) / 2

    async def go():
        rig.checker.history.acquire(KEY, "alerts")
        rig.checker.set_history(KEY, bars)
        r = {"type": "MT5_ALLIGATOR", "inputs": {}, "tf": "M1", "buffer": "JAW", "op": "cross_value", "value": level}
        await rig.add("alert0001", r, "up")
        return await rig.checker.evaluate_mt5(KEY)
    assert run(go()) == []                        # membaca elemen terakhir akan memicu (kesalahan lama)
    assert rig.store.get("alert0001")["ref_side"] == -1


# ---------- satu compute per (type, inputs) ----------
def test_one_compute_per_type_inputs(rig, fake):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[1.0] * 3, SIGNAL=[2.0] * 3)
        series(fake, "MT5_MA", MA=[1.0] * 3)
        await rig.add("alert0001", ref(value=9.0))
        await rig.add("alert0002", ref(value=8.0))
        await rig.add("alert0003", ref(op="cross_buffer", other={"buffer": "SIGNAL"}, value=None))
        await rig.add("alert0004", ref(op="cross_value", buffer="SIGNAL", value=7.0))
        await rig.add("alert0005", {"type": "MT5_MA", "inputs": MA, "tf": "M1", "buffer": "MA", "op": "cross_value", "value": 9.0})
        await rig.add("alert0006", {"type": "MT5_MA", "inputs": {**MA, "period": 5}, "tf": "M1", "buffer": "MA", "op": "cross_value", "value": 9.0})
        fake.calls.clear()
        await rig.checker.evaluate_mt5(KEY)
    run(go())
    assert len(fake.calls) == 3 and len({c for c in fake.calls}) == 3          # MACD, MA(2), MA(5): masing-masing sekali


# ---------- timeout, eval_error, pulih ----------
def test_timeout_sets_eval_error_notifies_once_and_recovers(tmp_path, fake):
    r = Rig(tmp_path / "t.db", timeout=0.1)

    async def go():
        r.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[4.0] * 3)
        await r.add("alert0001", ref(value=5.0))
        fake.sleep = 0.4
        await r.checker.evaluate_mt5(KEY)
        assert KEY in r.checker.eval_error and "batas" in r.checker.eval_error[KEY]
        await r.checker.evaluate_mt5(KEY)                      # gagal lagi: notify tidak berulang
        assert [k for k, _ in r.notes].count("unmonitored") == 1
        p = next(p for k, p in r.notes if k == "unmonitored")
        assert p["account_id"] == "ex1" and p["symbol"] == "XAUUSD" and p["tf"] == "M1" and p["reason"]
        fake.sleep = 0.0
        await asyncio.sleep(0.5)                               # thread lama selesai
        await r.checker.evaluate_mt5(KEY)
        assert KEY not in r.checker.eval_error
        assert [k for k, _ in r.notes].count("monitored") == 1
    run(go())
    r.store.close()
    r.checker.pool.shutdown(wait=False)


def test_exception_in_compute_sets_eval_error(rig, monkeypatch):
    def boom(*a):
        raise RuntimeError("meledak")
    monkeypatch.setattr(mt5ind, "compute", boom)

    async def go():
        rig.seed([1.0] * 8)
        ref_ = al.validate_ref_mt5(ref(), "cross")
        rig.store.create("alert0001", "ex1", "XAUUSD", "cross", 0.5, 1, "", "indicator", ref_)
        rig.checker.reload()
        await rig.checker.evaluate_mt5(KEY)
    run(go())
    assert "meledak" in rig.checker.eval_error[KEY]


# ---------- alert diubah selama hitung ----------
@pytest.mark.parametrize("mutate", ["update", "delete"])
def test_alert_changed_during_compute_does_not_fire(rig, fake, mutate):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[4.0] * 3)
        await rig.add("alert0001", ref(value=5.0))
        series(fake, "MT5_MACD", MAIN=[4.0, 4.0, 6.0])
        fake.sleep = 0.3
        task = asyncio.create_task(rig.checker.evaluate_mt5(KEY))
        await asyncio.sleep(0.1)
        if mutate == "update":
            rig.store.update("alert0001", 1, {"message": "baru"}, None, False)
        else:
            rig.store.delete("alert0001", "ex1")
        return await task
    assert run(go()) == [] and rig.fired_ids() == []


# ---------- loop tidak tertahan ----------
def test_event_loop_not_blocked_during_slow_compute(rig, fake):
    async def go():
        rig.seed([1.0] * 8)
        series(fake, "MT5_MACD", MAIN=[4.0] * 3)
        await rig.add("alert0001", ref(value=5.0))
        series(fake, "MT5_MACD", MAIN=[4.0, 4.0, 6.0])
        fake.sleep = 1.0
        rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 8 * STEP, "c": 1.0})
        t0, worst, ticks = time.monotonic(), 0.0, 0
        while time.monotonic() - t0 < 0.6:
            s = time.monotonic()
            rig.checker.on_tick("ex1", "XAUUSD", 100.0 + ticks)       # tick lain tetap diproses
            await asyncio.sleep(0.01)
            worst = max(worst, time.monotonic() - s)
            ticks += 1
        assert rig.fired_ids() == []                                  # hitung masih berjalan
        await rig.checker.wait_idle()
        return worst, ticks
    worst, ticks = run(go())
    assert ticks > 20 and worst < 0.15
    assert rig.fired_ids() == ["alert0001"]


# ---------- alert lama berdampingan ----------
def test_legacy_alert_still_fires_alongside_mt5(rig, fake):
    async def go():
        rig.seed([10, 10, 10, 10, 10, 10, 9, 9])
        series(fake, "MT5_MACD", MAIN=[4.0] * 3)
        old = {"ind": "sma", "n": 2, "tf": "M1"}
        side = rig.checker.ref_side_for_new("indicator", old, 0.0, "ex1", "XAUUSD")
        rig.store.create("alertold1", "ex1", "XAUUSD", "cross", 0.0, side, "i", "indicator", old)
        await rig.add("alert0001", ref(value=5.0))
        series(fake, "MT5_MACD", MAIN=[4.0, 4.0, 6.0])
        rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 7 * STEP, "c": 12.0})    # bar 7 masih berjalan
        rig.checker.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": 8 * STEP, "c": 12.0})
        await rig.checker.wait_idle()
    run(go())
    assert sorted(rig.fired_ids()) == ["alert0001", "alertold1"]


# ---------- API ----------
def mref(**over):
    return {"type": "MT5_MA", "inputs": MA, "tf": "M1", "buffer": "MA", "op": "cross_value", "value": 9.5, **over}


def mbody(**over):
    ref_over = over.pop("ref", mref())
    return body(kind="indicator", price=None, ref=ref_over, **over)


def seed_api(api_, closes=(10, 10, 10, 9, 9, 9), cur=9):
    api_.app.state.alerts.set_history(KEY, bars_of(list(closes) + [cur]))


def test_api_mt5_create_get_eval_error_and_rejections(api):
    seed_api(api)
    r = api.post("/api/alerts", json=mbody(), headers=H)
    assert r.status_code == 200, r.text
    a = r.json()["alert"]
    assert a["kind"] == "indicator" and a["ref"]["type"] == "MT5_MA" and a["ref"]["inputs"]["period"] == 2
    assert a["ref_side"] == -1 and a["price"] == 9.5                       # SMA(2) bar tutup terakhir = 9 < 9.5
    assert "eval_error" not in api.get("/api/alerts?account_id=ex1").json()["alerts"][0]
    api.app.state.alerts.eval_error[KEY] = "Hitung indikator melewati batas 5 dtk"
    got = api.get("/api/alerts?account_id=ex1").json()["alerts"][0]
    assert got["eval_error"].startswith("Hitung") and got["ref"] == a["ref"]
    bad = [mref(type="MT5_AD", buffer="AD"), mref(buffer="NOPE"), mref(op="x"), mref(value="1")]
    for i, rf in enumerate(bad):
        r = api.post("/api/alerts", json=mbody(id=f"alertbad{i}", ref=rf), headers=H)
        assert r.status_code == 422, rf
    assert "AD/OBV" in api.post("/api/alerts", json=mbody(id="alertbad9", ref=mref(type="MT5_OBV", buffer="OBV")),
                                headers=H).json()["detail"]


def test_api_mt5_put_ref_recomputes_side(api):
    seed_api(api)
    a = api.post("/api/alerts", json=mbody(), headers=H).json()["alert"]
    r = api.put(f"/api/alerts/{a['id']}", json={"version": a["version"], "ref": mref(value=8.0)}, headers=H)
    assert r.status_code == 200, r.text
    assert r.json()["alert"]["ref_side"] == 1 and r.json()["alert"]["price"] == 8.0


def test_api_mt5_needs_history_422_when_too_short(api):
    api.app.state.alerts.set_history(KEY, bars_of([9, 9]))
    r = api.post("/api/alerts", json=mbody(), headers=H)
    assert r.status_code == 422 and "belum cukup" in r.json()["detail"]


def test_t17_3_validate_mt5_tf_kustom():
    assert al.validate_ref_mt5(ref(tf="H5"), "cross")["tf"] == "H5"
    with pytest.raises(AlertError, match="Timeframe"):
        al.validate_ref_mt5(ref(tf="M60"), "cross")        # sama dengan H1 resmi
