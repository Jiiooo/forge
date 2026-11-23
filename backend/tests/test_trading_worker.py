"""Tes eksekusi perintah di worker (Tahap 2 T2): kirim sekali, blokir non-demo, hasil ambigu → rekonsiliasi,
heartbeat busy_until (D5), snapshot akun/posisi/order."""
from __future__ import annotations

import pytest
from fake_mt5 import FakeMT5

from forge import orders as o
from forge.orders import CommandStore
from forge.protocol import (
    AccountSnapshot, CommandUpdate, ExecuteCommand, Heartbeat, Orders, Positions, Reconcile, State,
)
from forge.worker import BUSY_GRACE_S, WorkerCore
from test_worker import SPEC, Clock

BUY = {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1, "sl": 4100.0, "tp": 4300.0}


def make(tmp_path, *, trade_mode: int = 0, **fake_kw):
    clock = Clock()
    fake = FakeMT5(now_fn=clock, trade_mode=trade_mode, **fake_kw)

    store = CommandStore(tmp_path / "td.db")
    events: list = []
    core = WorkerCore(SPEC, fake, events.append, now=clock, sleep=clock.sleep, store=store)
    assert core.start() == State.HEALTHY
    return core, fake, store, events, clock


def queue_cmd(store, clock, cid="abcd1234", req=None, kind="open"):
    store.create(cid, SPEC.id, kind, req or BUY, int(clock() * 1000))
    return cid


def status(store, cid="abcd1234"):
    return store.get(cid)["status"]


def updates(events):
    return [(e.client_id, e.status) for e in events if isinstance(e, CommandUpdate)]


def run_for(core, clock, seconds: float, step: float = 0.5):
    end = clock.t + seconds
    while clock.t < end:
        clock.t += step
        core.poll()


