"""T7A-5: kunci tiga lapis trading real (CRITICAL). Semua memakai fake MT5 / supervisor palsu; tidak ada akun real nyata.

Matriks: trade_mode × env TRADEDESK_ALLOW_REAL × kunci akun {mati, nyala, identitas beda} → trade_block_reason dan
POST /api/commands; bot: rem 2, restart, matikan kunci, buka blokir; route kunci akun/bot; account_events.
"""
from __future__ import annotations

import asyncio
import sqlite3
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from fake_mt5 import FakeMT5
from test_bots import SMALL, Env, FakeAcc, run
from test_trade_api import BUY, ORIGIN, PASSWORD, H, TradingHandle, post_cmd, wait_ready
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.bots import BLOCKED_REAL, PAUSED, RUNNING, STOPPED, BotError
from tradedesk.config import Settings
from tradedesk.protocol import Heartbeat, State
from tradedesk.registry import Registry
from tradedesk.supervisor import KEY_BLOCK_PREFIX, REAL_SERVER_LOCKED

MODES = {"demo1": 0, "cont1": 1, "real1": 2}     # nilai trade_mode FakeMT5: 0 demo, 1 contest, 2 real


def make_app(tmp_path, *, allow_real: bool):
    import json
    accounts = [{"id": a, "broker": "Exness", "login": 1000 + i, "server": f"S{i}",
                 "terminal_path": str(tmp_path / a / "terminal64.exe")} for i, a in enumerate(MODES)]
    (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
    settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                        metrics_dir=tmp_path / "metrics", frontend_dist=tmp_path / "nodist", allow_real=allow_real)
    reg = Registry(settings.db_path)
    Auth(reg).set_password(PASSWORD)
    reg.close()
    handles: dict[str, TradingHandle] = {}

    def spawn(spec):
        fake = FakeMT5(login=spec.login, server=spec.server, trade_mode=MODES[spec.id])
        handles[spec.id] = TradingHandle(spec, fake, settings.db_path)
        return handles[spec.id]

    return TestClient(create_app(settings, spawn=spawn), base_url=ORIGIN), handles, settings


def open_app(tmp_path, allow_real):
    client, handles, settings = make_app(tmp_path, allow_real=allow_real)
    client.__enter__()
    assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
    for a in MODES:
        wait_ready(client, a)
    return client, handles, settings


def db(settings):
    return sqlite3.connect(settings.db_path)


def enable_key(client, acc, password=PASSWORD):
    return client.post(f"/api/accounts/{acc}/real-trading", json={"enable": True, "confirm_id": acc, "password": password},
                       headers=H)


def kinds(settings, acc):
    c = db(settings)
    try:
        return [r[0] for r in c.execute("SELECT kind FROM account_events WHERE account_id=? ORDER BY id", (acc,))]
    finally:
        c.close()


def break_identity(settings, acc):
    c = db(settings)
    c.execute("UPDATE accounts SET real_login=real_login+1 WHERE id=?", (acc,))
    c.commit()
    c.close()


# ---------- kunci 1: nilai env ----------
@pytest.mark.parametrize("val,expected", [("1", True), ("true", False), ("yes", False), ("0", False), ("", False), (" 1", False)])
def test_env_hanya_persis_satu(monkeypatch, val, expected):
    monkeypatch.setenv("TRADEDESK_ALLOW_REAL", val)
    assert Settings().allow_real is expected


def test_env_tidak_ada_terkunci(monkeypatch):
    monkeypatch.delenv("TRADEDESK_ALLOW_REAL", raising=False)
    assert Settings().allow_real is False


# ---------- supervisor: trade_block_reason × mode ----------
@pytest.mark.parametrize("mode", [None, "demo", "real", "contest", "unknown"])
@pytest.mark.parametrize("allowed", [None, "kunci kurang"])
def test_trade_block_reason_matrix(tmp_path, mode, allowed):
    from test_supervisor import make_trading_supervisor
    sup, *_ = make_trading_supervisor(tmp_path)
    sup.real_allowed = lambda a: allowed
    acc = sup.accounts["ex1"]
    acc.start()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, trade_mode=mode))
    reason = sup.trade_block_reason("ex1")
    if mode == "demo" or (mode in ("real", "contest") and allowed is None):
        assert reason is None
    else:
        assert reason
        if mode in ("real", "contest") and allowed:
            assert reason.startswith(KEY_BLOCK_PREFIX) and "kunci kurang" in reason
        if mode == "unknown":
            assert "UNKNOWN" in reason


