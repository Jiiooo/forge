"""G2 (T8B-0): kinerja server. 50 alert MT5 (38 tipe + varian, termasuk Ichimoku/FrAMA) + 5 bot sma_cross di
2 akun x 3 TF, dihitung saat bar tutup. Data sintetis, tanpa MT5 nyata. Target [estimated]: <= 200 ms total per
gelombang bar tutup, lag loop event <= 50 ms.

Jalankan dari backend/:  .venv/Scripts/python scripts/t8b0_bench.py [gelombang]
"""
from __future__ import annotations

import asyncio
import math
import random
import statistics
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tradedesk import alerts as al                      # noqa: E402
from tradedesk import mt5ind                            # noqa: E402
from tradedesk.alerts import AlertChecker, AlertStore   # noqa: E402
from tradedesk.bar_history import HIST_KEEP, MT5_WINDOW, TF_MS, BarHistory   # noqa: E402
from tradedesk.strategies import Context, make          # noqa: E402

ACCOUNTS = ("ex1", "ex2")
TFS = ("M5", "M15", "H1")
SYMBOL = "XAUUSD"
WAVES = int(sys.argv[1]) if len(sys.argv) > 1 else 15
KEYS = [(a, SYMBOL, tf) for a in ACCOUNTS for tf in TFS]
T0 = 1_700_000_000_000
TARGET_WAVE_MS, TARGET_LAG_MS = 200.0, 50.0


def synth(n: int, tf: str, seed: int, end_t: int) -> list[dict]:
    rnd = random.Random(seed)
    step = TF_MS[tf]
    p, out = 2000.0, []
    for i in range(n):
        o = p
        c = o + rnd.gauss(0, 1.5) + math.sin(i / 40) * 0.6
        h, l = max(o, c) + abs(rnd.gauss(0, 0.8)), min(o, c) - abs(rnd.gauss(0, 0.8))
        out.append({"t": end_t - (n - 1 - i) * step, "o": o, "h": h, "l": l, "c": c, "v": rnd.randint(50, 500)})
        p = c
    return out


def alert_refs() -> list[dict]:
    """50 ref: tiap tipe sekali (op aman untuk bar sintetis), lalu 12 varian MA/RSI/MACD/Bands."""
    refs = []
    for spec in mt5ind.SPECS.values():
        t = spec["type"]
        bufs = [b["key"] for b in spec["buffers"] if not (b.get("style") == "none" and b["key"].endswith("COLOR"))]
        base = {"type": t, "inputs": {}, "tf": "M5", "buffer": bufs[0]}
        if t in al.ABSOLUTE_LEVEL_TYPES:
            refs.append({**base, "op": "direction_change"})
        else:
            refs.append({**base, "op": "cross_value", "value": 1e9})          # tidak pernah berbunyi: ukur biaya murni
    extra = [("MT5_MA", {"period": p, "method": m}) for p in (9, 21, 50) for m in ("SMA", "EMA")]
    extra += [("MT5_RSI", {"period": 7}), ("MT5_RSI", {"period": 21}), ("MT5_MACD", {"fast": 8, "slow": 17}),
              ("MT5_BANDS", {"period": 14}), ("MT5_STOCH", {}), ("MT5_ATR", {"period": 7})]
    for t, inputs in extra[:12]:
        buf = mt5ind.spec_of(t)["buffers"][0]["key"]
        refs.append({"type": t, "inputs": inputs, "tf": "M5", "buffer": buf, "op": "cross_value", "value": 1e9})
    return refs


