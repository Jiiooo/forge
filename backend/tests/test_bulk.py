"""Tes Bulk Operations (T11): sasaran, irisan tiket (D1), idempotensi (D2), berurutan + batas (D3/D4), kunci real (D5),
close by (D6), pengecualian bot (D8). Bagian runner memakai stub (cepat); bagian API memakai FakeMT5 + supervisor asli."""
from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace

import pytest

from fake_mt5 import FakeMT5
from test_trade_api import H, PASSWORD, make_env, wait_ready  # noqa: F401
from tradedesk import bulk
from tradedesk.bots import BotStore
from tradedesk.bulk import BulkError, BulkRunner, BulkStore, plan_pairs, select_targets
from tradedesk.orders import CommandStore


def pos(ticket, side="buy", symbol="XAUUSD", volume=0.01, profit=0.0, swap=0.0, comment="", t=0):
    return {"ticket": ticket, "symbol": symbol, "side": side, "volume": volume, "profit": profit, "swap": swap,
            "comment": comment, "time_ms": t, "price_open": 1.0, "price_current": 1.0, "sl": 0.0, "tp": 0.0, "magic": 0}


def order(ticket, typ="limit", symbol="XAUUSD", comment=""):
    return {"ticket": ticket, "symbol": symbol, "side": "buy", "type": typ, "volume": 0.01, "price_open": 1.0,
            "comment": comment, "magic": 0}


NOT_BOT = lambda it: False  # noqa: E731


# ---------- sasaran (murni) ----------
def test_targets_each_action():
    P = [pos(1, "buy", profit=5), pos(2, "sell", profit=-3), pos(3, "buy", "EURUSD", profit=-1, swap=2),
         pos(4, "sell", profit=-1, swap=1)]
    O = [order(10, "limit"), order(11, "stop"), order(12, "stop_limit")]

    def t(action, **params):
        return sorted(x["ticket"] for x in select_targets(action, P, O, params, NOT_BOT)[0])

    assert t("close_all") == [1, 2, 3, 4]
    assert t("close_profit") == [1, 3]                    # profit+swap > 0 (tiket 3: -1+2)
    assert t("close_loss") == [2]                         # tiket 4: -1+1 = 0 bukan rugi
    assert t("close_side", side="sell") == [2, 4]
    assert t("close_symbol", symbol="EURUSD") == [3]
    assert t("close_symbol_side", symbol="XAUUSD", side="buy") == [1]
    assert t("delete_all") == [10, 11, 12]
    assert t("delete_limit") == [10]
    assert t("delete_stop") == [11]
    assert t("delete_stop_limit") == [12]


def test_targets_exclude_bot_owned():
    P = [pos(1, comment="td:botcid01"), pos(2)]
    mine, skipped = select_targets("close_all", P, [], {}, lambda it: it["comment"] == "td:botcid01")
    assert [x["ticket"] for x in mine] == [2] and skipped == 1


def test_plan_pairs_unequal_volumes():
    ps = [pos(1, "buy", volume=0.03, t=1), pos(2, "buy", volume=0.01, t=2), pos(3, "sell", volume=0.02, t=3)]
    assert [(a["ticket"], b["ticket"]) for a, b in plan_pairs(ps)] == [(1, 3)]   # 0.02 habis; buy 1 sisa 0.01, tak ada sell lagi
    ps = [pos(1, "buy", volume=0.01, t=1), pos(2, "buy", volume=0.01, t=2), pos(3, "sell", volume=0.02, t=3)]
    assert [(a["ticket"], b["ticket"]) for a, b in plan_pairs(ps)] == [(1, 3), (2, 3)]


