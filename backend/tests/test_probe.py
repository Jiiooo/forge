from pathlib import Path

from fake_mt5 import FakeMT5

from tradedesk import probe
from tradedesk.probe import ProbeCore

PATH = r"D:\MT5\new\terminal64.exe"


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.t += s


class LoginAfter(FakeMT5):
    """initialize gagal (-10005, memakan waktu timeout) sebanyak n kali, lalu sukses."""

    def __init__(self, n, clock, **kw):
        super().__init__(**kw)
        self.n, self.clock = n, clock

    def initialize(self, path, portable, timeout):
        self.init_calls.append((path, portable))
        if len(self.init_calls) <= self.n:
            self.clock.t += timeout / 1000
            self.error = (-10005, "IPC timeout")
            return False
        self.initialized = True
        return True


class NoOrders(LoginAfter):
    def order_send(self, request):
        raise AssertionError("probe tidak boleh mengirim order")

    order_check = order_send


def make(gw=None, alive=lambda p: True, **kw):
    clock = Clock()
    gw = gw if gw is not None else LoginAfter(0, clock)
    launched, events = [], []
    core = ProbeCore(PATH, gw, launched.append, alive, now=clock, sleep=clock.sleep, emit=events.append, **kw)
    return core, gw, launched, events, clock


def test_identified_after_n_attempts():
    clock = Clock()
    gw = NoOrders(3, clock, login=10000003, server="Exness-MT5Trial7")
    core = ProbeCore(PATH, gw, lambda p: None, lambda p: True, now=clock, sleep=clock.sleep)
    ev = core.run()
    assert ev.status == probe.IDENTIFIED and ev.attempts == 4
    assert set(ev.identity) == {"login", "server", "company", "name", "trade_mode", "currency"}
    assert ev.identity["login"] == 10000003 and ev.identity["trade_mode"] == "demo"
    assert [c[2] for c in core.attempt_log[:3]] == [-10005] * 3
    assert not gw.initialized   # shutdown dipanggil


def test_identity_has_no_extra_fields():
    clock = Clock()
    ev = ProbeCore(PATH, LoginAfter(0, clock), lambda p: None, lambda p: True, now=clock, sleep=clock.sleep).run()
    assert "balance" not in ev.identity and "equity" not in ev.identity


def test_waits_when_account_info_none_after_initialize():
    clock = Clock()
    gw = LoginAfter(0, clock, logged_in=False)
    core = ProbeCore(PATH, gw, lambda p: None, lambda p: True, now=clock, sleep=clock.sleep, wait_s=20)
    ev = core.run()
    assert ev.status == probe.TIMED_OUT and ev.attempts > 1


def test_timeout():
    clock = Clock()
    gw = LoginAfter(10**6, clock)
    core = ProbeCore(PATH, gw, lambda p: None, lambda p: True, now=clock, sleep=clock.sleep, wait_s=60)
    ev = core.run()
    assert ev.status == probe.TIMED_OUT and clock.t >= 60


def test_cancel():
    clock = Clock()
    gw = LoginAfter(10**6, clock)
    state = {"n": 0}

    def poll_cancel():
        state["n"] += 1
        return state["n"] > 3

    ev = ProbeCore(PATH, gw, lambda p: None, lambda p: True, now=clock, sleep=clock.sleep, poll_cancel=poll_cancel).run()
    assert ev.status == probe.CANCELLED and ev.attempts == 3


def test_cancel_method_before_run():
    core, *_ = make()
    core.cancel()
    assert core.run().status == probe.CANCELLED


def test_terminal_closed_midway_fails():
    clock = Clock()
    gw = LoginAfter(10**6, clock)
    state = {"alive": True}

    def alive(p):
        a = state["alive"]
        if gw.init_calls:       # terminal dimatikan pengguna setelah percobaan pertama
            state["alive"] = False
        return a

    ev = ProbeCore(PATH, gw, lambda p: None, alive, now=clock, sleep=clock.sleep).run()
    assert ev.status == probe.FAILED and "ditutup" in ev.detail


def test_launches_only_if_not_alive():
    core, _, launched, _, _ = make(alive=lambda p: True)
    core.run()
    assert launched == []
    core, _, launched, _, _ = make(alive=lambda p: len(launched) > 0)
    # alive baru True setelah launch dipanggil
    clock = Clock()
    launched2 = []
    ev = ProbeCore(PATH, LoginAfter(0, clock), launched2.append, lambda p: bool(launched2), now=clock, sleep=clock.sleep).run()
    assert launched2 == [PATH] and ev.status == probe.IDENTIFIED


def test_real_account_is_identified_not_rejected():
    clock = Clock()
    ev = ProbeCore(PATH, LoginAfter(0, clock, trade_mode=2), lambda p: None, lambda p: True,
                   now=clock, sleep=clock.sleep).run()
    assert ev.status == probe.IDENTIFIED and ev.identity["trade_mode"] == "real"


def test_waiting_events_carry_attempt_count():
    clock = Clock()
    events = []
    ProbeCore(PATH, LoginAfter(2, clock), lambda p: None, lambda p: True, now=clock, sleep=clock.sleep,
              emit=events.append).run()
    waits = [e.attempts for e in events if e.status == probe.WAITING_LOGIN]
    assert waits == [1, 2, 3]


def test_probe_source_has_no_order_paths():
    src = Path(probe.__file__).read_text(encoding="utf-8")
    for word in ("order_send", "order_check", "CommandStore", "positions_get"):
        assert word not in src
