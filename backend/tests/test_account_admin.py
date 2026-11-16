"""T7A-3: alur tambah/hapus akun lewat app (probe palsu, operasi terminal nyata di tmp_path, worker FakeMT5)."""
from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fake_mt5 import FakeMT5
from test_trade_api import BUY, PASSWORD, ORIGIN, TradingHandle
from tradedesk import account_admin, terminals
from tradedesk.account_admin import TerminalOps
from tradedesk.api import create_app
from tradedesk.auth import Auth
from tradedesk.config import Settings
from tradedesk.probe import CANCELLED, FAILED, IDENTIFIED, TIMED_OUT, WAITING_LOGIN, ProbeEvent
from tradedesk.registry import Registry

H = {"X-TradeDesk": "1"}
IDENT = {"login": 777, "server": "New-Srv", "company": "Exness", "name": "Tester", "trade_mode": "demo", "currency": "USD"}


class FakeProbe:
    """Probe palsu: tes mendorong event lewat push(); cancel menghasilkan CANCELLED."""

    def __init__(self, path: str) -> None:
        self.path, self.events, self.running, self.cancelled, self.terminated = path, [], True, False, False

    def push(self, ev: ProbeEvent) -> None:
        self.events.append(ev)
        if ev.status != WAITING_LOGIN:
            self.running = False

    def poll(self):
        out, self.events = self.events, []
        return out

    def send_cancel(self) -> None:
        self.cancelled = True
        self.push(ProbeEvent(CANCELLED, 0, "Dibatalkan"))

    def alive(self) -> bool:
        return self.running

    def terminate(self) -> None:
        self.terminated, self.running = True, False


class Ops(TerminalOps):
    """Operasi terminal nyata di tmp_path; proses tidak ada, jadi close_terminal cepat. Bisa dibuat gagal."""
    fail_close = False
    fail_delete = False

    @staticmethod
    def close_terminal(path, *a, **kw):
        return False if Ops.fail_close else terminals.close_terminal(path, grace_s=0.0)

    @staticmethod
    def delete_terminal_folder(root, path, active, *a, **kw):
        if Ops.fail_delete:
            raise PermissionError("file terkunci")
        return terminals.delete_terminal_folder(root, path, active)


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    monkeypatch.setattr(account_admin, "POLL_S", 0.02)
    monkeypatch.setattr(account_admin, "CANCEL_WAIT_S", 1.0)
    Ops.fail_close = Ops.fail_delete = False


class Env:
    def __init__(self, tmp_path: Path, modes: dict[str, int], extra_modes: dict[str, int] | None = None) -> None:
        self.tmp, self.probes, self.handles = tmp_path, [], {}
        self.root = tmp_path / "mt5"
        tpl = self.root / "_template"
        tpl.mkdir(parents=True)
        (tpl / "terminal64.exe").write_bytes(b"x")
        (tpl / "Config").mkdir()
        accounts = []
        for i, acc in enumerate(modes):
            d = self.root / acc
            d.mkdir()
            (d / "terminal64.exe").write_bytes(b"x")
            accounts.append({"id": acc, "broker": "Exness", "login": 1000 + i, "server": f"S{i}",
                             "terminal_path": str(d / "terminal64.exe")})
        (tmp_path / "accounts.json").write_text(json.dumps(accounts), encoding="utf-8")
        self.settings = Settings(host="127.0.0.1", port=8000, db_path=tmp_path / "td.db", accounts_file=tmp_path / "accounts.json",
                                 metrics_dir=tmp_path / "metrics", frontend_dist=tmp_path / "nodist", terminals_dir=self.root)
        reg = Registry(self.settings.db_path)
        Auth(reg).set_password(PASSWORD)
        reg.close()
        self.modes = {**modes, **(extra_modes or {})}
        self.make_client()

    def make_client(self) -> None:
        def spawn(spec):
            mode = self.modes.get(spec.id, 0)
            fake = FakeMT5(login=spec.login, server=spec.server, trade_mode=mode)
            self.handles[spec.id] = TradingHandle(spec, fake, self.settings.db_path)
            return self.handles[spec.id]

        def probe_spawn(path):
            p = FakeProbe(path)
            self.probes.append(p)
            return p

        self.client = TestClient(create_app(self.settings, spawn=spawn, probe_spawn=probe_spawn, terminal_ops=Ops), base_url=ORIGIN)

    def __enter__(self):
        self.client.__enter__()
        assert self.client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        return self

    def __exit__(self, *a):
        self.client.__exit__(*a)

    def wait(self, pred, what="kondisi"):
        for _ in range(300):
            v = pred()
            if v:
                return v
            time.sleep(0.02)
        raise AssertionError(f"menunggu {what} habis waktu")

    def pending(self):
        return self.client.get("/api/accounts/pending").json()

    def wait_state(self, state):
        return self.wait(lambda: (p := self.pending()) and p["state"] == state and p, f"state {state}")

    def healthy(self, *ids):
        def ok():
            rows = {a["id"]: a for a in self.client.get("/api/accounts").json()}
            return all(i in rows and rows[i]["health"]["state"] == "HEALTHY" for i in ids)
        self.wait(ok, "HEALTHY")
        snaps = self.client.app.state.admin.snapshots

        def snapped():     # worker nyata mengirim snapshot posisi/order dalam 500 ms; di tes kita memicu poll
            for i in ids:
                self.handles[i].core.poll()
            return all(("positions", i) in snaps and ("orders", i) in snaps for i in ids)
        self.wait(snapped, "snapshot posisi/order")

    def start_add(self, acc_id="baru", label=None):
        return self.client.post("/api/accounts/pending", json={"id": acc_id, "label": label}, headers=H)

    def to_identified(self, acc_id="baru", ident=IDENT):
        assert self.start_add(acc_id).status_code == 202
        self.wait_state(WAITING_LOGIN)
        probe = self.wait(lambda: self.probes[-1] if self.probes else None, "probe")
        probe.push(ProbeEvent(WAITING_LOGIN, 3, "Menunggu login"))
        probe.push(ProbeEvent(IDENTIFIED, 4, "", dict(ident)))
        self.wait_state(IDENTIFIED)
        return probe

    def delete(self, acc_id, confirm=None, **kw):
        return self.client.request("DELETE", f"/api/accounts/{acc_id}", json={"confirm_id": confirm or acc_id, **kw}, headers=H)

    def folder(self, acc_id):
        return self.root / acc_id