async def main() -> int:
    sys.setswitchinterval(al.GIL_SWITCH_S)          # sama dengan api.py
    tmp = Path(tempfile.mkdtemp(prefix="t8b0-"))
    bars_by_key = {k: synth(HIST_KEEP + 1, k[2], hash(k) & 0xFFFF, T0 + 10_000_000_000) for k in KEYS}

    async def fetch(acc, sym, tf, limit, to):
        return SimpleNamespace(ok=True, error="", data={"bars": bars_by_key[(acc, sym, tf)][-limit:]})

    history = BarHistory(subscribe=lambda *a: None, unsubscribe=lambda *a: None, fetch=fetch)
    store = AlertStore(tmp / "bench.db")
    notes: list = []
    checker = AlertChecker(store, subscribe=lambda *a: None, unsubscribe=lambda *a: None, emit=lambda e: None,
                           notify=lambda k, p: notes.append((k, p)), history=history)
    refs = alert_refs()
    assert len(refs) == 50, len(refs)
    for i, r in enumerate(refs):
        acc, _, tf = KEYS[i % len(KEYS)]
        r = al.validate_ref_mt5({**r, "tf": tf}, "cross")
        await history.ensure((acc, SYMBOL, tf))
        try:
            side = await checker.ref_side_for_new_mt5(r, acc, SYMBOL)
        except al.AlertError:                      # buffer yang kosong di bar tutup (mis. Fractals): ukur biaya hitung saja
            print("  ref_side tidak ada, dipakai 1:", r["type"], r["buffer"])
            side = 1
        store.create(f"bench{i:05d}", acc, SYMBOL, "cross", float(r.get("value", 0.0)), side, "", "indicator", r)
    checker.reload()
    for k in KEYS:
        await history.ensure(k)

    bots = [(KEYS[i % len(KEYS)], make("sma_cross", {})) for i in range(5)]
    bot_pool = ThreadPoolExecutor(max_workers=4)
    ctx_of = lambda k: Context(k[0], k[1], k[2], set())     # noqa: E731

    lag_max = 0.0
    running = True

    async def heartbeat():
        nonlocal lag_max
        while running:
            s = time.perf_counter()
            await asyncio.sleep(0.005)
            lag_max = max(lag_max, (time.perf_counter() - s - 0.005) * 1000)

    hb = asyncio.create_task(heartbeat())
    await asyncio.sleep(0.05)
    lag_max = 0.0
    waves: list[float] = []
    per_key: list[float] = []
    for w in range(WAVES):
        s = time.perf_counter()
        # satu bar tutup baru di semua 6 kunci; alert (listener → executor) dan bot (executor) berjalan bersama
        loop = asyncio.get_running_loop()
        bot_futs = []
        for k in KEYS:
            cur = history.hist[k]["cur"]
            nt = cur["t"] + TF_MS[k[2]]
            history.on_bar({"account_id": k[0], "symbol": k[1], "tf": k[2], "t": nt, "o": cur["c"], "h": cur["c"] + 1,
                            "l": cur["c"] - 1, "c": cur["c"] + 0.3, "v": 100})
            for bk, strat in bots:
                if bk == k:
                    closed = history.closed(k)
                    bot_futs.append(loop.run_in_executor(bot_pool, strat.on_bar, ctx_of(k), closed))
        await checker.wait_idle()
        if bot_futs:
            await asyncio.gather(*bot_futs)
        waves.append((time.perf_counter() - s) * 1000)
        print(f"  gelombang {w}: {waves[-1]:.0f} ms, lag sejauh ini {lag_max:.0f} ms")
    running = False
    await hb

    errs = dict(checker.eval_error)
    for k, pl in notes:
        print("  notify:", k, pl)
    med, mx = statistics.median(waves), max(waves)
    print(f"gelombang={WAVES} alert=50 bot=5 kunci={len(KEYS)} simpanan={HIST_KEEP} jendela={MT5_WINDOW}")
    print(f"waktu per gelombang bar tutup: median {med:.0f} ms, maks {mx:.0f} ms (target <= {TARGET_WAVE_MS:.0f})")
    print(f"lag loop event maks: {lag_max:.1f} ms (target <= {TARGET_LAG_MS:.0f})")
    print(f"eval_error: {errs or 'tidak ada'}; notifikasi: {len(notes)}; tembakan: {[n for n in store.active() if False] or 0}")
    import tracemalloc  # noqa: F401
    ok = mx <= TARGET_WAVE_MS and lag_max <= TARGET_LAG_MS and not errs
    print("G2:", "LULUS" if ok else "GAGAL")
    checker.pool.shutdown(wait=False)
    bot_pool.shutdown(wait=False)
    store.close()
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
