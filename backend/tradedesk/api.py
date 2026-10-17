"""REST + WebSocket TradeDesk (Tahap 1b): satu origin, login wajib, tanpa endpoint order.

Jalankan (dari folder backend/, venv aktif):
    python -m tradedesk.api
Frontend hasil build (frontend/dist) disajikan di `/`, API di `/api/*`, WebSocket di `/api/ws`.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import re
import time
from contextlib import asynccontextmanager
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from .auth import COOKIE, SESSION_S, Auth, LoginError
from .config import Settings
from .metrics import MetricsLogger
from .orders import CommandStore
from .protocol import AccountSpec, TIMEFRAMES
from .registry import Registry, load_accounts_file
from .supervisor import Supervisor
from .symbols import propose

MAX_CANDLES = 5000
CLIENT_QUEUE = 2000
QUOTE_INTERVAL_S = 0.25          # maksimal 4 quote per detik per simbol per klien
SESSION_RECHECK_S = 60
MAX_WATCHLIST = 50
MAX_UI_SETTINGS_BYTES = 20_000
DEFAULT_WATCHLIST = ("XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD")
CANONICAL_RE = re.compile(r"^[A-Z0-9._-]{1,20}$")


class Client:
    def __init__(self, ws: WebSocket, token: str) -> None:
        self.ws = ws
        self.token = token
        self.bar_subs: set[tuple[str, str, str]] = set()   # (akun, simbol, tf)
        self.quote_subs: set[tuple[str, str]] = set()      # (akun, simbol)
        self.pending_quotes: dict[tuple[str, str], dict] = {}
        self.queue: asyncio.Queue[dict] = asyncio.Queue(CLIENT_QUEUE)

    def push(self, evt: dict) -> None:
        if self.queue.full():  # klien lambat: buang event tertua, jangan tahan supervisor
            with contextlib.suppress(asyncio.QueueEmpty):
                self.queue.get_nowait()
        self.queue.put_nowait(evt)

    def on_event(self, evt: dict) -> None:
        t = evt.get("type")
        if t == "health":
            self.push(evt)
        elif t == "bar" and (evt["account_id"], evt["symbol"], evt["tf"]) in self.bar_subs:
            self.push(evt)
        elif t == "tick" and (evt["account_id"], evt["symbol"]) in self.quote_subs:
            # hanya tick terakhir per simbol yang disimpan; dikirim oleh flush_quotes
            self.pending_quotes[(evt["account_id"], evt["symbol"])] = evt

    def flush_quotes(self, now_ms: int) -> None:
        for evt in self.pending_quotes.values():
            self.push({"type": "quote", "account_id": evt["account_id"], "symbol": evt["symbol"], "bid": evt["bid"],
                       "ask": evt["ask"], "time_ms": evt["time_ms"], "detected_ms": evt["detected_ms"],
                       "held_ms": max(0, now_ms - evt["detected_ms"])})
        self.pending_quotes.clear()


class Hub:
    def __init__(self) -> None:
        self.clients: set[Client] = set()

    def broadcast(self, evt: dict) -> None:
        for c in list(self.clients):
            c.on_event(evt)


def create_app(settings: Settings | None = None, spawn: Callable[[AccountSpec], Any] | None = None,
               now: Callable[[], float] = time.time) -> FastAPI:
    settings = settings or Settings()
    hub = Hub()
    st: dict[str, Any] = {}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        registry = Registry(settings.db_path)
        file_specs = load_accounts_file(settings.accounts_file)
        for spec in file_specs:
            registry.upsert(spec)
        specs = registry.list(only={s.id for s in file_specs})
        metrics = MetricsLogger(settings.metrics_dir, {s.id: s.terminal_path for s in specs})
        store = CommandStore(settings.db_path)
        sup = Supervisor(specs, on_event=hub.broadcast, on_offset=registry.save_offset,
                         on_heartbeat=metrics.on_heartbeat, spawn=spawn, store=store, db_path=str(settings.db_path))
        st.update(registry=registry, auth=Auth(registry, now=now), sup=sup, metrics=metrics, specs={s.id: s for s in specs},
                  store=store)
        sup.start()
        quote_task = asyncio.create_task(_quote_loop())
        try:
            yield
        finally:
            quote_task.cancel()
            await sup.stop()
            metrics.flush()
            store.close()
            registry.close()

    async def _quote_loop() -> None:
        while True:
            await asyncio.sleep(QUOTE_INTERVAL_S)
            now_ms = int(time.time() * 1000)
            for c in list(hub.clients):
                c.flush_quotes(now_ms)

    app = FastAPI(title="TradeDesk", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    # ---------- dependensi ----------
    def require_session(request: Request) -> str:
        token = request.cookies.get(COOKIE)
        if not st["auth"].session_valid(token):
            raise HTTPException(401, "Sesi tidak valid. Silakan login.")
        return token  # type: ignore[return-value]

    def account(account_id: str) -> AccountSpec:
        spec = st["specs"].get(account_id)
        if spec is None:
            raise HTTPException(404, f"Akun tidak dikenal: {account_id}")
        return spec

    async def symbol_rows(account_id: str) -> list[dict]:
        reply = await st["sup"].symbols(account_id)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        return reply.data

    async def ensure_proposals(account_id: str) -> tuple[list[dict], list[str]]:
        rows = await symbol_rows(account_id)
        proposals, ambiguous = propose(rows)
        st["registry"].save_symbol_map(account_id, proposals, keep_confirmed=True)
        return rows, ambiguous

    # ---------- tanpa sesi ----------
    public = APIRouter(prefix="/api")

    @public.post("/login")
    def login(request: Request, response: Response, body: dict = Body(...)) -> dict:
        password = body.get("password")
        if not isinstance(password, str) or not password:
            raise HTTPException(422, "Password wajib diisi")
        ip = request.client.host if request.client else "?"
        try:
            token = st["auth"].login(password, ip)
        except LoginError as e:
            raise HTTPException(e.status, e.message)
        # Secure tidak bisa dipasang di HTTP; akses jarak jauh hanya lewat Tailscale yang terenkripsi (D3).
        response.set_cookie(COOKIE, token, max_age=SESSION_S, httponly=True, samesite="strict", path="/")
        return {"ok": True}

    # ---------- wajib sesi ----------
    api = APIRouter(prefix="/api", dependencies=[Depends(require_session)])

    @api.post("/logout")
    def logout(response: Response, token: str = Depends(require_session)) -> dict:
        st["auth"].logout(token)
        response.delete_cookie(COOKIE, path="/")
        return {"ok": True}

    @api.get("/me")
    def me() -> dict:
        return {"ok": True}

    @api.get("/accounts")
    def accounts() -> list[dict]:
        sup: Supervisor = st["sup"]
        return [{"id": s.id, "broker": s.broker, "login": s.login, "server": s.server,
                 "health": sup.accounts[s.id].health().to_json()} for s in st["specs"].values()]

    @api.post("/accounts/{account_id}/retry")
    def retry(account_id: str) -> dict:
        account(account_id)
        st["sup"].retry(account_id)
        return {"ok": True}

    @api.get("/symbols")
    async def symbols(account_id: str) -> list[dict]:
        account(account_id)
        rows, _ = await ensure_proposals(account_id)
        mapped = {m["broker_symbol"]: m for m in st["registry"].symbol_map(account_id)}
        return [{**r, "canonical": mapped.get(r["name"], {}).get("canonical"),
                 "map_status": mapped.get(r["name"], {}).get("status")} for r in rows]

    @api.get("/symbol-map")
    async def symbol_map(account_id: str) -> dict:
        account(account_id)
        _, ambiguous = await ensure_proposals(account_id)
        return {"rows": st["registry"].symbol_map(account_id), "ambiguous": ambiguous}

    @api.put("/symbol-map/{account_id}")
    async def put_symbol_map(account_id: str, body: dict = Body(...)) -> dict:
        account(account_id)
        rows = body.get("rows")
        if not isinstance(rows, list) or not rows:
            raise HTTPException(422, "rows wajib berupa daftar")
        names = {r["name"] for r in await symbol_rows(account_id)}
        clean = []
        for r in rows:
            b, c = str(r.get("broker_symbol", "")), str(r.get("canonical", "")).upper()
            if b not in names:
                raise HTTPException(422, f"Simbol tidak ada di akun ini: {b}")
            if not CANONICAL_RE.match(c):
                raise HTTPException(422, f"Nama kanonik tidak valid: {c}")
            clean.append({"broker_symbol": b, "canonical": c, "status": "confirmed"})
        st["registry"].save_symbol_map(account_id, clean)
        return {"rows": st["registry"].symbol_map(account_id)}

    @api.get("/watchlist/{account_id}")
    async def get_watchlist(account_id: str) -> dict:
        account(account_id)
        saved = st["registry"].watchlist(account_id)
        if saved is not None:
            return {"symbols": saved}
        try:
            names = {r["name"] for r in await symbol_rows(account_id)}
        except HTTPException:
            return {"symbols": []}
        mapped = {m["canonical"]: m["broker_symbol"] for m in st["registry"].symbol_map(account_id)}
        return {"symbols": [mapped.get(s, s) for s in DEFAULT_WATCHLIST if mapped.get(s, s) in names]}

    @api.put("/watchlist/{account_id}")
    def put_watchlist(account_id: str, body: dict = Body(...)) -> dict:
        account(account_id)
        syms = body.get("symbols")
        if not isinstance(syms, list) or len(syms) > MAX_WATCHLIST or not all(isinstance(s, str) and s for s in syms):
            raise HTTPException(422, f"symbols wajib daftar nama (maks {MAX_WATCHLIST})")
        st["registry"].set_watchlist(account_id, syms)
        return {"symbols": st["registry"].watchlist(account_id) or []}

    @api.get("/settings/ui")
    def get_ui() -> dict:
        value = st["registry"].get_setting("ui", {})
        return value if isinstance(value, dict) else {}

    @api.put("/settings/ui")
    def put_ui(body: dict = Body(...)) -> dict:
        if len(json.dumps(body)) > MAX_UI_SETTINGS_BYTES:
            raise HTTPException(413, "Preferensi terlalu besar")
        st["registry"].set_setting("ui", body)
        return body

    @api.get("/candles")
    async def candles(account_id: str, symbol: str, tf: str,
                      limit: int = Query(1000, ge=1, le=MAX_CANDLES), to: int | None = Query(None, ge=0)) -> dict:
        account(account_id)
        if tf not in TIMEFRAMES:
            raise HTTPException(422, f"timeframe harus salah satu dari {', '.join(TIMEFRAMES)}")
        reply = await st["sup"].candles(account_id, symbol, tf, limit, to)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        return reply.data

    app.include_router(public)
    app.include_router(api)

    @app.websocket("/api/ws")
    async def ws_endpoint(ws: WebSocket) -> None:
        token = ws.cookies.get(COOKIE)
        if ws.headers.get("origin") not in settings.allowed_origins or not st["auth"].session_valid(token):
            await ws.close(code=1008)  # sebelum accept -> handshake ditolak (HTTP 403)
            return
        await ws.accept()
        client = Client(ws, token)
        hub.clients.add(client)
        sup: Supervisor = st["sup"]
        for acc in sup.accounts.values():
            client.push(acc.health().to_json())

        async def sender() -> None:
            last_check = time.monotonic()
            while True:
                try:
                    evt = await asyncio.wait_for(client.queue.get(), timeout=SESSION_RECHECK_S)
                except asyncio.TimeoutError:
                    evt = None
                if time.monotonic() - last_check >= SESSION_RECHECK_S:
                    last_check = time.monotonic()
                    if not st["auth"].session_valid(client.token):
                        await ws.close(code=1008)  # sesi habis: frontend kembali ke halaman login
                        return
                if evt is not None:
                    await ws.send_json(evt)

        send_task = asyncio.create_task(sender())
        try:
            while True:
                msg = await ws.receive_json()
                t, acc_id = msg.get("type"), msg.get("account_id")
                if acc_id not in st["specs"]:
                    client.push({"type": "error", "error": f"Akun tidak dikenal: {acc_id}"})
                    continue
                if t in ("subscribe", "unsubscribe"):
                    tf, symbol = msg.get("tf"), str(msg.get("symbol", ""))
                    if not symbol or (tf is not None and tf not in TIMEFRAMES):
                        client.push({"type": "error", "error": f"Langganan tidak valid: {symbol} {tf}"})
                        continue
                    if tf is None:
                        key, subs = (acc_id, symbol), client.quote_subs
                    else:
                        key, subs = (acc_id, symbol, tf), client.bar_subs
                    if t == "subscribe" and key not in subs:
                        subs.add(key)
                        sup.subscribe(acc_id, symbol, tf)
                    elif t == "unsubscribe" and key in subs:
                        subs.discard(key)
                        sup.unsubscribe(acc_id, symbol, tf)
                elif t == "latency":
                    with contextlib.suppress(TypeError, ValueError):
                        st["metrics"].on_latency(acc_id, float(msg.get("ms")))
        except WebSocketDisconnect:
            pass
        finally:
            send_task.cancel()
            hub.clients.discard(client)
            for acc_id, sym, tf in client.bar_subs:
                sup.unsubscribe(acc_id, sym, tf)
            for acc_id, sym in client.quote_subs:
                sup.unsubscribe(acc_id, sym, None)

    # ---------- frontend (satu origin) ----------
    if (settings.frontend_dist / "index.html").exists():
        app.mount("/", StaticFiles(directory=settings.frontend_dist, html=True), name="frontend")
    else:
        @app.get("/", response_class=HTMLResponse)
        def no_frontend() -> str:
            return "<p>Frontend belum di-build. Jalankan <code>npm run build</code> di folder frontend.</p>"

    return app


def main() -> None:
    import uvicorn

    settings = Settings()
    reg = Registry(settings.db_path)
    try:
        settings.check_bind(has_password=Auth(reg).has_password())
    finally:
        reg.close()
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
