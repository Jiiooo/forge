"""Tes T13B-2: statistik jurnal, filter, CSV, catatan, lampiran, hapus akun, backup."""
from __future__ import annotations

import time
from datetime import datetime, timezone

import pytest

from tradedesk import backup
from tradedesk.journal import JournalStore
from tradedesk.journal_stats import compute, resolve_tz, sessions_of
from test_drawings import H, api  # noqa: F401  (fixture `api`)

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


def utc(y, mo, d, h, mi=0) -> int:
    return int(datetime(y, mo, d, h, mi, tzinfo=timezone.utc).timestamp() * 1000)


def tr(pid, net, r, open_ms, close_ms, acc="ex1", symbol="EURUSD", source="manual", seq=0, status="closed"):
    return {"account_id": acc, "position_id": pid, "seq": seq, "symbol": symbol, "side": "buy", "open_ms": open_ms,
            "close_ms": close_ms, "volume": 1.0, "open_price": 1.1, "close_price": 1.2, "initial_sl": None, "sl_source": None,
            "net": net, "r_multiple": r, "source": source, "status": status}


T0 = utc(2026, 1, 5, 20)   # Senin 20:00 UTC = Selasa 03:00 WIB
SET = [tr(1, 10, 2.0, T0, T0 + 1000), tr(2, 20, 1.0, T0, T0 + 2000), tr(3, -5, -1.0, T0, T0 + 3000),
       tr(4, -15, None, T0, T0 + 4000), tr(5, 99, 9.0, T0, None, status="open")]


# ---------- statistik murni ----------
def test_summary_hand_computed():
    s = compute(SET, lambda a: "USD", {}, "UTC")["currencies"]["USD"]["summary"]
    assert (s["count"], s["wins"], s["losses"]) == (4, 2, 2)           # trade open diabaikan
    assert s["win_rate"] == 0.5 and s["profit_factor"] == pytest.approx(1.5)
    assert s["avg_win"] == 15 and s["avg_loss"] == -10 and s["net"] == 10 and s["expectancy"] == 2.5
    assert s["r_count"] == 3 and s["avg_r"] == pytest.approx(2 / 3) and s["expectancy_r"] == pytest.approx(2 / 3)
    assert s["equity"] == [[T0 + 1000, 10], [T0 + 2000, 30], [T0 + 3000, 25], [T0 + 4000, 10]]
    assert s["max_drawdown"] == 20 and s["max_drawdown_pct"] == pytest.approx(20 / 30 * 100)


def test_drawdown_pct_uses_start_balance():
    s = compute(SET, lambda a: "USD", {"ex1": 100.0}, "UTC")["currencies"]["USD"]["summary"]
    assert s["max_drawdown"] == 20 and s["max_drawdown_pct"] == pytest.approx(20 / 130 * 100)


def test_profit_factor_null_without_losses_and_empty():
    wins = [tr(1, 5, None, T0, T0 + 1), tr(2, 7, None, T0, T0 + 2)]
    s = compute(wins, lambda a: "USD", {})["currencies"]["USD"]["summary"]
    assert s["profit_factor"] is None and s["avg_loss"] is None and s["avg_r"] is None and s["r_count"] == 0
    assert compute([], lambda a: "USD", {})["currencies"] == {}


def test_hour_weekday_with_timezone_jakarta():
    g = compute(SET, lambda a: "USD", {}, "Asia/Jakarta")["currencies"]["USD"]["groups"]
    assert [(r["key"], r["count"]) for r in g["hour"]] == [(3, 4)]       # 20:00 UTC = 03:00 WIB
    assert [(r["key"], r["count"]) for r in g["weekday"]] == [(1, 4)]    # Selasa
    gu = compute(SET, lambda a: "USD", {}, "UTC")["currencies"]["USD"]["groups"]
    assert [(r["key"], r["count"]) for r in gu["hour"]] == [(20, 4)] and gu["weekday"][0]["key"] == 0


