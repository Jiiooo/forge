"""Tes volume profile dari tick (T5-5): agregasi, POC + value area, batas API, busy_until, konversi UTC→server."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fake_mt5 import FakeMT5

from tradedesk.protocol import GetTickProfile, Heartbeat, Reply
from tradedesk.worker import MAX_TICKS, WorkerCore, aggregate_profile, poc_value_area
from test_trade_api import H, PASSWORD, make_env, wait_ready  # noqa: F401
from test_worker import SPEC, Clock


def tick(t_ms, bid=0.0, last=0.0, vol=0.0):
    return SimpleNamespace(time_msc=t_ms, bid=bid, last=last, volume_real=vol)


# ---------- fungsi murni ----------
def test_aggregate_last_vs_bid_and_tick_count():
    # harga: last bila > 0 selain itu bid; 4 ember antara 10 dan 14 (lebar 1)
    prices = [10.0, 10.5, 12.0, 13.9, 14.0]
    p = aggregate_profile(prices, [0.0] * 5, 4)
    assert p["volume_kind"] == "tick_count" and p["ticks"] == 5
    assert [b["vol"] for b in p["bins"]] == [2, 0, 1, 2]       # 14.0 (max) masuk ember terakhir
    assert (p["price_min"], p["price_max"]) == (10.0, 14.0)


def test_aggregate_real_volume():
    p = aggregate_profile([10.0, 11.0, 14.0], [5.0, 1.0, 2.0], 4)
    assert p["volume_kind"] == "real"
    assert [b["vol"] for b in p["bins"]] == [5, 1, 0, 2]


def test_aggregate_empty_and_flat():
    assert aggregate_profile([], [], 10)["bins"] == [] and aggregate_profile([], [], 10)["ticks"] == 0
    flat = aggregate_profile([5.0, 5.0], [0.0, 0.0], 4)
    assert sum(b["vol"] for b in flat["bins"]) == 2 and flat["poc_index"] == 0


def test_poc_and_value_area_hand_computed():
    vol = [1, 2, 10, 4, 3]            # total 20, 70% = 14
    # POC = 2 (10); tetangga 4 (kanan) > 2 (kiri) → +4 = 14 ≥ 14 → VA = [2, 3]
    assert poc_value_area(vol, median=0, pmin=0, width=1) == (2, 2, 3)
    # seri POC: ember 0 dan 4 sama besar → yang paling dekat median (3.5 → ember 3.5 jatuh di indeks 4)
    assert poc_value_area([5, 0, 0, 0, 5], median=4.5, pmin=0, width=1)[0] == 4
    # perluasan berhenti di tepi
    assert poc_value_area([9, 1], median=0, pmin=0, width=1) == (0, 0, 0)  # 9/10 ≥ 70% sudah
    assert poc_value_area([5, 5], median=0, pmin=0, width=1)[1:] == (0, 1)


# ---------- worker ----------
def make_core(**kw):
    clock = Clock()
    fake = FakeMT5(now_fn=clock, **kw)
    events: list = []
    core = WorkerCore(SPEC, fake, events.append, now=clock, sleep=clock.sleep)
    core.start()
    core.offset_s, core.offset_known = fake.offset_s, True
    return core, fake, events


def run(core, events, **kw):
    events.clear()
    core.handle(GetTickProfile("r1", "XAUUSD", **{"from_ms": 1_000_000, "to_ms": 2_000_000, "bins": 24, **kw}))
    reply = [e for e in events if isinstance(e, Reply)][0]
    hbs = [e for e in events if isinstance(e, Heartbeat)]
    return reply, hbs


def test_worker_profile_converts_utc_to_server_time_and_busy_window():
    core, fake, events = make_core()
    fake.ticks = [tick(1_000_000 + fake.offset_s * 1000 + i * 1000, bid=4000.0 + i, vol=0) for i in range(30)]
    reply, hbs = run(core, events)
    assert fake.tick_calls == [("XAUUSD", 1000 + fake.offset_s, 2000 + fake.offset_s)]
    assert reply.ok and reply.data["ticks"] == 30 and reply.data["volume_kind"] == "tick_count"
    assert (reply.data["from_ms"], reply.data["to_ms"]) == (1_000_000, 2_000_000)
    # busy_until diumumkan sebelum panggilan, lalu dilepas
    assert hbs[0].busy_until_ms is not None and hbs[-1].busy_until_ms is None and core.busy_until is None


def test_worker_real_volume_and_last_over_bid():
    core, fake, events = make_core()
    fake.ticks = [tick(1_000_000 + fake.offset_s * 1000, bid=1.0, last=100.0, vol=3.0),
                  tick(1_000_500 + fake.offset_s * 1000, bid=1.0, last=110.0, vol=1.0)]
    reply, _ = run(core, events)
    assert reply.data["volume_kind"] == "real" and (reply.data["price_min"], reply.data["price_max"]) == (100.0, 110.0)
    assert reply.data["bins"][0]["vol"] == 3.0


def test_worker_empty_range():
    core, fake, events = make_core()
    reply, _ = run(core, events)
    assert reply.ok and reply.data["ticks"] == 0 and reply.data["bins"] == []


def test_worker_too_many_ticks_rejected_and_busy_released(monkeypatch):
    core, fake, events = make_core()
    monkeypatch.setattr(fake, "copy_ticks_range", lambda *a: ([1.0] * (MAX_TICKS + 1), []))
    reply, hbs = run(core, events)
    assert not reply.ok and "terlalu besar" in reply.error
    assert core.busy_until is None and hbs[-1].busy_until_ms is None


def test_worker_error_releases_busy():
    core, fake, events = make_core()
    fake.ticks_none = True
    reply, hbs = run(core, events)
    assert not reply.ok and "copy_ticks_range gagal" in reply.error and hbs[-1].busy_until_ms is None

    def boom(*a):
        raise RuntimeError("meledak")
    fake.copy_ticks_range = boom
    reply, hbs = run(core, events)
    assert not reply.ok and "meledak" in reply.error and core.busy_until is None and hbs[-1].busy_until_ms is None


def test_worker_offset_unknown():
    core, fake, events = make_core()
    core.offset_known = False
    reply, _ = run(core, events)
    assert not reply.ok and "jam server" in reply.error and fake.tick_calls == []


# ---------- API ----------
@pytest.fixture
def env(tmp_path):
    client, handles = make_env(tmp_path, {"demo1": 0})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        wait_ready(client)
        yield client, handles


def get(client, **kw):
    params = {"account_id": "demo1", "symbol": "XAUUSD", "from": 1_000_000, "to": 2_000_000, **kw}
    return client.get("/api/volume-profile", params=params)


def test_api_requires_session(env):
    client, _ = env
    client.post("/api/logout", json={}, headers=H)
    assert get(client).status_code == 401


def test_api_limits(env):
    client, _ = env
    assert get(client, to=1_000_000).status_code == 422                       # to <= from
    assert get(client, to=1_000_000 + 7 * 86_400_000 + 1).status_code == 422  # > 7 hari
    assert get(client, bins=23).status_code == 422 and get(client, bins=201).status_code == 422
    r = get(client, to=1_000_000 + 7 * 86_400_000)
    assert r.status_code != 422                                                  # tepat 7 hari boleh


def test_api_profile_roundtrip_and_offset_unknown(env):
    client, handles = env
    core = handles["demo1"].core
    core.offset_s, core.offset_known = 7200, True
    handles["demo1"].fake.ticks = [tick(1_000_000 + 7_200_000 + i * 100, bid=4000.0 + i % 5) for i in range(50)]
    # kesehatan di supervisor diperbarui lewat heartbeat; kirim satu
    handles["demo1"].evt_q.put(core.heartbeat())
    import time
    for _ in range(100):
        r = get(client)
        if r.status_code == 200:
            break
        time.sleep(0.02)
    assert r.status_code == 200 and r.json()["ticks"] == 50 and len(r.json()["bins"]) == 70
    core.offset_known = False
    handles["demo1"].evt_q.put(core.heartbeat())
    for _ in range(100):
        r = get(client)
        if r.status_code == 503:
            break
        time.sleep(0.02)
    assert r.status_code == 503 and "jam server" in r.json()["detail"].lower()


# ---------- timeout supervisor ----------
async def test_tick_profile_request_outlives_default_timeout(monkeypatch):
    """Worker boleh sibuk sampai TICK_BUSY_S: tick_profile memakai timeout lebih panjang, candles tetap timeout lama."""
    import asyncio

    from test_supervisor import FakeHandle
    from tradedesk import supervisor as sv
    from tradedesk.protocol import State

    monkeypatch.setattr(sv, "TICK_BUSY_S", -4.6)   # timeout tick_profile = 0.4 dtk; default di bawah = 0.1 dtk

    class SlowHandle(FakeHandle):
        def send(self, cmd):
            super().send(cmd)
            rid = getattr(cmd, "req_id", None)
            if rid:
                asyncio.get_running_loop().call_later(0.25, lambda: sup.pending[rid].set_result(Reply(rid, True, {"ok": 1}))
                                                      if rid in sup.pending and not sup.pending[rid].done() else None)

    sup = sv.Supervisor([SPEC], on_event=lambda e: None, spawn=lambda spec: SlowHandle(), request_timeout_s=0.1)
    acc = sup.accounts["ex1"]
    acc.start()
    acc.state = State.HEALTHY
    r = await sup.tick_profile("ex1", "XAUUSD", 0, 1000, 70)
    assert r.ok and r.data == {"ok": 1}
    r = await sup.candles("ex1", "XAUUSD", "M1", 10, None)
    assert not r.ok and "batas waktu" in r.error
