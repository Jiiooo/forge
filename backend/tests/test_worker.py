from fake_mt5 import FakeMT5

from tradedesk.protocol import AccountSpec, Bar, GetCandles, GetSymbols, Reply, State, Subscribe, Tick, Unsubscribe
from tradedesk.worker import WorkerCore

SPEC = AccountSpec(id="ex1", broker="Exness", login=1001, server="Demo-Server", terminal_path=r"D:\MT5\ex1\terminal64.exe")


class Clock:
    def __init__(self, t: float = 1_792_000_000.0) -> None:
        self.t = t

    def __call__(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.t += s


def make(fake: FakeMT5 | None = None, spec: AccountSpec = SPEC):
    clock = Clock()
    fake = fake or FakeMT5(now_fn=clock)
    fake.now_fn = clock
    events: list = []
    core = WorkerCore(spec, fake, events.append, now=clock, sleep=clock.sleep)
    return core, fake, events, clock


def test_start_healthy_uses_portable_initialize():
    core, fake, _, _ = make()
    assert core.start() == State.HEALTHY
    assert fake.init_calls == [(SPEC.terminal_path, True)]
    assert core.trade_mode == "demo"


def test_identity_mismatch_rejects_wrong_terminal():
    core, fake, events, _ = make(FakeMT5(login=2002, server="Other-Server"))
    assert core.start() == State.IDENTITY_MISMATCH
    assert "2002@Other-Server" in core.detail
    core.handle(Subscribe("XAUUSD", "M1"))
    core.poll()
    assert not [e for e in events if isinstance(e, (Tick, Bar))]


def test_needs_login_after_60s_without_account():
    core, fake, _, clock = make(FakeMT5(logged_in=False))
    start = clock.t
    assert core.start() == State.NEEDS_LOGIN
    assert clock.t - start >= 60


def test_real_account_is_flagged():
    core, _, _, _ = make(FakeMT5(trade_mode=2))
    assert core.start() == State.HEALTHY
    assert core.trade_mode == "real"
    assert "REAL" in core.detail


def test_initialize_failure_is_degraded_with_error():
    fake = FakeMT5()
    fake.fail_initialize = True
    core, _, _, _ = make(fake)
    assert core.start() == State.DEGRADED
    assert "-10005" in core.detail


def test_subscribe_selects_symbol_before_ticks():
    core, fake, events, _ = make()
    core.start()
    core.handle(Subscribe("XAUUSD", "M1"))
    assert "XAUUSD" in fake.selected
    core.poll()
    ticks = [e for e in events if isinstance(e, Tick)]
    bars = [e for e in events if isinstance(e, Bar)]
    assert len(ticks) == 1 and ticks[0].symbol == "XAUUSD"
    assert len(bars) == 1 and bars[0].tf == "M1"


def test_unknown_symbol_subscribe_reports_detail():
    core, _, _, _ = make()
    core.start()
    core.handle(Subscribe("NOPE"))
    assert "NOPE" in core.detail
    assert "NOPE" not in core.tick_symbols


def test_tick_none_goes_degraded_then_recovers():
    core, fake, _, _ = make()
    core.start()
    core.handle(Subscribe("XAUUSD"))
    fake.tick_none = True
    core.poll()
    assert core.state == State.DEGRADED
    fake.tick_none = False
    core.poll()
    assert core.state == State.HEALTHY


def test_zero_tick_after_select_is_not_emitted():
    """Tick nol (bid 0, time 0) sesaat setelah symbol_select bukan harga: tidak dikirim, tidak memicu offset."""
    core, fake, events, _ = make()
    core.start()
    core.handle(Subscribe("XAUUSD"))
    fake.tick_zero = True
    core.poll()
    core.poll()
    assert not [e for e in events if isinstance(e, Tick)]
    assert core.offset_known is False
    fake.tick_zero = False
    core.poll()
    ticks = [e for e in events if isinstance(e, Tick)]
    assert len(ticks) == 1 and ticks[0].bid > 0


def test_symbols_and_candles_replies():
    core, fake, events, _ = make()
    core.start()
    core.handle(GetSymbols("r1"))
    core.handle(GetCandles("r2", "XAUUSD", "M15", 10))
    fake.rates_none = True
    core.handle(GetCandles("r3", "XAUUSD", "M15", 10))
    core.handle(GetCandles("r4", "XAUUSD", "X9", 10))
    replies = {e.req_id: e for e in events if isinstance(e, Reply)}
    assert replies["r1"].ok and {s["name"] for s in replies["r1"].data} == {"XAUUSD", "EURUSD"}
    assert replies["r2"].ok and len(replies["r2"].data["bars"]) == 10
    assert not replies["r3"].ok and "copy_rates" in replies["r3"].error
    assert not replies["r4"].ok


def test_heartbeat_carries_state_and_samples():
    core, _, _, clock = make()
    core.start()
    core.handle(Subscribe("XAUUSD"))
    core.poll()
    clock.t += 0.2
    core.poll()
    hb = core.heartbeat()
    assert hb.state == State.HEALTHY and hb.connected
    assert hb.poll_samples_ms and abs(hb.poll_samples_ms[0] - 200) < 1
    assert core.heartbeat().poll_samples_ms == ()


# ---------- Tahap 4 T1 (S1): langganan tick-saja milik server ----------
def test_tick_only_survives_bar_unsubscribe():
    core, _, _, _ = make()
    core.start()
    core.handle(Subscribe("XAUUSD", "M1"))
    core.handle(Subscribe("XAUUSD"))            # alert milik server: tick-saja
    core.handle(Unsubscribe("XAUUSD", "M1"))    # chart ditutup
    assert "XAUUSD" in core.tick_symbols and not core.bar_subs
    core.handle(Unsubscribe("XAUUSD"))          # alert terakhir hilang
    assert "XAUUSD" not in core.tick_symbols


def test_bar_unsubscribe_without_tick_only_releases_symbol():
    core, _, _, _ = make()
    core.start()
    core.handle(Subscribe("XAUUSD", "M1"))
    core.handle(Unsubscribe("XAUUSD", "M1"))
    assert "XAUUSD" not in core.tick_symbols


def _initialize_failure(code, procs):
    fake = FakeMT5()
    fake.fail_initialize = True
    fake.error = (code, "x")
    clock = Clock()
    fake.now_fn = clock
    core = WorkerCore(SPEC, fake, [].append, now=clock, sleep=clock.sleep, find_procs=lambda p: procs)

    def init(path, portable, timeout):
        fake.error = (code, "x")
        return False

    fake.initialize = init
    return core


def test_ipc_timeout_with_live_terminal_needs_login():
    core = _initialize_failure(-10005, [object()])
    assert core.start() == State.NEEDS_LOGIN
    assert "belum login" in core.detail


def test_ipc_timeout_without_terminal_is_degraded():
    assert _initialize_failure(-10005, []).start() == State.DEGRADED


def test_other_error_code_with_live_terminal_is_degraded():
    assert _initialize_failure(-10003, [object()]).start() == State.DEGRADED