def test_sessions_overlap_counted_in_both():
    assert sessions_of(utc(2026, 1, 5, 7, 30)) == ["asia", "london"]
    assert sessions_of(utc(2026, 1, 5, 13)) == ["london", "newyork"]
    assert sessions_of(utc(2026, 1, 5, 22)) == []
    ts = [tr(1, 10, None, utc(2026, 1, 5, 7, 30), 1), tr(2, -4, None, utc(2026, 1, 5, 13), 2)]
    g = {r["key"]: r for r in compute(ts, lambda a: "USD", {})["currencies"]["USD"]["groups"]["session"]}
    assert g["asia"]["count"] == 1 and g["london"]["count"] == 2 and g["newyork"]["count"] == 1 and g["london"]["net"] == 6


def test_mixed_currencies_kept_apart():
    ts = [tr(1, 10, None, T0, T0 + 1, acc="u"), tr(2, 5000, None, T0, T0 + 2, acc="j")]
    out = compute(ts, {"u": "USD", "j": "JPY"}.get, {})["currencies"]
    assert out["USD"]["summary"]["net"] == 10 and out["JPY"]["summary"]["net"] == 5000


def test_invalid_tz():
    with pytest.raises(ValueError):
        resolve_tz("Mars/Olympus")


# ---------- API ----------
def seed(api_client):
    js = api_client.app.state.journal.store
    rows = [tr(1, 10, 2.0, T0, T0 + 1000, symbol="XAUUSD"), tr(2, -5, -1.0, T0, T0 + 2000, symbol="EURUSD", source="bot:b1"),
            tr(3, 7, None, T0, T0 + 3000, symbol="EURUSD", source="lain"), tr(4, 3, None, T0, T0 + 4000, acc="new1", symbol="GBPUSD")]
    for t in rows:
        js.conn.execute(
            """INSERT INTO journal_trades (account_id, position_id, seq, symbol, side, open_ms, close_ms, volume, open_price,
               close_price, initial_sl, sl_source, net, r_multiple, source, status)
               VALUES (:account_id,:position_id,:seq,:symbol,:side,:open_ms,:close_ms,:volume,:open_price,:close_price,
               :initial_sl,:sl_source,:net,:r_multiple,:source,:status)""", t)
    return js


def test_auth_required(tmp_path):
    from test_drawings import make_app
    c = make_app(tmp_path, {"ex1": 0})
    with c:
        for path in ("/api/journal/trades", "/api/journal/stats", "/api/journal/export.csv", "/api/journal/files/" + "a" * 32):
            assert c.get(path).status_code == 401
        assert c.put("/api/journal/notes/ex1/1", json={}, headers=H).status_code == 401
        assert c.post("/api/journal/files/ex1/1", content=PNG, headers={**H, "Content-Type": "image/png"}).status_code == 401


def test_filters(api):
    seed(api)
    ids = lambda q: sorted(t["position_id"] for t in api.get("/api/journal/trades" + q).json()["trades"])
    assert ids("") == [1, 2, 3, 4]
    assert ids("?accounts=new1") == [4] and ids("?accounts=ex1,new1") == [1, 2, 3, 4]
    assert ids("?symbol=EURUSD") == [2, 3]
    assert ids("?source=bot") == [2] and ids("?source=manual") == [1, 4] and ids("?source=lain") == [3]
    assert ids(f"?from={T0 + 2000}&to={T0 + 3000}") == [2, 3]
    assert api.get("/api/journal/trades?source=x").status_code == 422
    assert api.get("/api/journal/trades?accounts=nope").status_code == 404
    api.put("/api/journal/notes/ex1/2", json={"note": "n", "tags": ["Breakout", "FOMO"]}, headers=H)
    assert ids("?tag=breakout") == [2] and ids("?tag=zzz") == []
    r = api.get("/api/journal/trades?accounts=ex1").json()
    assert [t["position_id"] for t in r["trades"]] == [3, 2, 1]            # close_ms menurun
    row = next(t for t in r["trades"] if t["position_id"] == 2)
    assert row["tags"] == ["Breakout", "FOMO"] and row["note"] == "n" and row["files"] == 0 and row["note_version"] == 1


