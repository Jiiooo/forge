"""T8B-0a: simpanan 5000 bar tutup (alert gambar + indikator lama, R7) vs jendela 2000 (MT5 dan bot, R5)."""
from __future__ import annotations

import asyncio

from tradedesk import alerts as al
from tradedesk import indicators, mt5ind
from tradedesk.bar_history import HIST_KEEP, MT5_WINDOW
from test_alerts_mt5 import KEY, STEP, Fake, Rig, rig, run, series  # noqa: F401
from test_bots import Boom, env, seed_hist  # noqa: F401
import test_bots

N = 3500


def gapped_bars():
    """3500 bar; di indeks 1000 ada celah akhir pekan (100 bar), sehingga ekstrapolasi ≠ indeks bar asli."""
    out, t = [], 0
    for i in range(N):
        if i == 1000:
            t += 100 * STEP
        c = 100.0 + (i % 50) * 0.1
        out.append({"t": t, "o": c, "h": c + 1, "l": c - 1, "c": c, "v": 1})
        t += STEP
    return out


def test_storage_is_5000_and_window_is_2000():
    assert HIST_KEEP == 5000 and MT5_WINDOW == 2000 and al.HIST_LIMIT == 5000


def test_drawing_alert_with_old_anchor_uses_real_bar_index(rig):
    bars = gapped_bars()
    rig.checker.history.acquire(KEY, "alerts")
    rig.checker.set_history(KEY, bars)
    assert len(rig.checker.history.times(KEY)) == N                      # lebih dari 2000
    times = [b["t"] for b in bars]
    pts = [{"t": times[500], "p": 100.0}, {"t": times[3000], "p": 150.0}]       # jangkar 3000 bar sebelum bar berjalan
    row = {"kind": "drawing", "account_id": "ex1", "symbol": "XAUUSD", "ref": {"tool": "ray", "tf": "M1", "points": pts}}
    expected = al.level_at(row, times[-1], times)
    assert expected is not None
    assert rig.checker._drawing_level(row) == expected
    window_only = al.level_at(row, times[-1], times[-2001:])                 # perilaku salah bila jendela 2000
    assert window_only != expected


def test_old_rsi_uses_all_history(rig):
    bars = gapped_bars()[:4000] if N >= 4000 else gapped_bars()
    rig.checker.history.acquire(KEY, "alerts")
    rig.checker.set_history(KEY, bars)
    closes = [b["c"] for b in bars[:-1]]
    ref = {"ind": "rsi", "n": 14, "tf": "M1", "value": 50.0}
    obs = rig.checker.observe("indicator", ref, None, KEY)
    assert obs[0] == indicators.compute("rsi", closes, 14)
    assert len(closes) > MT5_WINDOW


def test_mt5_compute_receives_at_most_2000_bars(rig, monkeypatch):
    seen = []
    f = Fake()

    def spy(type_, bars, inputs):
        seen.append(len(bars))
        return f(type_, bars, inputs)
    monkeypatch.setattr(mt5ind, "compute", spy)

    async def go():
        rig.checker.history.acquire(KEY, "alerts")
        rig.checker.set_history(KEY, gapped_bars())
        series(f, "MT5_MACD", MAIN=[4.0] * 3)
        await rig.add("alert0001", {"type": "MT5_MACD", "inputs": {}, "tf": "M1", "buffer": "MAIN", "op": "cross_value", "value": 5.0})
        await rig.checker.evaluate_mt5(KEY)
    run(go())
    assert seen and set(seen) == {MT5_WINDOW}


def test_bot_evaluate_receives_at_most_2000_bars(env, monkeypatch):
    import tradedesk.bots as bots_mod
    got = []

    class Spy(Boom):
        def min_bars(self):
            return 5

        def on_bar(self, ctx, bars):
            got.append(len(bars))
            return []
    monkeypatch.setattr(bots_mod, "make", lambda n, p: Spy("x"))
    env.bot()
    env.runner.hist[("demo1", "XAUUSD", "M5")] = {
        "bars": [{"t": i, "o": 1, "h": 2, "l": 0, "c": 1, "v": 1} for i in range(4000)],
        "cur": {"t": 9999, "o": 1, "h": 1, "l": 1, "c": 1, "v": 1}}
    asyncio.run(env.runner._evaluate(("demo1", "XAUUSD", "M5")))
    assert got == [MT5_WINDOW]
