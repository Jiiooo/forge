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
