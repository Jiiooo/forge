"""T6-3: state machine BotRunner, restart D2, perintah tidak pasti, strategi error, hari broker, kill switch."""
from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace

import pytest

from forge.api import CommandRejected
from forge.bots import (BLOCKED_REAL, HALTED, PAUSED, PAUSED_UNCERTAIN, RUNNING, STOPPED, BotError, BotRunner, BotStore,
                            broker_day, broker_day_start_ms, new_client_id)
from forge.orders import CommandStore, Outcome
from forge.protocol import Reply, State
from forge.registry import Registry
from forge.strategies import Intent

T0 = 1_800_000_000_000          # UTC ms tetap untuk tes
INFO = {"bid": 100.0, "ask": 100.1, "volume_min": 0.01, "volume_max": 100.0, "volume_step": 0.01, "point": 0.01}
POINT_VALUE = 100.0             # $ per 1.0 harga per 1 lot (kontrak 100)


class FakeAcc:
    def __init__(self, mode="demo", state=State.HEALTHY):
        self.state, self.handle = state, object()
        self.last_heartbeat = SimpleNamespace(trade_mode=mode)


class FakeSup:
    def __init__(self):
        self.accounts = {"demo1": FakeAcc(), "real1": FakeAcc("real"), "cont1": FakeAcc("contest")}
        self.subs: list = []
        self.unsubs: list = []
        self.deals: list[dict] = []
        self.history_calls: list = []
        self.info = dict(INFO)
        self.candle_bars: list[dict] = []
        self.on_calc = None

    def subscribe(self, a, s, tf):
        self.subs.append((a, s, tf))

    def unsubscribe(self, a, s, tf):
        self.unsubs.append((a, s, tf))

    async def symbol_info(self, acc, sym):
        return Reply("", True, self.info)

    async def calc_risk(self, acc, **kw):
        if self.on_calc:
            self.on_calc()
        dist = abs(kw["price"] - kw["sl"])
        if kw.get("risk_pct") is not None:
            vol = kw["risk_pct"] / 100 * 10_000 / (dist * POINT_VALUE)
            return Reply("", True, {"volume": vol, "risk_money": vol * dist * POINT_VALUE})
        return Reply("", True, {"volume": kw["volume"], "risk_money": kw["volume"] * dist * POINT_VALUE})

    async def history(self, acc, f, t):
        self.history_calls.append((f, t))
        return Reply("", True, {"deals": list(self.deals)})

    async def candles(self, acc, sym, tf, limit, to):
        return Reply("", True, {"bars": self.candle_bars})


