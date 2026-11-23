"""T8B-0: BarHistory bersama (R8): muat, gabung permintaan, bar sama/baru/celah, potong, T5-10, hitungan referensi."""
import asyncio
from types import SimpleNamespace

import pytest

from forge.bar_history import BarHistory, HistoryError

KEY = ("ex1", "XAUUSD", "M1")
STEP = 60_000


def mk(n, t0=0, c0=10.0):
    return [{"t": t0 + i * STEP, "o": c0, "h": c0 + 1, "l": c0 - 1, "c": c0 + i, "v": 5} for i in range(n)]


class Rig:
    def __init__(self, limit=5, bars=None):
        self.subs: list = []
        self.calls = 0
        self.bars = bars if bars is not None else mk(6)
        self.ok = True
        self.events: list = []
        self.h = BarHistory(subscribe=lambda *k: self.subs.append(("sub", *k)),
                            unsubscribe=lambda *k: self.subs.append(("unsub", *k)), fetch=self.fetch, limit=limit)
        self.h.add_listener(lambda key, reason: self.events.append((key, reason)))

    async def fetch(self, acc, sym, tf, limit, to):
        self.calls += 1
        await asyncio.sleep(0.01)
        self.last_limit = limit
        return SimpleNamespace(ok=self.ok, error="akun mati", data={"bars": self.bars})


def evt(t, c=1.0):
    return {"account_id": "ex1", "symbol": "XAUUSD", "tf": "M1", "t": t, "o": c, "h": c, "l": c, "c": c, "v": 1}


def test_refcount_subscribe_once_and_release_last():
    r = Rig()
    assert r.h.acquire(KEY, "alerts") and r.h.acquire(KEY, "bots") and r.h.acquire(KEY, "bots")
    assert r.subs == [("sub", *KEY)]
    r.h.set_history(KEY, mk(4))
    r.h.release(KEY, "alerts")
    assert r.subs == [("sub", *KEY)] and KEY in r.h.hist            # bot masih memakai
    r.h.release(KEY, "bots")
    assert r.subs[-1] == ("unsub", *KEY) and KEY not in r.h.hist and KEY not in r.h.evaluated_t


def test_acquire_unknown_account_returns_false():
    def boom(*k):
        raise KeyError(k[0])
    h = BarHistory(subscribe=boom, unsubscribe=lambda *k: None)
    assert h.acquire(KEY, "alerts") is False and h.missing() == []


def test_set_history_splits_current_bar_and_trims():
    r = Rig(limit=5)
    r.h.set_history(KEY, mk(20))
    h = r.h.hist[KEY]
    assert len(h["bars"]) == 5 and h["cur"]["t"] == 19 * STEP and h["bars"][-1]["t"] == 18 * STEP
    assert len(r.h.times(KEY)) == 6


def test_partial_bars_are_filled():
    r = Rig()
    r.h.set_history(KEY, [{"t": 0, "c": 3.0}, {"t": STEP, "c": 4.0}])
    assert r.h.hist[KEY]["bars"][0] == {"t": 0, "o": 3.0, "h": 3.0, "l": 3.0, "c": 3.0, "v": 0}


def test_same_bar_updates_current_without_listener():
    r = Rig()
    r.h.set_history(KEY, mk(4))
    r.events.clear()
    r.h.on_bar(evt(3 * STEP, c=99.0))
    assert r.h.hist[KEY]["cur"]["c"] == 99.0 and len(r.h.hist[KEY]["bars"]) == 3 and r.events == []
    r.h.on_bar(evt(2 * STEP))                                       # bar lama diabaikan
    assert r.h.hist[KEY]["cur"]["t"] == 3 * STEP and r.events == []


def test_new_bar_closes_old_and_notifies_and_trims():
    r = Rig(limit=3)
    r.h.set_history(KEY, mk(4))
    r.events.clear()
    for k in (4, 5, 6):
        r.h.on_bar(evt(k * STEP, c=float(k)))
    assert r.events == [(KEY, "bar")] * 3
    h = r.h.hist[KEY]
    assert [b["t"] for b in h["bars"]] == [3 * STEP, 4 * STEP, 5 * STEP] and h["cur"]["t"] == 6 * STEP
    assert len(r.h.times(KEY)) == 4 and r.h.times(KEY)[-1] == 6 * STEP


