"""T17-2: TF kustom (parser, sumber, penggabungan, worker, endpoint)."""
import pytest

from forge import timeframes as T
from forge.aggregate import aggregate, bucket_start

MIN, HOUR, DAY = 60_000, 3_600_000, 86_400_000
OFF = 3 * HOUR                      # broker UTC+3
D0 = 20_000 * DAY                   # awal hari UTC sembarang (hari ke-20000)


def bar(t, o=1.0, h=2.0, l=0.5, c=1.5, v=10.0):
    return {"t": t, "o": o, "h": h, "l": l, "c": c, "v": v}


def test_parse_custom_batas():
    assert T.parse_custom("M45") == ("M", 45) and T.parse_custom("H5") == ("H", 5) and T.parse_custom("D2") == ("D", 2)
    for bad in ("M1", "M5", "H1", "D1", "M60", "M120", "M1440", "M0", "M07", "H24", "H0", "D1", "D8", "W2", "m45",
                "M4.5", "M-5", "", "M", None, 45, "M١٢"):
        assert T.parse_custom(bad) is None, bad
    assert T.parse_custom("M1439") == ("M", 1439) and T.parse_custom("H23") == ("H", 23) and T.parse_custom("D7") == ("D", 7)
    assert T.is_valid("M45") and T.is_valid("H4") and not T.is_valid("M60")
    assert T.tf_ms("M45") == 45 * MIN and T.tf_ms("H5") == 5 * HOUR and T.tf_ms("D2") == 2 * DAY


def test_source_tf():
    assert T.source_tf("M45") == "M15" and T.source_tf("M7") == "M1" and T.source_tf("H5") == "H1"
    assert T.source_tf("D2") == "D1" and T.source_tf("M90") == "M30" and T.source_tf("H9") == "H3"
    assert T.source_tf("M14") == "M2" and T.source_tf("M1439") == "M1"


def test_sejajar_awal_hari_broker():
    # awal hari broker = D0 - OFF + DAY... pakai hari broker ke-N: UTC = N*DAY - OFF
    day_start = D0 - OFF
    m45 = [bar(day_start + i * 15 * MIN) for i in range(8)]       # 2 jam M15 = 8 bar
    out = aggregate(m45, "M45", OFF)
    assert [b["t"] for b in out] == [day_start, day_start + 45 * MIN, day_start + 90 * MIN]
    assert out[0]["v"] == 30.0 and out[2]["v"] == 20.0            # kotak terakhir baru 2 candle


def test_hari_baru_memulai_kotak_baru():
    day_start = D0 - OFF
    # H5 dari H1: 00,05,10,15,20 lalu hari berikutnya 00
    bars = [bar(day_start + i * HOUR) for i in range(26)]
    starts = [b["t"] for b in aggregate(bars, "H5", OFF)]
    assert starts == [day_start + h * HOUR for h in (0, 5, 10, 15, 20)] + [day_start + DAY]
    last_day = aggregate(bars[:24], "H5", OFF)[-1]
    assert last_day["t"] == day_start + 20 * HOUR and last_day["v"] == 40.0   # 20,21,22,23 = 4 candle


def test_ohlcv_dan_real_volume():
    day_start = D0 - OFF
    src = [
        {"t": day_start, "o": 10, "h": 15, "l": 9, "c": 12, "v": 5, "rv": 1},
        {"t": day_start + HOUR, "o": 12, "h": 20, "l": 11, "c": 18, "v": 7, "rv": 2},
        {"t": day_start + 2 * HOUR, "o": 18, "h": 19, "l": 3, "c": 4, "v": 1, "rv": 3},
    ]
    (b,) = aggregate(src, "H5", OFF)
    assert (b["o"], b["h"], b["l"], b["c"], b["v"], b["rv"]) == (10, 20, 3, 4, 13, 6)


def test_akhir_pekan_tanpa_kotak_kosong():
    fri = D0 - OFF + 20 * HOUR                      # Jumat malam
    mon = fri + 3 * DAY
    out = aggregate([bar(fri), bar(fri + HOUR), bar(mon), bar(mon + HOUR)], "H5", OFF)
    assert len(out) == 2 and out[1]["t"] == bucket_start(mon, "H5", OFF)


def test_d2_kelipatan_hari_dari_epoch():
    n0 = 20_000                                     # genap -> kotak D2 mulai di hari broker genap
    bars = [bar(n * DAY - OFF) for n in range(n0, n0 + 5)]
    out = aggregate(bars, "D2", OFF)
    assert [b["t"] for b in out] == [n0 * DAY - OFF, (n0 + 2) * DAY - OFF, (n0 + 4) * DAY - OFF]
    assert out[0]["v"] == 20.0 and out[2]["v"] == 10.0
    # mulai di hari ganjil: kotak pertama hanya 1 candle
    out2 = aggregate(bars[1:], "D2", OFF)
    assert out2[0]["t"] == n0 * DAY - OFF and out2[0]["v"] == 10.0


def test_resmi_h4_dan_m10_sama_dengan_penggabungan():
    day_start = D0 - OFF
    assert bucket_start(day_start + 5 * HOUR, "H4", OFF) == day_start + 4 * HOUR
    assert bucket_start(day_start + 27 * HOUR, "H12", OFF) == day_start + DAY + 0
    m5 = [bar(day_start + i * 5 * MIN) for i in range(6)]
    assert [b["t"] for b in aggregate(m5, "M10", OFF)] == [day_start, day_start + 10 * MIN, day_start + 20 * MIN]


def test_offset_negatif_dan_nol():
    for off in (0, -5 * HOUR, 2 * HOUR + 30 * MIN):
        ds = D0 - off
        out = aggregate([bar(ds + HOUR * i) for i in range(10)], "H5", off)
        assert [b["t"] for b in out] == [ds, ds + 5 * HOUR]


def test_kosong():
    assert aggregate([], "M7", OFF) == []
