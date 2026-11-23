"""REST + WebSocket Forge: satu origin, login wajib (Tahap 1b), trading manual ke akun demo (Tahap 2).

Jalankan (dari folder backend/, venv aktif):
    python -m forge.api
Frontend hasil build (frontend/dist) disajikan di `/`, API di `/api/*`, WebSocket di `/api/ws`.
"""
from __future__ import annotations

import asyncio
import contextlib
import csv
import dataclasses
import io
import sys
import json
import logging
import math
import re
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from .alerts import (AlertChecker, AlertConflict, AlertError, AlertNotFound, AlertStore, GIL_SWITCH_S, ID_RE as ALERT_ID_RE,
                     KINDS as ALERT_KINDS, drawing_ref, is_mt5_ref, ref_side_for, validate_cond, validate_message,
                     validate_price, validate_ref_indicator, validate_ref_mt5)
from .bar_history import HIST_BARS, BarHistory, HistoryError
from .account_admin import AccountAdmin, AdminError
from .bots import BotError, BotRunner, BotStore
from .bulk import BulkError, BulkRunner, BulkStore, bot_client_id, run_view
from .backup import BackupState, due as backup_due, run_once as backup_once, INTERVAL_S as BACKUP_INTERVAL_S
from .auth import COOKIE, SESSION_S, Auth, LoginError
from .config import Settings
from .drawings import DrawingConflict, DrawingError, DrawingStore, symbol_key
from . import journal_stats as journal_stats_mod
from . import terminals
from .journal import JournalStore, JournalSync, NoteConflict
from .sltp import SltpTracker, command_lookup_from_db
from .layouts import LayoutConflict, LayoutError, LayoutStore, LayoutTooLarge
from .templates_store import TemplateConflict, TemplateError, TemplateStore
from .custom_indicators import CustomIndicatorStore, IndicatorConflict, IndicatorError
from .metrics import MetricsLogger
from .orders import KINDS, CommandStore, ConflictError, ValidationError, canonical_request, validate
from .replay_store import ReplayConflict, ReplayError, ReplayStore, validate as validate_replay
from .push import PushError, PushStore, Pusher, validate_subscription
from .logging_setup import setup_logging
from .protocol import AccountSpec, State
from .timeframes import TIMEFRAMES
from . import eco
from .registry import Registry, load_accounts_file
from .supervisor import REAL_SERVER_LOCKED, Supervisor
from .symbols import propose

MAX_CANDLES = 5000
JOURNAL_NOTE_MAX, JOURNAL_MAX_TAGS, JOURNAL_TAG_LEN = 5000, 10, 24
JOURNAL_MAX_FILES, JOURNAL_FILE_MAX = 5, 2 * 1024 * 1024
JOURNAL_MIME_BY_TYPE = {"image/png": ".png", "image/jpeg": ".jpg"}
CLIENT_QUEUE = 2000
QUOTE_INTERVAL_S = 0.25          # maksimal 4 quote per detik per simbol per klien
SESSION_RECHECK_S = 60
MAX_WATCHLIST = 50
MAX_UI_SETTINGS_BYTES = 20_000
DEFAULT_WATCHLIST = ("XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD")
CANONICAL_RE = re.compile(r"^[A-Z0-9._-]{1,20}$")
TRADE_EVENTS = ("account", "positions", "orders", "command", "drawings_changed", "alert_fired", "alerts_changed", "bulk", "layouts_changed", "journal_synced")
TRADE_FLUSH_EVERY = 2            # flush event trading tiap 2 × 250 ms (≤ 2/dtk per kunci)
SYMBOL_INFO_CACHE_S = 60
MAX_HISTORY_MS = 90 * 86_400_000
MAX_PROFILE_MS = 7 * 86_400_000
def floor_step(v: float, step: float) -> float:
    """Bulatkan ke bawah ke kelipatan step (dipakai /calc dan cockpit)."""
    return round(int(v / step + 1e-9) * step, 8) if step > 0 else v


TRADE_DEFAULTS = {"max_lot": 1.0, "deviation": 10, "one_click": False}
REQUEST_FIELDS = {   # field request yang boleh dikirim browser per jenis perintah
    "open": {"symbol", "side", "type", "volume", "price", "sl", "tp"},
    "close": {"symbol", "side", "ticket", "volume"},
    "modify_sltp": {"symbol", "side", "ticket", "sl", "tp"},
    "modify_pending": {"symbol", "side", "ticket", "price", "sl", "tp"},
    "cancel_pending": {"symbol", "ticket"},
    "close_by": {"symbol", "ticket", "ticket_by", "volume", "volume_by"},
}


class Client:
    def __init__(self, ws: WebSocket, token: str) -> None:
        self.ws = ws
        self.token = token
        self.bar_subs: set[tuple[str, str, str]] = set()   # (akun, simbol, tf)
        self.quote_subs: set[tuple[str, str]] = set()      # (akun, simbol)
        self.pending_quotes: dict[tuple[str, str], dict] = {}
        # D7: status trading disimpan latest-wins per kunci, tidak bisa tergeser antrian
        self.pending_trade: dict[tuple[str, str], dict] = {}
        self.needs_resync = False
        self.queue: asyncio.Queue[dict] = asyncio.Queue(CLIENT_QUEUE)

    def push(self, evt: dict) -> None:
        if self.queue.full():  # klien lambat: buang event tertua, jangan tahan supervisor
            with contextlib.suppress(asyncio.QueueEmpty):
                self.queue.get_nowait()
            self.needs_resync = True  # bisa saja status order yang terbuang: browser harus memuat ulang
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
        elif t == "accounts_changed":
            self.push(evt)
        elif t in TRADE_EVENTS:
            if t == "command":
                key = evt["command"]["client_id"]
            elif t == "drawings_changed":
                key = f'{evt["account_id"]}|{evt["symbol_key"]}'  # D6: per akun + simbol
            elif t == "bulk":
                key = evt["bulk_id"]                              # T11: kemajuan tiap run tidak saling menimpa
            elif t == "layouts_changed":
                key = evt["id"]                                   # T13C-1: tiap layout punya slot event sendiri
            elif t == "alert_fired":
                key = evt["id"]                                   # T4-1: tiap alert terpicu tidak boleh saling menimpa
            else:
                key = evt["account_id"]
            self.pending_trade[(t, key)] = evt

    def flush_quotes(self, now_ms: int) -> None:
        for evt in self.pending_quotes.values():
            self.push({"type": "quote", "account_id": evt["account_id"], "symbol": evt["symbol"], "bid": evt["bid"],
                       "ask": evt["ask"], "time_ms": evt["time_ms"], "detected_ms": evt["detected_ms"],
                       "held_ms": max(0, now_ms - evt["detected_ms"])})
        self.pending_quotes.clear()
        self._maybe_resync()

    def flush_trade(self) -> None:
        for evt in self.pending_trade.values():
            self.push(evt)
        self.pending_trade.clear()
        self._maybe_resync()

    def _maybe_resync(self) -> None:
        """Setelah ada event terbuang, kirim `resync` begitu antrian longgar; frontend memuat ulang lewat REST."""
        if self.needs_resync and self.queue.qsize() < CLIENT_QUEUE // 2:
            self.needs_resync = False
            self.queue.put_nowait({"type": "resync"})


class Hub:
    def __init__(self) -> None:
        self.clients: set[Client] = set()

    def broadcast(self, evt: dict) -> None:
        for c in list(self.clients):
            c.on_event(evt)


COCKPIT_ACCOUNT_TIMEOUT_S = 8.0   # T5-8: satu akun lambat tidak menahan akun lain di preview


