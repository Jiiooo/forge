import pytest

from tradedesk.protocol import AccountSpec, Heartbeat, State, Subscribe
from tradedesk.supervisor import AccountSupervisor, BACKOFF_S

SPEC = AccountSpec(id="ex1", broker="Exness", login=1001, server="Demo-Server", terminal_path="t.exe")


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


class FakeHandle:
    def __init__(self) -> None:
        self.is_alive = True
        self.killed = False
        self.sent: list = []

    def alive(self) -> bool:
        return self.is_alive and not self.killed

    def kill(self) -> None:
        self.killed = True

    def send(self, cmd) -> None:
        self.sent.append(cmd)


def make():
    clock = Clock()
    handles: list[FakeHandle] = []

    def spawn(spec):
        h = FakeHandle()
        handles.append(h)
        return h

    acc = AccountSupervisor(SPEC, spawn, now=clock)
    acc.start()
    return acc, clock, handles


def hb(state=State.HEALTHY):
    return Heartbeat(account_id="ex1", ts_ms=0, state=state)


def crash_and_wait(acc, clock, handles):
    handles[-1].is_alive = False
    acc.tick()
    assert acc.state in (State.RESTARTING, State.FAILED)
    if acc.state == State.RESTARTING:
        clock.t = acc.next_restart_at
        acc.tick()


def test_supervisor_backoff():
    acc, clock, handles = make()
    delays = []
    for _ in range(5):
        handles[-1].is_alive = False
        acc.tick()
        assert acc.state == State.RESTARTING
        delays.append(acc.next_restart_at - clock.t)
        clock.t = acc.next_restart_at - 0.1
        acc.tick()
        assert len(handles) == len(delays)  # belum restart sebelum jeda habis
        clock.t += 0.1
        acc.tick()
        assert acc.state == State.STARTING
    assert delays == list(BACKOFF_S[:5])


def test_supervisor_failed_state():
    acc, clock, handles = make()
    for _ in range(5):
        crash_and_wait(acc, clock, handles)
    handles[-1].is_alive = False
    acc.tick()
    assert acc.state == State.FAILED
    assert "Coba lagi" in acc.detail
    clock.t += 3600
    acc.tick()
    assert acc.state == State.FAILED and len(handles) == 6  # tidak ada spawn baru
    acc.retry()
    assert acc.state == State.STARTING and len(handles) == 7


def test_heartbeat_timeout_triggers_restart():
    acc, clock, handles = make()
    acc.on_heartbeat(hb())
    clock.t += 5.5
    acc.tick()
    assert acc.state == State.RESTARTING and handles[0].killed
    assert "Heartbeat hilang" in acc.detail


def test_window_and_stable_reset():
    acc, clock, handles = make()
    for _ in range(3):
        crash_and_wait(acc, clock, handles)
    acc.on_heartbeat(hb())
    clock.t += 601
    acc.on_heartbeat(hb())
    acc.tick()
    assert len(acc.restart_times) == 0  # stabil 10 menit -> hitungan reset
    crash_and_wait(acc, clock, handles)
    assert acc.next_restart_at is None or acc.state == State.STARTING


def test_needs_login_and_mismatch_do_not_restart():
    for state in (State.NEEDS_LOGIN, State.IDENTITY_MISMATCH):
        acc, clock, handles = make()
        acc.on_heartbeat(hb(state))
        assert acc.state == state and handles[0].killed
        clock.t += 3600
        acc.tick()
        assert acc.state == state and len(handles) == 1


def test_degraded_while_alive_does_not_restart():
    acc, clock, handles = make()
    acc.on_heartbeat(hb(State.DEGRADED))
    clock.t += 2
    acc.tick()
    assert acc.state == State.DEGRADED and len(handles) == 1