@pytest.fixture
def env(tmp_path):
    with Env(tmp_path, {"d1": 0, "d2": 0}) as e:
        e.healthy("d1", "d2")
        yield e


# ---------- tambah ----------
def test_full_add_flow_registers_account_and_starts_worker(env):
    ws_events = []
    cookie = f"td_session={env.client.cookies['td_session']}"
    with env.client.websocket_connect("/api/ws", headers={"origin": ORIGIN, "cookie": cookie}) as ws:
        probe = env.to_identified("baru")
        assert env.folder("baru").is_dir() and probe.path == str(env.folder("baru") / "terminal64.exe")
        p = env.pending()
        assert p["attempts"] == 4 and p["identity"] == IDENT
        assert env.client.post("/api/accounts/pending/confirm", json={}, headers=H).json()["state"] == "ADDED"
        env.healthy("baru")
        for _ in range(60):
            m = ws.receive_json()
            ws_events.append(m["type"])
            if m["type"] == "accounts_changed":
                break
    assert "accounts_changed" in ws_events
    rows = {a["id"]: a for a in env.client.get("/api/accounts").json()}
    assert rows["baru"]["login"] == 777 and rows["baru"]["server"] == "New-Srv" and rows["baru"]["trade_mode"] == "demo"
    assert env.settings.terminals_dir / "baru" == env.folder("baru") and env.folder("baru").is_dir()
    reg = Registry(env.settings.db_path)
    assert {s.id for s in reg.list()} == {"d1", "d2", "baru"} and reg.created_by("baru") == "app"
    reg.close()
    assert env.pending()["state"] == "ADDED"       # alur akhir tetap terbaca


def test_invalid_reused_and_concurrent_ids(env):
    assert env.start_add("A").status_code == 422
    assert env.start_add("_template").status_code == 422
    assert env.start_add("d1").status_code == 422                       # sudah ada
    assert env.start_add("baru").status_code == 202
    r = env.start_add("lain")
    assert r.status_code == 409 and "baru" in r.json()["detail"]        # satu alur sekaligus
    env.client.post("/api/accounts/pending/cancel", json={}, headers=H)
    env.wait_state("CANCELLED")
    env.to_identified("baru2", {**IDENT, "login": 888})
    env.client.post("/api/accounts/pending/confirm", json={}, headers=H)
    env.healthy("baru2")
    assert env.delete("baru2").status_code == 200
    r = env.start_add("baru2")
    assert r.status_code == 422 and "pernah dipakai" in r.json()["detail"]   # id terhapus tidak dipakai ulang