def test_market_order_sent_once_with_td_comment(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert len(fake.sent) == 1
    req = fake.sent[0]
    assert (req["comment"], req["magic"], req["type_filling"], req["price"]) == ("td:abcd1234", o.TRADEDESK_MAGIC, 1,
                                                                                 fake.positions[0].price_open)
    row = store.get("abcd1234")
    assert (row["status"], row["resolved_by"], row["filled_volume"]) == ("FILLED", "worker", 0.1)
    assert updates(events) == [("abcd1234", "SENDING"), ("abcd1234", "FILLED")]
    core.handle(ExecuteCommand("abcd1234"))   # perintah yang sama lagi: tidak pernah dikirim ulang
    assert len(fake.sent) == 1


@pytest.mark.parametrize("mode,label", [(2, "REAL"), (1, "CONTEST")])
def test_non_demo_account_rejected_without_order_send(tmp_path, mode, label):
    core, fake, store, events, clock = make(tmp_path, trade_mode=mode)
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert getattr(fake, "sent", []) == []
    row = store.get("abcd1234")
    assert row["status"] == "REJECTED" and label in row["retcode_text"] and row["send_started_at"] is None


def test_identity_change_before_send_is_rejected(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.login = 9999   # terminal pindah akun setelah start
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert getattr(fake, "sent", []) == [] and status(store) == "REJECTED"
    assert core.state == State.IDENTITY_MISMATCH


def test_expired_or_not_queued_commands_are_never_sent(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    queue_cmd(store, clock)
    clock.t += o.EXPIRY_MS / 1000 + 1
    core.handle(ExecuteCommand("abcd1234"))
    assert getattr(fake, "sent", []) == [] and status(store) == "QUEUED"  # supervisor yang menandai NOT_EXECUTED
    queue_cmd(store, clock, "bbbb2222")
    store.mark_queued_not_executed(SPEC.id, int(clock() * 1000), expired_only=False)
    core.handle(ExecuteCommand("bbbb2222"))
    assert getattr(fake, "sent", []) == []


def test_busy_heartbeat_sent_before_order_send_and_cleared_after(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    seen: list = []
    real_send = fake.order_send

    def spy(request):
        hbs = [e for e in events if isinstance(e, Heartbeat)]
        seen.append(hbs[-1].busy_until_ms if hbs else None)
        return real_send(request)

    fake.order_send = spy
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert seen == [int((clock() + BUSY_GRACE_S) * 1000)]
    last_hb = [e for e in events if isinstance(e, Heartbeat)][-1]
    assert last_hb.busy_until_ms is None and core.busy_until is None


@pytest.mark.parametrize("send_mode", ["none", "raise", "timeout"])
def test_ambiguous_result_stays_sending_then_reconciles_by_comment(tmp_path, send_mode):
    core, fake, store, events, clock = make(tmp_path)
    fake.send_mode = send_mode
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    row = store.get("abcd1234")
    assert row["status"] == "SENDING"   # bukan REJECTED (R3-2)
    if send_mode != "timeout":
        assert row["last_error"]
    run_for(core, clock, 1.0)
    row = store.get("abcd1234")
    assert (row["status"], row["resolved_by"]) == ("FILLED", "reconcile")
    assert row["order_ticket"] == fake.positions[0].ticket
    assert len(fake.sent) == 1


def test_lost_order_becomes_unknown_after_last_retry(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.send_mode = "lost"
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    run_for(core, clock, 29.0)
    assert status(store) == "SENDING"
    run_for(core, clock, 2.0)
    row = store.get("abcd1234")
    assert (row["status"], row["resolved_by"], row["candidates"]) == ("UNKNOWN", "reconcile", [])
    assert ("abcd1234", "UNKNOWN") in updates(events)
    assert len(fake.sent) == 1   # tidak pernah dikirim ulang


@pytest.mark.parametrize("offset_known", [True, False])
def test_replaced_comment_gives_candidates_not_final_status(tmp_path, offset_known):
    core, fake, store, events, clock = make(tmp_path)
    if offset_known:
        core.offset_s, core.offset_known = fake.offset_s, True
    fake.send_mode, fake.replace_comment = "none", True
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    run_for(core, clock, 31.0)
    row = store.get("abcd1234")
    assert row["status"] == "UNKNOWN"
    # D4: tanpa offset, langkah 3 (cocok waktu) dilewati, jadi tidak ada kandidat
    expected = [fake.positions[0].ticket] if offset_known else []
    assert [c["ticket"] for c in row["candidates"]] == expected


def test_partial_and_reject(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.send_mode = "partial"
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    row = store.get("abcd1234")
    assert (row["status"], row["filled_volume"]) == ("FILLED", 0.05) and "sebagian" in row["retcode_text"]
    fake.send_mode = "reject"
    core.handle(ExecuteCommand(queue_cmd(store, clock, "bbbb2222")))
    row = store.get("bbbb2222")
    assert (row["status"], row["retcode"], row["retcode_text"]) == ("REJECTED", 10019, "Margin tidak cukup")


def test_price_off_retried_with_fresh_price(tmp_path):
    """10021 (tidak ada harga) = pasti tidak tereksekusi: dikirim ulang dengan harga baru, lalu berhasil."""
    core, fake, store, events, clock = make(tmp_path)
    fake.price_off_left = 2
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    row = store.get("abcd1234")
    assert row["status"] == "FILLED" and len(fake.sent) == 3


def test_price_off_gives_up_after_retries(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.price_off_left = 99
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    row = store.get("abcd1234")
    assert (row["status"], row["retcode"]) == ("REJECTED", 10021) and len(fake.sent) == 4


def test_other_reject_not_retried(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.send_mode = "reject"
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert len(fake.sent) == 1


def test_filling_follows_symbol_bitmask(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.filling_mode = 1
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert fake.sent[0]["type_filling"] == o.ORDER_FILLING_FOK


def test_modify_close_pending_cycle(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    ticket = fake.positions[0].ticket
    core.handle(ExecuteCommand(queue_cmd(store, clock, "sltp0001", {"symbol": "XAUUSD", "side": "buy", "ticket": ticket,
                                                                   "sl": 4120.0, "tp": 4280.0}, "modify_sltp")))
    assert status(store, "sltp0001") == "DONE" and fake.positions[0].sl == 4120.0
    core.handle(ExecuteCommand(queue_cmd(store, clock, "clos0001", {"symbol": "XAUUSD", "side": "buy", "ticket": ticket,
                                                                   "volume": 0.04}, "close")))
    assert status(store, "clos0001") == "FILLED" and fake.positions[0].volume == 0.06
    lim = {"symbol": "XAUUSD", "side": "buy", "type": "limit", "volume": 0.1, "price": 4000.0, "sl": 3900.0, "tp": 0}
    core.handle(ExecuteCommand(queue_cmd(store, clock, "pend0001", lim)))
    assert status(store, "pend0001") == "PLACED"
    pend = fake.orders[0].ticket
    core.handle(ExecuteCommand(queue_cmd(store, clock, "canc0001", {"symbol": "XAUUSD", "ticket": pend},
                                         "cancel_pending")))
    assert status(store, "canc0001") == "DONE" and fake.orders == []


def test_reconcile_after_restart_finds_order_of_dead_worker(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    fake.send_mode = "none"
    core.handle(ExecuteCommand(queue_cmd(store, clock)))   # worker lama "mati" sebelum rekonsiliasi
    assert status(store) == "SENDING"
    events2: list = []
    core2 = WorkerCore(SPEC, fake, events2.append, now=clock, sleep=clock.sleep, store=CommandStore(tmp_path / "td.db"))
    core2.start()
    core2.handle(Reconcile())
    core2.poll()   # rekonsiliasi pertama langsung (jadwal 0 dtk)
    assert status(store) == "FILLED" and updates(events2) == [("abcd1234", "FILLED")]


def test_snapshot_only_emitted_on_change(tmp_path):
    core, fake, store, events, clock = make(tmp_path)
    run_for(core, clock, 2.0)
    kinds = [type(e) for e in events if isinstance(e, (AccountSnapshot, Positions, Orders))]
    assert kinds == [AccountSnapshot, Positions, Orders]
    core.handle(ExecuteCommand(queue_cmd(store, clock)))
    core.poll()   # snapshot langsung setelah order
    pos = [e for e in events if isinstance(e, Positions)]
    assert len(pos) == 2 and pos[-1].items[0]["side"] == "buy" and pos[-1].items[0]["comment"] == "td:abcd1234"
    assert pos[-1].items[0]["time_ms"] == core.to_utc_ms(fake.positions[0].time_msc)


def test_crash_hook_only_after_sending(tmp_path, monkeypatch):
    core, fake, store, events, clock = make(tmp_path)
    core.crash_after_sending = True

    def fake_exit(code):
        raise SystemExit(code)

    monkeypatch.setattr("forge.worker.os._exit", fake_exit)
    with pytest.raises(SystemExit):
        core.handle(ExecuteCommand(queue_cmd(store, clock)))
    assert status(store) == "SENDING" and getattr(fake, "sent", []) == []


def test_worker_without_store_ignores_trading(tmp_path):
    clock = Clock()
    fake = FakeMT5(now_fn=clock)
    events: list = []
    core = WorkerCore(SPEC, fake, events.append, now=clock, sleep=clock.sleep)
    core.start()
    core.handle(ExecuteCommand("abcd1234"))
    run_for(core, clock, 1.0)
    assert not [e for e in events if isinstance(e, (AccountSnapshot, Positions, Orders, CommandUpdate))]