def test_pagination(api):
    js = seed(api)
    for i in range(250):
        js.conn.execute("INSERT INTO journal_trades (account_id, position_id, seq, open_ms, close_ms, net, status, source) "
                        "VALUES ('ex1', ?, 0, 1, ?, 1, 'closed', 'manual')", (1000 + i, 10 + i))
    p1 = api.get("/api/journal/trades?accounts=ex1").json()
    assert len(p1["trades"]) == 200 and p1["next_cursor"] == 200
    p2 = api.get(f"/api/journal/trades?accounts=ex1&cursor={p1['next_cursor']}").json()
    assert len(p2["trades"]) == 53 and p2["next_cursor"] is None


def test_stats_endpoint(api):
    seed(api)
    r = api.get("/api/journal/stats?accounts=ex1&tz=Asia/Jakarta")
    assert r.status_code == 200
    body = r.json()
    cur = next(iter(body["currencies"].values()))
    assert cur["summary"]["count"] == 3 and cur["summary"]["net"] == 12 and body["tz"] == "Asia/Jakarta"
    assert api.get("/api/journal/stats?tz=Mars/Olympus").status_code == 422
    assert api.get("/api/journal/stats?source=bot").json()["currencies"]


def test_csv_escape_and_filter(api):
    js = seed(api)
    js.conn.execute("UPDATE journal_trades SET symbol='=CMD()' WHERE position_id=3")
    api.put("/api/journal/notes/ex1/3", json={"note": "+1 line; \"q\"", "tags": ["@x"]}, headers=H)
    r = api.get("/api/journal/export.csv?accounts=ex1&symbol==CMD()".replace("==", "=%3D"))
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    text = r.content.decode("utf-8-sig")
    lines = text.strip().split("\r\n")
    assert len(lines) == 2 and lines[0].split(";")[:3] == ["account", "currency", "position"]
    assert "'=CMD()" in lines[1] and "'@x" in lines[1] and "'+1 line" in lines[1]
    full = api.get("/api/journal/export.csv").content.decode("utf-8-sig").strip().split("\r\n")
    assert len(full) == 5


def test_notes_version_and_limits(api):
    seed(api)
    url = "/api/journal/notes/ex1/1"
    assert api.put(url, json={"note": "a"}).status_code == 403                    # tanpa CSRF
    assert api.put("/api/journal/notes/ex1/999", json={"note": "a"}, headers=H).status_code == 404
    r = api.put(url, json={"note": " a ", "tags": [" X ", "x", "Y", ""]}, headers=H)
    assert r.status_code == 200 and r.json()["version"] == 1 and r.json()["tags"] == ["X", "Y"]
    assert api.put(url, json={"note": "b", "version": 1}, headers=H).json()["version"] == 2
    c = api.put(url, json={"note": "c", "version": 1}, headers=H)
    assert c.status_code == 409 and c.json()["detail"]["current"]["version"] == 2
    assert api.put(url, json={"note": "c"}, headers=H).status_code == 409         # baris ada, versi kosong
    assert api.put(url, json={"note": "x" * 5001, "version": 2}, headers=H).status_code == 422
    assert api.put(url, json={"tags": ["t%d" % i for i in range(11)], "version": 2}, headers=H).status_code == 422
    assert api.put(url, json={"tags": ["x" * 25], "version": 2}, headers=H).status_code == 422
    assert api.put(url, json={"tags": ["x" * 24] * 3, "version": 2}, headers=H).json()["tags"] == ["x" * 24]


def up(api, data, ct="image/png", pos=1, headers=None):
    return api.post(f"/api/journal/files/ex1/{pos}", content=data, headers={**(headers or H), "Content-Type": ct})


