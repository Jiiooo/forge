"""T6-2: submit_command (jalur order bersama panel manual dan bot) dipanggil langsung lewat app.state."""
from __future__ import annotations

import pytest

from test_trade_api import BUY, env, wait_ready  # noqa: F401  (fixture env)
from tradedesk.api import CommandRejected


def submit(client, acc, cid, kind="open", req=None):
    return client.portal.call(client.app.state.submit_command, acc, cid, kind, BUY if req is None else req)


def stored(client, acc):
    return client.get(f"/api/commands?account_id={acc}").json()


def test_sukses_tersimpan_dan_diserahkan_ke_worker(env):
    client, handles = env
    row, created = submit(client, "demo1", "sukses01")
    assert created is True and row["client_id"] == "sukses01"
    assert [c["client_id"] for c in stored(client, "demo1")] == ["sukses01"]
    assert len(handles["demo1"].fake.sent) == 1  # worker mengirim ke fake MT5


def test_akun_non_demo_ditolak_403(env):
    client, _ = env
    with pytest.raises(CommandRejected) as e:
        submit(client, "real1", "real0001")
    assert e.value.status == 403
    assert stored(client, "real1") == []


def test_akun_tidak_siap_403(env):
    client, _ = env
    sup = client.app.state.sup
    sup.trade_block_reason = lambda acc: "Akun belum siap"
    with pytest.raises(CommandRejected) as e:
        submit(client, "demo1", "notrdy01")
    assert e.value.status == 403 and e.value.message == "Akun belum siap"
    assert stored(client, "demo1") == []


def test_lot_melebihi_max_lot_422(env):
    client, _ = env
    with pytest.raises(CommandRejected) as e:
        submit(client, "demo1", "bigvol01", req={**BUY, "volume": 5.0})
    assert e.value.status == 422
    assert stored(client, "demo1") == []


def test_client_id_sama_isi_sama_tidak_dibuat_ulang(env):
    client, _ = env
    first, c1 = submit(client, "demo1", "idem0001")
    again, c2 = submit(client, "demo1", "idem0001")
    assert (c1, c2) == (True, False) and again["client_id"] == first["client_id"]
    assert len(stored(client, "demo1")) == 1


def test_client_id_sama_isi_beda_409(env):
    client, _ = env
    submit(client, "demo1", "konflik1")
    with pytest.raises(CommandRejected) as e:
        submit(client, "demo1", "konflik1", req={**BUY, "volume": 0.2})
    assert e.value.status == 409
    assert len(stored(client, "demo1")) == 1


def test_akun_tidak_dikenal_404(env):
    client, _ = env
    with pytest.raises(CommandRejected) as e:
        submit(client, "nope", "noacc001")
    assert e.value.status == 404