def test_default_supervisor_tanpa_injeksi_menolak_real(tmp_path):
    from test_supervisor import make_trading_supervisor
    sup, *_ = make_trading_supervisor(tmp_path)
    acc = sup.accounts["ex1"]
    acc.start()
    acc.on_heartbeat(Heartbeat(account_id="ex1", ts_ms=0, state=State.HEALTHY, trade_mode="real"))
    assert REAL_SERVER_LOCKED in sup.trade_block_reason("ex1")


# ---------- HTTP: mode × env × kunci akun ----------
@pytest.mark.parametrize("allow_env", [False, True])
def test_matriks_http(tmp_path, monkeypatch, allow_env):
    monkeypatch.setenv("TRADEDESK_ALLOW_REAL", "1") if allow_env else monkeypatch.delenv("TRADEDESK_ALLOW_REAL", raising=False)
    client, handles, settings = open_app(tmp_path, allow_env)
    try:
        n = 0

        def attempt(acc):
            nonlocal n
            n += 1
            return post_cmd(client, cid=f"k{n:07d}", acc=acc)

        def sent(acc):
            return len(getattr(handles[acc].fake, "sent", []))

        # demo: selalu boleh, dengan atau tanpa env; tidak ada event real_order
        assert attempt("demo1").status_code == 200
        assert kinds(settings, "demo1") == []
        for acc in ("cont1", "real1"):
            # kunci akun mati
            r = attempt(acc)
            assert r.status_code == 403 and (REAL_SERVER_LOCKED if not allow_env else "belum dinyalakan") in r.json()["detail"]
            assert sent(acc) == 0
            # kunci akun nyala
            assert enable_key(client, acc).status_code == 200
            r = attempt(acc)
            if allow_env:
                assert r.status_code == 200 and sent(acc) == 1
                assert kinds(settings, acc) == ["real_enabled", "real_order"]
            else:
                assert r.status_code == 403 and REAL_SERVER_LOCKED in r.json()["detail"] and sent(acc) == 0
            before = sent(acc)
            # nyala tapi identitas beda
            break_identity(settings, acc)
            r = attempt(acc)
            assert r.status_code == 403 and sent(acc) == before
            if allow_env:
                assert "Identitas akun berubah" in r.json()["detail"]
            assert client.get("/api/commands", params={"account_id": acc}).json().__len__() == before
            # dimatikan lagi
            assert client.post(f"/api/accounts/{acc}/real-trading", json={"enable": False}, headers=H).status_code == 200
            assert attempt(acc).status_code == 403 and sent(acc) == before
            assert kinds(settings, acc)[-1] == "real_disabled"
    finally:
        client.__exit__(None, None, None)


def test_cockpit_dan_open_risk_mengikuti_kunci(tmp_path):
    client, handles, settings = open_app(tmp_path, True)
    try:
        idea = {"canonical": "XAUUSD", "side": "buy", "entry_type": "market", "sl": 4170.0, "tp": 4200.0, "risk": {"pct": 1}}
        rows = {a["account_id"]: a for a in client.post("/api/cockpit/preview", json=idea, headers=H).json()["accounts"]}
        assert rows["real1"]["blocked"] and "diblokir" in rows["real1"]["blocked"]
        enable_key(client, "real1")
        rows = {a["account_id"]: a for a in client.post("/api/cockpit/preview", json=idea, headers=H).json()["accounts"]}
        assert not (rows["real1"]["blocked"] or "").startswith("akun REAL diblokir")
        rk = {a["id"]: a["real_trading"] for a in client.get("/api/accounts").json()}
        assert rk["real1"] == {"server_allowed": True, "account_enabled": True, "identity_ok": True}
        assert rk["demo1"] == {"server_allowed": True, "account_enabled": False, "identity_ok": False}
    finally:
        client.__exit__(None, None, None)


