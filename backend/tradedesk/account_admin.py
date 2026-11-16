"""Tambah / hapus akun saat server jalan (T7A-3).

Tambah: salin template -> probe (terminal nyala, pengguna login sendiri) -> IDENTIFIED -> Simpan -> worker jalan.
Hapus : pemeriksaan berurutan -> backup DB -> bersihkan data akun -> hentikan worker -> tutup terminal -> hapus folder.
Satu alur tambah sekaligus; hapus dan konfirmasi tambah memakai kunci yang sama.
Tidak ada jalur order di sini; trading akun real tetap diblokir oleh `Supervisor.trade_block_reason`.
"""
from __future__ import annotations

import asyncio
import logging
import multiprocessing as mp
import queue
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Protocol

from . import backup, terminals
from .bots import BLOCKED_REAL, STOPPED
from .probe import CANCELLED, FAILED, IDENTIFIED, TIMED_OUT, WAITING_LOGIN, ProbeEvent, run_probe
from .protocol import AccountSpec, State

log = logging.getLogger("tradedesk.account_admin")

COPYING, ADDED, REJECTED_DUPLICATE = "COPYING", "ADDED", "REJECTED_DUPLICATE"
ACTIVE_STATES = (COPYING, WAITING_LOGIN, IDENTIFIED)
IDENTITY_KEYS = ("login", "server", "company", "name", "trade_mode", "currency")
CANCEL_WAIT_S = 10.0
IDENTIFIED_TIMEOUT_S = 30 * 60   # batas menunggu Simpan/Batal sejak IDENTIFIED
POLL_S = 0.5
NOT_CONNECTED = (State.NEEDS_LOGIN, State.IDENTITY_MISMATCH, State.FAILED, State.RESTARTING, State.STARTING)