def test_resubscribe_after_restart():
    import asyncio

    from tradedesk.supervisor import Supervisor

    handles: list[FakeHandle] = []

    def spawn(spec):
        h = FakeHandle()
        handles.append(h)
        return h

    async def run():
        sup = Supervisor([SPEC], on_event=lambda e: None, spawn=spawn)
        for acc in sup.accounts.values():
            acc.start()
        sup.subscribe("ex1", "XAUUSD", "M1")
        sup.subscribe("ex1", "XAUUSD", "M1")  # refcount: hanya satu Subscribe
        assert handles[0].sent == [Subscribe("XAUUSD", "M1")]
        sup.retry("ex1")
        assert handles[1].sent == [Subscribe("XAUUSD", "M1")]
        sup.unsubscribe("ex1", "XAUUSD", "M1")
        assert len(handles[1].sent) == 1
        sup.unsubscribe("ex1", "XAUUSD", "M1")
        assert len(handles[1].sent) == 2

    asyncio.run(run())


# ---------- Tahap 2 (T2) ----------
def test_busy_until_prevents_restart_during_order_send_but_not_forever():
    acc, clock, handles = make()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, busy_until_ms=30_000))
    clock.t += 20
    acc.tick()
    assert acc.state == State.HEALTHY and not handles[0].killed   # order_send berjalan 20 dtk: ditunggu
    clock.t += 10.5
    acc.tick()
    assert acc.state == State.RESTARTING and handles[0].killed     # lewat 30 dtk: tetap di-restart


def test_busy_grace_is_capped_and_cleared_by_normal_heartbeat():
    acc, clock, handles = make()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, busy_until_ms=600_000))
    assert acc.busy_deadline == clock.t + 30          # jam worker yang aneh tidak bisa menahan lebih dari 30 dtk
    acc.on_heartbeat(hb())
    assert acc.busy_deadline is None
    clock.t += 5.5
    acc.tick()
    assert acc.state == State.RESTARTING


def make_trading_supervisor(tmp_path):
    from tradedesk.orders import CommandStore
    from tradedesk.supervisor import Supervisor

    handles: list[FakeHandle] = []

    def spawn(spec):
        h = FakeHandle()
        handles.append(h)
        return h

    events: list = []
    store = CommandStore(tmp_path / "td.db")
    now = {"ms": 1_792_000_000_000}
    sup = Supervisor([SPEC], on_event=events.append, spawn=spawn, store=store, now_ms=lambda: now["ms"])
    return sup, store, handles, events, now


def test_restart_marks_queued_not_executed_and_reconciles_sending(tmp_path):
    from tradedesk.protocol import Reconcile

    sup, store, handles, events, now = make_trading_supervisor(tmp_path)
    req = {"symbol": "XAUUSD", "side": "buy", "type": "market", "volume": 0.1}
    store.create("aaaa1111", "ex1", "open", req, now["ms"])
    store.create("bbbb2222", "ex1", "open", req, now["ms"])
    assert store.start_sending("aaaa1111", now["ms"] + 1)    # worker lama sempat mulai mengirim yang ini
    sup.accounts["ex1"].start()
    assert store.get("bbbb2222")["status"] == "NOT_EXECUTED"
    assert store.get("aaaa1111")["status"] == "SENDING"       # tidak dikirim ulang; dicocokkan worker baru
    assert any(isinstance(c, Reconcile) for c in handles[-1].sent)
    assert {"type": "command", "account_id": "ex1", "client_id": "bbbb2222", "status": "NOT_EXECUTED"} in events


def test_sweep_expires_old_queued_commands(tmp_path):
    from tradedesk.orders import EXPIRY_MS

    sup, store, handles, events, now = make_trading_supervisor(tmp_path)
    sup.accounts["ex1"].start()
    store.create("cccc3333", "ex1", "open", {"symbol": "XAUUSD"}, now["ms"])
    sup.sweep_expired()
    assert store.get("cccc3333")["status"] == "QUEUED"
    now["ms"] += EXPIRY_MS
    sup.sweep_expired()
    assert store.get("cccc3333")["status"] == "NOT_EXECUTED"


@pytest.mark.parametrize("trade_mode,blocked", [(None, "belum diketahui"), ("demo", None), ("real", "REAL"),
                                                ("contest", "CONTEST"), ("unknown", "UNKNOWN")])
def test_trade_block_reason_first_layer(tmp_path, trade_mode, blocked):
    sup, store, handles, events, now = make_trading_supervisor(tmp_path)
    acc = sup.accounts["ex1"]
    acc.start()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, trade_mode=trade_mode))
    reason = sup.trade_block_reason("ex1")
    assert (reason is None) if blocked is None else (blocked in reason)


