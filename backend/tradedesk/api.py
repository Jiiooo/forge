"""REST + WebSocket Tahap 1a. Bind 127.0.0.1, Origin allowlist, tanpa endpoint order.

Jalankan: python -m tradedesk.api   (dari folder backend/, dengan venv aktif)
"""
from __future__ import annotations

import asyncio
import contextlib
from contextlib import asynccontextmanager
from typing import Any, Callable

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .config import Settings
from .metrics import MetricsLogger
from .protocol import AccountSpec, TIMEFRAMES
from .registry import Registry, load_accounts_file
from .supervisor import Supervisor

MAX_CANDLES = 5000
CLIENT_QUEUE = 2000


class Client:
    def __init__(self, ws: WebSocket) -> None:
        self.ws = ws
        self.subs: set[tuple[str, str, str | None]] = set()  # (account, symbol, tf)
        self.queue: asyncio.Queue[dict] = asyncio.Queue(CLIENT_QUEUE)

    def wants(self, evt: dict) -> bool:
        t = evt.get("type")
        if t == "health":
            return True
        if t == "tick":
            return any(a == evt["account_id"] and s == evt["symbol"] for a, s, _ in self.subs)
        if t == "bar":
            return (evt["account_id"], evt["symbol"], evt["tf"]) in self.subs
        return False

    def push(self, evt: dict) -> None:
        if self.queue.full():  # klien lambat: buang event tertua, jangan tahan supervisor
            with contextlib.suppress(asyncio.QueueEmpty):
                self.queue.get_nowait()
        self.queue.put_nowait(evt)


class Hub:
    def __init__(self) -> None:
        self.clients: set[Client] = set()

    def broadcast(self, evt: dict) -> None:
        for c in list(self.clients):
            if c.wants(evt):
                c.push(evt)


def create_app(settings: Settings | None = None, spawn: Callable[[AccountSpec], Any] | None = None) -> FastAPI:
    settings = settings or Settings()
    hub = Hub()
    state: dict[str, Any] = {}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        registry = Registry(settings.db_path)
        file_specs = load_accounts_file(settings.accounts_file)
        for spec in file_specs:
            registry.upsert(spec)
        specs = registry.list(only={s.id for s in file_specs})
        metrics = MetricsLogger(settings.metrics_dir, {s.id: s.terminal_path for s in specs})
        sup = Supervisor(specs, on_event=hub.broadcast, on_offset=registry.save_offset,
                         on_heartbeat=metrics.on_heartbeat, spawn=spawn)
        state.update(registry=registry, sup=sup, metrics=metrics, specs={s.id: s for s in specs})
        sup.start()
        try:
            yield
        finally:
            await sup.stop()
            metrics.flush()
            registry.close()

    app = FastAPI(title="TradeDesk", lifespan=lifespan)
    # CORS hanya untuk origin dalam daftar izin; tidak pernah wildcard.
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.allowed_origins), allow_methods=["GET", "POST"],
                       allow_headers=["Content-Type"], allow_credentials=False)

    def account(account_id: str) -> AccountSpec:
        spec = state["specs"].get(account_id)
        if spec is None:
            raise HTTPException(404, f"Akun tidak dikenal: {account_id}")
        return spec

    @app.get("/accounts")
    def accounts() -> list[dict]:
        sup: Supervisor = state["sup"]
        return [{"id": s.id, "broker": s.broker, "login": s.login, "server": s.server,
                 "health": sup.accounts[s.id].health().to_json()} for s in state["specs"].values()]

    @app.post("/accounts/{account_id}/retry")
    def retry(account_id: str) -> dict:
        account(account_id)
        state["sup"].retry(account_id)
        return {"ok": True}

    @app.get("/symbols")
    async def symbols(account_id: str) -> list[dict]:
        account(account_id)
        reply = await state["sup"].symbols(account_id)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        return reply.data

    @app.get("/candles")
    async def candles(account_id: str, symbol: str, tf: str,
                      limit: int = Query(1000, ge=1, le=MAX_CANDLES), to: int | None = Query(None, ge=0)) -> dict:
        account(account_id)
        if tf not in TIMEFRAMES:
            raise HTTPException(422, f"timeframe harus salah satu dari {', '.join(TIMEFRAMES)}")
        reply = await state["sup"].candles(account_id, symbol, tf, limit, to)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        return reply.data

    @app.websocket("/ws")
    async def ws_endpoint(ws: WebSocket) -> None:
        if ws.headers.get("origin") not in settings.allowed_origins:
            await ws.close(code=1008)  # sebelum accept -> handshake ditolak (HTTP 403)
            return
        await ws.accept()
        client = Client(ws)
        hub.clients.add(client)
        sup: Supervisor = state["sup"]
        for acc in sup.accounts.values():
            client.push(acc.health().to_json())

        async def sender() -> None:
            while True:
                await ws.send_json(await client.queue.get())

        send_task = asyncio.create_task(sender())
        try:
            while True:
                msg = await ws.receive_json()
                t = msg.get("type")
                acc_id = msg.get("account_id")
                if acc_id not in state["specs"]:
                    await ws.send_json({"type": "error", "error": f"Akun tidak dikenal: {acc_id}"})
                    continue
                if t in ("subscribe", "unsubscribe"):
                    tf = msg.get("tf")
                    if tf is not None and tf not in TIMEFRAMES:
                        await ws.send_json({"type": "error", "error": f"timeframe tidak dikenal: {tf}"})
                        continue
                    key = (acc_id, str(msg.get("symbol", "")), tf)
                    if t == "subscribe" and key not in client.subs:
                        client.subs.add(key)
                        sup.subscribe(acc_id, key[1], tf)
                    elif t == "unsubscribe" and key in client.subs:
                        client.subs.discard(key)
                        sup.unsubscribe(acc_id, key[1], tf)
                elif t == "latency":
                    with contextlib.suppress(TypeError, ValueError):
                        state["metrics"].on_latency(acc_id, float(msg.get("ms")))
        except WebSocketDisconnect:
            pass
        finally:
            send_task.cancel()
            hub.clients.discard(client)
            for acc_id, sym, tf in client.subs:
                sup.unsubscribe(acc_id, sym, tf)

    return app


def main() -> None:
    import uvicorn

    settings = Settings()
    settings.check_bind()
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