# ---------- runner dengan stub ----------
class Rig:
    def __init__(self, positions=None, orders=None, hedging=True, block=None, bot_tickets=()):
        self.positions = positions or []
        self.orders = orders or []
        self.hedging = hedging
        self.block = block
        self.bot = set(bot_tickets)
        self.cmds: dict[str, dict] = {}
        self.sent: list[tuple[str, dict]] = []
        self.events: list[dict] = []
        self.journal: list[tuple] = []
        self.final = "FILLED"
        self.on_send = None
        self.store = BulkStore(":memory:")
        self.runner = BulkRunner(
            store=self.store, submit=self.submit, cmd_get=self.cmds.get,
            snapshot=lambda acc, kind: self.positions if kind == "positions" else self.orders,
            positions_fresh=self.fresh, is_bot=lambda it: it["ticket"] in self.bot,
            block_reason=lambda acc: self.block, margin_mode=lambda acc: "hedging" if self.hedging else "netting",
            journal=lambda *a: self.journal.append(a), emit=self.events.append, rejected_exc=RuntimeError)

    async def fresh(self, acc, symbol):
        return [p for p in self.positions if p["symbol"] == symbol]

    async def submit(self, acc, cid, kind, req):
        self.sent.append((kind, req))
        if self.on_send:
            self.on_send(kind, req)
        self.cmds[cid] = {"status": self.final, "retcode_text": "ok" if self.final == "FILLED" else "gagal"}
        return self.cmds[cid], True

    async def go(self, bulk_id, action, tickets, **kw):
        run, created = self.runner.create("a1", bulk_id, action, kw.get("symbol"), kw.get("side"), tickets)
        task = self.runner.tasks.get(bulk_id)
        if task:
            await task
        return run, created, bulk.run_view(self.store, bulk_id)


def run(coro):
    return asyncio.run(coro)


def test_intersection_gone_new_and_flipped_sign():
    r = Rig([pos(1, profit=-5), pos(2, profit=-4), pos(3, profit=-3)])

    def flip(kind, req):            # tiket 2 berubah untung tepat sebelum dikirim → dilewati
        if req["ticket"] == 1:
            r.positions[1]["profit"] = 2.0
    r.on_send = flip
    # dialog melihat 1,2 dan tiket 9 yang sudah hilang; posisi 3 baru muncul tidak ikut
    _, created, view = run(r.go("aaaaaaa1", "close_loss", [1, 2, 9]))
    assert created
    by = {i["ticket"]: (i["status"], i["reason"]) for i in view["items"]}
    assert by[1][0] == "OK"
    assert by[2][0] == "SKIPPED" and "P/L" in by[2][1]
    assert by[9] == ("SKIPPED", "Sudah tidak ada")
    assert [q["ticket"] for _, q in r.sent] == [1]        # posisi 3 tidak pernah disentuh
    assert view["status"] == "DONE" and r.journal[0][1] == "bulk"


def test_item_filter_mismatch_at_create():
    r = Rig([pos(1, profit=5), pos(2, profit=-5)])
    _, _, view = run(r.go("aaaaaaa2", "close_loss", [1, 2]))
    by = {i["ticket"]: i["status"] for i in view["items"]}
    assert by == {1: "SKIPPED", 2: "OK"}


def test_limit_50_and_empty():
    r = Rig()
    with pytest.raises(BulkError) as e:
        r.runner.create("a1", "aaaaaaa3", "close_all", None, None, list(range(1, 52)))
    assert e.value.status == 422
    with pytest.raises(BulkError):
        r.runner.create("a1", "aaaaaaa3", "close_all", None, None, [])
    with pytest.raises(BulkError):
        r.runner.create("a1", "bad id", "close_all", None, None, [1])
    assert r.sent == []


def test_idempotent_bulk_id_and_conflict():
    r = Rig([pos(1), pos(2)])
    run(r.go("aaaaaaa4", "close_all", [1, 2]))
    assert len(r.sent) == 2

    async def again():
        a = r.runner.create("a1", "aaaaaaa4", "close_all", None, None, [2, 1])
        return a
    view, created = run(again())
    assert created is False and len(r.sent) == 2           # tidak ada kiriman baru
    with pytest.raises(BulkError) as e:
        r.runner.create("a1", "aaaaaaa4", "close_all", None, None, [1])
    assert e.value.status == 409


def test_second_run_same_account_409():
    r = Rig([pos(1), pos(2)])

    async def scenario():
        r.runner.create("a1", "aaaaaaa5", "close_all", None, None, [1])
        with pytest.raises(BulkError) as e:
            r.runner.create("a1", "aaaaaaa6", "close_all", None, None, [2])
        assert e.value.status == 409
        await r.runner.tasks["aaaaaaa5"]
    run(scenario())