def test_trade_blocked_when_not_healthy_or_unknown_account(tmp_path):
    from tradedesk.protocol import ExecuteCommand

    sup, store, handles, events, now = make_trading_supervisor(tmp_path)
    assert "tidak dikenal" in sup.trade_block_reason("nope")
    acc = sup.accounts["ex1"]
    acc.start()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.NEEDS_LOGIN, trade_mode="demo"))
    assert "tidak siap" in sup.trade_block_reason("ex1")
    sup2, *_ = make_trading_supervisor(tmp_path / "b")
    sup2.accounts["ex1"].start()
    sup2.accounts["ex1"].on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, trade_mode="demo"))
    sup2.submit("ex1", "dddd4444")
    assert sup2.accounts["ex1"].handle.sent[-1] == ExecuteCommand("dddd4444")


def test_trade_mode_forgotten_after_restart(tmp_path):
    """Setelah restart, mode akun harus dibaca ulang dari heartbeat worker baru (terminal bisa pindah akun)."""
    sup, store, handles, events, now = make_trading_supervisor(tmp_path)
    acc = sup.accounts["ex1"]
    acc.start()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, trade_mode="demo"))
    acc.retry()
    acc.state = State.HEALTHY
    assert "belum diketahui" in sup.trade_block_reason("ex1")


# ---------- T7A-3: tambah / lepas akun saat jalan ----------
import asyncio

from tradedesk.protocol import Reply
from tradedesk.supervisor import Supervisor


def make_sup(ids=("a1", "a2")):
    handles: dict[str, FakeHandle] = {}

    def spawn(spec):
        handles[spec.id] = FakeHandle()
        return handles[spec.id]

    specs = [AccountSpec(id=i, broker="B", login=100 + n, server="S", terminal_path=f"{i}.exe") for n, i in enumerate(ids)]
    sup = Supervisor(specs, on_event=lambda e: None, spawn=spawn)
    for acc in sup.accounts.values():
        acc.start()
    return sup, handles


def test_add_account_starts_only_the_new_worker():
    sup, handles = make_sup()
    old = dict(handles)
    sup.add_account(AccountSpec(id="a3", broker="B", login=300, server="S", terminal_path="a3.exe"))
    assert set(sup.accounts) == {"a1", "a2", "a3"} and sup.subs["a3"] == {}
    assert handles["a3"] is not old.get("a3") and handles["a1"] is old["a1"] and handles["a2"] is old["a2"]
    assert not handles["a1"].killed and not handles["a2"].killed and handles["a1"].sent == []
    with pytest.raises(ValueError):
        sup.add_account(AccountSpec(id="a3", broker="B", login=300, server="S", terminal_path="x.exe"))


def test_remove_account_stops_only_that_account_and_forgets_state():
    sup, handles = make_sup()
    sup.subscribe("a2", "XAUUSD", "M1")
    sup._symbols_cache["a2"] = (0.0, None)
    sup._last_health["a2"] = {}
    sup.remove_account("a2")
    assert set(sup.accounts) == {"a1"} and "a2" not in sup.subs and "a2" not in sup._symbols_cache
    assert "a2" not in sup._last_health
    assert handles["a2"].killed and any(type(c).__name__ == "Shutdown" for c in handles["a2"].sent)
    assert not handles["a1"].killed and handles["a1"].sent == []
    sup.unsubscribe("a2", "XAUUSD", "M1")   # klien WS lama melepas langganan: tidak boleh melempar
    with pytest.raises(KeyError):
        sup.remove_account("a2")


def test_remove_account_resolves_its_pending_requests_only():
    sup, _ = make_sup()

    async def go():
        loop = asyncio.get_running_loop()
        f1, f2 = loop.create_future(), loop.create_future()
        sup.pending.update(r1=f1, r2=f2)
        sup.pending_owner.update(r1="a2", r2="a1")
        sup.remove_account("a2")
        assert f1.done() and isinstance(f1.result(), Reply) and not f1.result().ok and "dihapus" in f1.result().error
        assert not f2.done() and "r2" in sup.pending
    asyncio.run(go())
