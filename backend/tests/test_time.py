from fake_mt5 import FakeMT5

from tradedesk.protocol import AccountSpec, GetCandles, OffsetUpdate, Reply, Subscribe, Tick
from test_worker import SPEC, make


def test_server_offset_rounding():
    """Offset dibulatkan ke kelipatan 30 menit walau jam lokal sedikit meleset."""
    core, fake, events, clock = make(FakeMT5(offset_s=10800))  # broker GMT+3
    core.start()
    core.handle(Subscribe("XAUUSD"))
    fake.now_fn = lambda: clock.t + 37  # jam broker 37 dtk lebih cepat
    core.poll()
    core.poll()  # tick kedua yang bergerak membuktikan pasar buka
    assert core.offset_s == 10800 and core.offset_known
    assert OffsetUpdate("ex1", 10800) in events


def test_tick_times_are_utc_after_offset_known():
    core, fake, events, clock = make(FakeMT5(offset_s=7200))
    core.start()
    core.handle(Subscribe("XAUUSD", "M1"))
    core.poll()
    core.poll()
    core.poll()
    tick = [e for e in events if isinstance(e, Tick)][-1]
    assert abs(tick.time_ms - clock.t * 1000) < 1000


def test_candles_utc():
    core, fake, events, clock = make(FakeMT5(offset_s=7200))
    core.start()
    core.handle(Subscribe("XAUUSD"))
    core.poll()
    core.poll()  # offset terdeteksi
    core.handle(GetCandles("c1", "XAUUSD", "M1", 3))
    reply = next(e for e in events if isinstance(e, Reply) and e.req_id == "c1")
    last = reply.data["bars"][-1]["t"]
    assert reply.data["offset_known"] is True
    assert 0 <= clock.t * 1000 - last < 60_000  # bar terakhir dimulai < 1 menit lalu (UTC)


def test_offset_weekend_fallback_keeps_unknown():
    """Tersambung pertama kali saat pasar tutup: offset tidak ditebak, waktu broker diteruskan."""
    fake = FakeMT5(offset_s=7200)
    fake.market_closed = True
    core, _, events, _ = make(fake)
    core.start()
    core.handle(Subscribe("XAUUSD"))
    for _ in range(3):
        core.poll()
    assert core.offset_known is False and core.offset_s is None
    assert not [e for e in events if isinstance(e, OffsetUpdate)]
    assert core.heartbeat().offset_known is False


def test_offset_weekend_fallback_uses_last_known():
    spec = AccountSpec(**{**SPEC.__dict__, "offset_s": 7200})
    fake = FakeMT5(offset_s=7200)
    fake.market_closed = True
    core, _, _, _ = make(fake, spec)
    core.start()
    core.handle(Subscribe("XAUUSD"))
    for _ in range(3):
        core.poll()
    assert core.offset_known and core.offset_s == 7200


def test_impossible_offset_is_rejected():
    core, fake, _, _ = make(FakeMT5(offset_s=20 * 3600))  # +20 jam: mustahil
    core.start()
    core.handle(Subscribe("XAUUSD"))
    core.poll()
    core.poll()
    assert core.offset_known is False