def test_timeout_unknown_stops_run(monkeypatch):
    monkeypatch.setattr(bulk, "ITEM_WAIT_S", 0.3)
    r = Rig([pos(1), pos(2), pos(3)])

    async def hang(acc, cid, kind, req):
        r.sent.append((kind, req))        # perintah tidak pernah mencapai status akhir
        return {}, True
    r.submit = hang
    r.runner.submit = hang
    _, _, view = run(r.go("aaaaaaa7", "close_all", [1, 2, 3]))
    assert view["status"] == "STOPPED"
    assert [i["status"] for i in view["items"]] == ["UNKNOWN", "SKIPPED", "SKIPPED"]
    assert len(r.sent) == 1


def test_unknown_command_status_stops_run():
    r = Rig([pos(1), pos(2)])
    r.final = "UNKNOWN"
    _, _, view = run(r.go("aaaaaaa8", "close_all", [1, 2]))
    assert view["status"] == "STOPPED" and [i["status"] for i in view["items"]] == ["UNKNOWN", "SKIPPED"]


def test_rejected_item_continues():
    r = Rig([pos(1), pos(2)])
    r.final = "REJECTED"
    _, _, view = run(r.go("aaaaaaa9", "close_all", [1, 2]))
    assert view["status"] == "DONE" and [i["status"] for i in view["items"]] == ["FAILED", "FAILED"]
    assert view["items"][0]["reason"] == "gagal"


def test_real_account_blocked_no_submit():
    r = Rig([pos(1)], block="Order diblokir: akun REAL")
    with pytest.raises(BulkError) as e:
        r.runner.create("a1", "aaaaaab1", "close_all", None, None, [1])
    assert e.value.status == 403 and r.sent == [] and r.store.get_run("aaaaaab1") is None


def test_bot_positions_excluded_server_side():
    r = Rig([pos(1), pos(2)], bot_tickets=[2])
    _, _, view = run(r.go("aaaaaab2", "close_all", [1, 2]))      # klien (keliru) menyertakan tiket bot
    by = {i["ticket"]: (i["status"], i["reason"]) for i in view["items"]}
    assert by[1][0] == "OK" and by[2] == ("SKIPPED", "Milik bot")
    assert [q["ticket"] for _, q in r.sent] == [1]


def test_delete_orders_uses_cancel_pending():
    r = Rig(orders=[order(10, "limit"), order(11, "stop")])
    _, _, view = run(r.go("aaaaaab3", "delete_limit", [10, 11]))
    assert [i["status"] for i in view["items"]] == ["OK", "SKIPPED"]
    assert r.sent == [("cancel_pending", {"symbol": "XAUUSD", "ticket": 10})]


def test_close_by_unequal_volume_and_leftover():
    r = Rig([pos(1, "buy", volume=0.03, t=1), pos(2, "sell", volume=0.01, t=2), pos(3, "sell", volume=0.01, t=3)])

    def apply(kind, req):      # meniru terminal: kedua posisi berkurang sebesar volume terkecil
        a = next(p for p in r.positions if p["ticket"] == req["ticket"])
        b = next(p for p in r.positions if p["ticket"] == req["ticket_by"])
        v = min(a["volume"], b["volume"])
        for p in (a, b):
            p["volume"] = round(p["volume"] - v, 2)
        r.positions = [p for p in r.positions if p["volume"] > 0]
    r.on_send = apply
    _, _, view = run(r.go("aaaaaab4", "close_by", [1, 2, 3], symbol="XAUUSD"))
    assert [(q["ticket"], q["ticket_by"]) for _, q in r.sent] == [(1, 2), (1, 3)]
    assert view["status"] == "DONE" and [i["status"] for i in view["items"]] == ["OK", "OK"]
    assert [p["ticket"] for p in r.positions] == [1] and r.positions[0]["volume"] == 0.01   # sisa dibiarkan terbuka


def test_close_by_netting_rejected():
    r = Rig([pos(1, "buy"), pos(2, "sell")], hedging=False)
    with pytest.raises(BulkError) as e:
        r.runner.create("a1", "aaaaaab5", "close_by", "XAUUSD", None, [1, 2])
    assert e.value.status == 422 and r.sent == []


