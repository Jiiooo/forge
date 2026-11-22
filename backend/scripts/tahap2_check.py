"""Uji nyata Tahap 2 lewat API Forge yang sedang berjalan, HANYA di akun demo.

Jalankan dari folder backend/ saat server berjalan (127.0.0.1:8000):
    set FORGE_URL=http://127.0.0.1:8000
    set FORGE_TEST_PASSWORD=<password aplikasi>
    .venv\\Scripts\\python scripts\\tahap2_check.py --account exness-demo-1 --symbol BTCUSD --closed-symbol XAUUSD

Langkah (setiap order bervolume minimum, SL/TP jauh dari harga):
  1. market BUY 2 × volume_min dengan SL → FILLED, posisi muncul, comment td:<id> dicatat (apakah broker mempertahankannya);
  2. ubah SL/TP (modify_sltp) → DONE dan nilainya terbaca di posisi;
  3. tutup sebagian (volume_min) lalu tutup sisanya → FILLED, posisi hilang;
  4. pasang BUY LIMIT jauh di bawah harga → PLACED, ubah harganya → DONE, batalkan → DONE;
  5. (opsional) market order di simbol yang pasarnya tutup → REJECTED dengan alasan;
  6. client_id sama dengan isi berbeda → 409; tanpa header X-Forge → 403.
Skrip menolak jalan bila akun bukan demo. Password tidak disimpan; dibaca dari variabel lingkungan.
"""
from __future__ import annotations

import argparse
import http.cookiejar
import json
import os
import secrets
import string
import sys
import time
import urllib.error
import urllib.request

FINAL = {"FILLED", "PLACED", "DONE", "REJECTED", "NOT_EXECUTED", "UNKNOWN"}


class Api:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, method: str, path: str, body: dict | None = None, trade: bool = False) -> tuple[int, object]:
        headers = {"Content-Type": "application/json"} if body is not None else {}
        if trade:
            headers["X-Forge"] = "1"
        req = urllib.request.Request(self.base + "/api" + path, method=method, headers=headers,
                                     data=json.dumps(body).encode() if body is not None else None)
        try:
            with self.op.open(req, timeout=30) as r:
                return r.status, json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")


def cid() -> str:
    return "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(8))


results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, info: str = "") -> bool:
    results.append((name, ok, info))
    print(f"[{'OK ' if ok else 'GAGAL'}] {name} {info}")
    return ok


def wait_final(api: Api, acc: str, client_id: str, timeout_s: float = 45) -> dict:
    end = time.time() + timeout_s
    row: dict = {}
    while time.time() < end:
        _, rows = api.call("GET", f"/commands?account_id={acc}&limit=50")
        row = next((r for r in rows if r["client_id"] == client_id), {})  # type: ignore[union-attr]
        if row.get("status") in FINAL:
            return row
        time.sleep(0.3)
    return row


def send(api: Api, acc: str, kind: str, request: dict) -> dict:
    c = cid()
    code, body = api.call("POST", "/commands", {"client_id": c, "account_id": acc, "kind": kind, "request": request}, trade=True)
    if code != 200:
        return {"status": f"HTTP {code}", "retcode_text": (body or {}).get("detail", "")}  # type: ignore[union-attr]
    return wait_final(api, acc, c)


def positions(api: Api, acc: str) -> list[dict]:
    return api.call("GET", f"/positions?account_id={acc}")[1]  # type: ignore[return-value]


def pending(api: Api, acc: str) -> list[dict]:
    return api.call("GET", f"/orders?account_id={acc}")[1]  # type: ignore[return-value]


