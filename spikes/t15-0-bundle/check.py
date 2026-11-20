"""T15-0: cek HTTP ke server uji (port 8782). Pakai: python check.py <password>. Tanpa order."""
import json, sys, time, urllib.request, http.cookiejar
B = "http://127.0.0.1:8782"
pw = sys.argv[1]
cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(B + path, data=data, method=method,
        headers={"Content-Type": "application/json", "X-TradeDesk": "1", "Origin": B})
    try:
        with op.open(req, timeout=30) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
print("login", call("POST", "/api/login", {"password": pw})[0])
t0 = time.time()
while time.time() - t0 < 120:
    s, b = call("GET", "/api/accounts")
    accs = json.loads(b); accs = accs["accounts"] if isinstance(accs, dict) else accs
    st = [(a.get("id"), (a.get("health") or {}).get("state")) for a in accs]
    if all(x[1] == "HEALTHY" for x in st): break
    time.sleep(2)
print("accounts", st, "after %.1fs" % (time.time() - t0))
s, b = call("GET", "/api/candles?account_id=exness-demo-1&symbol=XAUUSD&tf=M5&limit=200")
d = json.loads(b); print("candles", s, len(d.get("candles", d.get("bars", []))), list(d)[:5])
s, b = call("GET", "/")
print("UI /", s, b[:60])
ref = {"type": "MT5_MA", "inputs": {}, "tf": "M5", "buffer": "MA", "op": "cross_value", "value": 1.0}
s, b = call("POST", "/api/alerts", {"id": "t15spike-0001", "account_id": "exness-demo-1", "symbol": "XAUUSD",
    "kind": "indicator", "cond": "cross", "message": "t15 spike", "ref": ref})
print("alert", s, b[:300])
s, b = call("DELETE", "/api/alerts/t15spike-0001?account_id=exness-demo-1"); print("alert delete", s)