def test_recover_marks_running_run_stopped():
    r = Rig()
    r.store.create_run("aaaaaab6", "a1", "close_all", {}, [1, 2], 1)
    r.store.add_item("aaaaaab6", 1, "SENDING")
    r.store.add_item("aaaaaab6", 2, "PENDING")
    assert r.store.recover(5) == ["aaaaaab6"]
    v = bulk.run_view(r.store, "aaaaaab6")
    assert v["status"] == "STOPPED" and [i["status"] for i in v["items"]] == ["UNKNOWN", "SKIPPED"]


# ---------- API dengan FakeMT5 + supervisor ----------
def api_pos(ticket, side=0, symbol="XAUUSD", volume=0.01, profit=0.0, comment="", t_ms=1_000):
    return SimpleNamespace(ticket=ticket, symbol=symbol, type=side, volume=volume, price_open=4180.0, price_current=4180.0,
                           sl=0.0, tp=0.0, swap=0.0, profit=profit, time_msc=t_ms, comment=comment, magic=0)


@pytest.fixture
def env(tmp_path):
    from test_trade_api import make_env as _make
    client, handles = _make(tmp_path, {"demo1": 0, "real1": 2})
    with client:
        assert client.post("/api/login", json={"password": PASSWORD}).status_code == 200
        wait_ready(client)
        yield client, handles, tmp_path


def snap(handles, acc="demo1"):
    """Handle tes tidak punya loop worker: picu snapshot akun/posisi/order secara manual."""
    handles[acc].core._last_snapshot_at = 0.0
    handles[acc].core.snapshot()


def wait_positions(client, n, acc="demo1", handles=None):
    for _ in range(150):
        if handles:
            snap(handles, acc)
        if len(client.get(f"/api/positions?account_id={acc}").json()) == n:
            return
        time.sleep(0.05)
    raise AssertionError("snapshot posisi tidak sampai")


def wait_run(client, bulk_id):
    for _ in range(200):
        v = client.get(f"/api/bulk/{bulk_id}").json()
        if v["status"] != "RUNNING":
            return v
        time.sleep(0.05)
    raise AssertionError("run tidak selesai")


def test_api_close_loss_end_to_end_and_resend(env):
    client, handles, _ = env
    fake: FakeMT5 = handles["demo1"].fake
    fake.positions += [api_pos(1, profit=-5), api_pos(2, profit=4), api_pos(3, 1, profit=-2)]
    wait_positions(client, 3, handles=handles)
    body = {"account_id": "demo1", "bulk_id": "abcd1234", "action": "close_loss", "tickets": [1, 3]}
    r = client.post("/api/bulk", json=body, headers=H)
    assert r.status_code == 200 and r.json()["created"] is True
    v = wait_run(client, "abcd1234")
    assert v["status"] == "DONE" and [i["status"] for i in v["items"]] == ["OK", "OK"]
    assert [p.ticket for p in fake.positions] == [2]
    assert len(fake.sent) == 2
    again = client.post("/api/bulk", json=body, headers=H)       # kirim ulang → tanpa order baru
    assert again.status_code == 200 and again.json()["created"] is False and len(fake.sent) == 2
    assert client.post("/api/bulk", json={**body, "tickets": [1]}, headers=H).status_code == 409


def test_api_close_by_hedging_and_netting(env):
    client, handles, _ = env
    fake: FakeMT5 = handles["demo1"].fake
    fake.positions += [api_pos(1, 0, volume=0.02, t_ms=1), api_pos(2, 1, volume=0.01, t_ms=2), api_pos(3, 0, t_ms=3)]
    wait_positions(client, 3, handles=handles)
    r = client.post("/api/bulk", json={"account_id": "demo1", "bulk_id": "cb000001", "action": "close_by",
                                       "symbol": "XAUUSD", "tickets": [1, 2, 3]}, headers=H)
    assert r.status_code == 200, r.text
    v = wait_run(client, "cb000001")
    assert v["status"] == "DONE" and v["items"][0]["status"] == "OK", v
    assert [(p.ticket, p.volume) for p in fake.positions] == [(1, 0.01), (3, 0.01)]    # sisa buy dibiarkan terbuka
    assert fake.sent[0]["action"] == 10 and fake.sent[0]["position_by"] == 2
    # akun netting: server menolak 422 tanpa kirim apa pun
    fake.margin_mode = 0
    fake.positions += [api_pos(4, 1, t_ms=4)]
    n = len(fake.sent)
    for _ in range(40):
        snap(handles)
        if client.get("/api/account-snapshot?account_id=demo1").json().get("margin_mode") == "netting":
            break
        time.sleep(0.05)
    r = client.post("/api/bulk", json={"account_id": "demo1", "bulk_id": "cb000002", "action": "close_by",
                                       "symbol": "XAUUSD", "tickets": [1, 4]}, headers=H)
    assert r.status_code == 422 and len(fake.sent) == n


