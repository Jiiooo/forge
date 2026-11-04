"""T8C-0: Intent(action="close"): jalur close sama dengan close_positions; rem buka tidak menghalangi; kunci real di submit bersama."""
from __future__ import annotations

from test_bots import SMALL, Env, env, intent_result, run  # noqa: F401  (fixture env)

from tradedesk.api import CommandRejected
from tradedesk.strategies import Context, Intent

CLOSE_BUY = Intent(action="close", side="buy", sl=None)


def open_pos(env, b, ticket=5001, side="buy"):
    run(env.runner.handle_intent(b["id"], SMALL))
    cid = env.submitted[-1][1]
    env.fill(cid, ticket)
    env.position(ticket, cid, side=side)
    return cid


def test_close_mengirim_submit_kind_close_untuk_posisi_bot(env):
    b = env.bot()
    open_pos(env, b)
    run(env.runner.handle_intent(b["id"], CLOSE_BUY))
    _, ccid, kind, req = env.submitted[-1]
    assert kind == "close" and req["ticket"] == 5001 and req["side"] == "buy" and env.store.owner(ccid) == b["id"]
    ev = env.store.events(b["id"], 1)[0]
    assert ev["kind"] == "close_intent" and ev["detail"]["sent"] == 1


def test_close_hanya_sisi_yang_diminta(env):
    b = env.bot()
    open_pos(env, b, 5001, "sell")
    n = len(env.submitted)
    run(env.runner.handle_intent(b["id"], CLOSE_BUY))
    assert len(env.submitted) == n


def test_close_tetap_jalan_saat_posisi_maks_dan_halt(env):
    b = env.bot(limits={"max_positions": 1})
    open_pos(env, b)
    # rem buka menolak (posisi maks) ...
    assert intent_result(env, b)["detail"]["code"] == "positions"
    # ... tetapi close jalan
    run(env.runner.handle_intent(b["id"], CLOSE_BUY))
    assert env.submitted[-1][2] == "close"
    from tradedesk.bots import HALTED
    env.store.set_state(b["id"], HALTED, "rugi harian")
    n = len(env.submitted)
    run(env.runner.handle_intent(b["id"], CLOSE_BUY))
    assert len(env.submitted) == n + 1 and env.submitted[-1][2] == "close"


def test_close_tidak_terpengaruh_kill(env):
    b = env.bot()
    open_pos(env, b)
    env.runner.set_killed(True)
    run(env.runner.handle_intent(b["id"], CLOSE_BUY))
    assert env.submitted[-1][2] == "close"


def test_close_ditolak_kunci_real_di_submit(env):
    b = env.bot(acc="real1")
    env.snaps[("positions", "real1")] = {"items": [{"ticket": 9, "symbol": "XAUUSD", "side": "buy", "volume": 0.1,
                                                    "price_open": 1, "price_current": 1, "sl": 0, "tp": 0, "swap": 0,
                                                    "profit": 0, "comment": "td:abc12345"}]}
    env.store.add_command("abc12345", b["id"])
    env.cmds.create("abc12345", "real1", "open", {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1}, env.now)
    env.reject_with = CommandRejected(403, "akun REAL diblokir")      # submit_command bersama menolak lewat trade_block_reason
    run(env.runner.handle_intent(b["id"], CLOSE_BUY))
    ev = env.store.events(b["id"], 1)[0]
    assert ev["kind"] == "close_intent" and ev["detail"]["sent"] == 0 and "diblokir" in ev["detail"]["failed"][0]["error"]


def test_open_lama_tidak_berubah(env):
    b = env.bot()
    assert Intent("buy", sl=1.0).action == "open"
    assert intent_result(env, b)["kind"] == "order_sent"
    assert env.submitted[-1][2] == "open"


def test_evaluate_mencatat_konflik_dan_menjalankan_close(env):
    from tradedesk.strategies import indicator_rules  # noqa: F401
    b = env.store.create("indicator_rules", "demo1", "XAUUSD", "M5", {
        "entry_buy": [{"type": "MT5_MA", "inputs": {"period": 2}, "buffer": "MA", "op": "above_value", "value": 50}],
        "entry_sell": [{"type": "MT5_MA", "inputs": {"period": 2}, "buffer": "MA", "op": "below_value", "value": 500}],
        "sl": {"kind": "price", "dist": 5}}, {"lot_max": 0.1, "risk_pct": 1.0, "daily_loss_pct": 3.0, "max_positions": 3})
    env.store.set_state(b["id"], "RUNNING", "")
    key = ("demo1", "XAUUSD", "M5")
    bars = [{"t": i * 300_000, "o": 100, "h": 101, "l": 99, "c": 100.0, "v": 1} for i in range(320)]
    env.runner.hist[key] = {"bars": bars, "cur": None}
    run(env.runner._evaluate(key))
    assert env.store.events(b["id"], 1)[0]["kind"] == "signal_conflict" and env.submitted == []