class Env:
    def __init__(self, tmp_path, offset=0):
        self.now = T0
        self.sup = FakeSup()
        self.reg = Registry(tmp_path / "r.db")
        self.cmds = CommandStore(tmp_path / "c.db")
        self.store = BotStore(tmp_path / "b.db", now_ms=lambda: self.now)
        self.snaps = {("account", "demo1"): {"equity": 10_000.0}, ("positions", "demo1"): {"items": []},
                      ("orders", "demo1"): {"items": []}}
        self.offset = offset
        self.pushes: list = []
        self.submitted: list = []
        self.reject_with: CommandRejected | None = None
        self.max_lot = 1.0
        self.runner = self.make_runner()

    def make_runner(self, **kw):
        return BotRunner(self.store, sup=self.sup, cmd_store=self.cmds, registry=self.reg, snapshots=self.snaps,
                         submit=self.submit, offset_s=lambda a: self.offset, max_lot=lambda a: self.max_lot,
                         notify=lambda k, p: self.pushes.append(k), now_ms=lambda: self.now,
                         resume_wait_s=kw.get("resume_wait_s", 120), strategy_timeout_s=kw.get("timeout", 2.0))

    async def submit(self, acc, cid, kind, req):
        self.submitted.append((acc, cid, kind, req))
        if self.reject_with:
            raise self.reject_with
        return self.cmds.create(cid, acc, kind, req, self.now)

    def bot(self, acc="demo1", state=RUNNING, limits=None):
        """Bot langsung di store (melewati create agar bisa dipasang ke akun real/contest)."""
        lim = {"lot_max": 0.1, "risk_pct": 1.0, "daily_loss_pct": 3.0, "max_positions": 3, **(limits or {})}
        b = self.store.create("sma_cross", acc, "XAUUSD", "M5", {}, lim)
        if state != STOPPED:
            self.store.set_state(b["id"], state, "")
        return self.store.get(b["id"])

    def fill(self, cid, ticket, status="FILLED"):
        assert self.cmds.finish(cid, Outcome(status, "ok", 10009, ticket, ticket + 1, ticket, 0.1), self.now,
                                resolved_by="test", from_statuses=("QUEUED", "SENDING", "UNKNOWN"))

    def position(self, ticket, cid, profit=0.0, side="buy"):
        items = self.snaps[("positions", "demo1")]["items"]
        items.append({"ticket": ticket, "symbol": "XAUUSD", "side": side, "volume": 0.1, "price_open": 100.0,
                      "price_current": 100.0, "sl": 99.0, "tp": 0, "swap": 0.0, "profit": profit,
                      "comment": "td:" + cid})

    def events(self, bot_id):
        return [e["kind"] for e in reversed(self.store.events(bot_id, 100))]


@pytest.fixture
def env(tmp_path):
    return Env(tmp_path)


def run(coro):
    return asyncio.run(coro)


BUY = Intent("buy", sl=99.0, tp=103.0, risk_pct=0.5)    # jarak 1.1 → lot 0.45 > 0.10; dipakai bersama lot di bawah
SMALL = Intent("buy", sl=99.0, tp=103.0, lot=0.05)      # risiko 0.05 × 1.1 × 100 = $5.5 ≤ 1% ($100)


def intent_result(env, bot, intent=SMALL):
    run(env.runner.handle_intent(bot["id"], intent))
    return env.store.events(bot["id"], 1)[0]


# ---------- state machine dasar ----------
def test_bot_baru_stopped_dan_mulai_jeda(env):
    b = env.runner.create({"strategy": "sma_cross", "account_id": "demo1", "symbol": "XAUUSD", "tf": "M5"})
    assert b["state"] == STOPPED and b["limits"] == {"lot_max": 0.1, "risk_pct": 1.0, "daily_loss_pct": 3.0, "max_positions": 3}
    assert env.runner.start_bot(b["id"])["state"] == RUNNING
    assert env.sup.subs == [("demo1", "XAUUSD", "M5")]
    assert env.runner.pause_bot(b["id"])["state"] == PAUSED
    assert env.sup.unsubs == [("demo1", "XAUUSD", "M5")]
    assert env.runner.start_bot(b["id"])["state"] == RUNNING
    assert env.events(b["id"]) == ["created", "started", "paused", "started"]


def test_mulai_bot_yang_sudah_running_409(env):
    b = env.bot()
    with pytest.raises(BotError) as e:
        env.runner.start_bot(b["id"])
    assert e.value.status == 409


def test_client_id_bot_8_karakter_dan_dicatat_sebelum_submit(env):
    b = env.bot()
    seen = {}

    async def spy(acc, cid, kind, req):
        seen["owner"] = env.store.owner(cid)       # sudah tercatat saat submit dipanggil
        return env.cmds.create(cid, acc, kind, req, env.now)
    env.runner.submit = spy
    ev = intent_result(env, b)
    assert ev["kind"] == "order_sent" and seen["owner"] == b["id"]
    assert len(new_client_id()) == 8


def test_submit_ditolak_baris_tetap_ada_dan_kejadian_rejected(env):
    b = env.bot()
    env.reject_with = CommandRejected(422, "Lot tidak valid")
    ev = intent_result(env, b)
    assert ev["kind"] == "rejected" and ev["detail"]["code"] == "submit" and ev["detail"]["status"] == 422
    cid = ev["detail"]["client_id"]
    assert env.store.owner(cid) == b["id"]
    assert len(env.submitted) == 1