# ---------- route kunci akun ----------
def test_route_password_salah_dihitung_dan_429(tmp_path):
    client, handles, settings = open_app(tmp_path, True)
    try:
        for _ in range(5):
            assert enable_key(client, "real1", "salah-salah").status_code == 401
        assert enable_key(client, "real1", PASSWORD).status_code == 429       # penghitung sama dengan login
        assert kinds(settings, "real1") == []
    finally:
        client.__exit__(None, None, None)


def test_route_validasi_dan_csrf(tmp_path):
    client, handles, settings = open_app(tmp_path, True)
    try:
        url = "/api/accounts/real1/real-trading"
        good = {"enable": True, "confirm_id": "real1", "password": PASSWORD}
        assert client.post(url, json=good).status_code == 403                      # tanpa X-TradeDesk
        assert client.post(url, json={**good, "confirm_id": "real2"}, headers=H).status_code == 422
        assert client.post(url, json={**good, "password": ""}, headers=H).status_code == 422
        assert client.post(url, json={"confirm_id": "real1", "password": PASSWORD}, headers=H).status_code == 422
        assert client.post("/api/accounts/demo1/real-trading", json={**good, "confirm_id": "demo1"}, headers=H).status_code == 403
        assert client.post("/api/accounts/nope/real-trading", json=good, headers=H).status_code == 404
        assert db(settings).execute("SELECT COUNT(*) FROM accounts WHERE real_enabled_at IS NOT NULL").fetchone()[0] == 0
        assert kinds(settings, "demo1") == [] and kinds(settings, "real1") == []
        # tanpa sesi
        client.cookies.clear()
        assert client.post(url, json=good, headers=H).status_code == 401
    finally:
        client.__exit__(None, None, None)


def test_nyala_tanpa_env_boleh_tapi_tetap_terkunci_dan_terikat_identitas(tmp_path):
    client, handles, settings = open_app(tmp_path, False)
    try:
        assert enable_key(client, "real1").status_code == 200
        row = db(settings).execute("SELECT real_enabled_at, real_login, real_server FROM accounts WHERE id='real1'").fetchone()
        assert row[0] and row[1] == 1002 and row[2] == "S2"
        assert client.get("/api/accounts").json()[2]["real_trading"]["server_allowed"] is False
        events = client.get("/api/accounts/real1/events").json()["events"]
        assert events[0]["kind"] == "real_enabled" and events[0]["detail"]["login"] == 1002
    finally:
        client.__exit__(None, None, None)


# ---------- bot: rem 2 ----------
class KeyEnv(Env):
    """Env bot dengan supervisor palsu yang punya trade_block_reason (kunci 1–2 diatur tes)."""

    def __init__(self, tmp_path):
        super().__init__(tmp_path)
        for acc in ("real1", "cont1"):          # rem risiko butuh equity; tanpa snapshot tetap ditolak
            self.snaps[("account", acc)] = {"equity": 10_000.0}
            self.snaps[("positions", acc)] = {"items": []}
            self.snaps[("orders", acc)] = {"items": []}
        self.keys_ok = False
        self.sup.trade_block_reason = lambda acc: None if self.keys_ok or acc == "demo1" else f"{KEY_BLOCK_PREFIX} REAL: kunci kurang"

    def real_bot(self, acc="real1", allow=True, state=RUNNING):
        b = self.bot(acc=acc, state=state)
        if allow:
            self.store.set_allow_real(b["id"], True)
        return self.store.get(b["id"])


@pytest.fixture
def kenv(tmp_path):
    return KeyEnv(tmp_path)


def go(env, bot, intent=SMALL):
    run(env.runner.handle_intent(bot["id"], intent))
    return env.store.events(bot["id"], 1)[0]


@pytest.mark.parametrize("acc", ["real1", "cont1"])
@pytest.mark.parametrize("keys_ok", [False, True])
@pytest.mark.parametrize("allow", [False, True])
def test_rem2_matriks_real(kenv, acc, keys_ok, allow):
    kenv.keys_ok = keys_ok
    b = kenv.real_bot(acc, allow=allow)
    ev = go(kenv, b)
    if keys_ok and allow:
        assert ev["kind"] == "order_sent" and len(kenv.submitted) == 1
        assert kenv.store.get(b["id"])["state"] == RUNNING
    else:
        assert ev["kind"] == "rejected" and ev["detail"]["code"] == "not_demo"
        assert kenv.submitted == [] and kenv.store.get(b["id"])["state"] == BLOCKED_REAL