def test_rejected_duplicate_cleans_up(env):
    assert env.start_add("dupe").status_code == 202
    env.wait_state(WAITING_LOGIN)
    p = env.wait(lambda: env.probes[-1] if env.probes else None)
    p.push(ProbeEvent(IDENTIFIED, 1, "", {**IDENT, "login": 1000, "server": "S0"}))   # sama dengan d1
    st = env.wait_state("REJECTED_DUPLICATE")
    assert "d1" in st["detail"] and not env.folder("dupe").exists() and (env.folder("d1")).is_dir()


@pytest.mark.parametrize("state", ["FAILED", "TIMED_OUT"])
def test_probe_failure_cleans_up(env, state):
    env.start_add("gagal")
    env.wait_state(WAITING_LOGIN)
    p = env.wait(lambda: env.probes[-1] if env.probes else None)
    p.push(ProbeEvent(state, 2, "habis"))
    env.wait_state(state)
    assert not env.folder("gagal").exists()


def test_probe_dying_silently_is_failed(env):
    env.start_add("mati")
    env.wait_state(WAITING_LOGIN)
    p = env.wait(lambda: env.probes[-1] if env.probes else None)
    p.running = False
    env.wait_state("FAILED")
    assert not env.folder("mati").exists()


def test_cancel_while_waiting_login(env):
    env.start_add("batal")
    env.wait_state(WAITING_LOGIN)
    p = env.wait(lambda: env.probes[-1] if env.probes else None)
    assert env.folder("batal").is_dir()
    assert env.client.post("/api/accounts/pending/cancel", json={}, headers=H).json()["state"] == "CANCELLED"
    assert p.cancelled and not env.folder("batal").exists()


def test_cancel_when_probe_ignores_cancel_terminates_it(env):
    env.start_add("bandel")
    env.wait_state(WAITING_LOGIN)
    p = env.wait(lambda: env.probes[-1] if env.probes else None)
    p.send_cancel = lambda: None
    env.client.post("/api/accounts/pending/cancel", json={}, headers=H)
    env.wait_state("CANCELLED")
    assert p.terminated and not env.folder("bandel").exists()


def test_cancel_when_identified_cleans_up(env):
    env.to_identified("batal2")
    assert env.client.post("/api/accounts/pending/cancel", json={}, headers=H).json()["state"] == "CANCELLED"
    assert not env.folder("batal2").exists()
    reg = Registry(env.settings.db_path)
    assert reg.active_count() == 2
    reg.close()


def test_cancel_during_copy_cleans_up(env, monkeypatch):
    real = Ops.copy_template

    def slow_copy(root, acc_id):
        time.sleep(0.3)
        return real(root, acc_id)
    monkeypatch.setattr(Ops, "copy_template", staticmethod(slow_copy))
    env.start_add("lambat")
    assert env.pending()["state"] == "COPYING"
    env.client.post("/api/accounts/pending/cancel", json={}, headers=H)
    assert env.pending()["state"] == "CANCELLED" and not env.folder("lambat").exists()
    assert not env.probes


def test_copy_failure_leaves_foreign_folder_alone(env, monkeypatch):
    def bad_copy(root, acc_id):
        raise terminals.TerminalError("Template terminal tidak bersih")
    monkeypatch.setattr(Ops, "copy_template", staticmethod(bad_copy))
    (env.root / "milik-orang").mkdir()
    (env.root / "milik-orang" / "terminal64.exe").write_bytes(b"x")
    env.start_add("milik-orang")
    st = env.wait_state("FAILED")
    assert "tidak bersih" in st["detail"] and (env.root / "milik-orang" / "terminal64.exe").is_file()


def test_cleanup_failure_is_reported_not_silent(env):
    Ops.fail_delete = True
    env.start_add("sisa")
    env.wait_state(WAITING_LOGIN)
    env.client.post("/api/accounts/pending/cancel", json={}, headers=H)
    st = env.pending()
    assert st["state"] == "CANCELLED" and "tidak terhapus" in st["detail"] and str(env.folder("sisa")) in st["detail"]
    assert env.folder("sisa").is_dir()


def test_confirm_requires_identified(env):
    assert env.client.post("/api/accounts/pending/confirm", json={}, headers=H).status_code == 409
    assert env.client.post("/api/accounts/pending/cancel", json={}, headers=H).status_code == 409