def wait_until(fn, timeout_s: float = 10):
    end = time.time() + timeout_s
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(0.3)
    return None


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # konsol Windows cp1252 tidak bisa mencetak tanda panah
    ap = argparse.ArgumentParser()
    ap.add_argument("--account", required=True)
    ap.add_argument("--symbol", required=True)
    ap.add_argument("--closed-symbol", default="")
    a = ap.parse_args()
    api = Api(os.environ.get("FORGE_URL") or os.environ.get("TRADEDESK_URL", "http://127.0.0.1:8000"))
    pw = os.environ.get("FORGE_TEST_PASSWORD") or os.environ.get("TRADEDESK_TEST_PASSWORD")
    if not pw:
        print("Set FORGE_TEST_PASSWORD dulu (password aplikasi, bukan password broker).")
        return 2
    if api.call("POST", "/login", {"password": pw})[0] != 200:
        print("Login gagal")
        return 2
    accounts = api.call("GET", "/accounts")[1]
    acc = next((x for x in accounts if x["id"] == a.account), None)  # type: ignore[union-attr]
    if not acc or acc["health"]["trade_mode"] != "demo":
        print(f"Akun {a.account} tidak ditemukan atau BUKAN DEMO. Uji dibatalkan.")
        return 2
    spec = api.call("GET", f"/symbol-info?account_id={a.account}&symbol={a.symbol}")[1]
    vmin, digits = spec["volume_min"], spec["digits"]  # type: ignore[index]
    bid = spec["bid"]  # type: ignore[index]
    far = round(bid * 0.10, digits)  # jarak 10 % dari harga: SL/TP/limit jauh dari pasar
    before = {p["ticket"] for p in positions(api, a.account)}

    # 1. market BUY
    r = send(api, a.account, "open", {"symbol": a.symbol, "side": "buy", "type": "market", "volume": round(vmin * 2, 8),
                                      "sl": round(bid - far, digits)})
    check("1. market BUY", r.get("status") == "FILLED", f"{r.get('status')} {r.get('retcode_text')}")
    pos = wait_until(lambda: [p for p in positions(api, a.account) if p["ticket"] not in before and p["symbol"] == a.symbol])
    if not check("1b. posisi muncul di snapshot", bool(pos)):
        return report()
    p = pos[0]
    check("1c. comment td:<id> dipertahankan broker", p["comment"] == f"td:{r.get('client_id')}",
          f"comment={p['comment']!r} (bila diganti, rekonsiliasi memakai langkah 3)")

    # 2. ubah SL/TP
    sl2, tp2 = round(bid - far * 1.1, digits), round(bid + far, digits)
    r = send(api, a.account, "modify_sltp", {"symbol": a.symbol, "side": "buy", "ticket": p["ticket"], "sl": sl2, "tp": tp2})
    check("2. ubah SL/TP", r.get("status") == "DONE", f"{r.get('status')} {r.get('retcode_text')}")
    got = wait_until(lambda: [x for x in positions(api, a.account) if x["ticket"] == p["ticket"] and abs(x["sl"] - sl2) < 1e-6])
    check("2b. SL baru terbaca di posisi", bool(got))

    # 3. tutup sebagian lalu semua
    r = send(api, a.account, "close", {"symbol": a.symbol, "side": "buy", "ticket": p["ticket"], "volume": vmin})
    check("3. tutup sebagian", r.get("status") == "FILLED", f"{r.get('status')} {r.get('retcode_text')}")
    got = wait_until(lambda: [x for x in positions(api, a.account) if x["ticket"] == p["ticket"] and abs(x["volume"] - vmin) < 1e-9])
    check("3b. sisa volume benar", bool(got))
    r = send(api, a.account, "close", {"symbol": a.symbol, "side": "buy", "ticket": p["ticket"], "volume": vmin})
    check("3c. tutup sisa", r.get("status") == "FILLED", f"{r.get('status')} {r.get('retcode_text')}")
    check("3d. posisi hilang", bool(wait_until(lambda: all(x["ticket"] != p["ticket"] for x in positions(api, a.account)) or None)))

    # 4. pending: pasang, ubah, batalkan
    lim = round(bid - far, digits)
    before_o = {o["ticket"] for o in pending(api, a.account)}
    r = send(api, a.account, "open", {"symbol": a.symbol, "side": "buy", "type": "limit", "volume": vmin, "price": lim})
    check("4. pasang BUY LIMIT", r.get("status") == "PLACED", f"{r.get('status')} {r.get('retcode_text')}")
    o = wait_until(lambda: [x for x in pending(api, a.account) if x["ticket"] not in before_o])
    if check("4b. order muncul", bool(o)):
        t = o[0]["ticket"]
        lim2 = round(lim - far * 0.1, digits)
        r = send(api, a.account, "modify_pending", {"symbol": a.symbol, "side": "buy", "ticket": t, "price": lim2, "sl": 0, "tp": 0})
        check("4c. ubah harga limit", r.get("status") == "DONE", f"{r.get('status')} {r.get('retcode_text')}")
        r = send(api, a.account, "cancel_pending", {"symbol": a.symbol, "ticket": t})
        check("4d. batalkan limit", r.get("status") == "DONE", f"{r.get('status')} {r.get('retcode_text')}")

    # 5. pasar tutup → REJECTED dengan alasan (hanya bila simbol diberikan)
    if a.closed_symbol:
        r = send(api, a.account, "open", {"symbol": a.closed_symbol, "side": "buy", "type": "market", "volume": vmin})
        check("5. pasar tutup ditolak", r.get("status") == "REJECTED", f"{r.get('status')} {r.get('retcode_text')}")

    # 6. pengaman API
    c = cid()
    body = {"client_id": c, "account_id": a.account, "kind": "open",
            "request": {"symbol": a.symbol, "side": "buy", "type": "limit", "volume": vmin, "price": lim}}
    code, _ = api.call("POST", "/commands", body)  # tanpa X-Forge
    check("6. tanpa header X-Forge → 403", code == 403, f"HTTP {code}")
    code, _ = api.call("POST", "/commands", body, trade=True)
    t_new = wait_final(api, a.account, c)
    code2, _ = api.call("POST", "/commands", {**body, "request": {**body["request"], "price": round(lim * 0.99, digits)}}, trade=True)
    check("6b. client_id sama, isi beda → 409", code2 == 409, f"HTTP {code2}")
    if t_new.get("status") == "PLACED":  # bersihkan order uji
        o = wait_until(lambda: [x for x in pending(api, a.account) if abs(x["price_open"] - lim) < 1e-6])
        if o:
            send(api, a.account, "cancel_pending", {"symbol": a.symbol, "ticket": o[0]["ticket"]})
    return report()


def report() -> int:
    bad = [n for n, ok, _ in results if not ok]
    print(f"\n{len(results) - len(bad)}/{len(results)} lulus" + (f"; gagal: {', '.join(bad)}" if bad else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
