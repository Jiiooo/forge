"""Siklus hidup perintah order (Tahap 2): tabel commands, transisi bersyarat, mapping retcode,
validasi, pembuatan request order_send, dan rekonsiliasi.

Modul ini murni (tanpa impor MetaTrader5) dan dipakai bersama oleh supervisor/API dan worker.
Setiap proses membuka koneksi SQLite sendiri ke file yang sama (WAL). Transisi status selalu lewat
UPDATE bersyarat satu pernyataan, sehingga perebutan antar-proses diselesaikan oleh SQLite.

Status (desain "Pengaman wajib" 4 + keputusan review Tahap 2):
  QUEUED ──CAS──► SENDING ──► FILLED | PLACED | DONE | REJECTED
     │               └─ hasil ambigu ─► (tetap SENDING, rekonsiliasi) ─► final | UNKNOWN
     └─ kedaluwarsa / restart ─► NOT_EXECUTED
  UNKNOWN ──tombol pengguna──► FILLED | PLACED | DONE | NOT_EXECUTED (resolved_by='user')
Semua waktu di tabel adalah UTC ms.
"""
from __future__ import annotations

import json
import math
import re
import sqlite3
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

# ---------- konstanta MetaTrader5 (nilai dari paket 5.0.6231; disalin agar modul ini murni) ----------
TRADE_ACTION_DEAL, TRADE_ACTION_PENDING, TRADE_ACTION_SLTP, TRADE_ACTION_MODIFY, TRADE_ACTION_REMOVE = 1, 5, 6, 7, 8
TRADE_ACTION_CLOSE_BY = 10
ORDER_TYPE = {("buy", "market"): 0, ("sell", "market"): 1, ("buy", "limit"): 2, ("sell", "limit"): 3,
              ("buy", "stop"): 4, ("sell", "stop"): 5}
ORDER_TIME_GTC = 0
ORDER_FILLING_FOK, ORDER_FILLING_IOC, ORDER_FILLING_RETURN = 0, 1, 2
# symbol_info().filling_mode adalah bitmask; paket tidak mengekspor SYMBOL_FILLING_* (temuan S2).
SYMBOL_FILLING_FOK, SYMBOL_FILLING_IOC = 1, 2
ORDER_STATE_CANCELED, ORDER_STATE_FILLED, ORDER_STATE_PARTIAL, ORDER_STATE_REJECTED, ORDER_STATE_EXPIRED = 2, 4, 3, 5, 6
DEAL_TYPE_BUY, DEAL_TYPE_SELL = 0, 1
DEAL_ENTRY_IN, DEAL_ENTRY_OUT = 0, 1

TRADEDESK_MAGIC = 26_101_600   # semua order Forge; order manual dari terminal bermagic 0
COMMENT_PREFIX = "td:"
CLIENT_ID_RE = re.compile(r"^[a-z0-9]{8}$")
EXPIRY_MS = 10_000                       # QUEUED lebih lama dari ini tidak pernah dikirim
RECONCILE_DELAYS_S = (1, 3, 10, 30)      # ulangan rekonsiliasi setelah hasil ambigu
LOOKBACK_MS = 5 * 60_000                 # langkah 2: send_started_at − 5 menit
FALLBACK_WINDOW_MS = 2 * 60_000          # langkah 3: ±2 menit
UNKNOWN_OFFSET_PAD_S = 14 * 3600         # D4: offset belum diketahui → rentang diperlebar ±14 jam