def test_new_flow_allowed_after_terminal_state(env):
    env.start_add("satu")
    env.wait_state(WAITING_LOGIN)
    env.client.post("/api/accounts/pending/cancel", json={}, headers=H)
    assert env.start_add("dua").status_code == 202
    env.wait_state(WAITING_LOGIN)
    assert env.pending()["id"] == "dua"
    env.client.post("/api/accounts/pending/cancel", json={}, headers=H)


def test_real_account_can_be_added_but_orders_stay_blocked(tmp_path):
    with Env(tmp_path, {"d1": 0, "d2": 0}, {"real-new": 2}) as env:
        env.healthy("d1", "d2")
        env.to_identified("real-new", {**IDENT, "trade_mode": "real", "login": 999})
        assert env.pending()["identity"]["trade_mode"] == "real"
        assert env.client.post("/api/accounts/pending/confirm", json={}, headers=H).status_code == 200
        env.healthy("real-new")
        r = env.client.post("/api/commands", json={"client_id": "abcd1234", "account_id": "real-new", "kind": "open",
                                                   "request": BUY}, headers=H)
        assert r.status_code == 403 and "REAL" in r.text
        assert getattr(env.handles["real-new"].fake, "sent", []) == []


def test_pending_routes_need_session_and_csrf(tmp_path):
    with Env(tmp_path, {"d1": 0, "d2": 0}) as env:
        env.healthy("d1")
        for method, path in (("GET", "/api/accounts/pending"), ("POST", "/api/accounts/pending"),
                             ("POST", "/api/accounts/pending/confirm"), ("POST", "/api/accounts/pending/cancel"),
                             ("DELETE", "/api/accounts/d2")):
            bare = TestClient(env.client.app, base_url=ORIGIN)
            assert bare.request(method, path, json={}, headers=H).status_code == 401, path
        c = env.client
        assert c.post("/api/accounts/pending", json={"id": "x1x"}).status_code == 403
        assert c.post("/api/accounts/pending/cancel", json={}).status_code == 403
        assert c.request("DELETE", "/api/accounts/d2", json={"confirm_id": "d2"}).status_code == 403
        assert env.folder("d2").is_dir()


# ---------- hapus ----------
def test_last_account_is_never_deletable(tmp_path):
    with Env(tmp_path, {"solo": 0}) as env:
        env.healthy("solo")
        assert env.client.get("/api/accounts").json()[0]["deletable"] is False
        r = env.delete("solo")
        assert r.status_code == 409 and "terakhir" in r.json()["detail"]
        assert env.delete("solo", force_unverified=True).status_code == 409
        assert env.folder("solo").is_dir()


def test_last_account_check_comes_after_confirm_check(env):
    assert env.delete("d1", confirm="salah").status_code == 409
    assert env.delete("tidak-ada").status_code == 404
    assert env.folder("d1").is_dir()


def test_delete_success_cleans_data_and_keeps_history(env):
    c = env.client
    # data milik d2
    c.put("/api/watchlist/d2", json={"symbols": ["XAUUSD"]}, headers=H)
    c.put("/api/trade-settings/d2", json={"max_lot": 2}, headers=H)
    assert c.post("/api/commands", json={"client_id": "abcd1234", "account_id": "d2", "kind": "open", "request": BUY},
                  headers=H).status_code == 200
    pos_of = lambda: c.get("/api/positions", params={"account_id": "d2"}).json()  # noqa: E731
    env.wait(lambda: (env.handles["d2"].core.poll() or True) and pos_of(), "posisi terbuka")
    env.handles["d2"].fake.positions.clear()       # tutup agar tidak menghalangi hapus
    env.wait(lambda: (env.handles["d2"].core.poll() or True) and not pos_of(), "posisi kosong")
    con = sqlite3.connect(env.settings.db_path)
    con.execute("INSERT INTO alerts (id, account_id, symbol, cond, price, ref_side, message, status, version, created_at, updated_at)"
                " VALUES ('al-12345678','d2','XAUUSD','cross',1,1,'m','active',1,1,1)")
    con.execute("INSERT INTO drawings (id, account_id, symbol_key, tool, points, style, tf_visibility, version, created_at, updated_at)"
                " VALUES ('dr-12345678','d2','k','line','[]','{}','[]',1,1,1)")
    con.execute("INSERT INTO journal_deals (account_id, ticket, time_ms) VALUES ('d2',1,1)")
    con.execute("INSERT INTO journal_trades (account_id, position_id, seq) VALUES ('d2',1,0)")
    con.execute("INSERT INTO journal_sync (account_id, last_ms) VALUES ('d2',1)")
    con.commit()
    con.close()
    r = env.delete("d2")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] and body["folder_deleted"] is True and body["from_file"] is True
    assert not env.folder("d2").exists() and env.folder("d1").is_dir()
    assert [a["id"] for a in c.get("/api/accounts").json()] == ["d1"]
    con = sqlite3.connect(env.settings.db_path)
    assert con.execute("SELECT status FROM alerts WHERE id='al-12345678'").fetchone()[0] == "cancelled"
    assert con.execute("SELECT COUNT(*) FROM drawings WHERE account_id='d2'").fetchone()[0] == 0
    for tbl in ("journal_deals", "journal_trades", "journal_sync"):                                    # E10-6
        assert con.execute(f"SELECT COUNT(*) FROM {tbl} WHERE account_id='d2'").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM commands WHERE account_id='d2'").fetchone()[0] == 1     # riwayat disimpan
    assert con.execute("SELECT COUNT(*) FROM settings WHERE key='trade:d2'").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM watchlists WHERE account_id='d2'").fetchone()[0] == 0
    assert con.execute("SELECT deleted_at FROM accounts WHERE id='d2'").fetchone()[0] is not None
    con.close()
    assert list(env.settings.backup_path.glob("tradedesk-*.db"))                                      # backup dibuat dulu
    assert c.get("/api/watchlist/d2").status_code == 404
    env.healthy("d1")                                                                                  # akun lain utuh