def test_attachments(api):
    js = seed(api)
    assert up(api, b"GIF89a" + b"0" * 50).status_code == 415                        # bukan PNG/JPEG
    assert up(api, b"<html>x</html>", "image/png").status_code == 415               # ekstensi/tipe benar, isi salah
    assert up(api, PNG, "text/plain").status_code == 403
    assert api.post("/api/journal/files/ex1/1", content=PNG, headers={"Content-Type": "image/png"}).status_code == 403
    assert up(api, PNG, pos=999).status_code == 404
    big = PNG + b"\x00" * (2 * 1024 * 1024)
    assert up(api, big).status_code == 413
    r = up(api, PNG)
    assert r.status_code == 201 and r.json()["mime"] == "image/png"
    fid = r.json()["id"]
    g = api.get(f"/api/journal/files/{fid}")
    assert g.status_code == 200 and g.content == PNG and g.headers["content-type"] == "image/png"
    assert g.headers["x-content-type-options"] == "nosniff" and g.headers["content-disposition"] == "inline"
    assert (js.files_dir / f"{fid}.png").is_file()
    j = up(api, JPG).json()
    assert api.get(f"/api/journal/files/{j['id']}").headers["content-type"] == "image/jpeg"
    for _ in range(3):
        assert up(api, PNG).status_code == 201
    assert up(api, PNG).status_code == 409                                          # ke-6 ditolak
    assert api.get("/api/journal/trades?accounts=ex1").json()["trades"][-1]["files"] == 5
    assert len(api.get("/api/journal/files/ex1/1").json()["files"]) == 5
    assert api.delete(f"/api/journal/files/{fid}").status_code == 403               # tanpa CSRF
    assert api.delete(f"/api/journal/files/{fid}", headers=H).status_code == 200
    assert not (js.files_dir / f"{fid}.png").exists() and api.get(f"/api/journal/files/{fid}").status_code == 404
    assert api.get("/api/journal/files/../../x").status_code in (404, 405)


def test_delete_account_removes_files(tmp_path):
    js = JournalStore(tmp_path / "td.db")
    js.conn.execute("INSERT INTO journal_trades (account_id, position_id, seq, status) VALUES ('a',1,0,'closed')")
    js.put_note("a", 1, 0, "n", [], None)
    f = js.add_file("a", 1, 0, "image/png", PNG)
    keep = js.add_file("b", 1, 0, "image/png", PNG)
    js.delete_for_account("a")
    assert not (js.files_dir / f"{f['id']}.png").exists() and (js.files_dir / f"{keep['id']}.png").exists()
    assert js.get_note("a", 1, 0) is None and js.get_file(f["id"]) is None and js.get_file(keep["id"]) is not None
    js.close()


def test_backup_includes_and_restore_recovers_files(tmp_path):
    db = tmp_path / "data" / "td.db"
    db.parent.mkdir()
    js = JournalStore(db)
    a = js.add_file("a", 1, 0, "image/png", PNG)
    b = js.add_file("a", 1, 0, "image/jpeg", JPG)
    bk = tmp_path / "bk"
    backup.make_backup(db, bk, time.time())
    assert {p.name for p in (bk / "journal-files").iterdir()} == {f"{a['id']}.png", f"{b['id']}.jpg"}
    js.delete_file(a["id"])                                                       # cermin mengikuti penghapusan
    f = backup.make_backup(db, bk, time.time() + 5)
    assert {p.name for p in (bk / "journal-files").iterdir()} == {f"{b['id']}.jpg"}
    js.close()
    (db.parent / "journal-files" / f"{b['id']}.jpg").unlink()
    backup.mirror_files(bk / "journal-files", db.parent / "journal-files", prune_extra=False)   # jalur yang dipakai restore
    assert (db.parent / "journal-files" / f"{b['id']}.jpg").read_bytes() == JPG
    assert f.is_file()