def test_rem2_demo_tidak_berubah_walau_allow_real_dan_kunci_mati(kenv):
    b = kenv.bot()
    assert go(kenv, b)["kind"] == "order_sent"


def test_matikan_kunci_saat_running_intent_berikut_ditolak(kenv):
    kenv.keys_ok = True
    b = kenv.real_bot()
    assert go(kenv, b)["kind"] == "order_sent"
    kenv.keys_ok = False                                  # kunci akun / env dimatikan
    ev = go(kenv, kenv.store.get(b["id"]))
    assert ev["detail"]["code"] == "not_demo" and len(kenv.submitted) == 1
    assert kenv.store.get(b["id"])["state"] == BLOCKED_REAL


def test_rem_lain_tetap_berlaku_di_real(kenv):
    kenv.keys_ok = True
    b = kenv.real_bot()
    ev = go(kenv, b, type(SMALL)("buy", sl=None, tp=103.0, lot=0.05))
    assert ev["kind"] == "rejected" and ev["detail"]["code"] != "not_demo" and kenv.submitted == []
    kenv.reg.set_setting("bot:kill", True)
    assert go(kenv, b)["detail"]["code"] == "kill"


def test_akun_real_sementara_tidak_siap_tidak_memblokir_bot(kenv):
    kenv.sup.trade_block_reason = lambda acc: "Akun tidak siap (RESTARTING)"
    b = kenv.real_bot()
    assert go(kenv, b)["detail"]["code"] == "not_ready"
    run(kenv.runner.tick())
    assert kenv.store.get(b["id"])["state"] == RUNNING


# ---------- bot: restart ----------
def restart(env):
    env.runner = env.make_runner()
    env.runner.start()


def test_restart_bot_real_running_jadi_paused_dan_push(kenv):
    kenv.keys_ok = True
    b = kenv.real_bot()
    restart(kenv)
    cur = kenv.store.get(b["id"])
    assert cur["state"] == PAUSED and b["id"] not in kenv.runner.resuming
    assert any("REAL dijeda setelah restart" in p for p in kenv.pushes)
    run(kenv.runner.tick())
    assert kenv.store.get(b["id"])["state"] == PAUSED and kenv.submitted == []
    assert "paused_real_restart" in kenv.events(b["id"])


def test_restart_bot_demo_tetap_lanjut_otomatis(kenv):
    b = kenv.bot()
    restart(kenv)
    assert b["id"] in kenv.runner.resuming and kenv.store.get(b["id"])["state"] == RUNNING


def test_resume_bot_real_lewat_jalur_try_resume_juga_paused(kenv):
    """Bot real yang entah bagaimana masuk `resuming` tetap tidak lanjut otomatis."""
    kenv.keys_ok = True
    b = kenv.real_bot()
    kenv.runner.resuming[b["id"]] = kenv.now + 60_000
    run(kenv.runner.tick())
    assert kenv.store.get(b["id"])["state"] == PAUSED


# ---------- bot: buka blokir, saklar ----------
def test_buka_blokir_butuh_tiga_kunci(kenv):
    b = kenv.real_bot(state=BLOCKED_REAL)
    with pytest.raises(BotError) as e:
        kenv.runner.unblock(b["id"])
    assert e.value.status == 403                          # kunci 1–2 mati
    kenv.keys_ok = True
    kenv.store.set_allow_real(b["id"], False)
    with pytest.raises(BotError):
        kenv.runner.unblock(b["id"])                      # kunci bot mati
    kenv.store.set_allow_real(b["id"], True)
    assert kenv.runner.unblock(b["id"])["state"] == STOPPED
    with pytest.raises(BotError) as e:
        kenv.runner.unblock(b["id"])
    assert e.value.status == 409                          # bukan BLOCKED_REAL lagi