def test_delete_blocked_by_sending_or_unknown_command(env):
    con = sqlite3.connect(env.settings.db_path)
    cols = [r[1] for r in con.execute("PRAGMA table_info(commands)")]
    for status in ("SENDING", "UNKNOWN"):
        con.execute("DELETE FROM commands")
        row = {"client_id": f"cid-{status}", "account_id": "d2", "kind": "open", "request": "{}", "status": status,
               "created_at": 1, "updated_at": 1, "expires_at": 2}
        use = {k: v for k, v in row.items() if k in cols}
        con.execute(f"INSERT INTO commands ({','.join(use)}) VALUES ({','.join('?' * len(use))})", tuple(use.values()))
        con.commit()
        r = env.delete("d2")
        assert r.status_code == 409 and status in r.json()["detail"], status
        assert env.folder("d2").is_dir()
    con.close()


@pytest.mark.parametrize("state", ["RUNNING", "PAUSED", "PAUSED_UNCERTAIN", "HALTED_DAILY_LOSS"])
def test_delete_blocked_by_active_bot(env, state):
    bots = env.client.app.state.bots
    bot = bots.store.create("sma_cross", "d2", "XAUUSD", "M5", {}, {})
    bots.store.set_state(bot["id"], state)
    r = env.delete("d2")
    assert r.status_code == 409 and bot["id"] in r.json()["detail"] and env.folder("d2").is_dir()


@pytest.mark.parametrize("state", ["STOPPED", "BLOCKED_REAL"])
def test_delete_removes_stopped_bots(env, state):
    bots = env.client.app.state.bots
    bot = bots.store.create("sma_cross", "d2", "XAUUSD", "M5", {}, {})
    bots.store.set_state(bot["id"], state)
    assert env.delete("d2").status_code == 200
    assert bots.store.get(bot["id"]) is None


def test_delete_blocked_by_open_position_or_order(env):
    c = env.client
    assert c.post("/api/commands", json={"client_id": "abcd1234", "account_id": "d2", "kind": "open", "request": BUY},
                  headers=H).status_code == 200
    env.wait(lambda: (env.handles["d2"].core.poll() or True) and c.get("/api/positions", params={"account_id": "d2"}).json(),
             "posisi terbuka")
    r = env.delete("d2")
    assert r.status_code == 409 and "posisi" in r.json()["detail"].lower() and env.folder("d2").is_dir()
    assert len(c.get("/api/accounts").json()) == 2


def test_disconnected_account_needs_force_unverified(env):
    sup = env.client.app.state.sup
    from tradedesk.protocol import State
    sup.accounts["d2"].state = State.NEEDS_LOGIN
    r = env.delete("d2")
    assert r.status_code == 409 and r.json()["detail"]["needs_force"] is True and env.folder("d2").is_dir()
    r2 = env.delete("d2", force_unverified=True)
    assert r2.status_code == 200 and not env.folder("d2").exists()


