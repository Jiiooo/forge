"""T6-3: rem bot 4.1–4.8, satu baris per rem (tolak + izinkan) dan akun real/contest → 0 perintah, BLOCKED_REAL."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from test_bots import BUY, SMALL, Env, T0, run  # noqa: F401
from tradedesk.bots import BLOCKED_REAL, HALTED, PAUSED, RUNNING
from tradedesk.strategies import Intent


@pytest.fixture
def env(tmp_path):
    return Env(tmp_path)


def go(env, bot, intent=SMALL):
    run(env.runner.handle_intent(bot["id"], intent))
    return env.store.events(bot["id"], 1)[0]


def rejected(ev, code):
    return ev["kind"] == "rejected" and ev["detail"]["code"] == code


def test_rem1_kill_switch(env):
    b = env.bot()
    env.reg.set_setting("bot:kill", True)
    assert rejected(go(env, b), "kill") and env.submitted == []
    env.reg.set_setting("bot:kill", False)
    assert go(env, b)["kind"] == "order_sent" and len(env.submitted) == 1


@pytest.mark.parametrize("acc", ["real1", "cont1"])
def test_rem2_akun_non_demo_nol_perintah_blocked_real(env, acc):
    b = env.bot(acc=acc)
    assert rejected(go(env, b), "not_demo")
    assert env.submitted == []
    assert env.store.get(b["id"])["state"] == BLOCKED_REAL
    assert env.pushes
    assert rejected(go(env, b), "not_demo")        # tetap 0 perintah pada upaya berikutnya
    assert env.submitted == []


def test_rem2_mode_tidak_diketahui_ditolak(env):
    b = env.bot()
    env.sup.accounts["demo1"].last_heartbeat = None
    assert rejected(go(env, b), "mode_unknown") and env.submitted == []


@pytest.mark.parametrize("state", ["STOPPED", PAUSED, "PAUSED_UNCERTAIN", HALTED])
def test_rem3_state_bukan_running_ditolak(env, state):
    b = env.bot(state=state)
    assert rejected(go(env, b), "not_running") and env.submitted == []
    env.store.set_state(b["id"], RUNNING, "")
    assert go(env, b)["kind"] == "order_sent"


@pytest.mark.parametrize("sl", [None, 0, -1.0])
def test_rem4_tanpa_sl_ditolak(env, sl):
    b = env.bot()
    assert rejected(go(env, b, Intent("buy", sl=sl, lot=0.05)), "no_sl") and env.submitted == []


def test_rem4_sl_sisi_salah_ditolak_dan_sl_benar_lolos(env):
    b = env.bot()
    assert rejected(go(env, b, Intent("buy", sl=101.0, lot=0.05)), "bad_sl")
    assert rejected(go(env, b, Intent("sell", sl=99.0, lot=0.05)), "bad_sl")
    assert go(env, b, Intent("sell", sl=101.2, lot=0.05))["kind"] == "order_sent"


def test_rem5_lot_di_atas_lot_maks_bot_ditolak(env):
    b = env.bot()
    assert rejected(go(env, b, Intent("buy", sl=99.0, lot=0.11)), "lot") and env.submitted == []
    assert go(env, b, Intent("buy", sl=99.0, lot=0.10))["kind"] == "order_sent"


def test_rem5_lot_di_atas_max_lot_akun_ditolak(env):
    b = env.bot(limits={"lot_max": 0.5})
    env.max_lot = 0.05
    assert rejected(go(env, b, Intent("buy", sl=99.0, lot=0.06)), "lot")
    assert go(env, b, Intent("buy", sl=99.0, lot=0.05))["kind"] == "order_sent"


def test_rem5_lot_dibulatkan_ke_step_dan_di_bawah_minimum_ditolak(env):
    b = env.bot()
    assert go(env, b, Intent("buy", sl=99.0, lot=0.056))["detail"]["lot"] == 0.05       # dibulatkan ke bawah
    assert rejected(go(env, b, Intent("buy", sl=99.0, lot=0.009)), "lot_min")


def test_rem5_risk_pct_diubah_ke_lot_lalu_dibatasi(env):
    b = env.bot()
    # risk_pct 0.5% dari $10k pada jarak 1.1 → lot 0.4545 → dibulatkan 0.45 > lot_maks 0,10 → ditolak
    assert rejected(go(env, b, BUY), "lot")
    # risk_pct kecil → lot 0.09 ≤ 0.10 lolos
    assert go(env, b, Intent("buy", sl=99.0, risk_pct=0.1))["kind"] == "order_sent"


def test_rem6_risiko_per_order_di_atas_batas_ditolak(env):
    b = env.bot(limits={"lot_max": 1.0, "risk_pct": 1.0})
    # lot 0.95 × 1.1 × 100 = $104.5 > 1% × $10.000 = $100
    assert rejected(go(env, b, Intent("buy", sl=99.0, lot=0.95)), "risk") and env.submitted == []
    # lot 0.90 → $99 ≤ $100
    assert go(env, b, Intent("buy", sl=99.0, lot=0.90))["kind"] == "order_sent"


def test_rem6_equity_tidak_ada_ditolak(env):
    b = env.bot()
    del env.snaps[("account", "demo1")]
    assert rejected(go(env, b), "no_equity")


def test_rem7_posisi_terbuka_mencapai_batas_ditolak(env):
    b = env.bot(limits={"max_positions": 2})
    for i in range(2):
        assert go(env, b)["kind"] == "order_sent"        # perintah QUEUED dihitung sebagai terbuka
    assert rejected(go(env, b), "positions") and len(env.submitted) == 2


def test_rem7_posisi_dan_order_pending_milik_bot_dihitung_milik_lain_tidak(env):
    b = env.bot(limits={"max_positions": 2})
    assert go(env, b)["kind"] == "order_sent"
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.position(5001, cid)
    env.snaps[("positions", "demo1")]["items"].append(
        {"ticket": 9999, "symbol": "XAUUSD", "side": "buy", "volume": 1, "price_open": 1, "price_current": 1, "sl": 0,
         "tp": 0, "swap": 0, "profit": 0, "comment": "manual"})                    # posisi manual: bukan milik bot
    assert go(env, b)["kind"] == "order_sent"                                       # 1 milik bot + 1 baru = 2 setelah ini
    assert rejected(go(env, b), "positions")


def test_rem8_rugi_harian_realisasi_halted_dan_push(env):
    b = env.bot()
    assert go(env, b)["kind"] == "order_sent"
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.sup.deals = [{"ticket": 7, "order": 5001, "position_id": 5001, "profit": -310.0, "swap": 0, "commission": 0,
                      "time_ms": T0, "comment": "td:" + cid}]
    env.runner.realized.clear()
    assert rejected(go(env, b), "daily_loss")                  # 3% × $10.000 = $300; −310 melewati
    assert env.store.get(b["id"])["state"] == HALTED and env.pushes
    assert len(env.submitted) == 1


def test_rem8_rugi_harian_di_bawah_batas_lolos_termasuk_floating(env):
    b = env.bot()
    assert go(env, b)["kind"] == "order_sent"
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.position(5001, cid, profit=-100.0)
    env.sup.deals = [{"ticket": 7, "order": 5001, "position_id": 5001, "profit": -150.0, "swap": 0, "commission": 0,
                      "time_ms": T0, "comment": "td:" + cid}]
    env.runner.realized.clear()                                # cache lama dibuat sebelum deal ada
    assert go(env, b)["kind"] == "order_sent"                  # −250 > −300
    env.snaps[("positions", "demo1")]["items"][0]["profit"] = -160.0     # floating −160 + realisasi −150 = −310
    assert rejected(go(env, b), "daily_loss")
    assert env.store.get(b["id"])["state"] == HALTED


def test_rem8_deal_milik_orang_lain_tidak_dihitung(env):
    b = env.bot()
    env.sup.deals = [{"ticket": 7, "order": 1, "position_id": 1, "profit": -9999.0, "swap": 0, "commission": 0,
                      "time_ms": T0, "comment": "manual"}]
    assert go(env, b)["kind"] == "order_sent"


def test_rem8_realisasi_di_cache_tidak_memanggil_history_tiap_intent(env):
    b = env.bot(limits={"max_positions": 10})
    for _ in range(4):
        assert go(env, b)["kind"] == "order_sent"
    assert len(env.sup.history_calls) == 1                     # P1: satu kali, lalu cache


def test_urutan_rem_tetap_kill_sebelum_demo(env):
    b = env.bot(acc="real1")
    env.reg.set_setting("bot:kill", True)
    assert rejected(go(env, b, Intent("buy", sl=None, lot=9)), "kill")       # kill menang atas semua rem lain
    assert env.store.get(b["id"])["state"] == RUNNING
    env.reg.set_setting("bot:kill", False)
    assert rejected(go(env, b, Intent("buy", sl=None, lot=9)), "not_demo")   # demo menang atas SL/lot
    b2 = env.bot(state=PAUSED)
    assert rejected(go(env, b2, Intent("buy", sl=None, lot=9)), "not_running")
    b3 = env.bot()
    assert rejected(go(env, b3, Intent("buy", sl=None, lot=9)), "no_sl")     # SL menang atas lot
    assert rejected(go(env, b3, Intent("buy", sl=99.0, lot=9)), "lot")       # lot menang atas risiko


def test_submit_hanya_lewat_submit_command_tanpa_mt5(env):
    """Bot tidak punya referensi ke gateway/MT5: satu-satunya efek keluar adalah panggilan submit."""
    b = env.bot()
    assert go(env, b)["kind"] == "order_sent"
    acc, cid, kind, req = env.submitted[0]
    assert (acc, kind) == ("demo1", "open") and req["type"] == "market" and req["side"] == "buy"
    assert SimpleNamespace(**req).sl == 99.0


def test_posisi_bot_lama_tetap_terhitung_walau_ada_500_perintah_lain_yang_lebih_baru(env):
    """Regresi: _owned_rows dulu hanya melihat 500 perintah terbaru akun."""
    b = env.bot(limits={"max_positions": 1})
    assert go(env, b)["kind"] == "order_sent"
    cid = env.submitted[0][1]
    env.fill(cid, 5001)
    env.position(5001, cid)
    for i in range(520):                                    # perintah manual yang lebih baru
        env.cmds.create(f"m{i:07d}", "demo1", "open", {"symbol": "XAUUSD", "side": "buy", "type": "market",
                                                       "volume": 0.01, "sl": 1.0}, env.now + 1 + i)
    assert len(env.runner.owned_positions(b)) == 1
    assert env.runner.open_count(b) == 1
    assert rejected(go(env, b), "positions")


# ---------- T6-4a: SL/TP dibulatkan ke digits ----------
def test_sl_tp_banyak_desimal_dibulatkan_ke_digits_di_request_submit(env):
    b = env.bot()
    ev = go(env, b, Intent("buy", sl=99.0123456, tp=103.0987654, lot=0.05))
    assert ev["kind"] == "order_sent"
    req = env.submitted[-1][3]
    assert req["sl"] == 99.01 and req["tp"] == 103.1


def test_sl_dibulatkan_dipakai_untuk_cek_risiko(env, monkeypatch):
    b = env.bot()
    seen = []
    orig = env.sup.calc_risk

    async def spy(*a, **kw):
        seen.append(kw.get("sl"))
        return await orig(*a, **kw)
    monkeypatch.setattr(env.sup, "calc_risk", spy)
    assert go(env, b, Intent("buy", sl=99.0049999, lot=0.05))["kind"] == "order_sent"
    assert seen and all(s == 99.0 for s in seen)


def test_sl_setelah_dibulatkan_di_sisi_salah_ditolak_bad_sl(env):
    b = env.bot()
    # bid 100.0: 99.996 lolos mentah, tetapi dibulatkan ke 100.0 → tidak di bawah bid
    assert rejected(go(env, b, Intent("buy", sl=99.996, lot=0.05)), "bad_sl") and env.submitted == []


# ---------- T6-4b: ukuran order dari batas risiko bot ----------
def test_t64b_intent_tanpa_risk_pct_memakai_limits_risk_pct(env):
    b = env.bot(limits={"lot_max": 1.0, "risk_pct": 0.5})
    calls = []
    orig = env.sup.calc_risk

    async def spy(acc, **kw):
        calls.append(kw)
        return await orig(acc, **kw)
    env.sup.calc_risk = spy
    ev = go(env, b, Intent("buy", sl=99.0))
    assert ev["kind"] == "order_sent" and calls[0]["risk_pct"] == 0.5 and calls[0]["volume"] is None
    assert ev["detail"]["lot"] == 0.45          # 0,5% × $10k / (1,1 × 100)


def test_t64b_intent_risk_pct_lebih_besar_dibatasi_limits(env):
    b = env.bot(limits={"lot_max": 1.0, "risk_pct": 0.5})
    calls = []
    orig = env.sup.calc_risk

    async def spy(acc, **kw):
        calls.append(kw)
        return await orig(acc, **kw)
    env.sup.calc_risk = spy
    assert go(env, b, Intent("buy", sl=99.0, risk_pct=3.0))["kind"] == "order_sent"
    assert calls[0]["risk_pct"] == 0.5
    go(env, b, Intent("buy", sl=99.0, risk_pct=0.1))
    assert [c["risk_pct"] for c in calls if c["risk_pct"] is not None] == [0.5, 0.1]


def test_t64b_lot_min_pesan_memuat_risiko_minimum(env):
    b = env.bot(limits={"lot_max": 1.0, "risk_pct": 0.01})      # 0,01% × $10k = $1 → lot 0,009 < 0,01
    env.sup.info = {**env.sup.info, "volume_min": 0.01}
    ev = go(env, b, Intent("buy", sl=99.0))
    assert rejected(ev, "lot_min") and "$1.10" in ev["detail"]["text"] and "0.01%" in ev["detail"]["text"]
    assert env.submitted == []


def test_t64b_bot_lama_dengan_params_risk_pct_tetap_jalan(env):
    b = env.store.create("sma_cross", "demo1", "XAUUSD", "M5", {"fast": 5, "slow": 21, "atr": 14, "sl_atr": 1.5, "tp_atr": 3.0,
                                                               "risk_pct": 0.5},
                         {"lot_max": 1.0, "risk_pct": 1.0, "daily_loss_pct": 3.0, "max_positions": 3})
    env.store.set_state(b["id"], RUNNING, "")
    cur = env.store.get(b["id"])
    assert "risk_pct" not in cur["params"] and cur["params"]["fast"] == 5
    assert go(env, cur, Intent("buy", sl=99.0))["kind"] == "order_sent"
    out = env.runner.update(b["id"], {"params": {"fast": 6}})
    assert "risk_pct" not in out["params"] and out["params"]["fast"] == 6
    import sqlite3, json
    raw = json.loads(sqlite3.connect(str(env.store.conn.execute("PRAGMA database_list").fetchone()[2])).execute(
        "SELECT params FROM bots WHERE id=?", (b["id"],)).fetchone()[0])
    assert "risk_pct" not in raw