def test_api_real_account_blocked_and_bot_excluded(env):
    client, handles, tmp_path = env
    r = client.post("/api/bulk", json={"account_id": "real1", "bulk_id": "re000001", "action": "close_all", "tickets": [1]},
                    headers=H)
    assert r.status_code == 403 and not getattr(handles["real1"].fake, "sent", [])
    fake: FakeMT5 = handles["demo1"].fake
    BotStore(tmp_path / "td.db").add_command("botcid01", "botx")
    fake.positions += [api_pos(1, comment="td:botcid01"), api_pos(2)]
    wait_positions(client, 2, handles=handles)
    assert {p["ticket"]: p["bot"] for p in client.get("/api/positions?account_id=demo1").json()} == {1: True, 2: False}
    r = client.post("/api/bulk", json={"account_id": "demo1", "bulk_id": "bt000001", "action": "close_all",
                                       "tickets": [1, 2]}, headers=H)
    assert r.status_code == 200
    v = wait_run(client, "bt000001")
    assert {i["ticket"]: i["status"] for i in v["items"]} == {1: "SKIPPED", 2: "OK"}
    assert [p.ticket for p in fake.positions] == [1]


def test_api_requires_csrf_and_session(env):
    client, _, _ = env
    assert client.post("/api/bulk", json={"account_id": "demo1"}).status_code in (400, 403)


# ---------- close_by di lapisan orders/worker ----------
def test_close_by_request_validate_and_reconcile():
    from tradedesk import orders
    req = {"symbol": "XAUUSD", "ticket": 1, "ticket_by": 2, "volume": 0.03, "volume_by": 0.01}
    out = orders.build_request("abcd1234", "close_by", req, filling_mode=2, bid=1.0, ask=1.1, deviation=10)
    assert out["action"] == 10 and out["position"] == 1 and out["position_by"] == 2 and out["comment"] == "td:abcd1234"
    orders.validate("close_by", req, {}, None, None, None)
    with pytest.raises(orders.ValidationError):
        orders.validate("close_by", {**req, "ticket_by": 1}, {}, None, None, None)

    class GW:
        def __init__(self, ps): self.ps = ps
        def positions_get(self): return self.ps
    P = lambda t, v: SimpleNamespace(ticket=t, volume=v)  # noqa: E731
    assert orders._reconcile_close_by(req, GW([P(1, 0.02)])).status == "FILLED"     # ticket_by hilang, sisa 0.03-0.01
    assert orders._reconcile_close_by(req, GW([])).status == "FILLED"               # keduanya hilang
    assert orders._reconcile_close_by(req, GW([P(1, 0.03), P(2, 0.01)])).status is None
    assert orders._reconcile_close_by(req, GW([P(1, 0.01)])).status is None         # volume sisa tidak cocok


def test_worker_maps_stop_limit_and_margin_mode():
    from tradedesk.worker import MARGIN_MODE, WorkerCore
    assert MARGIN_MODE[2] == "hedging" and MARGIN_MODE[0] == "netting"
    o = SimpleNamespace(ticket=1, symbol="X", type=6, volume_current=0.1, price_open=1.0, sl=0, tp=0, time_setup_msc=0,
                        comment="", magic=0)
    core = WorkerCore.__new__(WorkerCore)
    core.to_utc_ms = lambda v: v
    assert core._order(o)["type"] == "stop_limit" and core._order(o)["side"] == "buy"
    o.type = 7
    assert core._order(o)["type"] == "stop_limit" and core._order(o)["side"] == "sell"