class CommandRejected(Exception):
    """Perintah ditolak oleh pengaman submit_command; status meniru kode HTTP (403/404/409/422/503)."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


def create_app(settings: Settings | None = None, spawn: Callable[[AccountSpec], Any] | None = None,
               now: Callable[[], float] = time.time,
               notify: Callable[[str, dict], Any] | None = None,
               probe_spawn: Callable[[str], Any] | None = None, terminal_ops: Any = None) -> FastAPI:
    settings = settings or Settings()
    hub = Hub()
    st: dict[str, Any] = {}
    snapshots: dict[tuple[str, str], dict] = {}            # (jenis, akun) -> snapshot terakhir dari worker
    symbol_info_cache: dict[tuple[str, str], tuple[float, dict]] = {}

    def on_sup_event(evt: dict) -> None:
        """Event supervisor → browser. Event command diperkaya dengan baris lengkap dari tabel commands."""
        t = evt.get("type")
        if t == "command":
            row = st["store"].get(evt["client_id"])
            if row is None:
                return
            evt = {"type": "command", "account_id": row["account_id"], "command": row}
        elif t in ("account", "positions", "orders"):
            if t != "account" and st.get("bot_store") is not None:   # T11: tandai posisi/order milik bot untuk UI Bulk
                bs = st["bot_store"]
                evt = {**evt, "items": [{**it, "bot": (c := bot_client_id(it)) is not None and bs.owner(c) is not None}
                                        for it in evt["items"]]}
            if t == "positions" and st.get("journal") is not None:   # T13B-1: posisi hilang = kemungkinan tertutup
                prev = {it.get("ticket") for it in snapshots.get((t, evt["account_id"]), {}).get("items", [])}
                if prev - {it.get("ticket") for it in evt["items"]}:
                    st["journal"].request(evt["account_id"])
            snapshots[(t, evt["account_id"])] = evt
            if t == "positions" and st.get("sltp") is not None:   # T15A-1: lacak perubahan SL/TP; gagal tidak memutus event
                try:
                    st["sltp"].on_positions(evt["account_id"], evt["items"])
                except Exception:   # noqa: BLE001
                    logging.getLogger("forge.sltp").exception("pelacak SL/TP gagal")
        alerts = st.get("alerts")
        if alerts is not None:
            if t == "tick":
                alerts.on_tick(evt["account_id"], evt["symbol"], evt["bid"])
            elif t == "health":
                alerts.on_health(evt)
        if t == "bar" and st.get("history") is not None:
            st["history"].on_bar(evt)           # T8B-0: satu riwayat bar untuk alert (executor) dan bot
        bots = st.get("bots")
        if bots is not None and t == "command":
            bots.on_event(evt)
        hub.broadcast(evt)

    def real_block(account_id: str) -> str | None:
        if not settings.allow_real:
            return REAL_SERVER_LOCKED
        saved = st["registry"].real_state(account_id)
        if saved is None:
            return "Trading real belum dinyalakan untuk akun ini"
        acc = st["sup"].accounts.get(account_id)
        if acc is None or saved["login"] != acc.spec.login or saved["server"] != acc.spec.server:
            return "Identitas akun berubah sejak trading real dinyalakan; nyalakan ulang"
        return None

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        nonlocal settings
        registry = Registry(settings.db_path)
        if settings.terminals_dir is None:     # T15-5: folder terminal aman bila drive D: tidak ada
            settings = dataclasses.replace(settings, terminals_dir=terminals.resolve_dir(registry, settings.db_path))
        file_specs = load_accounts_file(settings.accounts_file)
        specs = registry.sync_accounts_file(file_specs)
        metrics = MetricsLogger(settings.metrics_dir, {s.id: s.terminal_path for s in specs},
                          keep_months=settings.metrics_keep_months)
        store = CommandStore(settings.db_path)
        drawings = DrawingStore(settings.db_path)
        templates = TemplateStore(settings.db_path)
        layouts = LayoutStore(settings.db_path)
        journal_store = JournalStore(settings.db_path)
        custom_indicators = CustomIndicatorStore(settings.db_path)
        alert_store = AlertStore(settings.db_path)
        push_store = PushStore(settings.db_path)
        replay_store = ReplayStore(settings.db_path)
        pusher = Pusher(push_store, settings.vapid_file or settings.db_path.with_name("vapid.pem"),
                        subject=settings.vapid_subject)
        def real_allowed(account_id: str) -> str | None:
            """Kunci 1 (env) + kunci 2 (saklar akun terikat login/server). Satu-satunya sumber keputusan order real."""
            return real_block(account_id)
        sup = Supervisor(specs, on_event=on_sup_event, on_offset=registry.save_offset,
                         on_heartbeat=metrics.on_heartbeat, spawn=spawn, store=store, db_path=str(settings.db_path),
                         real_allowed=real_allowed)
        st.update(registry=registry, auth=Auth(registry, now=now), sup=sup, metrics=metrics, specs={s.id: s for s in specs},
                  store=store, backup=BackupState(), drawings=drawings, templates=templates, layouts=layouts, journal_store=journal_store, custom_indicators=custom_indicators, alert_store=alert_store, push_store=push_store, pusher=pusher, replay_store=replay_store)
        sys.setswitchinterval(GIL_SWITCH_S)     # T8B-0/G2: loop event tetap lincah saat indikator dihitung di thread
        history = BarHistory(subscribe=sup.subscribe, unsubscribe=sup.unsubscribe, fetch=sup.candles)
        st["history"] = history
        alerts = AlertChecker(alert_store, subscribe=sup.subscribe, unsubscribe=sup.unsubscribe, emit=on_sup_event,
                              notify=notify or pusher.notify, history=history)
        st["alerts"] = app.state.alerts = alerts
        app.state.sup = sup
        journal = JournalSync(
            journal_store, history=sup.history, history_orders=sup.history_orders, days=settings.journal_days,
            ready=lambda: [i for i, ac in sup.accounts.items() if ac.handle is not None and ac.state == State.HEALTHY],
            emit=on_sup_event)
        st["journal"] = app.state.journal = journal
        st["sltp"] = app.state.sltp = SltpTracker(journal_store, command_lookup=command_lookup_from_db(journal_store))
        app.state.submit_command = st["submit_command"]
        bot_store = BotStore(settings.db_path)

        def offset_of(account_id: str) -> int | None:
            rows = registry.list(only={account_id})
            return rows[0].offset_s if rows else None
        bots = BotRunner(bot_store, sup=sup, cmd_store=store, registry=registry, snapshots=snapshots,
                         submit=st["submit_command"], offset_s=offset_of,
                         max_lot=lambda acc_id: float(trade_settings(acc_id)["max_lot"]), notify=notify or pusher.notify,
                         history=history)
        st["bots"] = app.state.bots = bots
        bulk_store = BulkStore(settings.db_path)
        bulk_store.recover(int(time.time() * 1000))       # T11: run yang terputus restart tidak menggantung RUNNING

        async def fresh_positions(acc_id: str, symbol: str) -> list[dict] | None:
            reply = await sup.positions_fresh(acc_id, symbol)
            return reply.data if reply.ok else None
        st["bulk_store"] = bulk_store
        st["bot_store"] = bot_store
        st["bulk"] = BulkRunner(
            store=bulk_store, submit=st["submit_command"], cmd_get=store.get,
            snapshot=lambda acc_id, kind: snapshots.get((kind, acc_id), {}).get("items", []),
            positions_fresh=fresh_positions,
            is_bot=lambda it: (bot_client_id(it) is not None and bot_store.owner(bot_client_id(it)) is not None),  # D8
            block_reason=sup.trade_block_reason,
            margin_mode=lambda acc_id: (snapshots.get(("account", acc_id)) or {}).get("margin_mode"),
            journal=lambda acc_id, kind, detail: registry.add_account_event(acc_id, kind, detail),
            emit=on_sup_event, rejected_exc=CommandRejected)
        st["admin"] = app.state.admin = AccountAdmin(settings=settings, st=st, snapshots=snapshots, broadcast=hub.broadcast,
                                                      probe_spawn=probe_spawn, ops=terminal_ops, now=now)
        sup.start()
        bots.start()
        quote_task = asyncio.create_task(_quote_loop())
        backup_task = asyncio.create_task(_backup_loop())
        bot_task = asyncio.create_task(_bot_loop())
        journal_task = asyncio.create_task(journal.loop())
        try:
            yield
        finally:
            flow = st["admin"].flow
            if flow is not None and flow.task is not None and not flow.task.done():
                flow.cancel_requested = True       # server berhenti: alur tambah dibatalkan dan dibersihkan
                flow.decided.set()
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(asyncio.shield(flow.task), timeout=30)
            quote_task.cancel()
            backup_task.cancel()
            bot_task.cancel()
            journal_task.cancel()
            bots.close()
            await alerts.wait_idle()
            alerts.pool.shutdown(wait=False)
            await sup.stop()
            metrics.flush()
            store.close()
            bot_store.close()
            bulk_store.close()
            drawings.close()
            templates.close()
            layouts.close()
            journal_store.close()
            custom_indicators.close()
            pusher.close()
            push_store.close()
            replay_store.close()
            alert_store.close()
            registry.close()

    async def _backup_loop() -> None:
        """Backup saat start bila terakhir > 24 jam, lalu tiap 24 jam; di thread agar loop event tidak tertahan."""
        first = True
        while True:
            if not first or backup_due(settings.backup_path, now()):
                await asyncio.to_thread(backup_once, settings, st["backup"], now())
            first = False
            await asyncio.sleep(BACKUP_INTERVAL_S)

    async def _bot_loop() -> None:
        """T6-3: syarat lanjut setelah restart, jeda/pulih otomatis, riwayat bar bot; tiap 1 dtk."""
        while True:
            await asyncio.sleep(1.0)
            try:
                await st["bots"].tick()
            except Exception:
                logging.getLogger("forge.bots").exception("tick bot gagal")

    history_loading: set[tuple[str, str, str]] = set()

    async def ensure_history(key: tuple[str, str, str]) -> None:
        """Muat riwayat bar bersama (alert + bot) bila belum ada; gagal → 503."""
        try:
            await st["history"].ensure(key)
        except HistoryError as e:
            raise HTTPException(503, str(e), headers={"Retry-After": "2"})

    async def _load_history(key: tuple[str, str, str]) -> None:
        try:
            await ensure_history(key)
        except Exception:
            pass                    # dicoba lagi pada putaran berikutnya
        finally:
            history_loading.discard(key)

    async def _quote_loop() -> None:
        n = 0
        while True:
            await asyncio.sleep(QUOTE_INTERVAL_S)
            n += 1
            now_ms = int(time.time() * 1000)
            st["alerts"].check_monitoring()
            for hkey in st["alerts"].missing_history():     # T5-6: riwayat bar alert gambar/indikator
                if hkey not in history_loading:
                    history_loading.add(hkey)
                    asyncio.create_task(_load_history(hkey))
            for c in list(hub.clients):
                c.flush_quotes(now_ms)
                if n % TRADE_FLUSH_EVERY == 0:
                    c.flush_trade()

    app = FastAPI(title="Forge", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=1000)  # daftar gambar bisa ratusan KB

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

    def is_https(request: Request) -> bool:
        origin = request.headers.get("origin", "")
        return origin.startswith("https://") and origin in settings.allowed_origins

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
        # Secure bila halaman dibuka lewat HTTPS (D5): Origin https DAN terdaftar. Header X-Forwarded-* tidak dipercaya.
        response.set_cookie(COOKIE, token, max_age=SESSION_S, httponly=True, samesite="strict", path="/",
                            secure=is_https(request))
        return {"ok": True}

    def direct_local(request: Request) -> bool:
        """Klien loopback langsung: bukan lewat proxy (tailscale serve menambah header) dan Origin (bila ada) lokal."""
        host = request.client.host if request.client else ""
        if host not in ("127.0.0.1", "::1") or any(h in request.headers for h in PROXY_HEADERS):
            return False
        origin = request.headers.get("origin")
        return origin is None or (origin in settings.allowed_origins and not is_https(request))

    @public.get("/auth/state")
    def auth_state(request: Request) -> dict:
        has = st["auth"].has_password()
        return {"has_password": has, "can_setup": (not has) and direct_local(request)}

    def csrf_early(request: Request) -> None:      # require_csrf didefinisikan di bawah; dependensi ini jalan sebelum body diparse
        require_csrf(request)

    @public.post("/auth/setup", dependencies=[Depends(csrf_early)])
    def auth_setup(request: Request, response: Response, body: dict = Body(...)) -> dict:
        """Password pertama dari layar aplikasi: hanya bila belum ada password dan permintaan langsung dari PC ini."""
        if not direct_local(request):
            raise HTTPException(403, "Password pertama hanya bisa dibuat langsung di PC ini.")
        password = body.get("password")
        if not isinstance(password, str) or not password:
            raise HTTPException(422, "Password wajib diisi")
        try:
            token = st["auth"].first_setup(password)
        except LoginError as e:
            raise HTTPException(e.status, e.message)
        response.set_cookie(COOKIE, token, max_age=SESSION_S, httponly=True, samesite="strict", path="/", secure=False)
        return {"ok": True}

    # Health lokal untuk watchdog (T6-1): tanpa sesi, hanya klien loopback langsung. Lewat `tailscale serve` klien juga
    # 127.0.0.1 tetapi membawa X-Forwarded-*/Tailscale-* -> ditolak (404), jadi tidak terbuka dari tailnet.
    PROXY_HEADERS = ("x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "x-real-ip", "tailscale-user-login")

    @public.get("/health")
    def health(request: Request) -> dict:
        host = request.client.host if request.client else ""
        if host not in ("127.0.0.1", "::1") or any(h in request.headers for h in PROXY_HEADERS):
            raise HTTPException(404, "Not Found")
        return {"ok": True, "healthy": sum(1 for a in st["sup"].accounts.values() if a.state == State.HEALTHY)}

    def require_csrf(request: Request) -> None:
        """Route yang mengubah data wajib header khusus (memaksa preflight; tambahan atas SameSite=Strict).
        Yang membawa body juga wajib JSON; DELETE tanpa body cukup dengan header."""
        ctype = request.headers.get("content-type", "")
        needs_json = request.method in ("POST", "PUT", "PATCH")
        if request.headers.get("x-forge") != "1" or (needs_json and not ctype.startswith("application/json")):
            raise HTTPException(403, "Permintaan trading wajib header X-Forge dan JSON")

    # ---------- wajib sesi ----------
    api = APIRouter(prefix="/api", dependencies=[Depends(require_session)])

    @api.get("/journal/sync")
    def journal_sync_status() -> dict:
        return {"accounts": st["journal"].status(list(st["sup"].accounts))}

    @api.post("/journal/sync/{account_id}", dependencies=[Depends(require_csrf)])
    async def journal_sync_now(account_id: str) -> dict:
        if account_id not in st["sup"].accounts:
            raise HTTPException(404, "Akun tidak dikenal")
        wait = st["journal"].can_manual(account_id, time.monotonic())
        if wait > 0:
            raise HTTPException(429, f"Sinkron manual dibatasi 1× per 30 dtk; coba lagi {int(wait) + 1} dtk lagi")
        res = await st["journal"].manual(account_id)
        return {"result": res, "status": st["journal"].status([account_id])[0]}

    # ---------- jurnal (T13B-2): statistik, daftar, CSV, catatan, lampiran. Hanya baca data lokal ----------
    def _journal_filter(accounts: str, from_ms: int | None, to_ms: int | None, symbol: str, source: str, tag: str,
                        sl_widened: bool = False, sl_to_be: bool = False) -> dict:
        if source and source not in ("manual", "bot", "lain"):
            raise HTTPException(422, "source harus manual, bot, atau lain")
        accs = [a.strip() for a in accounts.split(",") if a.strip()]
        unknown = [a for a in accs if a not in st["specs"]]
        if unknown:
            raise HTTPException(404, f"Akun tidak dikenal: {unknown[0]}")
        return {"accounts": accs, "from_ms": from_ms, "to_ms": to_ms, "symbol": symbol.strip() or None,
                "source": source or None, "tag": tag.strip() or None,
                "sl_widened": sl_widened, "sl_to_be": sl_to_be}

    def _journal_currency(account_id: str) -> str:
        return (snapshots.get(("account", account_id)) or {}).get("currency", "") or ""

    @api.get("/journal/trades")
    def journal_trades(accounts: str = Query("", max_length=500), from_ms: int | None = Query(None, alias="from", ge=0),
                       to_ms: int | None = Query(None, alias="to", ge=0), symbol: str = Query("", max_length=32),
                       source: str = Query("", max_length=16), tag: str = Query("", max_length=64),
                       sl_widened: bool = Query(False), sl_to_be: bool = Query(False),
                       cursor: int = Query(0, ge=0)) -> dict:
        f = _journal_filter(accounts, from_ms, to_ms, symbol, source, tag, sl_widened, sl_to_be)
        rows, nxt = st["journal_store"].list_trades(f, cursor)
        for r in rows:
            r["currency"] = _journal_currency(r["account_id"])
        return {"trades": rows, "next_cursor": nxt}

    @api.get("/journal/stats")
    def journal_stats(accounts: str = Query("", max_length=500), from_ms: int | None = Query(None, alias="from", ge=0),
                      to_ms: int | None = Query(None, alias="to", ge=0), symbol: str = Query("", max_length=32),
                      source: str = Query("", max_length=16), tag: str = Query("", max_length=64),
                      sl_widened: bool = Query(False), sl_to_be: bool = Query(False),
                      tz: str = Query("UTC", max_length=64)) -> dict:
        f = _journal_filter(accounts, from_ms, to_ms, symbol, source, tag, sl_widened, sl_to_be)
        try:
            journal_stats_mod.resolve_tz(tz)
        except ValueError as e:
            raise HTTPException(422, str(e))
        js = st["journal_store"]
        trades = [t for t in js.all_trades(f) if t["status"] == "closed"]
        first_open: dict[str, int] = {}
        for t in trades:
            first_open[t["account_id"]] = min(first_open.get(t["account_id"], t["open_ms"]), t["open_ms"])
        balances = {a: js.start_balance(a, ms) for a, ms in first_open.items()}
        out = journal_stats_mod.compute(trades, _journal_currency, balances, tz)
        out["discipline"] = {"sl_widened": sum(1 for t in trades if t.get("sl_widened")),
                             "sl_to_be": sum(1 for t in trades if t.get("sl_to_be"))}
        return out

    def _csv_cell(v: Any) -> Any:
        if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
            return "'" + v   # cegah eksekusi formula di Excel/Sheets
        return v

    @api.get("/journal/export.csv")
    def journal_export(accounts: str = Query("", max_length=500), from_ms: int | None = Query(None, alias="from", ge=0),
                       to_ms: int | None = Query(None, alias="to", ge=0), symbol: str = Query("", max_length=32),
                       source: str = Query("", max_length=16), tag: str = Query("", max_length=64),
                       sl_widened: bool = Query(False), sl_to_be: bool = Query(False)) -> Response:
        f = _journal_filter(accounts, from_ms, to_ms, symbol, source, tag, sl_widened, sl_to_be)
        buf = io.StringIO()
        w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
        w.writerow(["account", "currency", "position", "seq", "symbol", "side", "open_time_utc", "close_time_utc", "volume",
                    "open_price", "close_price", "initial_sl", "net", "r", "source", "status", "tags", "note",
                    "sl_widened", "sl_to_be"])

        def iso(ms: int | None) -> str:
            return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S") if ms else ""

        for t in st["journal_store"].all_trades(f):
            w.writerow([_csv_cell(t["account_id"]), _journal_currency(t["account_id"]), t["position_id"], t["seq"],
                        _csv_cell(t["symbol"] or ""), t["side"], iso(t["open_ms"]), iso(t["close_ms"]), t["volume"],
                        t["open_price"], "" if t["close_price"] is None else t["close_price"],
                        "" if t["initial_sl"] is None else t["initial_sl"], t["net"],
                        "" if t["r_multiple"] is None else round(t["r_multiple"], 4), _csv_cell(t["source"] or ""), t["status"],
                        _csv_cell(",".join(t["tags"])), _csv_cell(t["note"]),
                        t.get("sl_widened") or 0, t.get("sl_to_be") or 0])
        return Response(buf.getvalue().encode("utf-8-sig"), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="jurnal.csv"', "X-Content-Type-Options": "nosniff"})

    def _journal_trade(account_id: str, position_id: int, seq: int) -> None:
        if not st["journal_store"].trade_exists(account_id, position_id, seq):
            raise HTTPException(404, "Trade tidak ditemukan di jurnal")

    def _norm_tags(raw: Any) -> list[str]:
        if not isinstance(raw, list) or any(not isinstance(x, str) for x in raw):
            raise HTTPException(422, "tags harus berupa daftar teks")
        out, seen = [], set()
        for x in raw:
            x = x.strip()
            if not x:
                continue
            if len(x) > JOURNAL_TAG_LEN:
                raise HTTPException(422, f"Tag maks {JOURNAL_TAG_LEN} karakter")
            if x.lower() not in seen:
                seen.add(x.lower())
                out.append(x)
        if len(out) > JOURNAL_MAX_TAGS:
            raise HTTPException(422, f"Maks {JOURNAL_MAX_TAGS} tag")
        return out

    @api.get("/journal/trades/{account_id}/{position_id}/deals")
    def journal_trade_deals(account_id: str, position_id: int, seq: int = Query(0, ge=0)) -> dict:
        if account_id not in st["specs"]:
            raise HTTPException(404, f"Akun tidak dikenal: {account_id}")
        _journal_trade(account_id, position_id, seq)
        return {"deals": st["journal_store"].trade_deals(account_id, position_id, seq)}

    @api.get("/journal/trades/{account_id}/{position_id}/sltp")
    def journal_trade_sltp(account_id: str, position_id: int, seq: int = Query(0, ge=0)) -> dict:
        if account_id not in st["specs"]:
            raise HTTPException(404, f"Akun tidak dikenal: {account_id}")
        _journal_trade(account_id, position_id, seq)
        rows = st["journal_store"].sltp_for_trade(account_id, position_id, seq)
        return {"changes": rows, "compacted": any(r.get("compacted") for r in rows)}

    @api.put("/journal/notes/{account_id}/{position_id}", dependencies=[Depends(require_csrf)])
    def journal_put_note(account_id: str, position_id: int, body: dict = Body(...), seq: int = Query(0, ge=0)) -> dict:
        _journal_trade(account_id, position_id, seq)
        note = body.get("note", "")
        if not isinstance(note, str) or len(note) > JOURNAL_NOTE_MAX:
            raise HTTPException(422, f"note harus teks maks {JOURNAL_NOTE_MAX} karakter")
        tags = _norm_tags(body.get("tags", []))
        version = body.get("version")
        if version is not None and (not isinstance(version, int) or isinstance(version, bool) or version < 0):
            raise HTTPException(422, "version harus bilangan bulat >= 0")
        try:
            return st["journal_store"].put_note(account_id, position_id, seq, note, tags, version)
        except NoteConflict as e:
            raise HTTPException(409, {"message": str(e), "current": e.current})

    def _csrf_upload(request: Request) -> None:
        # Unggah mentah: Content-Type gambar (memaksa preflight) + header khusus.
        if request.headers.get("x-forge") != "1" or request.headers.get("content-type", "").split(";")[0].strip() not in JOURNAL_MIME_BY_TYPE:
            raise HTTPException(403, "Unggah wajib header X-Forge dan Content-Type image/png atau image/jpeg")

    def _sniff(data: bytes) -> str | None:
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            return "image/png"
        if data.startswith(b"\xff\xd8\xff"):
            return "image/jpeg"
        return None

    @api.get("/journal/files/{account_id}/{position_id}")
    def journal_list_files(account_id: str, position_id: int, seq: int = Query(0, ge=0)) -> dict:
        _journal_trade(account_id, position_id, seq)
        return {"files": st["journal_store"].list_files(account_id, position_id, seq)}

    @api.post("/journal/files/{account_id}/{position_id}", status_code=201, dependencies=[Depends(_csrf_upload)])
    async def journal_upload(request: Request, account_id: str, position_id: int, seq: int = Query(0, ge=0)) -> dict:
        _journal_trade(account_id, position_id, seq)
        js = st["journal_store"]
        if js.count_files(account_id, position_id, seq) >= JOURNAL_MAX_FILES:
            raise HTTPException(409, f"Maks {JOURNAL_MAX_FILES} lampiran per trade")
        try:
            declared = int(request.headers.get("content-length", "0"))
        except ValueError:
            declared = 0
        if declared > JOURNAL_FILE_MAX:
            raise HTTPException(413, "Lampiran maks 2 MB")
        chunks, size = [], 0
        async for c in request.stream():
            size += len(c)
            if size > JOURNAL_FILE_MAX:
                raise HTTPException(413, "Lampiran maks 2 MB")
            chunks.append(c)
        data = b"".join(chunks)
        mime = _sniff(data)
        if mime is None:
            raise HTTPException(415, "Isi file bukan PNG/JPEG")
        return js.add_file(account_id, position_id, seq, mime, data)

    @api.get("/journal/files/{file_id}")
    def journal_get_file(file_id: str) -> Response:
        got = st["journal_store"].get_file(file_id) if re.fullmatch(r"[0-9a-f]{32}", file_id) else None
        if got is None or not got[1].is_file():
            raise HTTPException(404, "Lampiran tidak ditemukan")
        row, path = got
        return Response(path.read_bytes(), media_type=row["mime"],
                        headers={"X-Content-Type-Options": "nosniff", "Content-Disposition": "inline",
                                 "Cache-Control": "private, max-age=3600"})

    @api.delete("/journal/files/{file_id}", dependencies=[Depends(require_csrf)])
    def journal_delete_file(file_id: str) -> dict:
        if not re.fullmatch(r"[0-9a-f]{32}", file_id) or not st["journal_store"].delete_file(file_id):
            raise HTTPException(404, "Lampiran tidak ditemukan")
        return {"ok": True}

    @api.get("/backup/status")
    def backup_status() -> dict:
        return st["backup"].as_dict(settings.backup_path, now())

    @api.post("/logout", dependencies=[Depends(require_csrf)])
    def logout(request: Request, response: Response, token: str = Depends(require_session)) -> dict:
        st["auth"].logout(token)
        response.delete_cookie(COOKIE, path="/", httponly=True, samesite="strict", secure=is_https(request))
        return {"ok": True}

    @api.get("/me")
    def me() -> dict:
        return {"ok": True}

    @api.get("/accounts")
    def accounts() -> list[dict]:
        sup: Supervisor = st["sup"]
        deletable = st["registry"].active_count() >= 2
        return [{"id": s.id, "broker": s.broker, "login": s.login, "server": s.server,
                 "health": sup.accounts[s.id].health().to_json(), "trade_mode": sup.accounts[s.id].health().trade_mode,
                 "deletable": deletable, "terminal_dir": str(Path(s.terminal_path).parent),
                 "real_trading": real_keys_view(s.id)} for s in list(st["specs"].values()) if s.id in sup.accounts]

    def real_keys_view(account_id: str) -> dict:
        saved = st["registry"].real_state(account_id)
        acc = st["sup"].accounts[account_id]
        ident = saved is not None and saved["login"] == acc.spec.login and saved["server"] == acc.spec.server
        return {"server_allowed": settings.allow_real, "account_enabled": saved is not None, "identity_ok": ident}

    @api.post("/accounts/{account_id}/real-trading", dependencies=[Depends(require_csrf)])
    def real_trading(account_id: str, request: Request, body: dict = Body(...)) -> dict:
        """Kunci 2 (T7A-5). Menyalakan butuh id akun + password aplikasi; mematikan langsung."""
        spec = account(account_id)
        reg: Registry = st["registry"]
        enable = body.get("enable")
        if not isinstance(enable, bool):
            raise HTTPException(422, "enable wajib true/false")
        if not enable:
            was_on = reg.real_state(account_id) is not None
            reg.clear_real(account_id)
            if was_on:
                reg.add_account_event(account_id, "real_disabled", {"login": spec.login, "server": spec.server})
            return real_keys_view(account_id)
        mode = trade_mode_of(account_id) if account_id in st["sup"].accounts else None
        if mode not in ("real", "contest"):
            raise HTTPException(403, "Hanya akun REAL/CONTEST yang bisa diizinkan trading real"
                                if mode else "Mode akun belum diketahui; tunggu akun HEALTHY")
        confirm_id, password = body.get("confirm_id"), body.get("password")
        if not isinstance(confirm_id, str) or confirm_id != account_id:
            raise HTTPException(422, "Ketik id akun dengan benar untuk konfirmasi")
        if not isinstance(password, str) or not password:
            raise HTTPException(422, "Password wajib diisi")
        ip = request.client.host if request.client else "?"
        try:
            st["auth"].reauth(password, ip)
        except LoginError as e:
            raise HTTPException(e.status, e.message)
        reg.set_real(account_id, spec.login, spec.server, int(time.time() * 1000))
        reg.add_account_event(account_id, "real_enabled", {"login": spec.login, "server": spec.server, "mode": mode,
                                                           "server_allowed": settings.allow_real})
        return real_keys_view(account_id)

    @api.get("/accounts/{account_id}/events")
    def account_events(account_id: str, limit: int = Query(100, ge=1, le=500)) -> dict:
        account(account_id)
        return {"events": st["registry"].account_events(account_id, limit)}

    def admin_call(exc: AdminError) -> HTTPException:
        detail: Any = {"message": exc.message, **exc.extra} if exc.extra else exc.message
        return HTTPException(exc.status, detail)

    @api.get("/terminals/setup")
    def terminals_setup_state() -> dict:
        root = settings.terminals_dir
        ready = terminals.template_ready(root)
        return {"template_ok": ready, "installed": [] if ready else terminals.find_installed()}

    @api.post("/terminals/setup", dependencies=[Depends(require_csrf)])
    async def terminals_setup(request: Request, body: dict = Body(...)) -> dict:
        """Siapkan template terminal dari MetaTrader 5 terpasang. Sumber hanya boleh salah satu hasil pencarian (dibaca saja)."""
        if not direct_local(request):
            raise HTTPException(403, "Persiapan hanya bisa dilakukan langsung di PC ini.")
        source = body.get("source")
        if not isinstance(source, str) or not source:
            raise HTTPException(422, "Pilih MetaTrader 5 yang akan dipakai.")
        allowed = {terminals.norm_path(i["path"]): i["path"] for i in terminals.find_installed()}
        chosen = allowed.get(terminals.norm_path(source))
        if chosen is None:
            raise HTTPException(422, "MetaTrader 5 itu tidak ditemukan. Tekan 'Periksa lagi'.")
        try:
            await asyncio.to_thread(terminals.make_template, chosen, settings.terminals_dir)
        except (terminals.TerminalError, OSError) as e:
            raise HTTPException(409, str(e))
        return {"template_ok": terminals.template_ready(settings.terminals_dir), "installed": []}

    @api.get("/accounts/pending")
    def pending_status() -> dict | None:
        return st["admin"].status()

    @api.post("/accounts/pending", status_code=202, dependencies=[Depends(require_csrf)])
    async def pending_start(body: dict = Body(...)) -> dict:
        acc_id, label = body.get("id"), body.get("label")
        if not isinstance(acc_id, str):
            raise HTTPException(422, "id wajib diisi")
        if label is not None and not isinstance(label, str):
            raise HTTPException(422, "label harus teks")
        try:
            return await st["admin"].start_add(acc_id, label)
        except AdminError as e:
            raise admin_call(e)

    @api.post("/accounts/pending/confirm", dependencies=[Depends(require_csrf)])
    async def pending_confirm() -> dict:
        try:
            return await st["admin"].confirm()
        except AdminError as e:
            raise admin_call(e)

    @api.post("/accounts/pending/cancel", dependencies=[Depends(require_csrf)])
    async def pending_cancel() -> dict:
        try:
            return await st["admin"].cancel()
        except AdminError as e:
            raise admin_call(e)

    @api.delete("/accounts/{account_id}", dependencies=[Depends(require_csrf)])
    async def delete_account(account_id: str, body: dict = Body(...)) -> dict:
        confirm_id, force = body.get("confirm_id"), body.get("force_unverified", False)
        if not isinstance(confirm_id, str) or not isinstance(force, bool):
            raise HTTPException(422, "confirm_id (teks) wajib; force_unverified harus true/false")
        try:
            return await st["admin"].delete_account(account_id, confirm_id, force)
        except AdminError as e:
            raise admin_call(e)

    @api.post("/accounts/{account_id}/retry", dependencies=[Depends(require_csrf)])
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

    @api.put("/symbol-map/{account_id}", dependencies=[Depends(require_csrf)])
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
        before = st["registry"].symbol_map(account_id)
        st["registry"].save_symbol_map(account_id, clean)
        after = st["registry"].symbol_map(account_id)
        for r in clean:  # R3-15: gambar ikut pindah ke kunci baru
            old = symbol_key(account_id, r["broker_symbol"], before)
            new = symbol_key(account_id, r["broker_symbol"], after)
            if st["drawings"].migrate_key(account_id, old, new):
                on_sup_event({"type": "drawings_changed", "account_id": account_id, "symbol_key": new})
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

    @api.put("/watchlist/{account_id}", dependencies=[Depends(require_csrf)])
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

    @api.put("/settings/ui", dependencies=[Depends(require_csrf)])
    def put_ui(body: dict = Body(...)) -> dict:
        if len(json.dumps(body)) > MAX_UI_SETTINGS_BYTES:
            raise HTTPException(413, "Preferensi terlalu besar")
        st["registry"].set_setting("ui", body)
        return body

    @api.get("/eco")
    def get_eco() -> dict:
        return eco.status()

    @api.put("/eco", dependencies=[Depends(require_csrf)])
    def put_eco(body: dict = Body(...)) -> dict:
        on, asked = body.get("on"), body.get("asked")
        if on is not None and not isinstance(on, bool) or asked is not None and not isinstance(asked, bool):
            raise HTTPException(422, "on dan asked wajib true/false")
        try:
            return eco.update(on, asked)
        except FileNotFoundError:
            raise HTTPException(404, "Mode hemat hanya ada di aplikasi Forge untuk komputer")
        except OSError:
            raise HTTPException(500, "Pengaturan tidak bisa disimpan. Coba lagi.")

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

    # ---------- trading (Tahap 2) ----------
    def trade_mode_of(account_id: str) -> str | None:
        hb = st["sup"].accounts[account_id].last_heartbeat
        return hb.trade_mode if hb else None

    def trade_settings(account_id: str) -> dict:
        saved = st["registry"].get_setting(f"trade:{account_id}", {})
        out = dict(TRADE_DEFAULTS)
        if isinstance(saved, dict):
            out.update({k: saved[k] for k in TRADE_DEFAULTS if k in saved})
        # D1: one-click hanya berlaku di akun demo, walau tersimpan aktif
        out["one_click"] = bool(out["one_click"]) and trade_mode_of(account_id) == "demo"
        return out

    def clean_request(kind: str, raw: Any, deviation: int) -> dict:
        if kind not in KINDS:
            raise HTTPException(422, f"Jenis perintah tidak dikenal: {kind}")
        if not isinstance(raw, dict):
            raise HTTPException(422, "request wajib berupa objek")
        extra = set(raw) - REQUEST_FIELDS[kind]
        if extra:
            raise HTTPException(422, f"Field tidak dikenal untuk {kind}: {sorted(extra)}")
        req: dict = {}
        for k, v in raw.items():
            if v is None:
                continue
            if k in ("symbol", "side", "type"):
                if not isinstance(v, str) or not 0 < len(v) <= 32:
                    raise HTTPException(422, f"{k} tidak valid")
            elif k in ("ticket", "ticket_by"):
                if not isinstance(v, int) or isinstance(v, bool):
                    raise HTTPException(422, "ticket harus bilangan bulat")
            elif not isinstance(v, (int, float)) or isinstance(v, bool):
                raise HTTPException(422, f"{k} harus angka")
            req[k] = float(v) if k in ("volume", "volume_by", "price", "sl", "tp") else v
        if "symbol" not in req:
            raise HTTPException(422, "symbol wajib diisi")
        if kind in ("open", "close"):
            req["deviation"] = int(deviation)
        return req

    async def fresh_symbol_info(account_id: str, symbol: str) -> dict:
        reply = await st["sup"].symbol_info(account_id, symbol)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        symbol_info_cache[(account_id, symbol)] = (time.monotonic(), reply.data)
        return reply.data

    @api.get("/symbol-info")
    async def symbol_info(account_id: str, symbol: str) -> dict:
        account(account_id)
        hit = symbol_info_cache.get((account_id, symbol))
        if hit and time.monotonic() - hit[0] < SYMBOL_INFO_CACHE_S:
            return hit[1]
        return await fresh_symbol_info(account_id, symbol)

    @api.post("/calc", dependencies=[Depends(require_csrf)])
    async def calc(body: dict = Body(...)) -> dict:
        acc_id = str(body.get("account_id", ""))
        account(acc_id)
        side, symbol = body.get("side"), body.get("symbol")
        price, sl = body.get("price"), body.get("sl")
        volume, risk_pct, risk_money = body.get("volume"), body.get("risk_pct"), body.get("risk_money")
        basis = body.get("basis", "balance")
        modes = [x for x in (volume, risk_pct, risk_money) if x is not None]
        nums = [price, sl] + modes
        if side not in ("buy", "sell") or not isinstance(symbol, str) or not all(
                isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and x > 0
                for x in nums):
            raise HTTPException(422, "Isi simbol, arah, harga, SL, dan lot, % risiko, atau jumlah risiko (angka valid > 0)")
        if len(modes) != 1:
            raise HTTPException(422, "Isi tepat satu: lot, % risiko, atau jumlah risiko")
        if basis not in ("balance", "equity"):
            raise HTTPException(422, "basis harus balance atau equity")
        if risk_pct is not None and risk_pct > 100:
            raise HTTPException(422, "% risiko maksimal 100")
        reply = await st["sup"].calc_risk(acc_id, symbol=symbol, side=side, price=float(price), sl=float(sl),
                                          volume=None if volume is None else float(volume),
                                          risk_pct=None if risk_pct is None else float(risk_pct),
                                          risk_money=None if risk_money is None else float(risk_money),
                                          basis=basis)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        data = dict(reply.data)
        # R3: batas Lot maks/volume_max di satu tempat (hanya mode risiko; mode lot memakai lot pengguna apa adanya)
        vol, lpl = float(data.get("volume") or 0), data.get("loss_per_lot")
        bv = float(data.get("basis_value") or 0)
        if volume is None and lpl and float(lpl) > 0 and (bv > 0 or risk_money is not None):
            info = await symbol_info(acc_id, symbol)   # cache 60 dtk: volume_* statis
            step, vmax, vmin = float(info["volume_step"]), float(info["volume_max"]), float(info["volume_min"])
            max_lot = float(trade_settings(acc_id)["max_lot"])
            target = float(risk_money) if risk_money is not None else bv * float(risk_pct) / 100
            wanted = floor_step(target / float(lpl), step)      # lot sesuai target sebelum batas
            new = floor_step(min(wanted, vmax, max_lot), step)
            if new < wanted - 1e-9 and wanted >= vmin - 1e-9 and not (risk_money is not None and bv > 0 and risk_money > bv):
                data["capped_by"] = "volume_max" if vmax <= max_lot else "max_lot"
                if new < vmin - 1e-9:
                    data.update(volume=0.0, risk_money=0.0, risk_pct=0.0, margin=0.0,
                                note="Batas lot lebih kecil dari lot minimum")
                else:
                    data["volume"] = new
                    data["risk_money"] = round(float(lpl) * new, 2)
                    data["risk_pct"] = round(data["risk_money"] / bv * 100, 2) if bv else 0.0
                    m = await st["sup"].calc_risk(acc_id, symbol=symbol, side=side, price=float(price),
                                                  sl=float(sl), volume=new, risk_pct=None, basis=basis)
                    if m.ok:
                        data["margin"] = m.data.get("margin")
        return data

    # ---------- cockpit multi-akun (T5-8): hanya menghitung, tidak mengirim apa pun ----------
    def cockpit_label(spec: AccountSpec) -> str:
        return f"{spec.id} · {spec.broker} {spec.login}"

    async def cockpit_row(spec: AccountSpec, idea: dict) -> dict:
        row: dict = {"account_id": spec.id, "label": cockpit_label(spec), "broker_symbol": None, "entry": None,
                     "lot": None, "risk_usd": None, "risk_pct_real": None, "margin": None,
                     "free_margin_after": None, "spread_points": None, "blocked": None,
                     "mode": trade_mode_of(spec.id)}
        sup: Supervisor = st["sup"]
        block = sup.trade_block_reason(spec.id)
        if block:
            mode = trade_mode_of(spec.id)
            row["blocked"] = (f"akun {mode.upper()} diblokir" if mode and mode != "demo" and block.startswith("Order diblokir")
                              else block[0].lower() + block[1:])
            return row
        mapped = next((m for m in st["registry"].symbol_map(spec.id)
                       if m["canonical"] == idea["canonical"] and m["status"] == "confirmed"), None)
        if mapped is None:
            row["blocked"] = "peta simbol belum dikonfirmasi"
            return row
        sym = mapped["broker_symbol"]
        row["broker_symbol"] = sym
        info = await fresh_symbol_info(spec.id, sym)
        side = idea["side"]
        bid, ask = float(info.get("bid") or 0), float(info.get("ask") or 0)
        point = float(info.get("point") or 0)
        if point > 0 and ask > 0 and bid > 0:
            row["spread_points"] = round((ask - bid) / point, 1)
        entry = idea["entry"] if idea["entry_type"] == "limit" else (ask if side == "buy" else bid)
        if not entry or entry <= 0:
            row["blocked"] = "harga pasar belum tersedia"
            return row
        row["entry"] = entry
        sl, tp = idea["sl"], idea["tp"]
        if (side == "buy" and sl >= entry) or (side == "sell" and sl <= entry):
            row["blocked"] = f"SL di sisi yang salah untuk {side.upper()} (entry {entry:g})"
            return row
        if tp is not None and ((side == "buy" and tp <= entry) or (side == "sell" and tp >= entry)):
            row["blocked"] = f"TP di sisi yang salah untuk {side.upper()} (entry {entry:g})"
            return row
        snap = snapshots.get(("account", spec.id))
        balance = float(snap.get("balance", 0)) if snap else 0.0
        if balance <= 0:
            row["blocked"] = "balance akun belum tersedia"
            return row
        risk = idea["risk"]
        pct = float(risk["pct"]) if "pct" in risk else float(risk["usd"]) / balance * 100
        if pct > 100:
            row["blocked"] = "risiko lebih dari 100% balance"
            return row
        first = await sup.calc_risk(spec.id, symbol=sym, side=side, price=float(entry), sl=float(sl),
                                    volume=None, risk_pct=pct)
        if not first.ok:
            row["blocked"] = first.error
            return row
        lot = float(first.data["volume"])
        step, vmin, vmax = float(info["volume_step"]), float(info["volume_min"]), float(info["volume_max"])
        lot = floor_step(min(lot, vmax, float(trade_settings(spec.id)["max_lot"])), step)
        if lot < vmin - 1e-9:
            row["blocked"] = "risiko terlalu kecil untuk lot minimum"
            return row
        final = await sup.calc_risk(spec.id, symbol=sym, side=side, price=float(entry), sl=float(sl),
                                    volume=lot, risk_pct=None)
        if not final.ok:
            row["blocked"] = final.error
            return row
        row["lot"] = lot
        row["risk_usd"] = final.data["risk_money"]
        row["risk_pct_real"] = final.data["risk_pct"]
        row["margin"] = final.data["margin"]
        if final.data["margin"] is not None and snap:
            row["free_margin_after"] = round(float(snap.get("margin_free", 0)) - float(final.data["margin"]), 2)
        return row

    @api.post("/cockpit/preview", dependencies=[Depends(require_csrf)])
    async def cockpit_preview(body: dict = Body(...)) -> dict:
        def num(v: Any) -> bool:
            return isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0
        canonical = str(body.get("canonical", "")).upper()
        side, etype = body.get("side"), body.get("entry_type")
        risk = body.get("risk")
        if not CANONICAL_RE.match(canonical):
            raise HTTPException(422, "Simbol kanonik tidak valid")
        if side not in ("buy", "sell") or etype not in ("market", "limit"):
            raise HTTPException(422, "Arah harus buy/sell dan jenis entry market/limit")
        if not num(body.get("sl")) or (body.get("tp") is not None and not num(body.get("tp"))):
            raise HTTPException(422, "SL wajib angka positif; TP kosong atau angka positif")
        if etype == "limit" and not num(body.get("entry")):
            raise HTTPException(422, "Entry wajib untuk order limit")
        if not isinstance(risk, dict) or len(risk) != 1 or set(risk) - {"pct", "usd"} or not num(next(iter(risk.values()))):
            raise HTTPException(422, "Risiko wajib salah satu: {pct} atau {usd}, angka positif")
        if "pct" in risk and risk["pct"] > 100:
            raise HTTPException(422, "% risiko maksimal 100")
        idea = {"canonical": canonical, "side": side, "entry_type": etype,
                "entry": float(body["entry"]) if etype == "limit" else None,
                "sl": float(body["sl"]), "tp": float(body["tp"]) if body.get("tp") is not None else None,
                "risk": {k: float(v) for k, v in risk.items()}}

        async def one(spec: AccountSpec) -> dict:
            try:
                return await asyncio.wait_for(cockpit_row(spec, idea), COCKPIT_ACCOUNT_TIMEOUT_S)
            except asyncio.TimeoutError:
                return {"account_id": spec.id, "label": cockpit_label(spec), "blocked": "waktu habis menghitung akun ini"}
            except HTTPException as e:
                return {"account_id": spec.id, "label": cockpit_label(spec), "blocked": str(e.detail)}
        rows = await asyncio.gather(*(one(s) for s in st["specs"].values()))
        return {"idea": idea, "accounts": list(rows)}

    @api.get("/cockpit/open-risk")
    async def cockpit_open_risk() -> dict:
        sup: Supervisor = st["sup"]

        async def item(spec: AccountSpec, kind: str, it: dict) -> dict:
            out = {"kind": kind, "ticket": it["ticket"], "symbol": it["symbol"], "risk_usd": None, "no_sl": False}
            sl = float(it.get("sl") or 0)
            price = float(it["price_current"] if kind == "position" else it["price_open"])
            if sl <= 0:
                out["no_sl"] = True
                return out
            if (it["side"] == "buy" and sl >= price) or (it["side"] == "sell" and sl <= price):
                out["risk_usd"] = 0.0  # SL sudah di sisi untung / break-even: tidak ada risiko rugi
                return out
            try:
                r = await asyncio.wait_for(sup.calc_risk(spec.id, symbol=it["symbol"], side=it["side"], price=price,
                                                         sl=sl, volume=float(it["volume"]), risk_pct=None), 5.0)
            except asyncio.TimeoutError:
                return out
            if r.ok:
                out["risk_usd"] = r.data["risk_money"]
            return out

        async def acc_row(spec: AccountSpec) -> dict:
            pos = snapshots.get(("positions", spec.id), {}).get("items", [])
            orders = snapshots.get(("orders", spec.id), {}).get("items", [])
            ready = sup.trade_block_reason(spec.id) is None
            items = list(await asyncio.gather(*(
                [item(spec, "position", p) for p in pos] + [item(spec, "order", o) for o in orders]))) if ready else []
            snap = snapshots.get(("account", spec.id)) or {}
            return {"account_id": spec.id, "label": cockpit_label(spec), "currency": snap.get("currency", ""),
                    "risk_usd": round(sum(i["risk_usd"] or 0 for i in items), 2),
                    "no_sl_count": sum(1 for i in items if i["no_sl"]), "items": items, "ready": ready}
        rows = list(await asyncio.gather(*(acc_row(s) for s in st["specs"].values())))
        return {"accounts": rows, "total_usd": round(sum(r["risk_usd"] for r in rows), 2)}

    @api.get("/trade-settings/{account_id}")
    def get_trade_settings(account_id: str) -> dict:
        account(account_id)
        return trade_settings(account_id)

    @api.put("/trade-settings/{account_id}", dependencies=[Depends(require_csrf)])
    def put_trade_settings(account_id: str, body: dict = Body(...)) -> dict:
        account(account_id)
        cur = trade_settings(account_id)
        max_lot = body.get("max_lot", cur["max_lot"])
        deviation = body.get("deviation", cur["deviation"])
        one_click = body.get("one_click", cur["one_click"])
        if not isinstance(max_lot, (int, float)) or isinstance(max_lot, bool) or not 0 < max_lot <= 100:
            raise HTTPException(422, "Batas lot harus antara 0 dan 100")
        if not isinstance(deviation, int) or isinstance(deviation, bool) or not 0 <= deviation <= 1000:
            raise HTTPException(422, "Deviation harus bilangan bulat 0–1000 point")
        if not isinstance(one_click, bool):
            raise HTTPException(422, "one_click harus true/false")
        if one_click and trade_mode_of(account_id) != "demo":
            raise HTTPException(403, "One-click trading hanya untuk akun demo")
        st["registry"].set_setting(f"trade:{account_id}",
                                   {"max_lot": float(max_lot), "deviation": deviation, "one_click": one_click})
        return trade_settings(account_id)

    async def submit_command(account_id: str, client_id: str, kind: str, request: Any) -> tuple[dict, bool]:
        """Jalur order bersama (panel manual dan bot): semua pengaman ada di sini. Gagal → CommandRejected."""
        try:
            return await _submit_command(account_id, client_id, kind, request)
        except HTTPException as e:
            raise CommandRejected(e.status_code, str(e.detail)) from e

    async def _submit_command(acc_id: str, cid: str, kind: str, raw_request: Any) -> tuple[dict, bool]:
        store: CommandStore = st["store"]
        sup: Supervisor = st["sup"]
        account(acc_id)
        ts = trade_settings(acc_id)
        req = clean_request(kind, raw_request, ts["deviation"])
        existing = store.get(cid)
        if existing is not None:
            # D6: kirim ulang (isi sama) → perintah lama; isi berbeda → 409, tidak ada yang dikirim
            if existing["account_id"] != acc_id or existing["kind"] != kind or \
                    canonical_request(existing["request"]) != canonical_request(req):
                raise HTTPException(409, "client_id sudah dipakai untuk order lain")
            return existing, False
        block = sup.trade_block_reason(acc_id)
        if block:
            raise HTTPException(403, block)
        if kind == "close_by" and (snapshots.get(("account", acc_id)) or {}).get("margin_mode") != "hedging":
            raise HTTPException(422, "Close by hanya untuk akun hedging")   # T11 D6
        info = await fresh_symbol_info(acc_id, req["symbol"])
        try:
            validate(kind, req, info, info.get("bid") or None, info.get("ask") or None,
                     max_lot=float(ts["max_lot"]))
            row, created = store.create(cid, acc_id, kind, req, int(time.time() * 1000))
        except ConflictError as e:
            raise HTTPException(409, str(e))
        except ValidationError as e:
            raise HTTPException(422, str(e))
        if created:
            mode = trade_mode_of(acc_id)
            if mode != "demo":
                st["registry"].add_account_event(acc_id, "real_order", {"client_id": cid, "kind": kind, "mode": mode,
                                                                         "symbol": req.get("symbol"), "volume": req.get("volume")})
            sup.submit(acc_id, cid)
            on_sup_event({"type": "command", "account_id": acc_id, "client_id": cid, "status": row["status"]})
        return row, created

    st["submit_command"] = submit_command

    @api.post("/commands", dependencies=[Depends(require_csrf)])
    async def create_command(body: dict = Body(...)) -> dict:
        try:
            row, created = await submit_command(str(body.get("account_id", "")), str(body.get("client_id", "")),
                                                str(body.get("kind", "")), body.get("request"))
        except CommandRejected as e:
            raise HTTPException(e.status, e.message)
        return {"command": row, "created": created}

    @api.post("/bulk", dependencies=[Depends(require_csrf)])
    async def create_bulk(body: dict = Body(...)) -> dict:
        """T11: aksi massal. Daftar tiket dikunci dari dialog; server mengeksekusi hanya irisannya (D1)."""
        acc_id = str(body.get("account_id", ""))
        account(acc_id)
        try:
            run, created = st["bulk"].create(acc_id, body.get("bulk_id"), body.get("action"), body.get("symbol"),
                                             body.get("side"), body.get("tickets"))
        except BulkError as e:
            raise HTTPException(e.status, e.message)
        return {"run": run, "created": created}

    @api.get("/bulk/{bulk_id}")
    def get_bulk(bulk_id: str) -> dict:
        run = run_view(st["bulk_store"], bulk_id)
        if run is None:
            raise HTTPException(404, "Bulk tidak ditemukan")
        return run

    @api.get("/commands")
    def list_commands(account_id: str, limit: int = Query(100, ge=1, le=500)) -> list[dict]:
        account(account_id)
        return st["store"].list(account_id, limit)

    @api.post("/commands/{client_id}/resolve", dependencies=[Depends(require_csrf)])
    def resolve_command(client_id: str, body: dict = Body(...)) -> dict:
        executed, ticket = body.get("executed"), body.get("ticket")
        if not isinstance(executed, bool) or (ticket is not None and (not isinstance(ticket, int) or isinstance(ticket, bool))):
            raise HTTPException(422, "executed wajib true/false, ticket bilangan bulat")
        try:
            row = st["store"].resolve_by_user(client_id, executed, ticket, int(time.time() * 1000))
        except ValidationError as e:
            raise HTTPException(422, str(e))
        on_sup_event({"type": "command", "account_id": row["account_id"], "client_id": client_id, "status": row["status"]})
        return {"command": row}

    @api.get("/positions")
    def positions(account_id: str) -> list[dict]:
        account(account_id)
        return snapshots.get(("positions", account_id), {}).get("items", [])

    @api.get("/orders")
    def pending_orders(account_id: str) -> list[dict]:
        account(account_id)
        return snapshots.get(("orders", account_id), {}).get("items", [])

    @api.get("/account-snapshot")
    def account_snapshot(account_id: str) -> dict:
        account(account_id)
        snap = snapshots.get(("account", account_id))
        if snap is None:
            raise HTTPException(503, "Data akun belum tersedia")
        return snap

    @api.get("/history")
    async def history(account_id: str, from_ms: int = Query(..., alias="from", ge=0),
                      to_ms: int = Query(..., alias="to", ge=0)) -> dict:
        account(account_id)
        if to_ms <= from_ms or to_ms - from_ms > MAX_HISTORY_MS:
            raise HTTPException(422, "Rentang riwayat harus 1 milidetik sampai 90 hari")
        reply = await st["sup"].history(account_id, from_ms, to_ms)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        return reply.data

    @api.get("/volume-profile")
    async def volume_profile(account_id: str, symbol: str = Query(..., min_length=1, max_length=32),
                             from_ms: int = Query(..., alias="from", ge=0), to_ms: int = Query(..., alias="to", ge=0),
                             bins: int = Query(70)) -> dict:
        account(account_id)
        if to_ms <= from_ms or to_ms - from_ms > MAX_PROFILE_MS:
            raise HTTPException(422, "Rentang volume profile harus lebih dari 0 dan paling lama 7 hari")
        if not 24 <= bins <= 200:
            raise HTTPException(422, "Jumlah ember harus 24 sampai 200")
        if not st["sup"].accounts[account_id].health().offset_known:
            raise HTTPException(503, "Jam server belum diketahui", headers={"Retry-After": "2"})
        reply = await st["sup"].tick_profile(account_id, symbol, from_ms, to_ms, bins)
        if not reply.ok:
            raise HTTPException(503, reply.error)
        return reply.data

    # ---------- gambar chart (Tahap 3) ----------
    def drawing_key(account_id: str, symbol: str) -> str:
        if not isinstance(symbol, str) or not 0 < len(symbol) <= 32:
            raise HTTPException(422, "symbol wajib diisi")
        return symbol_key(account_id, symbol, st["registry"].symbol_map(account_id))

    def offset_known(account_id: str) -> bool:
        """D4: jam server broker harus sudah diketahui, agar titik gambar benar-benar UTC."""
        return bool(st["sup"].accounts[account_id].health().offset_known)

    @api.get("/drawings")
    def list_drawings(account_id: str, symbol: str) -> dict:
        account(account_id)
        key = drawing_key(account_id, symbol)
        return {"symbol_key": key, "offset_known": offset_known(account_id),
                "drawings": st["drawings"].list(account_id, key)}

    @api.put("/drawings/{drawing_id}", dependencies=[Depends(require_csrf)])
    def put_drawing(drawing_id: str, body: dict = Body(...)) -> dict:
        acc_id = str(body.get("account_id", ""))
        account(acc_id)
        key = drawing_key(acc_id, body.get("symbol"))
        if not offset_known(acc_id):
            raise HTTPException(503, "Menunggu jam server broker terdeteksi", headers={"Retry-After": "2"})
        version = body.get("version")
        if version is not None and (not isinstance(version, int) or isinstance(version, bool)):
            raise HTTPException(422, "version harus bilangan bulat")
        try:
            row = st["drawings"].save(drawing_id, acc_id, key, body, version)
        except DrawingError as e:
            raise HTTPException(422, str(e))
        except DrawingConflict as e:
            raise HTTPException(409, str(e))
        on_sup_event({"type": "drawings_changed", "account_id": acc_id, "symbol_key": key})
        for acc in st["alerts"].drawing_changed(row):          # T5-6: alert gambar mengikuti titik terbaru
            on_sup_event(st["alerts"].changed_event(acc))
        return row

    @api.delete("/drawings/{drawing_id}", dependencies=[Depends(require_csrf)])
    def delete_drawing(drawing_id: str, account_id: str) -> dict:
        account(account_id)
        row = st["drawings"].delete(drawing_id, account_id)
        if row is not None:
            on_sup_event({"type": "drawings_changed", "account_id": account_id, "symbol_key": row["symbol_key"]})
            for acc in st["alerts"].drawings_removed([drawing_id]):
                on_sup_event(st["alerts"].changed_event(acc))
        return {"deleted": row is not None}

    @api.post("/drawings/delete-all", dependencies=[Depends(require_csrf)])
    def delete_all_drawings(body: dict = Body(...)) -> dict:
        acc_id = str(body.get("account_id", ""))
        account(acc_id)
        key = drawing_key(acc_id, body.get("symbol"))
        ids = [d["id"] for d in st["drawings"].list(acc_id, key)]
        n = st["drawings"].delete_all(acc_id, key)
        on_sup_event({"type": "drawings_changed", "account_id": acc_id, "symbol_key": key})
        for acc in st["alerts"].drawings_removed(ids):
            on_sup_event(st["alerts"].changed_event(acc))
        return {"deleted": n}

    # ---------- template gaya gambar (Tahap 5, T5-4) ----------
    @api.get("/drawing-templates")
    def list_templates() -> dict:
        return {"templates": st["templates"].list()}

    @api.put("/drawing-templates/{template_id}", dependencies=[Depends(require_csrf)])
    def put_template(template_id: str, body: dict = Body(...)) -> dict:
        version = body.get("version")
        if version is not None and (not isinstance(version, int) or isinstance(version, bool)):
            raise HTTPException(422, "version harus bilangan bulat")
        try:
            return st["templates"].save(template_id, body, version)
        except TemplateError as e:
            raise HTTPException(422, str(e))
        except TemplateConflict as e:
            raise HTTPException(409, str(e))

    @api.delete("/drawing-templates/{template_id}", dependencies=[Depends(require_csrf)])
    def delete_template(template_id: str) -> dict:
        return {"deleted": st["templates"].delete(template_id)}

    # ---------- layout chart tersimpan (Tahap 10, T13C-1) ----------
    def _int_version(body: dict) -> int:
        v = body.get("version")
        if not isinstance(v, int) or isinstance(v, bool):
            raise HTTPException(422, "version harus bilangan bulat")
        return v

    def _layout_err(e: Exception):
        if isinstance(e, LayoutTooLarge):
            return HTTPException(413, str(e))
        return HTTPException(422, str(e))

    @api.get("/layouts")
    def list_layouts() -> dict:
        return {"layouts": st["layouts"].list()}

    @api.get("/layouts/{layout_id}")
    def get_layout(layout_id: str) -> dict:
        row = st["layouts"].get(layout_id)
        if row is None:
            raise HTTPException(404, "Layout tidak ditemukan")
        return row

    @api.post("/layouts", status_code=201, dependencies=[Depends(require_csrf)])
    def create_layout(body: dict = Body(...)) -> dict:
        layout_id = body.get("id")
        if not isinstance(layout_id, str):
            layout_id = uuid.uuid4().hex
        try:
            row = st["layouts"].create(layout_id, body.get("name"), body.get("doc"))
        except LayoutConflict as e:
            raise HTTPException(409, str(e))
        except LayoutError as e:
            raise _layout_err(e)
        on_sup_event({"type": "layouts_changed", "id": row["id"], "version": row["version"]})
        return row

    @api.put("/layouts/{layout_id}", dependencies=[Depends(require_csrf)])
    def put_layout(layout_id: str, body: dict = Body(...)) -> dict:
        version = _int_version(body)
        try:
            row = st["layouts"].update(layout_id, version, body.get("name"), body.get("doc"))
        except LayoutConflict as e:
            raise HTTPException(409, {"message": str(e), "current": e.current})
        except LayoutError as e:
            raise _layout_err(e)
        if row is None:
            raise HTTPException(404, "Layout tidak ditemukan")
        on_sup_event({"type": "layouts_changed", "id": row["id"], "version": row["version"]})
        return row

    @api.delete("/layouts/{layout_id}", dependencies=[Depends(require_csrf)])
    def delete_layout(layout_id: str) -> dict:
        try:
            ok = st["layouts"].delete(layout_id)
        except LayoutError as e:
            raise _layout_err(e)
        if not ok:
            raise HTTPException(404, "Layout tidak ditemukan")
        on_sup_event({"type": "layouts_changed", "id": layout_id, "version": 0})
        return {"deleted": True}

    # ---------- skrip indikator kustom (Tahap 7, T7C-1): hanya disimpan, tidak pernah dijalankan di server ----------
    @api.get("/custom-indicators")
    def list_custom_indicators() -> dict:
        return {"scripts": st["custom_indicators"].list()}

    @api.put("/custom-indicators/{script_id}", dependencies=[Depends(require_csrf)])
    def put_custom_indicator(script_id: str, body: dict = Body(...)) -> dict:
        version = body.get("version")
        if version is not None and (not isinstance(version, int) or isinstance(version, bool)):
            raise HTTPException(422, "version harus bilangan bulat")
        try:
            return st["custom_indicators"].save(script_id, body, version)
        except IndicatorError as e:
            raise HTTPException(422, str(e))
        except IndicatorConflict as e:
            raise HTTPException(409, str(e))

    @api.delete("/custom-indicators/{script_id}", dependencies=[Depends(require_csrf)])
    def delete_custom_indicator(script_id: str) -> dict:
        return {"deleted": st["custom_indicators"].delete(script_id)}

    # ---------- alert harga (Tahap 4) ----------
    def alerts_changed(account_id: str) -> None:
        st["alerts"].reload()
        on_sup_event(st["alerts"].changed_event(account_id))

    def last_bid(account_id: str, symbol: str) -> float:
        bid = st["alerts"].last_bid.get((account_id, symbol))
        if bid is None:
            raise HTTPException(503, "Menunggu harga", headers={"Retry-After": "2"})
        return bid

    @api.get("/alerts")
    def list_alerts(account_id: str) -> dict:
        account(account_id)
        checker = st["alerts"]
        rows = st["alert_store"].list(account_id)
        for r in rows:
            ref = r.get("ref")
            if r["kind"] == "indicator" and is_mt5_ref(ref):
                err = checker.eval_error.get((account_id, r["symbol"], ref["tf"]))
                if err and r["status"] == "active":
                    r["eval_error"] = err
        return {"alerts": rows, "monitored": checker.monitored(account_id)}

    async def build_alert_ref(kind: str, acc_id: str, symbol: str, ref_in: Any, cond: str,
                              price_in: Any) -> tuple[float, dict | None]:
        """Validasi + susun `ref` (T5-6) dan muat riwayat bar yang dibutuhkan. Kembalikan (kolom price, ref)."""
        if kind == "price":
            return validate_price(price_in), None
        if not isinstance(ref_in, dict):
            raise AlertError("ref wajib objek")
        if kind == "indicator":
            ref = validate_ref_mt5(ref_in, cond) if is_mt5_ref(ref_in) else validate_ref_indicator(ref_in, cond)
        else:
            did = ref_in.get("drawing_id")
            drawing = st["drawings"].get(did) if isinstance(did, str) else None
            if drawing is None or drawing["account_id"] != acc_id or drawing["symbol_key"] != drawing_key(acc_id, symbol):
                raise AlertError("Gambar tidak ditemukan untuk akun + simbol ini")
            ref = drawing_ref(drawing, ref_in.get("tf"), ref_in.get("line"))
        await ensure_history((acc_id, symbol, ref["tf"]))
        return float(ref.get("value", 0.0)), ref

    @api.post("/alerts", dependencies=[Depends(require_csrf)])
    async def create_alert(body: dict = Body(...)) -> dict:
        acc_id, aid, symbol = str(body.get("account_id", "")), body.get("id"), body.get("symbol")
        account(acc_id)
        if not isinstance(aid, str) or not ALERT_ID_RE.match(aid):
            raise HTTPException(422, "id alert tidak valid")
        if not isinstance(symbol, str) or not 0 < len(symbol) <= 32:
            raise HTTPException(422, "symbol wajib diisi")
        kind = body.get("kind", "price")
        if kind not in ALERT_KINDS:
            raise HTTPException(422, f"kind harus salah satu dari {', '.join(ALERT_KINDS)}")
        try:
            cond = validate_cond(body.get("cond"))
            message = validate_message(body.get("message", ""))
            existing = st["alert_store"].get(aid)
            if existing is not None:
                price, ref, side = existing["price"], existing["ref"], 1
                if kind == "price":
                    price = validate_price(body.get("price"))
            else:
                price, ref = await build_alert_ref(kind, acc_id, symbol, body.get("ref"), cond, body.get("price"))
                if kind == "price":
                    side = ref_side_for(last_bid(acc_id, symbol), price)
                else:
                    if kind == "drawing":
                        last_bid(acc_id, symbol)
                    if kind == "indicator" and is_mt5_ref(ref):
                        side = await st["alerts"].ref_side_for_new_mt5(ref, acc_id, symbol)
                    else:
                        side = st["alerts"].ref_side_for_new(kind, ref, price, acc_id, symbol)
            row, created = st["alert_store"].create(aid, acc_id, symbol, cond, price, side, message, kind, ref)
        except AlertError as e:
            raise HTTPException(422, str(e))
        except AlertConflict as e:
            raise HTTPException(409, str(e))
        if created:
            alerts_changed(acc_id)
        return {"alert": row, "created": created}

    @api.put("/alerts/{alert_id}", dependencies=[Depends(require_csrf)])
    async def put_alert(alert_id: str, body: dict = Body(...)) -> dict:
        version = body.get("version")
        if not isinstance(version, int) or isinstance(version, bool):
            raise HTTPException(422, "version harus bilangan bulat")
        reactivate = body.get("reactivate", False)
        if not isinstance(reactivate, bool):
            raise HTTPException(422, "reactivate harus true/false")
        row = st["alert_store"].get(alert_id)
        if row is None:
            raise HTTPException(404, "Alert tidak ditemukan")
        kind = row["kind"]
        try:
            if row["status"] == "cancelled" and reactivate:
                raise AlertError("Alert dibatalkan karena gambarnya dihapus; buat alert baru")
            changes: dict = {}
            cond = row["cond"]
            if "price" in body:
                if kind != "price":
                    raise AlertError("Harga hanya untuk alert harga")
                changes["price"] = validate_price(body["price"])
            if "cond" in body:
                changes["cond"] = cond = validate_cond(body["cond"])
            if "message" in body:
                changes["message"] = validate_message(body["message"])
            ref_now = row["ref"]
            if "ref" in body:
                if kind == "price":
                    raise AlertError("ref hanya untuk alert gambar/indikator")
                if kind == "drawing" and (not isinstance(body["ref"], dict)
                                          or body["ref"].get("drawing_id") != row["ref"]["drawing_id"]):
                    raise AlertError("Gambar alert tidak bisa diganti")
                _, ref_now = await build_alert_ref(kind, row["account_id"], row["symbol"], body["ref"], cond, None)
                changes["ref"] = ref_now
                if kind == "indicator" and "value" in ref_now:
                    changes["price"] = ref_now["value"]
            ref = None
            if "price" in changes or "cond" in changes or "ref" in changes or reactivate:   # hanya ubah pesan: ref_side tetap
                if kind == "price":
                    ref = ref_side_for(last_bid(row["account_id"], row["symbol"]), changes.get("price", row["price"]))
                else:
                    if kind == "drawing":
                        last_bid(row["account_id"], row["symbol"])
                    await ensure_history((row["account_id"], row["symbol"], ref_now["tf"]))
                    if kind == "indicator" and is_mt5_ref(ref_now):
                        ref = await st["alerts"].ref_side_for_new_mt5(ref_now, row["account_id"], row["symbol"])
                    else:
                        ref = st["alerts"].ref_side_for_new(kind, ref_now, 0.0, row["account_id"], row["symbol"])
            new = st["alert_store"].update(alert_id, version, changes, ref, reactivate)
        except AlertError as e:
            raise HTTPException(422, str(e))
        except AlertConflict as e:
            raise HTTPException(409, str(e))
        except AlertNotFound as e:
            raise HTTPException(404, str(e))
        alerts_changed(row["account_id"])
        return {"alert": new}

    @api.delete("/alerts/{alert_id}", dependencies=[Depends(require_csrf)])
    def delete_alert(alert_id: str, account_id: str) -> dict:
        account(account_id)
        row = st["alert_store"].delete(alert_id, account_id)
        if row is not None:
            alerts_changed(account_id)
        return {"deleted": row is not None}

    # ---------- bot strategi demo-only (Tahap 6, T6-3) ----------
    def bot_call(fn: Callable[..., Any], *args: Any) -> Any:
        try:
            return fn(*args)
        except BotError as e:
            raise HTTPException(e.status, e.message)

    async def bot_call_async(fn: Callable[..., Any], *args: Any) -> Any:
        try:
            return await fn(*args)
        except BotError as e:
            raise HTTPException(e.status, e.message)

    @api.get("/bots")
    def list_bots() -> dict:
        return st["bots"].listing()

    @api.post("/bots", dependencies=[Depends(require_csrf)])
    def create_bot(body: dict = Body(...)) -> dict:
        return {"bot": bot_call(st["bots"].create, body)}

    @api.get("/bots/kill")
    def get_bot_kill() -> dict:
        return {"killed": st["bots"].killed()}

    @api.put("/bots/kill", dependencies=[Depends(require_csrf)])
    def put_bot_kill(body: dict = Body(...)) -> dict:
        killed = body.get("killed")
        if not isinstance(killed, bool):
            raise HTTPException(422, "killed wajib true/false")
        st["bots"].set_killed(killed)
        return {"killed": killed}

    @api.post("/bots/preview", dependencies=[Depends(require_csrf)])
    async def preview_bot(body: dict = Body(...)) -> dict:
        """T8C-0 (F5): sinyal strategi pada 20 bar tutup terakhir. Baca-saja: tidak memanggil submit/handle_intent
        dan tidak menulis commands/bots."""
        from .timeframes import TIMEFRAMES
        acc_id, symbol, tf = body.get("account_id"), body.get("symbol"), body.get("tf")
        if not isinstance(acc_id, str) or not isinstance(symbol, str) or not symbol or tf not in TIMEFRAMES                 or not isinstance(body.get("strategy"), str):
            raise HTTPException(422, "account_id, symbol, tf, strategy wajib valid")
        account(acc_id)
        key = (acc_id, symbol, tf)
        owner = f"preview:{uuid.uuid4().hex}"
        history = st["history"]
        if not history.acquire(key, owner):
            raise HTTPException(503, "Akun belum siap", headers={"Retry-After": "2"})
        try:
            await ensure_history(key)
            closed = history.closed(key, HIST_BARS)
            return await bot_call_async(st["bots"].preview, acc_id, symbol, tf, body["strategy"], body.get("params"), closed)
        finally:
            history.release(key, owner)

    @api.put("/bots/{bot_id}", dependencies=[Depends(require_csrf)])
    def update_bot(bot_id: str, body: dict = Body(...)) -> dict:
        return {"bot": bot_call(st["bots"].update, bot_id, body)}

    @api.delete("/bots/{bot_id}", dependencies=[Depends(require_csrf)])
    def delete_bot(bot_id: str) -> dict:
        bot_call(st["bots"].delete, bot_id)
        return {"deleted": True}

    @api.post("/bots/{bot_id}/start", dependencies=[Depends(require_csrf)])
    def start_bot(bot_id: str) -> dict:
        return {"bot": bot_call(st["bots"].start_bot, bot_id)}

    @api.post("/bots/{bot_id}/pause", dependencies=[Depends(require_csrf)])
    def pause_bot(bot_id: str) -> dict:
        return {"bot": bot_call(st["bots"].pause_bot, bot_id)}

    @api.put("/bots/{bot_id}/allow-real", dependencies=[Depends(require_csrf)])
    def bot_allow_real(bot_id: str, body: dict = Body(...)) -> dict:
        enable, confirm_id = body.get("enable"), body.get("confirm_id")
        if not isinstance(enable, bool):
            raise HTTPException(422, "enable wajib true/false")
        return {"bot": bot_call(st["bots"].set_allow_real, bot_id, enable, confirm_id)}

    @api.post("/bots/{bot_id}/unblock", dependencies=[Depends(require_csrf)])
    def bot_unblock(bot_id: str) -> dict:
        return {"bot": bot_call(st["bots"].unblock, bot_id)}

    @api.get("/bots/{bot_id}/events")
    def bot_events(bot_id: str, limit: int = Query(50, ge=1, le=500)) -> dict:
        if st["bots"].store.get(bot_id) is None:
            raise HTTPException(404, "Bot tidak ditemukan")
        return {"events": st["bots"].store.events(bot_id, limit)}

    @api.post("/bots/{bot_id}/close-positions", dependencies=[Depends(require_csrf)])
    async def bot_close_positions(bot_id: str) -> dict:
        try:
            return await st["bots"].close_positions(bot_id)
        except BotError as e:
            raise HTTPException(e.status, e.message)

    # ---------- sesi replay trading simulasi (Tahap 4) ----------
    @api.post("/replay-sessions", dependencies=[Depends(require_csrf)])
    def save_replay_session(body: dict = Body(...)) -> dict:
        acc_id = str(body.get("account_id", ""))
        account(acc_id)
        try:
            return st["replay_store"].upsert(acc_id, validate_replay(body))
        except ReplayError as e:
            raise HTTPException(422, str(e))
        except ReplayConflict as e:
            raise HTTPException(409, str(e))

    @api.get("/replay-sessions")
    def list_replay_sessions(account_id: str, limit: int = Query(50, ge=1, le=200)) -> list[dict]:
        account(account_id)
        return st["replay_store"].list(account_id, limit)

    @api.get("/replay-sessions/{session_id}")
    def get_replay_session(session_id: str) -> dict:
        row = st["replay_store"].get(session_id)
        if row is None:
            raise HTTPException(404, "Sesi tidak ditemukan")
        return row

    @api.delete("/replay-sessions/{session_id}", dependencies=[Depends(require_csrf)])
    def delete_replay_session(session_id: str, account_id: str) -> dict:
        account(account_id)
        return {"deleted": st["replay_store"].delete(session_id, account_id)}

    # ---------- Web Push (Tahap 4) ----------
    @api.get("/push/key")
    def push_key() -> dict:
        return {"public_key": st["pusher"].public_key()}

    @api.post("/push/subscriptions", dependencies=[Depends(require_csrf)])
    def push_subscribe(body: dict = Body(...)) -> dict:
        try:
            st["push_store"].save(validate_subscription(body))
        except PushError as e:
            raise HTTPException(422, str(e))
        return {"ok": True, "count": len(st["push_store"].list())}

    @api.delete("/push/subscriptions", dependencies=[Depends(require_csrf)])
    def push_unsubscribe(body: dict = Body(...)) -> dict:
        endpoint = body.get("endpoint")
        if not isinstance(endpoint, str) or not endpoint:
            raise HTTPException(422, "endpoint wajib diisi")
        return {"deleted": st["push_store"].delete(endpoint)}

    @api.post("/push/test", dependencies=[Depends(require_csrf)])
    def push_test() -> dict:
        return {"sent_to": st["pusher"].notify("test", {})}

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
        for snap in list(snapshots.values()):  # keadaan trading terakhir untuk klien baru
            client.push(snap)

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
    setup_logging(settings.log_path, settings.log_keep_days)
    from .migrate import prepare   # T16-1: salin data TradeDesk lama ke Forge sekali (tidak menimpa, tidak menghapus)
    settings, _ = prepare(settings)
    reg = Registry(settings.db_path)
    try:
        settings.check_bind(has_password=Auth(reg).has_password())
    finally:
        reg.close()
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port, log_level="info", log_config=None)


if __name__ == "__main__":
    main()