def test_backup_failure_changes_nothing(env, monkeypatch):
    def boom(*a, **k):
        raise OSError("disk penuh")
    monkeypatch.setattr(account_admin.backup, "make_backup", boom)
    r = env.delete("d2")
    assert r.status_code == 503 and "Backup" in r.json()["detail"]
    assert env.folder("d2").is_dir() and len(env.client.app.state.sup.accounts) == 2
    reg = Registry(env.settings.db_path)
    assert reg.active_count() == 2
    reg.close()


def test_folder_outside_root_account_deleted_folder_untouched(tmp_path):
    outside = tmp_path / "luar" / "terminal64.exe"
    outside.parent.mkdir(parents=True)
    outside.write_bytes(b"x")
    env = Env(tmp_path, {"d1": 0, "d2": 0})
    rows = json.loads((tmp_path / "accounts.json").read_text(encoding="utf-8"))
    rows[1]["terminal_path"] = str(outside)          # akun lama dari accounts.json di lokasi lain
    (tmp_path / "accounts.json").write_text(json.dumps(rows), encoding="utf-8")
    with env:
        env.healthy("d1", "d2")
        r = env.delete("d2")
        assert r.status_code == 200
        body = r.json()
        assert body["folder_deleted"] is False and str(outside.parent) in body["folder_detail"]
        assert outside.is_file()


def test_locked_folder_reports_leftover(env):
    Ops.fail_delete = True
    r = env.delete("d2")
    assert r.status_code == 200 and r.json()["folder_deleted"] is False and "terkunci" in r.json()["folder_detail"]
    assert [a["id"] for a in env.client.get("/api/accounts").json()] == ["d1"]       # akun tetap terhapus


def test_restart_runs_app_accounts_and_not_deleted(tmp_path):
    with Env(tmp_path, {"d1": 0, "d2": 0}) as env:
        env.healthy("d1", "d2")
        env.to_identified("baru")
        env.client.post("/api/accounts/pending/confirm", json={}, headers=H)
        env.healthy("baru")
        assert env.delete("d2").status_code == 200
    env.handles, env.probes = {}, []
    env.make_client()
    with env:
        env.healthy("d1", "baru")
        ids = sorted(a["id"] for a in env.client.get("/api/accounts").json())
        assert ids == ["baru", "d1"] and "d2" not in env.handles


def test_other_workers_untouched_by_add_and_delete(env):
    h1 = env.handles["d1"]
    env.to_identified("baru")
    env.client.post("/api/accounts/pending/confirm", json={}, headers=H)
    env.healthy("baru")
    assert env.delete("baru").status_code == 200
    assert env.handles["d1"] is h1 and env.client.app.state.sup.accounts["d1"].total_restarts == 0


# ---------- perbaikan review T7A-3 ----------
def test_healthy_without_snapshots_needs_force(env):
    snaps = env.client.app.state.admin.snapshots
    snaps.pop(("positions", "d2"), None)
    snaps.pop(("orders", "d2"), None)
    r = env.delete("d2")
    assert r.status_code == 409 and r.json()["detail"]["needs_force"] is True and env.folder("d2").is_dir()
    assert env.delete("d2", force_unverified=True).status_code == 200
    assert not env.folder("d2").exists()


def test_healthy_with_empty_snapshots_passes(env):
    snaps = env.client.app.state.admin.snapshots
    snaps[("positions", "d2")] = {"items": []}
    snaps[("orders", "d2")] = {"items": []}
    assert env.delete("d2").status_code == 200


def test_only_positions_snapshot_is_refused(env):
    snaps = env.client.app.state.admin.snapshots
    snaps[("positions", "d2")] = {"items": []}
    snaps.pop(("orders", "d2"), None)
    r = env.delete("d2")
    assert r.status_code == 409 and r.json()["detail"]["needs_force"] is True


def test_identified_times_out_and_cleans_up(env, monkeypatch):
    monkeypatch.setattr(account_admin, "IDENTIFIED_TIMEOUT_S", 0.3)
    env.client.app.state.admin.identified_timeout_s = 0.3
    env.to_identified("lupa")
    st = env.wait_state("TIMED_OUT")
    assert "konfirmasi" in st["detail"] and not env.folder("lupa").exists()
    assert env.client.post("/api/accounts/pending/confirm", json={}, headers=H).status_code == 409


def test_accounts_list_has_terminal_dir(env):
    rows = {a["id"]: a for a in env.client.get("/api/accounts").json()}
    assert Path(rows["d1"]["terminal_dir"]) == env.folder("d1")
