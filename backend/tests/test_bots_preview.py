"""T8C-0: POST /api/bots/preview: 20 bar, tanpa efek samping (commands/bots tidak berubah), 422/503, CSRF."""
from __future__ import annotations

import pytest

from test_bots import H, NEW, api  # noqa: F401  (fixture api)
from forge.protocol import Reply

KEY = ("demo1", "XAUUSD", "M5")
MA2 = {"type": "MT5_MA", "inputs": {"period": 2}, "buffer": "MA"}
PARAMS = {"entry_buy": [{**MA2, "op": "cross_value", "dir": "up", "value": 100.5}], "sl": {"kind": "price", "dist": 5}}
BODY = {"account_id": "demo1", "symbol": "XAUUSD", "tf": "M5", "strategy": "indicator_rules", "params": PARAMS}


def seed(client, n=330, jump_at=None):
    closes = [100.0] * n
    if jump_at is not None:
        closes[jump_at] = 110.0
    bars = [{"t": 1_800_000_000_000 + i * 300_000, "o": c, "h": c + 1, "l": c - 1, "c": c, "v": 1} for i, c in enumerate(closes)]
    client.app.state.bots.history.set_history(KEY, bars + [{**bars[-1], "t": bars[-1]["t"] + 300_000}])   # + bar berjalan


def counts(client):
    r = client.app.state.bots
    n = len(r.cmds._query("SELECT * FROM commands"))
    return n, len(r.store.list()), r.store.conn.execute("SELECT COUNT(*) FROM bot_events").fetchone()[0]


def test_preview_20_entri_dan_sinyal(api):
    client, _ = api
    seed(client, jump_at=325)
    before = counts(client)
    r = client.post("/api/bots/preview", json=BODY, headers=H)
    assert r.status_code == 200, r.text
    d = r.json()
    assert len(d["entries"]) == 20 and d["warmup_ok"] is True
    hits = [e for e in d["entries"] if e["intents"]]
    assert len(hits) == 1 and hits[0]["intents"][0]["action"] == "open" and hits[0]["intents"][0]["side"] == "buy"
    assert hits[0]["intents"][0]["sl"] == pytest.approx(105.0)
    assert counts(client) == before                       # tidak ada commands/bots/event baru


def test_preview_tidak_memanggil_submit_atau_handle_intent(api, monkeypatch):
    client, _ = api
    seed(client, jump_at=325)
    runner = client.app.state.bots

    async def boom(*a, **k):
        raise AssertionError("tidak boleh dipanggil")
    monkeypatch.setattr(runner, "handle_intent", boom)
    monkeypatch.setattr(runner, "submit", boom)
    assert client.post("/api/bots/preview", json=BODY, headers=H).status_code == 200


def test_preview_warmup_tidak_cukup(api):
    client, _ = api
    seed(client, n=310)
    d = client.post("/api/bots/preview", json=BODY, headers=H).json()
    assert d["warmup_ok"] is False and len(d["entries"]) == 20


def test_preview_data_kurang_422(api):
    client, _ = api
    seed(client, n=10)
    assert client.post("/api/bots/preview", json=BODY, headers=H).status_code == 422


def test_preview_param_salah_422(api):
    client, _ = api
    seed(client)
    for bad in ({**BODY, "params": {}}, {**BODY, "strategy": "nope"}, {**BODY, "tf": "X7"}, {**BODY, "symbol": ""}):
        assert client.post("/api/bots/preview", json=bad, headers=H).status_code == 422
    assert client.post("/api/bots/preview", json={**BODY, "account_id": "nope"}, headers=H).status_code == 404


def test_preview_akun_tidak_sehat_503(api):
    client, _ = api
    hist = client.app.state.bots.history

    async def fail(*a, **k):
        return Reply("", False, None, "akun tidak siap")
    hist._fetch = fail
    assert client.post("/api/bots/preview", json=BODY, headers=H).status_code == 503
    assert KEY not in hist.owners                           # langganan dilepas


def test_preview_wajib_csrf_dan_sesi(api, tmp_path):
    client, _ = api
    assert client.post("/api/bots/preview", json=BODY).status_code == 403
    assert client.post("/api/bots/preview", json=BODY, headers={"X-Forge": "0"}).status_code == 403



def test_t17_3_preview_tf_kustom_200(api):
    client, _ = api
    key = ("demo1", "XAUUSD", "M7")
    step = 7 * 60_000
    bars = [{"t": 1_800_000_000_000 + i * step, "o": 100.0, "h": 101.0, "l": 99.0, "c": 100.0, "v": 1} for i in range(331)]
    client.app.state.bots.history.set_history(key, bars)
    r = client.post("/api/bots/preview", json={**BODY, "tf": "M7"}, headers=H)
    assert r.status_code == 200, r.text
    assert len(r.json()["entries"]) == 20 and r.json()["warmup_ok"] is True