def test_start_bot_real_butuh_kunci(kenv):
    b = kenv.real_bot(state=STOPPED)
    with pytest.raises(BotError):
        kenv.runner.start_bot(b["id"])
    assert kenv.store.get(b["id"])["state"] == BLOCKED_REAL
    kenv.keys_ok = True
    b2 = kenv.real_bot(state=STOPPED)
    assert kenv.runner.start_bot(b2["id"])["state"] == RUNNING


def test_set_allow_real_runner(kenv):
    b = kenv.real_bot(allow=False, state=STOPPED)
    with pytest.raises(BotError) as e:
        kenv.runner.set_allow_real(b["id"], True, b["id"])
    assert e.value.status == 403                          # kunci 1–2 belum lengkap
    kenv.keys_ok = True
    with pytest.raises(BotError) as e:
        kenv.runner.set_allow_real(b["id"], True, "salah")
    assert e.value.status == 422
    assert kenv.runner.set_allow_real(b["id"], True, b["id"])["allow_real"] is True
    assert kenv.runner.set_allow_real(b["id"], False, None)["allow_real"] is False
    assert [e["kind"] for e in kenv.reg.account_events("real1")] == ["bot_real_disabled", "bot_real_enabled"]
    d = kenv.bot(acc="demo1", state=STOPPED)
    with pytest.raises(BotError) as e:
        kenv.runner.set_allow_real(d["id"], True, d["id"])
    assert e.value.status == 403


def test_create_bot_real_butuh_kunci_akun(kenv):
    body = {"strategy": "sma_cross", "account_id": "real1", "symbol": "XAUUSD", "tf": "M5"}
    with pytest.raises(BotError) as e:
        kenv.runner.create(body)
    assert e.value.status == 403
    kenv.keys_ok = True
    bot = kenv.runner.create(body)
    assert bot["allow_real"] is False and bot["mode"] == "real"      # kunci bot tetap mati secara bawaan


# ---------- bot via HTTP ----------
def test_route_bot_real_end_to_end(tmp_path):
    client, handles, settings = open_app(tmp_path, True)
    try:
        body = {"strategy": "sma_cross", "account_id": "real1", "symbol": "XAUUSD", "tf": "M5"}
        assert client.post("/api/bots", json=body, headers=H).status_code == 403          # kunci akun mati
        assert enable_key(client, "real1").status_code == 200
        bot = client.post("/api/bots", json=body, headers=H).json()["bot"]
        bid = bot["id"]
        assert bot["allow_real"] is False
        assert client.post(f"/api/bots/{bid}/start", headers=H, json={}).status_code == 403   # kunci bot mati → diblokir
        assert client.get("/api/bots").json()["bots"][0]["state"] == BLOCKED_REAL
        url = f"/api/bots/{bid}/allow-real"
        assert client.put(url, json={"enable": True, "confirm_id": "x"}, headers=H).status_code == 422
        assert client.put(url, json={"enable": True, "confirm_id": bid}).status_code == 403    # CSRF
        assert client.put(url, json={"enable": True, "confirm_id": bid}, headers=H).json()["bot"]["allow_real"] is True
        assert client.post(f"/api/bots/{bid}/unblock", headers=H, json={}).json()["bot"]["state"] == STOPPED
        assert client.post(f"/api/bots/{bid}/start", headers=H, json={}).json()["bot"]["state"] == RUNNING
        assert kinds(settings, "real1") == ["real_enabled", "bot_real_enabled"]
        # matikan kunci akun → bot berikutnya tidak boleh mulai
        client.post("/api/accounts/real1/real-trading", json={"enable": False}, headers=H)
        client.post(f"/api/bots/{bid}/pause", headers=H, json={})
        assert client.post(f"/api/bots/{bid}/start", headers=H, json={}).status_code == 403
    finally:
        client.__exit__(None, None, None)


# ---------- lapis worker (tambahan 2026-10-28) ----------
from test_trading_worker import make as make_worker, queue_cmd as worker_queue  # noqa: E402
from test_worker import SPEC as WSPEC  # noqa: E402
from tradedesk.protocol import ExecuteCommand  # noqa: E402