# ---------- kill switch ----------
def test_kill_switch_saat_intent_diproses(env):
    b = env.bot()
    env.sup.on_calc = lambda: env.reg.set_setting("bot:kill", True)     # saklar dinyalakan di tengah proses
    ev = intent_result(env, b)
    assert ev["kind"] == "rejected" and ev["detail"]["code"] == "kill"
    assert env.submitted == []
    assert env.store.get(b["id"])["state"] == RUNNING                  # state tidak berubah


# ---------- perintah tidak pasti ----------
def test_unknown_membuat_paused_uncertain_lalu_pulih(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.cmds.start_sending(cid, env.now)
    env.cmds.finish(cid, Outcome(None, "ambigu"), env.now, resolved_by="reconcile")
    assert env.cmds.get(cid)["status"] == "UNKNOWN"
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == PAUSED_UNCERTAIN
    run(env.runner.tick())                                          # masih UNKNOWN: tetap
    assert env.store.get(b["id"])["state"] == PAUSED_UNCERTAIN
    env.cmds.resolve_by_user(cid, False, None, env.now)
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == RUNNING
    assert "uncertain_cleared" in env.events(b["id"])


def test_sending_lebih_30_detik_paused_uncertain_tapi_baru_tidak(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.cmds.start_sending(cid, env.now)
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == RUNNING               # SENDING baru: belum dianggap macet
    env.now += 31_000
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == PAUSED_UNCERTAIN
    assert any("tidak pasti" in p for p in env.pushes)


# ---------- strategi error / lambat ----------
class Boom:
    def __init__(self, mode):
        self.mode = mode
        self.params = {}

    def min_bars(self):
        return 1

    def on_bar(self, ctx, bars):
        if self.mode == "slow":
            time.sleep(0.3)
            return []
        raise RuntimeError("boom")


def seed_hist(env):
    env.runner.hist[("demo1", "XAUUSD", "M5")] = {"bars": [{"t": i, "o": 1, "h": 2, "l": 0, "c": 1, "v": 1} for i in range(40)],
                                                  "cur": {"t": 99, "o": 1, "h": 1, "l": 1, "c": 1, "v": 1}}


@pytest.mark.parametrize("mode", ["error", "slow"])
def test_strategi_error_atau_lambat_3x_paused(env, monkeypatch, mode):
    import forge.bots as bots_mod
    monkeypatch.setattr(bots_mod, "make", lambda name, params: Boom(mode))
    env.runner.strategy_timeout_s = 0.05
    b = env.bot()
    seed_hist(env)
    for _ in range(3):
        assert env.store.get(b["id"])["state"] == RUNNING
        run(env.runner._evaluate(("demo1", "XAUUSD", "M5")))
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and "Strategi gagal" in cur["state_reason"]
    assert env.events(b["id"]).count("strategy_error") == 3 and "paused_strategy_error" in env.events(b["id"])
    assert env.submitted == [] and env.pushes


def test_sukses_mengatur_ulang_hitungan_gagal(env, monkeypatch):
    import forge.bots as bots_mod
    modes = iter(["error", "error", "ok", "error", "error"])

    class Flaky(Boom):
        def on_bar(self, ctx, bars):
            if next(modes) == "ok":
                return []
            raise RuntimeError("x")
    monkeypatch.setattr(bots_mod, "make", lambda n, p: Flaky("x"))
    b = env.bot()
    seed_hist(env)
    for _ in range(5):
        run(env.runner._evaluate(("demo1", "XAUUSD", "M5")))
    assert env.store.get(b["id"])["state"] == RUNNING


def test_data_kurang_tanpa_intent(env):
    b = env.bot()
    env.runner.hist[("demo1", "XAUUSD", "M5")] = {"bars": [{"t": 1, "o": 1, "h": 2, "l": 0, "c": 1, "v": 1}] * 5,
                                                  "cur": {"t": 9, "o": 1, "h": 1, "l": 1, "c": 1, "v": 1}}
    run(env.runner._evaluate(("demo1", "XAUUSD", "M5")))
    assert env.submitted == [] and env.store.events(b["id"], 5) == []


def test_bar_tutup_memicu_strategi_dan_intent_sampai_submit(env, monkeypatch):
    import forge.bots as bots_mod

    class Always(Boom):
        def on_bar(self, ctx, bars):
            return [SMALL]
    monkeypatch.setattr(bots_mod, "make", lambda n, p: Always("x"))
    env.bot()
    seed_hist(env)
    env.runner.subscribed.add(("demo1", "XAUUSD", "M5"))

    async def go():
        env.runner.on_event({"type": "bar", "account_id": "demo1", "symbol": "XAUUSD", "tf": "M5", "t": 300_000,
                             "o": 1, "h": 1, "l": 1, "c": 1, "v": 1})
        await asyncio.sleep(0.2)
    run(go())
    assert len(env.submitted) == 1 and env.submitted[0][3]["type"] == "market" and env.submitted[0][3]["sl"] == 99.0


# ---------- hari broker ----------
def test_hari_broker_offset_plus_3_jam():
    utc = 1_792_531_800_000          # 21:30 UTC = 00:30 hari berikutnya di broker +3
    assert broker_day(utc, 3 * 3600) == broker_day(utc, 0) + 1
    assert broker_day(utc - 3_600_000, 3 * 3600) == broker_day(utc, 0)       # 20:30 UTC = 23:30 broker: masih hari lama
    day = broker_day(utc, 3 * 3600)
    assert broker_day_start_ms(day, 3 * 3600) == (day * 86400 - 3 * 3600) * 1000
    assert broker_day(broker_day_start_ms(day, 3 * 3600), 3 * 3600) == day
    assert broker_day(broker_day_start_ms(day, 3 * 3600) - 1, 3 * 3600) == day - 1


def test_rugi_harian_reset_lintas_tengah_malam_broker(tmp_path):
    env = Env(tmp_path, offset=3 * 3600)
    day0 = broker_day(T0, env.offset)
    env.now = broker_day_start_ms(day0 + 1, env.offset) - 60_000            # 1 menit sebelum tengah malam broker
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.sup.deals = [{"ticket": 7001, "order": 5001, "position_id": 5001, "profit": -400.0, "swap": 0, "commission": 0,
                      "time_ms": env.now - 1000, "comment": "td:" + cid}]
    run(env.runner.refresh_realized(env.store.get(b["id"])))
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == HALTED and cur["halted_day"] == day0
    assert any("rugi harian" in p for p in env.pushes)
    env.now += 30_000                                                        # masih hari yang sama
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == HALTED
    env.now += 60_000                                                        # lewat tengah malam broker
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == RUNNING
    assert "new_broker_day_resume" in env.events(b["id"])
    # realisasi hari baru dihitung dari awal hari broker baru: deal kemarin tidak ikut
    env.sup.history_calls.clear()
    env.sup.deals = [{**env.sup.deals[0], "time_ms": env.now - 200_000}]     # deal kemarin
    assert run(env.runner.refresh_realized(env.store.get(b["id"])))
    assert env.sup.history_calls[0][0] == broker_day_start_ms(day0 + 1, env.offset)
    assert env.runner.pnl_today(env.store.get(b["id"]))["realized"] == 0.0


# ---------- restart D2: 4 syarat ----------
def restart(env, **kw):
    env.runner = env.make_runner(**kw)
    env.runner.start()


def test_restart_semua_syarat_terpenuhi_lanjut_otomatis(env):
    b = env.bot()
    restart(env)
    assert b["id"] in env.runner.resuming
    run(env.runner.handle_intent(b["id"], SMALL))                            # belum boleh sebelum syarat lolos
    assert env.submitted == [] and env.store.events(b["id"], 1)[0]["detail"]["code"] == "not_running"
    run(env.runner.tick())
    assert b["id"] not in env.runner.resuming and env.store.get(b["id"])["state"] == RUNNING
    assert "resumed_after_restart" in env.events(b["id"])


def test_restart_syarat_a_akun_belum_healthy_menunggu_lalu_lanjut(env):
    b = env.bot()
    env.sup.accounts["demo1"].state = State.STARTING
    restart(env)
    run(env.runner.tick())
    assert b["id"] in env.runner.resuming and env.store.get(b["id"])["state"] == RUNNING
    env.sup.accounts["demo1"].state = State.HEALTHY
    run(env.runner.tick())
    assert b["id"] not in env.runner.resuming and "resumed_after_restart" in env.events(b["id"])


def test_restart_syarat_a_akun_tidak_healthy_sampai_batas_waktu_paused(env):
    b = env.bot()
    env.sup.accounts["demo1"].state = State.RESTARTING
    restart(env, resume_wait_s=60)
    run(env.runner.tick())
    env.now += 61_000
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and "HEALTHY" in cur["state_reason"]
    assert "resume_blocked" in env.events(b["id"]) and env.pushes


@pytest.mark.parametrize("state", [State.IDENTITY_MISMATCH, State.NEEDS_LOGIN, State.FAILED])
def test_restart_syarat_a_identitas_tidak_cocok_langsung_paused(env, state):
    b = env.bot()
    env.sup.accounts["demo1"].state = state
    restart(env)
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and state.value in cur["state_reason"] and env.pushes


def test_restart_syarat_b_rekonsiliasi_belum_selesai_menunggu(env):
    b = env.bot()
    env.cmds.create("other001", "demo1", "open", {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1,
                                                  "sl": 99.0}, env.now)
    env.cmds.start_sending("other001", env.now)             # milik worker lama (manual), belum direkonsiliasi
    restart(env)
    run(env.runner.tick())
    assert b["id"] in env.runner.resuming
    env.cmds.finish("other001", Outcome("FILLED", "ok", 10009, 1, 2, 1, 0.1), env.now, resolved_by="reconcile")
    run(env.runner.tick())
    assert b["id"] not in env.runner.resuming and env.store.get(b["id"])["state"] == RUNNING


def test_restart_syarat_c_perintah_bot_unknown_paused(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.cmds.start_sending(cid, env.now)
    env.cmds.finish(cid, Outcome(None, "ambigu"), env.now, resolved_by="reconcile")
    restart(env)
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and "UNKNOWN" in cur["state_reason"] and env.pushes
    assert "resume_blocked" in env.events(b["id"])


def test_restart_syarat_c_perintah_bot_sending_tidak_lanjut(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.cmds.start_sending(cid, env.now)                    # SENDING milik worker lama: belum direkonsiliasi
    restart(env, resume_wait_s=60)
    run(env.runner.tick())
    assert b["id"] in env.runner.resuming and env.store.get(b["id"])["state"] == RUNNING     # menunggu rekonsiliasi
    env.now += 61_000
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and env.pushes and env.submitted[0][1] == cid
    assert len(env.submitted) == 1                          # tidak ada perintah baru


def test_restart_syarat_d_rem_gagal_paused(env):
    b = env.bot()
    env.reg.set_setting("bot:kill", True)
    restart(env)
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and "Saklar" in cur["state_reason"] and env.pushes


def test_restart_posisi_penuh_tetap_lanjut_dan_intent_ditolak(env):
    b = env.bot(limits={"max_positions": 1})
    run(env.runner.handle_intent(b["id"], SMALL))
    env.fill(env.submitted[0][1], 77)
    env.position(77, env.submitted[0][1])
    restart(env)
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == RUNNING and "resumed_after_restart" in env.events(b["id"])
    n = len(env.submitted)
    run(env.runner.handle_intent(b["id"], SMALL))
    assert len(env.submitted) == n and env.store.events(b["id"], 1)[0]["detail"]["code"] == "positions"


def test_restart_syarat_d_rugi_harian_sudah_tercapai_paused(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.fill(cid, 77)
    env.sup.deals = [{"ticket": 1, "order": 77, "position_id": 77, "profit": -500.0, "swap": 0, "commission": 0,
                      "time_ms": env.now, "comment": ""}]
    restart(env)
    run(env.runner.tick())
    cur = env.store.get(b["id"])
    assert cur["state"] == PAUSED and "rugi" in cur["state_reason"]


def test_restart_bot_paused_stopped_halted_tetap(env):
    a, c, d = env.bot(state=PAUSED), env.bot(state=STOPPED), env.bot(state=HALTED)
    restart(env)
    run(env.runner.tick())
    assert [env.store.get(x["id"])["state"] for x in (a, c, d)] == [PAUSED, STOPPED, HALTED]
    assert env.runner.resuming == {}


def test_restart_akun_berubah_jadi_real_blocked(env):
    b = env.bot()
    env.sup.accounts["demo1"].last_heartbeat = SimpleNamespace(trade_mode="real")
    restart(env)
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == BLOCKED_REAL and env.submitted == []


# ---------- BLOCKED_REAL ----------
def test_tick_akun_jadi_real_blocked_real_dan_hanya_hapus(env):
    b = env.bot()
    run(env.runner.tick())
    env.sup.accounts["demo1"].last_heartbeat = SimpleNamespace(trade_mode="real")
    run(env.runner.tick())
    assert env.store.get(b["id"])["state"] == BLOCKED_REAL and any("bukan demo" in p for p in env.pushes)
    with pytest.raises(BotError) as e:
        env.runner.start_bot(b["id"])
    assert e.value.status == 403
    env.runner.delete(b["id"])
    assert env.store.get(b["id"]) is None


def test_close_positions_tidak_terpengaruh_kill_dan_tercatat_milik_bot(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.position(5001, cid)
    env.runner.set_killed(True)
    res = run(env.runner.close_positions(b["id"]))
    assert len(res["sent"]) == 1
    _, ccid, kind, req = env.submitted[-1]
    assert kind == "close" and req["ticket"] == 5001 and env.store.owner(ccid) == b["id"]


def test_delete_ditolak_bila_ada_posisi_terbuka(env):
    b = env.bot()
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.position(5001, cid)
    with pytest.raises(BotError) as e:
        env.runner.delete(b["id"])
    assert e.value.status == 409
    env.snaps[("positions", "demo1")]["items"].clear()
    env.runner.delete(b["id"])


def test_event_dibatasi(env, monkeypatch):
    import forge.bots as bots_mod
    monkeypatch.setattr(bots_mod, "EVENT_KEEP", 20)
    b = env.bot()
    for i in range(50):
        env.store.add_event(b["id"], "x", {"i": i})
    evs = env.store.events(b["id"], 500)
    assert len(evs) == 20 and evs[0]["detail"]["i"] == 49


def test_create_akun_non_demo_403_dan_batas_keras(env):
    for acc in ("real1", "cont1"):
        with pytest.raises(BotError) as e:
            env.runner.create({"strategy": "sma_cross", "account_id": acc, "symbol": "XAUUSD", "tf": "M5"})
        assert e.value.status == 403
    for bad in ({"risk_pct": 5.1}, {"daily_loss_pct": 10.1}, {"max_positions": 11}, {"lot_max": 1.5}, {"foo": 1}):
        with pytest.raises(BotError) as e:
            env.runner.create({"strategy": "sma_cross", "account_id": "demo1", "symbol": "XAUUSD", "tf": "M5", "limits": bad})
        assert e.value.status == 422
    ok = env.runner.create({"strategy": "sma_cross", "account_id": "demo1", "symbol": "XAUUSD", "tf": "M5",
                            "limits": {"risk_pct": 5, "daily_loss_pct": 10, "max_positions": 10, "lot_max": 1.0}})
    assert ok["limits"]["max_positions"] == 10


# ---------- route API (T6-3) ----------
from test_trade_api import H, make_env, wait_ready, PASSWORD  # noqa: E402


@pytest.fixture
def api(tmp_path):
    client, handles = make_env(tmp_path, {"demo1": 0, "real1": 2})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        wait_ready(client)
        yield client, handles


NEW = {"strategy": "sma_cross", "account_id": "demo1", "symbol": "XAUUSD", "tf": "M5"}


@pytest.mark.parametrize("method,path", [("get", "/api/bots"), ("post", "/api/bots"), ("get", "/api/bots/kill"),
                                         ("put", "/api/bots/kill"), ("put", "/api/bots/x"), ("delete", "/api/bots/x"),
                                         ("post", "/api/bots/x/start"), ("post", "/api/bots/x/pause"),
                                         ("get", "/api/bots/x/events"), ("post", "/api/bots/x/close-positions")])
def test_route_bot_wajib_sesi(tmp_path, method, path):
    client, _ = make_env(tmp_path, {"demo1": 0})
    with client:
        assert client.request(method.upper(), path, json={}, headers=H).status_code == 401


@pytest.mark.parametrize("method,path", [("post", "/api/bots"), ("put", "/api/bots/kill"), ("put", "/api/bots/x"),
                                         ("delete", "/api/bots/x"), ("post", "/api/bots/x/start"),
                                         ("post", "/api/bots/x/pause"), ("post", "/api/bots/x/close-positions")])
def test_route_bot_mengubah_wajib_csrf(api, method, path):
    client, _ = api
    assert client.request(method.upper(), path, json=NEW).status_code == 403
    assert client.request(method.upper(), path, json=NEW, headers={"X-Forge": "0"}).status_code == 403
    assert client.get("/api/bots").json()["bots"] == []


def test_route_buat_mulai_jeda_event_hapus(api):
    client, _ = api
    r = client.post("/api/bots", json=NEW, headers=H)
    assert r.status_code == 200
    bot = r.json()["bot"]
    assert bot["state"] == "STOPPED" and bot["limits"]["lot_max"] == 0.1
    bid = bot["id"]
    listing = client.get("/api/bots").json()
    assert listing["killed"] is False and listing["defaults"]["limits"]["risk_pct"] == 1.0
    assert listing["defaults"]["strategies"]["sma_cross"]["fast"] == 9
    assert client.post(f"/api/bots/{bid}/start", headers=H, json={}).json()["bot"]["state"] == "RUNNING"
    assert client.post(f"/api/bots/{bid}/start", headers=H, json={}).status_code == 409
    assert client.post(f"/api/bots/{bid}/pause", headers=H, json={}).json()["bot"]["state"] == "PAUSED"
    upd = client.put(f"/api/bots/{bid}", headers=H, json={"limits": {"risk_pct": 2}, "params": {"fast": 5}}).json()["bot"]
    assert upd["limits"]["risk_pct"] == 2.0 and upd["limits"]["lot_max"] == 0.1 and upd["params"]["fast"] == 5
    assert client.put(f"/api/bots/{bid}", headers=H, json={"limits": {"risk_pct": 6}}).status_code == 422
    evs = client.get(f"/api/bots/{bid}/events").json()["events"]
    assert [e["kind"] for e in evs][:3] == ["config_changed", "paused", "started"]
    assert client.get("/api/bots/nope/events").status_code == 404
    assert client.delete(f"/api/bots/{bid}", headers=H).json() == {"deleted": True}
    assert client.get("/api/bots").json()["bots"] == []


def test_route_buat_bot_akun_non_demo_403(api):
    client, _ = api
    r = client.post("/api/bots", json={**NEW, "account_id": "real1"}, headers=H)
    assert r.status_code == 403
    assert client.get("/api/bots").json()["bots"] == []
    assert client.post("/api/bots", json={**NEW, "account_id": "nope"}, headers=H).status_code == 404
    assert client.post("/api/bots", json={**NEW, "tf": "X7"}, headers=H).status_code == 422
    assert client.post("/api/bots", json={**NEW, "strategy": "x"}, headers=H).status_code == 422
    assert client.post("/api/bots", json={**NEW, "limits": {"daily_loss_pct": 11}}, headers=H).status_code == 422


def test_route_kill_switch(api):
    client, _ = api
    assert client.get("/api/bots/kill").json() == {"killed": False}
    assert client.put("/api/bots/kill", json={"killed": "ya"}, headers=H).status_code == 422
    assert client.put("/api/bots/kill", json={"killed": True}, headers=H).json() == {"killed": True}
    assert client.get("/api/bots").json()["killed"] is True
    assert client.put("/api/bots/kill", json={"killed": False}, headers=H).json() == {"killed": False}


def test_route_delete_ditolak_bila_ada_posisi_terbuka(api):
    client, _ = api
    bid = client.post("/api/bots", json=NEW, headers=H).json()["bot"]["id"]
    runner = client.app.state.bots
    runner.store.add_command("ownedcmd", bid)
    runner.cmds.create("ownedcmd", "demo1", "open", {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1,
                                                     "sl": 1.0}, 1)
    runner.snapshots[("positions", "demo1")] = {"items": [
        {"ticket": 42, "symbol": "XAUUSD", "side": "buy", "volume": 0.1, "price_open": 1, "price_current": 1, "sl": 0,
         "tp": 0, "swap": 0, "profit": 0, "comment": "td:ownedcmd"}]}
    r = client.delete(f"/api/bots/{bid}", headers=H)
    assert r.status_code == 409 and len(client.get("/api/bots").json()["bots"]) == 1
    runner.snapshots[("positions", "demo1")] = {"items": []}
    assert client.delete(f"/api/bots/{bid}", headers=H).status_code == 409          # perintah masih QUEUED (dalam perjalanan)
    runner.cmds.finish("ownedcmd", Outcome("REJECTED", "x"), 2, resolved_by="test", from_statuses=("QUEUED",))
    assert client.delete(f"/api/bots/{bid}", headers=H).status_code == 200


def test_integrasi_intent_lewat_submit_command_sampai_fake_mt5(api):
    """Bot → rem → submit_command asli → worker → FakeMT5, jalur yang sama dengan order manual."""
    client, handles = api
    bid = client.post("/api/bots", json={**NEW, "limits": {"lot_max": 0.1}}, headers=H).json()["bot"]["id"]
    runner = client.app.state.bots
    client.post(f"/api/bots/{bid}/start", headers=H, json={})
    sym = client.get("/api/symbol-info?account_id=demo1&symbol=XAUUSD").json()
    runner.snapshots[("account", "demo1")] = {"equity": 100_000.0}   # harness tanpa loop snapshot worker
    runner.registry.save_offset("demo1", 0)                            # offset server dikenal
    sl = round(float(sym["bid"]) - 5.0, 2)
    client.portal.call(runner.handle_intent, bid, Intent("buy", sl=sl, lot=0.01))
    last = runner.store.events(bid, 1)[0]
    assert last["kind"] == "order_sent", last
    cid = last["detail"]["client_id"]
    assert runner.store.owner(cid) == bid and len(handles["demo1"].fake.sent) == 1


def test_t17_3_bot_tf_kustom_diterima(api):
    client, _ = api
    r = client.post("/api/bots", json={**NEW, "tf": "M45"}, headers=H)
    assert r.status_code == 200, r.text
    assert r.json()["bot"]["tf"] == "M45"
