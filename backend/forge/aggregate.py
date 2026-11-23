"""Penggabungan candle TF resmi menjadi TF kustom (M7, M45, H5, D2 ...).

Dipakai worker untuk `/candles` dan candle live; T17-3 (alert dan bot via `bar_history`) memakai jalur yang sama
karena `bar_history` hanya meminta candle lewat supervisor. Waktu masuk/keluar = UTC ms.

Penyejajaran meniru MT5:
- intraday (M<n>, H<n>): kotak waktu dimulai dari awal hari **jam broker** (UTC + offset server); kotak terakhir
  tiap hari boleh lebih pendek, dan hari baru selalu memulai kotak baru (mis. H5: 00,05,10,15,20 lalu 00 lagi);
- D<n>: kotak dihitung dari 1 Jan 1970 (hari broker), kelipatan n hari;
- tidak ada candle kosong: kotak tanpa candle sumber (akhir pekan, libur) tidak dibuat.
"""
from .timeframes import DAY_MS, parse_custom, tf_ms


def bucket_start(t_utc_ms: int, tf: str, server_offset_ms: int) -> int:
    """Awal kotak (UTC ms) yang memuat waktu t. Berlaku untuk TF kustom maupun resmi M/H/D1 (H4 dst. mengikuti
    awal hari broker, sama seperti MT5)."""
    dur = tf_ms(tf)
    local = t_utc_ms + server_offset_ms
    if parse_custom(tf) is not None and tf[0] == "D":
        return (local // dur) * dur - server_offset_ms
    day = (local // DAY_MS) * DAY_MS
    return day + ((local - day) // dur) * dur - server_offset_ms


def aggregate(bars_src: list[dict], tf: str, server_offset_ms: int) -> list[dict]:
    """Gabungkan candle sumber (urut naik, bentuk {t,o,h,l,c,v[,rv]}) ke TF `tf`.

    Open = open candle pertama, close = close candle terakhir, high/low = ekstrem, v (tick_volume) dan rv
    (real_volume, bila ada) dijumlahkan. Candle terakhir boleh belum selesai.
    """
    out: list[dict] = []
    cur: dict | None = None
    for b in bars_src:
        start = bucket_start(b["t"], tf, server_offset_ms)
        if cur is None or cur["t"] != start:
            cur = {"t": start, "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "v": b["v"]}
            if "rv" in b:
                cur["rv"] = b["rv"]
            out.append(cur)
            continue
        cur["h"] = max(cur["h"], b["h"])
        cur["l"] = min(cur["l"], b["l"])
        cur["c"] = b["c"]
        cur["v"] += b["v"]
        if "rv" in b:
            cur["rv"] = cur.get("rv", 0) + b["rv"]
    return out
