"""T17-2: worker menggabungkan candle sumber untuk TF kustom (candles + live) dengan FakeMT5."""
from test_worker import make

from forge.protocol import Bar, GetCandles, Subscribe
from forge.timeframes import tf_ms


def ready():
    core, fake, events, clock = make()
    core.start()
    return core, fake, events, clock


def candles(core, events, tf, limit=10, to=None):
    events.clear()
    core.handle(GetCandles("r", "XAUUSD", tf, limit, to))
    (rep,) = [e for e in events if getattr(e, "req_id", None) == "r"]
    return rep


def test_m45_candles_rapat_dan_bukan_potongan():
    core, _, events, _ = ready()
    rep = candles(core, events, "M45", 20)
    assert rep.ok
    bars = rep.data["bars"]
    assert len(bars) == 20
    gaps = {b2["t"] - b1["t"] for b1, b2 in zip(bars, bars[1:])}
    # kotak berjarak 45 menit, kecuali pergantian hari (kotak terakhir hari itu lebih pendek)
    assert all(g <= 45 * 60_000 for g in gaps)
    assert all(b["h"] >= b["l"] for b in bars)


def test_h5_volume_penjumlahan_dan_batas_data():
    core, _, events, _ = ready()
    rep = candles(core, events, "H5", 5)
    assert rep.ok and len(rep.data["bars"]) == 5
    full = [b for b in rep.data["bars"] if b["v"] == 50.0]       # 5 candle H1 x 10
    assert len(full) >= 3


def test_terlalu_besar_ditolak_ramah():
    core, _, events, _ = ready()
    rep = candles(core, events, "M1439", 5000)
    assert not rep.ok and "Pilih" in rep.error and "M1439" in rep.error


def test_lazy_load_to_mundur():
    core, _, events, _ = ready()
    first = candles(core, events, "M45", 10).data["bars"]
    older = candles(core, events, "M45", 10, to=first[0]["t"] - 1).data["bars"]
    assert older and older[-1]["t"] < first[0]["t"]


def test_live_bar_kustom_dikirim_sekali_per_perubahan():
    core, fake, events, _ = ready()
    core.handle(Subscribe("XAUUSD", "M7"))
    events.clear()
    core.poll()
    bars = [e for e in events if isinstance(e, Bar)]
    assert len(bars) == 1 and bars[0].tf == "M7"
    events.clear()
    core.poll()                                   # candle sumber sama -> tidak ada Bar baru
    assert not [e for e in events if isinstance(e, Bar)]


def test_tf_tak_dikenal_tetap_ditolak():
    core, _, events, _ = ready()
    assert not candles(core, events, "M60", 5).ok
    assert tf_ms("M7") == 420_000