def test_gap_drops_key_without_evaluation_then_reload_evaluates():
    r = Rig()
    r.h.acquire(KEY, "alerts")
    r.h.set_history(KEY, mk(4))
    r.events.clear()
    r.h.on_bar(evt(40 * STEP))
    assert KEY not in r.h.hist and r.events == [] and r.h.missing() == [KEY]
    r.h.set_history(KEY, mk(8, t0=33 * STEP))                         # bar berjalan lebih baru dari evaluasi terakhir
    assert r.events == [(KEY, "load")]


def test_t510_reload_mid_bar_is_silent_but_missed_closed_bar_evaluates():
    r = Rig()
    r.h.set_history(KEY, mk(5))
    assert r.events == [(KEY, "load")]                                # pertama kali
    r.events.clear()
    r.h.on_bar(evt(5 * STEP))
    assert r.events == [(KEY, "bar")]
    r.events.clear()
    r.h.set_history(KEY, mk(6))                                       # muat ulang saat bar 5 masih berjalan
    assert r.events == []
    r.h.set_history(KEY, mk(8))                                       # bar 5,6 tutup selagi mati
    assert r.events == [(KEY, "load")]


def test_ensure_merges_concurrent_requests_and_requests_limit_plus_one():
    r = Rig(limit=5, bars=mk(6))

    async def go():
        await asyncio.gather(*(r.h.ensure(KEY) for _ in range(5)))
        await r.h.ensure(KEY)                                         # sudah ada: tanpa panggilan
    asyncio.run(go())
    assert r.calls == 1 and r.last_limit == 6 and KEY in r.h.hist


def test_ensure_failure_raises_and_can_retry():
    r = Rig()
    r.ok = False

    async def go():
        with pytest.raises(HistoryError, match="akun mati"):
            await asyncio.gather(r.h.ensure(KEY), r.h.ensure(KEY))
        r.ok = True
        await r.h.ensure(KEY)
    asyncio.run(go())
    assert r.calls == 2 and KEY in r.h.hist


def test_listener_exception_does_not_break_others():
    r = Rig()
    r.h.listeners.insert(0, lambda k, why: 1 / 0)
    r.h.set_history(KEY, mk(4))
    assert r.events == [(KEY, "load")]


def test_t17_3_tf_kustom_kotak_terakhir_hari_tidak_dianggap_celah():
    """M45: kotak terakhir hari (23:15, hanya 45 mnt) lalu kotak hari baru 00:00 = 45 mnt; kotak pendek
    (mis. M50: 23:20 lalu 00:00 = 40 mnt) juga bukan celah. Bar diterima apa adanya (tanpa penggabungan ganda)."""
    key = ("ex1", "XAUUSD", "M50")
    day = 86_400_000
    m = 60_000
    r = Rig(limit=40)
    bars = [{"t": i * 50 * m, "o": 1, "h": 2, "l": 0, "c": 1, "v": 1} for i in range(28)]   # sampai 22:30
    bars.append({"t": 28 * 50 * m + 0, "o": 1, "h": 2, "l": 0, "c": 1, "v": 1})              # 23:20 (kotak pendek)
    r.h.set_history(key, bars)
    r.events.clear()
    nxt = {"account_id": "ex1", "symbol": "XAUUSD", "tf": "M50", "t": day, "o": 1, "h": 1, "l": 1, "c": 1, "v": 1}
    r.h.on_bar(nxt)
    assert key in r.h.hist and r.h.hist[key]["cur"]["t"] == day     # tidak dibuang sebagai celah
    assert r.events == [(key, "bar")]
    assert len(r.h.hist[key]["bars"]) == 29                         # bar lama utuh, tidak digabung lagi


def test_t17_3_tf_kustom_celah_nyata_tetap_muat_ulang():
    key = ("ex1", "XAUUSD", "M45")
    r = Rig(limit=10)
    r.h.set_history(key, [{"t": i * 45 * 60_000, "o": 1, "h": 1, "l": 1, "c": 1, "v": 1} for i in range(3)])
    r.h.on_bar({"account_id": "ex1", "symbol": "XAUUSD", "tf": "M45", "t": 10 * 45 * 60_000,
                "o": 1, "h": 1, "l": 1, "c": 1, "v": 1})
    assert key not in r.h.hist