def worker_case(tmp_path, monkeypatch, *, mode, env, key, terminal_login=None):
    """key: None (mati) | "ok" | "beda" (terikat login lain). Mengembalikan (jumlah order_send, baris perintah)."""
    if env:
        monkeypatch.setenv("TRADEDESK_ALLOW_REAL", env)
    else:
        monkeypatch.delenv("TRADEDESK_ALLOW_REAL", raising=False)
    reg = Registry(tmp_path / "td.db")             # tabel accounts di DB yang sama dengan CommandStore worker
    reg.upsert(WSPEC)
    if key:
        reg.set_real(WSPEC.id, WSPEC.login + (1 if key == "beda" else 0), WSPEC.server, 1)
    reg.close()
    core, fake, store, events, clock = make_worker(tmp_path, trade_mode=mode)
    if terminal_login is not None:
        fake.login = terminal_login
    core.handle(ExecuteCommand(worker_queue(store, clock)))
    return len(getattr(fake, "sent", [])), store.get("abcd1234")


@pytest.mark.parametrize("mode", [1, 2])
@pytest.mark.parametrize("env", [None, "0", "true", "1"])
@pytest.mark.parametrize("key", [None, "ok", "beda"])
def test_worker_matriks(tmp_path, monkeypatch, mode, env, key):
    sent, row = worker_case(tmp_path, monkeypatch, mode=mode, env=env, key=key)
    if env == "1" and key == "ok":
        assert sent == 1 and row["status"] in ("FILLED", "PLACED", "DONE")
    else:
        assert sent == 0 and row["status"] == "REJECTED" and row["send_started_at"] is None


def test_worker_login_terminal_berubah_tidak_kirim(tmp_path, monkeypatch):
    sent, row = worker_case(tmp_path, monkeypatch, mode=2, env="1", key="ok", terminal_login=WSPEC.login + 5)
    assert sent == 0 and row["status"] == "REJECTED"


def test_worker_tanpa_tabel_accounts_terkunci(tmp_path, monkeypatch):
    monkeypatch.setenv("TRADEDESK_ALLOW_REAL", "1")
    core, fake, store, events, clock = make_worker(tmp_path, trade_mode=2)     # DB tanpa tabel accounts
    core.handle(ExecuteCommand(worker_queue(store, clock)))
    assert getattr(fake, "sent", []) == [] and store.get("abcd1234")["status"] == "REJECTED"


def test_worker_demo_tidak_berubah(tmp_path, monkeypatch):
    sent, row = worker_case(tmp_path, monkeypatch, mode=0, env=None, key=None)
    assert sent == 1


# ---------- T16B (F-A03): semua jalur order/aksi memeriksa kunci real ----------
ORDER_KINDS = {
    "modify_sltp": {"symbol": "XAUUSD", "ticket": 1, "side": "buy", "sl": 4100.0, "tp": 4300.0},
    "close": {"symbol": "XAUUSD", "ticket": 1, "side": "buy", "volume": 0.01},
    "close_by": {"symbol": "XAUUSD", "ticket": 1, "ticket_by": 2},
    "modify_pending": {"symbol": "XAUUSD", "ticket": 1, "price": 4150.0},
    "cancel_pending": {"symbol": "XAUUSD", "ticket": 1},
}


@pytest.mark.parametrize("kind", list(ORDER_KINDS))
@pytest.mark.parametrize("allow_env", [False, True])
def test_matriks_http_kind_lain(tmp_path, kind, allow_env):
    client, handles, settings = open_app(tmp_path, allow_env)
    try:
        n = 0

        def attempt(acc):
            nonlocal n
            n += 1
            return post_cmd(client, cid=f"m{n:07d}", acc=acc, kind=kind, req=ORDER_KINDS[kind])

        for acc in ("cont1", "real1"):
            r = attempt(acc)                                             # kunci akun mati
            assert r.status_code == 403
            assert enable_key(client, acc).status_code == 200
            if not allow_env:                                            # env mati: tetap terkunci
                r = attempt(acc)
                assert r.status_code == 403 and REAL_SERVER_LOCKED in r.json()["detail"]
            break_identity(settings, acc)                                # nyala tapi identitas beda
            r = attempt(acc)
            assert r.status_code == 403
            if allow_env:
                assert "Identitas akun berubah" in r.json()["detail"]
            assert client.post(f"/api/accounts/{acc}/real-trading", json={"enable": False}, headers=H).status_code == 200
            assert attempt(acc).status_code == 403
            assert getattr(handles[acc].fake, "sent", []) == []
            assert client.get("/api/commands", params={"account_id": acc}).json() == []
    finally:
        client.__exit__(None, None, None)