KINDS = ("open", "close", "modify_sltp", "modify_pending", "cancel_pending", "close_by")
FINAL = ("FILLED", "PLACED", "DONE", "REJECTED", "NOT_EXECUTED")
STATUSES = ("QUEUED", "SENDING", "UNKNOWN", *FINAL)

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS commands (
         client_id TEXT PRIMARY KEY,
         account_id TEXT NOT NULL,
         kind TEXT NOT NULL,
         request TEXT NOT NULL,
         status TEXT NOT NULL,
         created_at INTEGER NOT NULL,
         expires_at INTEGER NOT NULL,
         send_started_at INTEGER,
         finished_at INTEGER,
         retcode INTEGER, retcode_text TEXT, last_error TEXT,
         order_ticket INTEGER, deal_ticket INTEGER, position_ticket INTEGER,
         filled_volume REAL,
         candidates TEXT,
         resolved_by TEXT)""",
    "CREATE INDEX IF NOT EXISTS commands_account_created ON commands (account_id, created_at)",
    "CREATE INDEX IF NOT EXISTS commands_account_status ON commands (account_id, status)",
)

# ---------- retcode ----------
RC_PLACED, RC_DONE, RC_DONE_PARTIAL, RC_NO_CHANGES = 10008, 10009, 10010, 10025
AMBIGUOUS_RETCODES = {10011: "Kesalahan pemrosesan di server", 10012: "Waktu habis (timeout)",
                      10031: "Tidak ada koneksi ke server broker"}
# Ditolak karena harga (pasti tidak tereksekusi): worker mencoba ulang dengan harga baru (open/close market saja).
PRICE_RETRY_RETCODES = frozenset({10004, 10020, 10021})
PRICE_RETRIES = 3
PRICE_RETRY_DELAY_S = 0.3
REJECT_TEXT = {
    10004: "Harga berubah (requote)",
    10006: "Ditolak broker",
    10007: "Dibatalkan",
    10013: "Permintaan tidak valid",
    10014: "Volume tidak valid",
    10015: "Harga tidak valid",
    10016: "SL/TP tidak valid",
    10017: "Trading dinonaktifkan untuk simbol ini",
    10018: "Pasar tutup",
    10019: "Margin tidak cukup",
    10020: "Harga berubah",
    10021: "Tidak ada harga untuk diproses",
    10022: "Masa berlaku order tidak valid",
    10023: "Order sudah berubah",
    10024: "Terlalu banyak permintaan",
    10025: "Tidak ada perubahan dalam permintaan",
    10026: "Autotrading dinonaktifkan oleh server",
    10027: ("Order ditolak karena tombol Algo Trading di MetaTrader 5 mati. "
            "Buka jendela MetaTrader 5 akun ini, klik tombol Algo Trading di toolbar atas "
            "sampai hijau, lalu coba lagi"),
    10028: "Order terkunci untuk diproses",
    10029: "Order/posisi dibekukan (terlalu dekat harga)",
    10030: "Mode filling tidak didukung",
    10032: "Hanya untuk akun real",
    10033: "Batas jumlah pending order tercapai",
    10034: "Batas volume simbol tercapai",
    10035: "Jenis order tidak valid",
    10036: "Posisi sudah ditutup",
    10038: "Volume tutup melebihi volume posisi",
    10039: "Order tutup untuk posisi ini sudah ada",
    10040: "Batas jumlah posisi tercapai",
    10041: "Aktivasi pending order ditolak",
    10042: "Hanya posisi long yang diizinkan",
    10043: "Hanya posisi short yang diizinkan",
    10044: "Hanya penutupan posisi yang diizinkan",
    10045: "Penutupan harus FIFO",
}


@dataclass(frozen=True)
class Outcome:
    """Hasil satu percobaan (order_send atau rekonsiliasi). status None = tetap SENDING (ambigu)."""
    status: str | None
    text: str = ""
    retcode: int | None = None
    order_ticket: int | None = None
    deal_ticket: int | None = None
    position_ticket: int | None = None
    filled_volume: float | None = None
    candidates: list[dict] = field(default_factory=list)


def is_pending_open(kind: str, req: dict) -> bool:
    return kind == "open" and req.get("type") in ("limit", "stop")


def classify_retcode(kind: str, req: dict, retcode: int | None) -> tuple[str | None, str]:
    """retcode → (status final, teks). None = ambigu: jangan dianggap REJECTED (desain, R3-2).

    retcode yang tidak dikenal juga dianggap ambigu: lebih aman merekonsiliasi daripada menyuruh
    pengguna mengirim ulang order yang mungkin sudah tereksekusi.
    """
    if retcode is None:
        return None, "Tidak ada hasil dari terminal"
    done = "PLACED" if is_pending_open(kind, req) else ("FILLED" if kind in ("open", "close", "close_by") else "DONE")
    if retcode in (RC_DONE, RC_PLACED):
        return done, "Tereksekusi" if done == "FILLED" else ("Order terpasang" if done == "PLACED" else "Selesai")
    if retcode == RC_DONE_PARTIAL:
        return done, "Tereksekusi sebagian"
    if retcode == RC_NO_CHANGES and kind in ("modify_sltp", "modify_pending"):
        return "DONE", "Tidak ada perubahan (nilai sudah sama)"
    if retcode in AMBIGUOUS_RETCODES:
        return None, AMBIGUOUS_RETCODES[retcode]
    if retcode in REJECT_TEXT:
        return "REJECTED", REJECT_TEXT[retcode]
    return None, f"Kode hasil tidak dikenal ({retcode})"


def outcome_from_result(kind: str, req: dict, result: Any) -> Outcome:
    """Ubah hasil order_send (namedtuple OrderSendResult atau None) menjadi Outcome."""
    if result is None:
        return Outcome(None, "order_send tidak mengembalikan hasil")
    rc = int(getattr(result, "retcode", 0) or 0)
    status, text = classify_retcode(kind, req, rc)
    order = int(getattr(result, "order", 0) or 0) or None
    deal = int(getattr(result, "deal", 0) or 0) or None
    vol = getattr(result, "volume", None)
    filled = float(vol) if status == "FILLED" and vol is not None else None
    if status == "FILLED" and rc == RC_DONE_PARTIAL and filled is not None:
        text = f"Tereksekusi sebagian ({filled:g} dari {req.get('volume')})"
    return Outcome(status, text, rc, order, deal, None, filled)


# ---------- validasi ----------
class ValidationError(ValueError):
    pass


def _is_step_multiple(volume: float, step: float) -> bool:
    n = volume / step
    return abs(n - round(n)) < 1e-6


def validate(kind: str, req: dict, info: dict, bid: float | None, ask: float | None, max_lot: float | None) -> None:
    """Cek request terhadap spesifikasi simbol akun itu sendiri (bukan peta simbol). Gagal → ValidationError.

    info: volume_min, volume_max, volume_step, point, trade_stops_level (dari symbol_info akun).
    """
    if kind not in KINDS:
        raise ValidationError(f"Jenis perintah tidak dikenal: {kind}")
    point = float(info.get("point") or 0)
    stops = float(info.get("trade_stops_level") or 0) * point
    side = req.get("side")

    if kind in ("open", "close"):
        vol = req.get("volume")
        if not isinstance(vol, (int, float)) or not math.isfinite(vol) or vol <= 0:
            raise ValidationError("Lot harus angka positif")
        vmin, vmax, step = float(info["volume_min"]), float(info["volume_max"]), float(info["volume_step"])
        if vol < vmin - 1e-9 or vol > vmax + 1e-9:
            raise ValidationError(f"Lot harus antara {vmin:g} dan {vmax:g}")
        if not _is_step_multiple(vol, step):
            raise ValidationError(f"Lot harus kelipatan {step:g}")
        if max_lot is not None and vol > max_lot + 1e-9:
            raise ValidationError(f"Lot melebihi batas akun ({max_lot:g})")

    if kind == "open":
        if side not in ("buy", "sell"):
            raise ValidationError("Arah harus buy atau sell")
        otype = req.get("type")
        if otype not in ("market", "limit", "stop"):
            raise ValidationError("Tipe order harus market, limit, atau stop")
        if bid is None or ask is None:
            raise ValidationError("Harga simbol belum tersedia")
        if otype == "market":
            ref = bid if side == "buy" else ask  # SL/TP posisi buy diukur dari bid, sell dari ask
        else:
            price = req.get("price")
            if not isinstance(price, (int, float)) or price <= 0:
                raise ValidationError("Harga order wajib diisi")
            ok = {("buy", "limit"): price <= ask - stops, ("buy", "stop"): price >= ask + stops,
                  ("sell", "limit"): price >= bid + stops, ("sell", "stop"): price <= bid - stops}[(side, otype)]
            if not ok:
                raise ValidationError(f"Harga {otype} {side} berada di sisi yang salah atau terlalu dekat harga sekarang")
            ref = price
        _check_sl_tp(side, req.get("sl"), req.get("tp"), ref, stops)
    elif kind == "close_by":
        t1, t2 = req.get("ticket"), req.get("ticket_by")
        if not all(isinstance(t, int) and not isinstance(t, bool) and t > 0 for t in (t1, t2)):
            raise ValidationError("Dua tiket posisi wajib diisi")
        if t1 == t2:
            raise ValidationError("Dua tiket harus berbeda")
        for k in ("volume", "volume_by"):
            v = req.get(k)
            if v is not None and (not isinstance(v, (int, float)) or not math.isfinite(v) or v <= 0):
                raise ValidationError("Volume tidak valid")
    elif kind in ("close", "modify_sltp", "modify_pending", "cancel_pending"):
        if not isinstance(req.get("ticket"), int) or req["ticket"] <= 0:
            raise ValidationError("Tiket wajib diisi")
        if kind == "close" and side not in ("buy", "sell"):
            raise ValidationError("Arah posisi wajib diisi")
        if kind == "modify_sltp":
            if bid is None or ask is None or side not in ("buy", "sell"):
                raise ValidationError("Harga simbol dan arah posisi wajib tersedia")
            _check_sl_tp(side, req.get("sl"), req.get("tp"), bid if side == "buy" else ask, stops)
        if kind == "modify_pending":
            price = req.get("price")
            if not isinstance(price, (int, float)) or price <= 0 or side not in ("buy", "sell"):
                raise ValidationError("Harga baru dan arah order wajib diisi")
            _check_sl_tp(side, req.get("sl"), req.get("tp"), price, stops)


def _check_sl_tp(side: str, sl: Any, tp: Any, ref: float, stops: float) -> None:
    for name, v in (("SL", sl), ("TP", tp)):
        if v in (None, 0):
            continue
        if not isinstance(v, (int, float)) or v <= 0:
            raise ValidationError(f"{name} tidak valid")
    if sl not in (None, 0):
        if (side == "buy" and sl > ref - stops) or (side == "sell" and sl < ref + stops):
            raise ValidationError("SL berada di sisi yang salah atau terlalu dekat harga")
    if tp not in (None, 0):
        if (side == "buy" and tp < ref + stops) or (side == "sell" and tp > ref - stops):
            raise ValidationError("TP berada di sisi yang salah atau terlalu dekat harga")


# ---------- request order_send ----------
def pick_filling(filling_mode: int) -> int:
    """FOK → IOC → RETURN sesuai bitmask simbol (temuan S2)."""
    if filling_mode & SYMBOL_FILLING_FOK:
        return ORDER_FILLING_FOK
    if filling_mode & SYMBOL_FILLING_IOC:
        return ORDER_FILLING_IOC
    return ORDER_FILLING_RETURN


def comment_for(client_id: str) -> str:
    return COMMENT_PREFIX + client_id


def build_request(client_id: str, kind: str, req: dict, *, filling_mode: int, bid: float | None,
                  ask: float | None, deviation: int) -> dict:
    """Request untuk mt5.order_send. Comment `td:<client_id>` selalu diisi (R3-3)."""
    base = {"symbol": req["symbol"], "magic": TRADEDESK_MAGIC, "comment": comment_for(client_id)}
    sl, tp = float(req.get("sl") or 0.0), float(req.get("tp") or 0.0)
    if kind == "open":
        otype = ORDER_TYPE[(req["side"], req["type"])]
        if req["type"] == "market":
            price = ask if req["side"] == "buy" else bid
            return {**base, "action": TRADE_ACTION_DEAL, "type": otype, "volume": float(req["volume"]),
                    "price": float(price), "sl": sl, "tp": tp, "deviation": int(deviation),
                    "type_time": ORDER_TIME_GTC, "type_filling": pick_filling(filling_mode)}
        return {**base, "action": TRADE_ACTION_PENDING, "type": otype, "volume": float(req["volume"]),
                "price": float(req["price"]), "sl": sl, "tp": tp, "type_time": ORDER_TIME_GTC,
                "type_filling": pick_filling(filling_mode)}
    if kind == "close":
        # posisi buy ditutup dengan sell di bid, posisi sell dengan buy di ask
        closing = "sell" if req["side"] == "buy" else "buy"
        return {**base, "action": TRADE_ACTION_DEAL, "position": int(req["ticket"]),
                "type": ORDER_TYPE[(closing, "market")], "volume": float(req["volume"]),
                "price": float(bid if req["side"] == "buy" else ask), "deviation": int(deviation),
                "type_time": ORDER_TIME_GTC, "type_filling": pick_filling(filling_mode)}
    if kind == "close_by":
        return {**base, "action": TRADE_ACTION_CLOSE_BY, "position": int(req["ticket"]),
                "position_by": int(req["ticket_by"])}
    if kind == "modify_sltp":
        return {**base, "action": TRADE_ACTION_SLTP, "position": int(req["ticket"]), "sl": sl, "tp": tp}
    if kind == "modify_pending":
        return {**base, "action": TRADE_ACTION_MODIFY, "order": int(req["ticket"]), "price": float(req["price"]),
                "sl": sl, "tp": tp, "type_time": ORDER_TIME_GTC}
    if kind == "cancel_pending":
        return {**base, "action": TRADE_ACTION_REMOVE, "order": int(req["ticket"])}
    raise ValueError(f"Jenis perintah tidak dikenal: {kind}")


# ---------- penyimpanan ----------
class ConflictError(ValueError):
    """client_id sudah dipakai untuk perintah dengan isi berbeda (keputusan D6)."""


def canonical_request(req: dict) -> str:
    return json.dumps(req, sort_keys=True, separators=(",", ":"))


def _row_to_dict(cols: list[str], row: tuple) -> dict:
    d = dict(zip(cols, row))
    d["request"] = json.loads(d["request"])
    d["candidates"] = json.loads(d["candidates"]) if d["candidates"] else []
    return d


class CommandStore:
    """Akses tabel commands lewat satu koneksi milik proses ini (worker atau supervisor/API)."""

    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def _exec(self, sql: str, params: tuple = ()) -> int:
        with self.lock:
            return self.conn.execute(sql, params).rowcount

    def _query(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            cur = self.conn.execute(sql, params)
            cols = [c[0] for c in cur.description]
            return [_row_to_dict(cols, r) for r in cur.fetchall()]

    def real_key(self, account_id: str) -> tuple[int | None, int | None, str | None]:
        """Kunci akun trading real (T7A-5): (real_enabled_at, real_login, real_server). Tabel/kolom/baris tidak ada → terkunci."""
        try:
            with self.lock:
                r = self.conn.execute("SELECT real_enabled_at, real_login, real_server FROM accounts "
                                      "WHERE id=? AND deleted_at IS NULL", (account_id,)).fetchone()
        except sqlite3.Error:
            return (None, None, None)
        return (r[0], r[1], r[2]) if r else (None, None, None)

    # ---- membuat & membaca ----
    def create(self, client_id: str, account_id: str, kind: str, req: dict, now_ms: int) -> tuple[dict, bool]:
        """Buat perintah QUEUED. client_id sama + isi sama → kembalikan yang lama (created=False);
        isi berbeda → ConflictError (D6)."""
        if not CLIENT_ID_RE.match(client_id):
            raise ValidationError("client_id harus 8 karakter [a-z0-9]")
        if kind not in KINDS:
            raise ValidationError(f"Jenis perintah tidak dikenal: {kind}")
        body = canonical_request(req)
        with self.lock:
            cur = self.conn.execute(
                """INSERT INTO commands (client_id, account_id, kind, request, status, created_at, expires_at)
                   VALUES (?, ?, ?, ?, 'QUEUED', ?, ?) ON CONFLICT(client_id) DO NOTHING""",
                (client_id, account_id, kind, body, now_ms, now_ms + EXPIRY_MS))
            created = cur.rowcount == 1
        row = self.get(client_id)
        assert row is not None
        if not created and (row["account_id"] != account_id or row["kind"] != kind
                            or canonical_request(row["request"]) != body):
            raise ConflictError("client_id sudah dipakai untuk order lain")
        return row, created

    def get(self, client_id: str) -> dict | None:
        rows = self._query("SELECT * FROM commands WHERE client_id=?", (client_id,))
        return rows[0] if rows else None

    def list(self, account_id: str, limit: int = 100) -> list[dict]:
        return self._query("SELECT * FROM commands WHERE account_id=? ORDER BY created_at DESC LIMIT ?",
                           (account_id, limit))

    def in_status(self, account_id: str, statuses: Iterable[str]) -> list[dict]:
        st = tuple(statuses)
        return self._query(f"SELECT * FROM commands WHERE account_id=? AND status IN ({','.join('?' * len(st))}) "
                           "ORDER BY created_at", (account_id, *st))

    def linked_tickets(self, account_id: str, exclude: str) -> set[int]:
        """Tiket order/deal/posisi yang sudah tertaut ke perintah Forge lain (langkah 3 mengeluarkannya)."""
        with self.lock:
            rows = self.conn.execute(
                """SELECT order_ticket, deal_ticket, position_ticket FROM commands
                   WHERE account_id=? AND client_id<>? AND status IN ('FILLED','PLACED','DONE')""",
                (account_id, exclude)).fetchall()
        return {t for r in rows for t in r if t}

    # ---- transisi bersyarat ----
    def start_sending(self, client_id: str, now_ms: int) -> bool:
        """QUEUED → SENDING sebelum order_send. False = basi atau sudah NOT_EXECUTED: jangan kirim."""
        return self._exec("""UPDATE commands SET status='SENDING', send_started_at=?
                             WHERE client_id=? AND status='QUEUED' AND expires_at>?""",
                          (now_ms, client_id, now_ms)) == 1

    def mark_queued_not_executed(self, account_id: str, now_ms: int, *, expired_only: bool) -> list[str]:
        """Restart worker (semua QUEUED) atau kedaluwarsa (hanya yang lewat expires_at) → NOT_EXECUTED (R3-4).

        Mengembalikan client_id yang berubah, agar UI bisa diberi tahu.
        """
        cond = " AND expires_at<=?" if expired_only else ""
        params: tuple = (now_ms, account_id) + ((now_ms,) if expired_only else ())
        with self.lock:
            rows = self.conn.execute(
                f"""UPDATE commands SET status='NOT_EXECUTED', finished_at=?, resolved_by='reconcile',
                      retcode_text='Tidak terkirim'
                    WHERE account_id=? AND status='QUEUED'{cond} RETURNING client_id""", params).fetchall()
        return [r[0] for r in rows]

    def finish(self, client_id: str, outcome: Outcome, now_ms: int, *, resolved_by: str,
               from_statuses: tuple[str, ...] = ("SENDING",)) -> bool:
        """Simpan hasil final, atau UNKNOWN bila outcome.status None dan rekonsiliasi sudah selesai.

        Hanya berlaku dari status yang disebut (bawaan SENDING), sehingga hasil lama tidak menimpa keputusan baru.
        """
        status = outcome.status or "UNKNOWN"
        st = from_statuses
        return self._exec(
            f"""UPDATE commands SET status=?, finished_at=?, resolved_by=?, retcode=COALESCE(?, retcode),
                  retcode_text=?, order_ticket=COALESCE(?, order_ticket), deal_ticket=COALESCE(?, deal_ticket),
                  position_ticket=COALESCE(?, position_ticket), filled_volume=COALESCE(?, filled_volume),
                  candidates=?
                WHERE client_id=? AND status IN ({','.join('?' * len(st))})""",
            (status, now_ms, resolved_by, outcome.retcode, outcome.text, outcome.order_ticket, outcome.deal_ticket,
             outcome.position_ticket, outcome.filled_volume,
             json.dumps(outcome.candidates) if outcome.candidates else None, client_id, *st)) == 1

    def record_attempt(self, client_id: str, outcome: Outcome, last_error: str = "") -> None:
        """Catat tiket/retcode dari hasil ambigu tanpa mengubah status SENDING (dipakai langkah 1 rekonsiliasi)."""
        self._exec("""UPDATE commands SET retcode=COALESCE(?, retcode), retcode_text=?, last_error=?,
                        order_ticket=COALESCE(?, order_ticket), deal_ticket=COALESCE(?, deal_ticket)
                     WHERE client_id=? AND status='SENDING'""",
                   (outcome.retcode, outcome.text, last_error or None, outcome.order_ticket, outcome.deal_ticket,
                    client_id))

    def resolve_by_user(self, client_id: str, executed: bool, ticket: int | None, now_ms: int) -> dict:
        """Tombol "Sudah/Tidak tereksekusi" untuk perintah UNKNOWN (R3-5)."""
        row = self.get(client_id)
        if row is None:
            raise ValidationError("Perintah tidak ditemukan")
        if row["status"] != "UNKNOWN":
            raise ValidationError("Hanya perintah berstatus UNKNOWN yang bisa dikonfirmasi")
        if executed:
            if not isinstance(ticket, int) or ticket <= 0:
                raise ValidationError("Pilih atau ketik tiket order/posisi yang tereksekusi")
            kind, req = row["kind"], row["request"]
            status = "PLACED" if is_pending_open(kind, req) else ("FILLED" if kind in ("open", "close", "close_by") else "DONE")
            outcome = Outcome(status, "Dikonfirmasi pengguna: tereksekusi", order_ticket=ticket)
        else:
            outcome = Outcome("NOT_EXECUTED", "Dikonfirmasi pengguna: tidak tereksekusi")
        if not self.finish(client_id, outcome, now_ms, resolved_by="user", from_statuses=("UNKNOWN",)):
            raise ValidationError("Status perintah sudah berubah, muat ulang jurnal")
        row = self.get(client_id)
        assert row is not None
        return row


# ---------- rekonsiliasi ----------
def _f(obj: Any, name: str, default: Any = None) -> Any:
    return getattr(obj, name, default)


def history_window_s(send_started_at_ms: int, now_ms: int, offset_s: int | None, offset_known: bool) -> tuple[int, int]:
    """Rentang (detik, jam server broker) untuk history_*_get.

    D4: offset diketahui → UTC dikonversi ke jam server; belum diketahui → diperlebar ±14 jam.
    """
    start_utc_s = (send_started_at_ms - LOOKBACK_MS) // 1000
    end_utc_s = now_ms // 1000 + 60
    if offset_known and offset_s is not None:
        return start_utc_s + offset_s, end_utc_s + offset_s
    return start_utc_s - UNKNOWN_OFFSET_PAD_S, end_utc_s + UNKNOWN_OFFSET_PAD_S


def reconcile(row: dict, gw: Any, *, now_ms: int, offset_s: int | None, offset_known: bool,
              linked: set[int]) -> Outcome:
    """Cocokkan satu perintah SENDING dengan keadaan terminal (desain "Rekonsiliasi" + R3-6, R3-7, D4).

    Mengembalikan status final hanya bila tepat satu kecocokan lewat tiket (langkah 1) atau comment (langkah 2).
    Kecocokan langkah 3 hanya usulan: status None (→ UNKNOWN) dengan daftar kandidat.
    """
    kind, req = row["kind"], row["request"]
    if kind in ("modify_sltp", "modify_pending", "cancel_pending"):
        return _reconcile_modify(kind, req, gw)
    if kind == "close_by":
        return _reconcile_close_by(req, gw)

    sent = int(row["send_started_at"] or row["created_at"])
    frm, to = history_window_s(sent, now_ms, offset_s, offset_known)
    deals = list(gw.history_deals_get(frm, to) or [])
    hist_orders = list(gw.history_orders_get(frm, to) or [])
    active = list(gw.orders_get() or [])
    positions = list(gw.positions_get() or [])
    pending = is_pending_open(kind, req)

    # langkah 1: tiket dari hasil order_send yang sempat tersimpan
    if row.get("order_ticket"):
        out = _match_order_ticket(int(row["order_ticket"]), kind, req, deals, hist_orders, active)
        if out is not None:
            return out

    # langkah 2: comment td:<client_id>
    comment = comment_for(row["client_id"])
    by_order: dict[int, list] = {}
    for d in deals:
        if _f(d, "comment") == comment and _is_trade_deal(d):
            by_order.setdefault(int(_f(d, "order")), []).append(d)
    order_hits = [o for o in hist_orders + active if _f(o, "comment") == comment]
    pos_hits = [p for p in positions if _f(p, "comment") == comment]

    if pending:
        tickets = {int(_f(o, "ticket")) for o in order_hits}
        if len(tickets) == 1:
            t = tickets.pop()
            return Outcome("PLACED", "Ditemukan lewat rekonsiliasi (comment)", order_ticket=t)
        if len(tickets) > 1:
            return Outcome(None, "Lebih dari satu order cocok", candidates=[{"ticket": t} for t in sorted(tickets)])
    else:
        if len(by_order) == 1:
            order_t, ds = next(iter(by_order.items()))
            vol = round(sum(float(_f(d, "volume", 0)) for d in ds), 8)
            return Outcome("FILLED", _filled_text(vol, req), order_ticket=order_t,
                           deal_ticket=int(_f(ds[0], "ticket")), position_ticket=int(_f(ds[0], "position_id", 0)) or None,
                           filled_volume=vol)
        if len(by_order) > 1:
            return Outcome(None, "Lebih dari satu order cocok",
                           candidates=[{"ticket": t} for t in sorted(by_order)])
        if kind == "open" and len({int(_f(p, "ticket")) for p in pos_hits}) == 1:
            p = pos_hits[0]
            return Outcome("FILLED", "Ditemukan lewat rekonsiliasi (comment posisi)", position_ticket=int(_f(p, "ticket")),
                           filled_volume=float(_f(p, "volume", 0)))
        # order market tercatat di riwayat tetapi tidak menghasilkan deal: ditolak/dibatalkan
        dead = [o for o in order_hits if _f(o, "state") in (ORDER_STATE_REJECTED, ORDER_STATE_CANCELED, ORDER_STATE_EXPIRED)]
        if len({int(_f(o, "ticket")) for o in dead}) == 1 and len(order_hits) == len(dead):
            return Outcome("REJECTED", "Ditolak (dari riwayat order)", order_ticket=int(_f(dead[0], "ticket")))

    # langkah 3: cadangan, hanya usulan; dilewati bila offset belum diketahui (D4)
    if not offset_known or offset_s is None:
        return Outcome(None, "Tidak cocok lewat comment; jam server belum diketahui")
    cands = _fallback_candidates(row, req, kind, sent, offset_s, deals, active, positions, linked)
    if cands:
        return Outcome(None, "Kandidat ditemukan, perlu konfirmasi pengguna", candidates=cands)
    return Outcome(None, "Tidak ditemukan di terminal")


def _filled_text(vol: float, req: dict) -> str:
    want = float(req.get("volume") or 0)
    if want and vol < want - 1e-9:
        return f"Tereksekusi sebagian ({vol:g} dari {want:g})"
    return "Ditemukan lewat rekonsiliasi (comment)"


def _is_trade_deal(d: Any) -> bool:
    return _f(d, "type") in (DEAL_TYPE_BUY, DEAL_TYPE_SELL)


def _match_order_ticket(ticket: int, kind: str, req: dict, deals: list, hist_orders: list, active: list) -> Outcome | None:
    ds = [d for d in deals if int(_f(d, "order", 0)) == ticket and _is_trade_deal(d)]
    if ds and not is_pending_open(kind, req):
        vol = round(sum(float(_f(d, "volume", 0)) for d in ds), 8)
        return Outcome("FILLED", _filled_text(vol, req), order_ticket=ticket, deal_ticket=int(_f(ds[0], "ticket")),
                       position_ticket=int(_f(ds[0], "position_id", 0)) or None, filled_volume=vol)
    if is_pending_open(kind, req) and any(int(_f(o, "ticket")) == ticket for o in hist_orders + active):
        return Outcome("PLACED", "Ditemukan lewat rekonsiliasi (tiket)", order_ticket=ticket)
    return None


def _fallback_candidates(row: dict, req: dict, kind: str, sent_ms: int, offset_s: int, deals: list,
                         active: list, positions: list, linked: set[int]) -> list[dict]:
    """Langkah 3: simbol + arah sama, volume ≤ diminta (R3-7), waktu ±2 menit dalam UTC dengan field per jenis (R3-6).

    Dikeluarkan: tiket yang tertaut ke perintah lain, magic bukan Forge (order manual), dan comment td:<id lain>.
    """
    want = float(req.get("volume") or 0)
    own = comment_for(row["client_id"])

    def foreign(o: Any) -> bool:
        c = str(_f(o, "comment", "") or "")
        return (int(_f(o, "magic", 0)) != TRADEDESK_MAGIC or (c.startswith(COMMENT_PREFIX) and c != own))

    def near(server_ms: int) -> bool:
        return abs((server_ms - offset_s * 1000) - sent_ms) <= FALLBACK_WINDOW_MS

    out: list[dict] = []
    seen: set[int] = set()
    if is_pending_open(kind, req):
        otype = ORDER_TYPE[(req["side"], req["type"])]
        for o in active:
            t = int(_f(o, "ticket"))
            if (t in linked or foreign(o) or _f(o, "symbol") != req["symbol"] or _f(o, "type") != otype
                    or float(_f(o, "volume_initial", 0)) > want + 1e-9 or not near(int(_f(o, "time_setup_msc", 0)))):
                continue
            out.append({"ticket": t, "source": "order", "volume": float(_f(o, "volume_initial", 0))})
        return out
    if kind == "open":
        dtype, entry = (DEAL_TYPE_BUY if req["side"] == "buy" else DEAL_TYPE_SELL), DEAL_ENTRY_IN
    else:  # close: deal keluar berlawanan arah pada posisi itu
        dtype, entry = (DEAL_TYPE_SELL if req["side"] == "buy" else DEAL_TYPE_BUY), DEAL_ENTRY_OUT
    for d in deals:
        t = int(_f(d, "ticket"))
        if (t in linked or int(_f(d, "order", 0)) in linked or foreign(d) or _f(d, "symbol") != req["symbol"]
                or _f(d, "type") != dtype or _f(d, "entry") != entry
                or float(_f(d, "volume", 0)) > want + 1e-9 or not near(int(_f(d, "time_msc", 0)))):
            continue
        if kind == "close" and int(_f(d, "position_id", 0)) != int(req["ticket"]):
            continue
        seen.add(int(_f(d, "position_id", 0)))
        out.append({"ticket": int(_f(d, "order", 0)) or t, "deal": t, "source": "deal", "volume": float(_f(d, "volume", 0))})
    if kind == "open":
        ptype = 0 if req["side"] == "buy" else 1
        for p in positions:
            t = int(_f(p, "ticket"))
            if (t in seen or t in linked or foreign(p) or _f(p, "symbol") != req["symbol"] or _f(p, "type") != ptype
                    or float(_f(p, "volume", 0)) > want + 1e-9 or not near(int(_f(p, "time_msc", 0)))):
                continue
            out.append({"ticket": t, "source": "position", "volume": float(_f(p, "volume", 0))})
    return out


def _reconcile_close_by(req: dict, gw: Any) -> Outcome:
    """Close by berhasil bila kedua posisi hilang, atau satu hilang dan volume yang lain tinggal selisihnya (D6).
    Volume awal dibaca dari request (`volume`, `volume_by`); tanpa itu hanya "keduanya hilang" yang dianggap berhasil."""
    t1, t2 = int(req["ticket"]), int(req["ticket_by"])
    pos = {int(_f(p, "ticket")): p for p in (gw.positions_get() or [])}
    p1, p2 = pos.get(t1), pos.get(t2)
    if p1 is None and p2 is None:
        return Outcome("FILLED", "Kedua posisi sudah tertutup (close by)", position_ticket=t1)
    v1, v2 = req.get("volume"), req.get("volume_by")
    if v1 is not None and v2 is not None:
        if p1 is None and p2 is not None and abs(float(_f(p2, "volume", 0)) - (float(v2) - float(v1))) < 1e-6:
            return Outcome("FILLED", "Close by selesai; sisa posisi tetap terbuka", position_ticket=t2)
        if p2 is None and p1 is not None and abs(float(_f(p1, "volume", 0)) - (float(v1) - float(v2))) < 1e-6:
            return Outcome("FILLED", "Close by selesai; sisa posisi tetap terbuka", position_ticket=t1)
    return Outcome(None, "Posisi belum berubah" if (p1 and p2) else "Hasil close by tidak bisa dipastikan")


def _reconcile_modify(kind: str, req: dict, gw: Any) -> Outcome:
    """Modify/cancel: cukup baca keadaan sekarang."""
    ticket = int(req["ticket"])
    if kind == "modify_sltp":
        pos = [p for p in (gw.positions_get() or []) if int(_f(p, "ticket")) == ticket]
        if pos and _same(_f(pos[0], "sl"), req.get("sl")) and _same(_f(pos[0], "tp"), req.get("tp")):
            return Outcome("DONE", "SL/TP sudah sesuai permintaan", position_ticket=ticket)
        return Outcome(None, "Posisi tidak ditemukan" if not pos else "SL/TP belum berubah")
    orders = [o for o in (gw.orders_get() or []) if int(_f(o, "ticket")) == ticket]
    if kind == "cancel_pending":
        if not orders:
            return Outcome("DONE", "Order sudah tidak ada", order_ticket=ticket)
        return Outcome(None, "Order masih ada")
    if orders and _same(_f(orders[0], "price_open"), req.get("price")) and _same(_f(orders[0], "sl"), req.get("sl")) \
            and _same(_f(orders[0], "tp"), req.get("tp")):
        return Outcome("DONE", "Order sudah sesuai permintaan", order_ticket=ticket)
    return Outcome(None, "Order tidak ditemukan" if not orders else "Order belum berubah")


def _same(a: Any, b: Any) -> bool:
    """Harga dari terminal sudah dibulatkan ke digits simbol; toleransi relatif kecil cukup (jauh di bawah 1 point)."""
    x, y = float(a or 0), float(b or 0)
    return abs(x - y) <= 1e-7 * max(1.0, abs(x))