class AdminError(Exception):
    """Permintaan ditolak; `status` meniru kode HTTP, pesan Bahasa Indonesia."""

    def __init__(self, status: int, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status, self.message, self.extra = status, message, extra


class ProbeHandle(Protocol):
    def poll(self) -> list[ProbeEvent]: ...
    def send_cancel(self) -> None: ...
    def alive(self) -> bool: ...
    def terminate(self) -> None: ...


class ProbeProcess:
    """Probe nyata: proses spawn terpisah (paket MT5 tidak thread-safe)."""

    def __init__(self, path: str) -> None:
        ctx = mp.get_context("spawn")
        self.cmd_q, self.evt_q = ctx.Queue(), ctx.Queue()
        self.proc = ctx.Process(target=run_probe, args=(path, self.cmd_q, self.evt_q), daemon=True, name="probe")
        self.proc.start()

    def poll(self) -> list[ProbeEvent]:
        out: list[ProbeEvent] = []
        while True:
            try:
                out.append(self.evt_q.get_nowait())
            except (queue.Empty, OSError, EOFError):
                return out

    def send_cancel(self) -> None:
        try:
            self.cmd_q.put("cancel")
        except Exception:
            pass

    def alive(self) -> bool:
        return self.proc.is_alive()

    def terminate(self) -> None:
        if self.proc.is_alive():
            self.proc.terminate()
            self.proc.join(timeout=3)


class TerminalOps:
    """Operasi file/proses terminal; disuntikkan supaya tes tidak menyentuh disk/proses nyata."""
    copy_template = staticmethod(terminals.copy_template)
    close_terminal = staticmethod(terminals.close_terminal)
    delete_terminal_folder = staticmethod(terminals.delete_terminal_folder)


@dataclass
class Flow:
    id: str
    label: str | None
    state: str = COPYING
    attempts: int = 0
    detail: str = ""
    identity: dict | None = None
    path: Path | None = None            # terminal64.exe hasil salinan; None = belum ada folder milik alur ini
    cancel_requested: bool = False
    decided: asyncio.Event = field(default_factory=asyncio.Event)
    task: asyncio.Task | None = None
    probe: ProbeHandle | None = None

    def view(self) -> dict:
        out: dict = {"id": self.id, "state": self.state, "attempts": self.attempts, "detail": self.detail}
        if self.identity:
            out["identity"] = {k: self.identity.get(k) for k in IDENTITY_KEYS}
        return out


class AccountAdmin:
    def __init__(self, *, settings, st: dict, snapshots: dict, broadcast: Callable[[dict], Any],
                 probe_spawn: Callable[[str], ProbeHandle] | None = None, ops: Any = None,
                 now: Callable[[], float] = time.time, poll_s: float | None = None, cancel_wait_s: float | None = None,
                 identified_timeout_s: float | None = None) -> None:
        self.settings, self.st, self.snapshots, self.broadcast = settings, st, snapshots, broadcast
        self.probe_spawn = probe_spawn or ProbeProcess
        self.ops = ops or TerminalOps
        self.now = now
        self.poll_s = POLL_S if poll_s is None else poll_s
        self.cancel_wait_s = CANCEL_WAIT_S if cancel_wait_s is None else cancel_wait_s
        self.identified_timeout_s = IDENTIFIED_TIMEOUT_S if identified_timeout_s is None else identified_timeout_s
        self.flow: Flow | None = None
        self.lock = asyncio.Lock()

    # ---------- util ----------
    @property
    def registry(self):
        return self.st["registry"]

    @property
    def sup(self):
        return self.st["sup"]

    def active_paths(self) -> list[str]:
        return [s.terminal_path for s in self.registry.list()]

    def status(self) -> dict | None:
        return self.flow.view() if self.flow else None

    # ---------- tambah ----------
    async def start_add(self, account_id: str, label: str | None) -> dict:
        async with self.lock:
            if self.flow is not None and self.flow.state in ACTIVE_STATES:
                raise AdminError(409, f"Sedang menambah akun {self.flow.id}")
            try:
                terminals.validate_new_id(account_id)
            except terminals.TerminalError as e:
                raise AdminError(422, str(e))
            if self.registry.exists(account_id):
                raise AdminError(422, f"Id akun {account_id} sudah pernah dipakai; pilih nama lain.")
            label = (label or "").strip()[:60] or None
            flow = Flow(account_id, label)
            self.flow = flow
            flow.task = asyncio.create_task(self._run(flow))
            return flow.view()

    async def _run(self, flow: Flow) -> None:
        try:
            await self._run_inner(flow)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - alur tidak boleh mati diam-diam
            log.exception("alur tambah akun %s gagal", flow.id)
            await self._finish(flow, FAILED, f"Kesalahan tak terduga: {e}")

    async def _run_inner(self, flow: Flow) -> None:
        try:
            flow.path = await asyncio.to_thread(self.ops.copy_template, self.settings.terminals_dir, flow.id)
        except (terminals.TerminalError, OSError) as e:
            flow.state, flow.detail = FAILED, str(e)       # tidak ada folder milik alur ini: tidak ada yang dibersihkan
            return
        if flow.cancel_requested:
            await self._finish(flow, CANCELLED, "Dibatalkan")
            return
        flow.probe = self.probe_spawn(str(flow.path))
        flow.state = WAITING_LOGIN
        while True:
            if await self._handle(flow, flow.probe.poll()):
                return
            if flow.cancel_requested:
                await self._stop_probe(flow)
                await self._finish(flow, CANCELLED, "Dibatalkan")
                return
            if not flow.probe.alive():
                # proses probe berhenti; kuras sisa event sekali lagi sebelum menyimpulkan gagal
                if await self._handle(flow, flow.probe.poll()):
                    return
                await self._finish(flow, FAILED, "Proses probe berhenti tanpa hasil")
                return
            await asyncio.sleep(self.poll_s)

    async def _handle(self, flow: Flow, events: list[ProbeEvent]) -> bool:
        """Proses event probe. True = alur sudah selesai (berhasil ditunggu keputusan, atau berakhir)."""
        for ev in events:
            flow.attempts = max(flow.attempts, ev.attempts)
            if ev.status == WAITING_LOGIN:
                flow.detail = ev.detail
            elif ev.status == IDENTIFIED:
                await self._on_identified(flow, ev)
                if flow.state == IDENTIFIED:
                    try:
                        await asyncio.wait_for(flow.decided.wait(), self.identified_timeout_s)
                    except asyncio.TimeoutError:
                        async with self.lock:                # confirm() yang sedang jalan menang
                            if flow.state == IDENTIFIED:
                                await self._finish(flow, TIMED_OUT, "Waktu menunggu konfirmasi habis")
                        return True
                    if flow.state == IDENTIFIED:             # dibatalkan (confirm mengubah state ke ADDED)
                        await self._finish(flow, CANCELLED, "Dibatalkan")
                return True
            elif ev.status in (FAILED, TIMED_OUT, CANCELLED):
                await self._finish(flow, ev.status, ev.detail)
                return True
        return False

    async def _on_identified(self, flow: Flow, ev: ProbeEvent) -> None:
        ident = ev.identity or {}
        flow.identity = ident
        for spec in self.registry.list():
            if spec.login == ident.get("login") and spec.server == ident.get("server"):
                await self._finish(flow, REJECTED_DUPLICATE,
                                   f"Akun {spec.login} @ {spec.server} sudah terdaftar sebagai {spec.id}.")
                return
        flow.state, flow.detail = IDENTIFIED, ""

    async def _stop_probe(self, flow: Flow) -> None:
        if flow.probe is None:
            return
        flow.probe.send_cancel()
        deadline = time.monotonic() + self.cancel_wait_s
        while flow.probe.alive() and time.monotonic() < deadline:
            await asyncio.sleep(min(self.poll_s, 0.1))
        if flow.probe.alive():
            await asyncio.to_thread(flow.probe.terminate)

    async def _finish(self, flow: Flow, state: str, detail: str) -> None:
        """Akhiri alur gagal/batal: probe berhenti, terminal ditutup, folder dihapus. Sisa dilaporkan di `detail`."""
        if flow.probe is not None and flow.probe.alive():
            await self._stop_probe(flow)
        leftover = await self._cleanup(flow)
        flow.state = state
        flow.detail = (detail + " " + leftover).strip()

    async def _cleanup(self, flow: Flow) -> str:
        if flow.path is None:
            return ""
        path, notes = flow.path, []
        try:
            closed = await asyncio.to_thread(self.ops.close_terminal, path)
            if not closed:
                notes.append("Terminal belum tertutup.")
        except Exception as e:  # noqa: BLE001
            notes.append(f"Gagal menutup terminal: {e}.")
        try:
            await asyncio.to_thread(self.ops.delete_terminal_folder, self.settings.terminals_dir, path, self.active_paths())
        except (terminals.TerminalError, OSError) as e:
            notes.append(f"Folder {path.parent} tidak terhapus: {e}")
        if notes:
            log.warning("sisa pembersihan alur %s: %s", flow.id, notes)
        return " ".join(notes)

    async def cancel(self) -> dict:
        flow = self.flow
        if flow is None or flow.state not in ACTIVE_STATES:
            raise AdminError(409, "Tidak ada penambahan akun yang sedang berjalan")
        flow.cancel_requested = True
        flow.decided.set()
        if flow.task is not None:
            await asyncio.wait_for(asyncio.shield(flow.task), timeout=self.cancel_wait_s + 60)
        return flow.view()

    async def confirm(self) -> dict:
        async with self.lock:
            flow = self.flow
            if flow is None or flow.state != IDENTIFIED or flow.identity is None:
                raise AdminError(409, "Tidak ada akun yang menunggu disimpan")
            ident = flow.identity
            for spec in self.registry.list():
                if spec.login == ident["login"] and spec.server == ident["server"]:
                    raise AdminError(409, f"Akun {spec.login} @ {spec.server} sudah terdaftar sebagai {spec.id}")
            spec = AccountSpec(id=flow.id, broker=ident.get("company") or ident["server"], login=int(ident["login"]),
                               server=str(ident["server"]), terminal_path=str(flow.path))
            try:
                self.registry.insert_app_account(spec, flow.label)
            except ValueError as e:
                raise AdminError(409, str(e))
            try:
                self.sup.add_account(spec)
            except Exception as e:  # noqa: BLE001
                self.registry.soft_delete(spec.id)
                raise AdminError(500, f"Worker akun gagal dinyalakan: {e}")
            self.st["specs"][spec.id] = spec
            self.st["metrics"].terminal_paths[spec.id] = spec.terminal_path
            alerts = self.st.get("alerts")
            if alerts is not None:
                alerts.reload()
            flow.state, flow.detail = ADDED, ""
            flow.decided.set()
            self.broadcast({"type": "accounts_changed"})
            return flow.view()

    # ---------- hapus ----------
    def _check_bots(self, account_id: str) -> list[dict]:
        bots = self.st.get("bots")
        mine = [b for b in bots.store.list() if b["account_id"] == account_id] if bots is not None else []
        for b in mine:
            if b["state"] not in (STOPPED, BLOCKED_REAL):
                raise AdminError(409, f"Hentikan bot {b['id']} dulu (status {b['state']}).")
        return mine

    def _check_positions(self, account_id: str, force_unverified: bool) -> None:
        acc = self.sup.accounts[account_id]
        if acc.handle is not None and acc.state in (State.HEALTHY, State.DEGRADED):
            pos = self.snapshots.get(("positions", account_id))
            orders = self.snapshots.get(("orders", account_id))
            if pos is None or orders is None:     # snapshot hilang = belum bisa diperiksa
                if not force_unverified:
                    raise AdminError(409, "Data posisi akun belum terbaca; tunggu sebentar atau centang konfirmasi.",
                                     needs_force=True)
            elif pos.get("items") or orders.get("items"):
                raise AdminError(409, "Masih ada posisi atau pending order terbuka di akun ini; tutup dulu.")
        elif not force_unverified:
            raise AdminError(409, "Posisi tidak bisa diperiksa karena akun tidak tersambung.", needs_force=True)

    async def delete_account(self, account_id: str, confirm_id: str, force_unverified: bool = False) -> dict:
        async with self.lock:
            registry = self.registry
            spec = self.st["specs"].get(account_id)
            if spec is None or account_id not in self.sup.accounts:
                raise AdminError(404, f"Akun tidak dikenal: {account_id}")
            if confirm_id != account_id:
                raise AdminError(409, "Nama akun yang diketik tidak cocok.")
            if registry.active_count() < 2:
                raise AdminError(409, "Akun terakhir tidak bisa dihapus; minimal satu akun harus tersisa.")
            risky = self.st["store"].in_status(account_id, ("SENDING", "UNKNOWN"))
            if risky:
                raise AdminError(409, "Ada perintah order yang belum jelas hasilnya (SENDING/UNKNOWN); selesaikan dulu.")
            bots_here = self._check_bots(account_id)
            self._check_positions(account_id, force_unverified)
            try:
                await asyncio.to_thread(backup.make_backup, self.settings.db_path, self.settings.backup_path, self.now())
            except Exception as e:  # noqa: BLE001
                raise AdminError(503, f"Backup database gagal, akun tidak dihapus: {e}")

            from_file = registry.created_by(account_id) == "file"
            bots = self.st.get("bots")
            for b in bots_here:
                bots.store.delete(b["id"])
                bots.resuming.pop(b["id"], None)
                bots.realized.pop(b["id"], None)
            if bots is not None:
                bots.sync_subscriptions()
            self.st["alert_store"].cancel_for_account(account_id)
            alerts = self.st.get("alerts")
            if alerts is not None:
                alerts.reload()
            registry.delete_account_data(account_id)
            self.st["drawings"].delete_for_account(account_id)
            self.st["journal_store"].delete_for_account(account_id)
            self.st["replay_store"].delete_for_account(account_id)
            for kind in ("account", "positions", "orders"):
                self.snapshots.pop((kind, account_id), None)

            if not registry.soft_delete(account_id):
                raise AdminError(409, "Akun sudah terhapus.")
            self.sup.remove_account(account_id)
            self.st["specs"].pop(account_id, None)
            self.st["metrics"].terminal_paths.pop(account_id, None)

            folder_deleted, detail = True, "Folder terminal dihapus permanen."
            path = Path(spec.terminal_path)
            try:
                await asyncio.to_thread(self.ops.close_terminal, path)
                await asyncio.to_thread(self.ops.delete_terminal_folder, self.settings.terminals_dir, path,
                                        self.active_paths())
            except (terminals.TerminalError, OSError) as e:
                folder_deleted, detail = False, f"Akun dihapus, tetapi folder {path.parent} tidak terhapus: {e}"
            except Exception as e:  # noqa: BLE001
                folder_deleted, detail = False, f"Akun dihapus, tetapi folder {path.parent} gagal diurus: {e}"
            self.broadcast({"type": "accounts_changed"})
            return {"ok": True, "folder_deleted": folder_deleted, "folder_detail": detail, "from_file": from_file}