def bulk_body(acc, bid):
    return {"account_id": acc, "bulk_id": bid, "action": "close_all", "tickets": [1]}


@pytest.mark.parametrize("acc", ["cont1", "real1"])
@pytest.mark.parametrize("allow_env", [False, True])
def test_bulk_real_dikunci(tmp_path, acc, allow_env):
    client, handles, settings = open_app(tmp_path, allow_env)
    try:
        sent = lambda: len(getattr(handles[acc].fake, "sent", []))  # noqa: E731
        r = client.post("/api/bulk", json=bulk_body(acc, "bk000001"), headers=H)     # kunci akun mati
        assert r.status_code == 403 and sent() == 0
        assert enable_key(client, acc).status_code == 200
        break_identity(settings, acc)                                                # nyala, identitas beda
        r = client.post("/api/bulk", json=bulk_body(acc, "bk000002"), headers=H)
        assert r.status_code == 403 and sent() == 0
        assert client.get("/api/commands", params={"account_id": acc}).json() == []
    finally:
        client.__exit__(None, None, None)


def test_calc_real_tidak_pernah_order_send(tmp_path):
    client, handles, settings = open_app(tmp_path, True)
    try:
        fake = handles["real1"].fake
        fake.send_mode = "raise"                       # order_send apa pun akan meledak
        r = client.post("/api/calc", json={"account_id": "real1", "symbol": "XAUUSD", "side": "buy", "price": 4180.0,
                                           "sl": 4170.0, "volume": 0.1}, headers=H)
        assert r.status_code == 200
        assert getattr(fake, "sent", []) == []
    finally:
        client.__exit__(None, None, None)


def test_replay_session_real_tidak_membuat_perintah(tmp_path):
    client, handles, settings = open_app(tmp_path, True)
    try:
        trade = {"id": "t1", "side": "buy", "lot": 0.1, "open": 100.0, "close": 101.0, "pl": 10.0, "reason": "manual"}
        body = {"id": "sess0001", "account_id": "real1", "symbol": "XAUUSD", "tf": "M15", "start_ms": 1_000, "end_ms": 5_000,
                "trades": [trade], "result": 10.0, "win_rate": 100.0, "summary": {"n": 1, "pf": None, "dd": 0}}
        assert client.post("/api/replay-sessions", json=body, headers=H).status_code == 200
        assert db(settings).execute("SELECT COUNT(*) FROM commands").fetchone()[0] == 0
        assert getattr(handles["real1"].fake, "sent", []) == []
    finally:
        client.__exit__(None, None, None)


# ---------- T16B (F-A05, F-C05): CSRF ----------
def test_logout_dan_calc_butuh_csrf(tmp_path):
    client, handles, settings = open_app(tmp_path, False)
    try:
        calc = {"account_id": "demo1", "symbol": "XAUUSD", "side": "buy", "price": 4180.0, "sl": 4170.0, "volume": 0.1}
        assert client.post("/api/calc", json=calc).status_code == 403
        assert client.post("/api/calc", json=calc, headers=H).status_code == 200
        assert client.post("/api/logout", json={}).status_code == 403
        assert client.get("/api/me").status_code == 200                  # sesi masih hidup
        assert client.post("/api/logout", json={}, headers=H).status_code == 200
        assert client.get("/api/me").status_code == 401
    finally:
        client.__exit__(None, None, None)


# ---------- T16B (F-C04): save_sync menolak kolom tak dikenal ----------
def test_journal_save_sync_kolom_tak_dikenal(tmp_path):
    from tradedesk.journal import JournalStore
    store = JournalStore(tmp_path / "j.db")
    store.save_sync("demo1", last_ms=1)
    with pytest.raises(ValueError):
        store.save_sync("demo1", bogus=1)
