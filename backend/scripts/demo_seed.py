"""DEMO ONLY: isi server demo (scripts/demo_server.py) dengan watchlist, gambar, dan alert karangan lewat REST API.

    python scripts/demo_seed.py --password "<password demo>" [--base http://127.0.0.1:8000]

Jalankan setelah demo_server aktif dan setelah satu halaman UI dibuka sekali (atau tunggu beberapa detik)
supaya jam server broker palsu terdeteksi; simpan gambar akan mencoba ulang sampai siap.
"""
from __future__ import annotations

import argparse
import http.cookiejar
import json
import time
import urllib.error
import urllib.request
import uuid


class Api:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, method: str, path: str, body: dict | None = None, retries: int = 15):
        data = json.dumps(body).encode() if body is not None else None
        for _ in range(retries):
            req = urllib.request.Request(self.base + path, data=data, method=method,
                                         headers={"content-type": "application/json", "x-forge": "1"})
            try:
                with self.op.open(req, timeout=20) as r:
                    return json.loads(r.read() or b"null")
            except urllib.error.HTTPError as e:
                if e.code == 503:
                    time.sleep(1)
                    continue
                raise RuntimeError(f"{method} {path} -> {e.code} {e.read().decode()[:200]}") from None
        raise RuntimeError(f"{method} {path}: server belum siap")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--password", required=True)
    ap.add_argument("--base", default="http://127.0.0.1:8000")
    a = ap.parse_args()
    api = Api(a.base)
    api.call("POST", "/api/login", {"password": a.password})

    acc = "demo-a"
    api.call("PUT", f"/api/watchlist/{acc}", {"symbols": ["XAUUSD", "EURUSD", "GBPUSD", "AUDUSD", "USDCHF", "USDCAD"]})
    api.call("PUT", "/api/watchlist/demo-b", {"symbols": ["GBPUSD", "AUDUSD", "EURUSD"]})

    # ---- gambar di XAUUSD (titik dari candle M15 yang sama dengan yang dilihat UI) ----
    sym = "XAUUSD"
    for d in api.call("GET", f"/api/drawings?account_id={acc}&symbol={sym}")["drawings"]:   # idempotent
        api.call("DELETE", f"/api/drawings/{d['id']}?account_id={acc}")
    for al in api.call("GET", f"/api/alerts?account_id={acc}")["alerts"]:
        api.call("DELETE", f"/api/alerts/{al['id']}?account_id={acc}")
    bars = api.call("GET", f"/api/candles?account_id={acc}&symbol={sym}&tf=M15&limit=120")["bars"]
    n = len(bars)
    lo_i = min(range(n), key=lambda i: bars[i]["l"])
    hi_i = max(range(lo_i, n), key=lambda i: bars[i]["h"])
    pre_hi = max(range(0, lo_i + 1), key=lambda i: bars[i]["h"])
    lo, hi = bars[lo_i]["l"], bars[hi_i]["h"]
    t = lambda i: bars[min(max(i, 0), n - 1)]["t"]   # noqa: E731
    dur = bars[1]["t"] - bars[0]["t"]

    def put(tool: str, points: list[tuple[int, float]], style: dict, **extra) -> None:
        did = str(uuid.uuid4())
        api.call("PUT", f"/api/drawings/{did}", {
            "account_id": acc, "symbol": sym, "tool": tool, "tf_visibility": "all",
            "points": [{"t": pt, "p": pp} for pt, pp in points], "style": style, **extra})

    hl = min(range(n - 32, n - 8), key=lambda i: bars[i]["l"])   # higher low setelah dasar -> garis support naik
    put("trendline", [(t(lo_i), lo), (t(hl), bars[hl]["l"])], {"color": "#f59e0b", "width": 2, "dashed": False})
    put("fibret", [(t(pre_hi), bars[pre_hi]["h"]), (t(lo_i), lo)], {"color": "#7c8cf8", "width": 1, "dashed": False})
    put("hline", [(t(hi_i), hi)], {"color": "#26a69a", "width": 1, "dashed": True})
    put("rect", [(t(lo_i - 6), lo - 1.2), (t(lo_i + 8), lo + 5.0)], {"color": "#a78bfa", "width": 1, "dashed": False})
    mid = (hi + lo) / 2
    put("long", [(t(n - 14), mid), (t(n - 14), mid - 7.0), (t(n - 14) + 12 * dur, mid + 16.0)],
        {"color": "#26a69a", "width": 1, "dashed": False})
    put("text", [(t(lo_i + 12), lo - 4.0)], {"color": "#e6e6e6", "width": 1, "dashed": False, "text": "Support zone"})

    # ---- alert harga ----
    last = api.call("GET", f"/api/candles?account_id={acc}&symbol={sym}&tf=M1&limit=1")["bars"][0]["c"]
    for s, cond, price, msg in [(sym, "up", round(last + 12, 2), "Breakout area"), (sym, "down", round(last - 14, 2), "Retest support"),
                                ("EURUSD", "up", 1.0950, "EURUSD naik")]:
        api.call("POST", "/api/alerts", {"id": f"demo-{uuid.uuid4().hex[:10]}", "account_id": acc, "symbol": s, "kind": "price",
                                         "cond": cond, "price": price, "message": msg})
    print("seed demo selesai")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
