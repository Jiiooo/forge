"""Jurnal (Tahap 10, T13B-1): salinan deal MT5 per akun + trade per posisi. HANYA BACA MT5.

- Semua panggilan MT5 lewat worker (`Supervisor.history` / `history_orders`); modul ini tidak mengimpor jalur kirim order.
- E10-1: potongan <= 7 hari, jeda 200 ms, dilewati bila akun punya perintah QUEUED/SENDING.
- E10-2: SL awal = commands (order pembuka Forge) > history_orders_get > null; sumbernya di `sl_source`.
- E10-6: `delete_for_account` dipanggil saat akun dihapus.
- E10-7: deal INOUT memecah trade; kunci trade (account_id, position_id, seq).
"""
from __future__ import annotations

import asyncio
import json
import logging
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Awaitable, Callable

log = logging.getLogger("forge.journal")
DAY_MS = 86_400_000
CHUNK_MS = 7 * DAY_MS
CHUNK_PAUSE_S = 0.2
OVERLAP_MS = DAY_MS
SYNC_INTERVAL_S = 300
MANUAL_MIN_GAP_S = 30
EPS = 1e-9
TRADEDESK_MAGIC = 26_101_600   # sama dengan orders.TRADEDESK_MAGIC (sengaja salinan: tanpa impor modul order)

PAGE = 200
FILES_DIRNAME = "journal-files"
MIME_EXT = {"image/png": ".png", "image/jpeg": ".jpg"}


# Jam broker bisa lebih cepat dari jam PC (Exness ±4,7 dtk): baris baseline 'awal' dicatat PC bisa sedikit
# lebih awal dari open_ms deal, tetap miliknya.
BASELINE_SKEW_MS = 10_000


class NoteConflict(Exception):
    def __init__(self, current: dict | None) -> None:
        super().__init__("Catatan diubah dari perangkat lain")
        self.current = current


ENTRY_CODES = {"in": 0, "out": 1, "inout": 2, "out_by": 3}
ENTRY_NAMES = {v: k for k, v in ENTRY_CODES.items()}

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS journal_deals (
         account_id TEXT NOT NULL, ticket INTEGER NOT NULL,
         position_id INTEGER, order_ticket INTEGER, time_ms INTEGER NOT NULL,
         type INTEGER, entry INTEGER,
         symbol TEXT, volume REAL, price REAL,
         profit REAL, commission REAL, swap REAL, fee REAL,
         magic INTEGER, comment TEXT, raw TEXT,
         PRIMARY KEY (account_id, ticket))""",
    "CREATE INDEX IF NOT EXISTS journal_deals_pos ON journal_deals (account_id, position_id)",
    """CREATE TABLE IF NOT EXISTS journal_trades (
         account_id TEXT NOT NULL, position_id INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0,
         symbol TEXT, side TEXT, open_ms INTEGER, close_ms INTEGER,
         volume REAL, open_price REAL, close_price REAL,
         initial_sl REAL, sl_source TEXT, net REAL, r_multiple REAL,
         source TEXT, status TEXT,
         PRIMARY KEY (account_id, position_id, seq))""",
    "CREATE INDEX IF NOT EXISTS journal_trades_close ON journal_trades (account_id, close_ms)",
    """CREATE TABLE IF NOT EXISTS journal_sync (
         account_id TEXT PRIMARY KEY, last_ms INTEGER, last_run_ms INTEGER, error TEXT,
         start_ms INTEGER, initial_done INTEGER NOT NULL DEFAULT 0)""",
    """CREATE TABLE IF NOT EXISTS journal_notes (
         account_id TEXT NOT NULL, position_id INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0,
         note TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
         version INTEGER NOT NULL, updated_at INTEGER NOT NULL,
         PRIMARY KEY (account_id, position_id, seq))""",
    """CREATE TABLE IF NOT EXISTS journal_files (
         id TEXT PRIMARY KEY, account_id TEXT NOT NULL, position_id INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0,
         mime TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS journal_files_trade ON journal_files (account_id, position_id, seq)",
    """CREATE TABLE IF NOT EXISTS journal_sltp (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         account_id TEXT NOT NULL, position_id INTEGER NOT NULL, time_ms INTEGER NOT NULL,
         sl REAL, tp REAL, prev_sl REAL, prev_tp REAL,
         source TEXT NOT NULL, client_id TEXT,
         exact INTEGER NOT NULL DEFAULT 0, compacted INTEGER NOT NULL DEFAULT 0)""",
    "CREATE INDEX IF NOT EXISTS journal_sltp_pos ON journal_sltp (account_id, position_id, time_ms)",
)


# ---------- builder (fungsi murni) ----------
def trade_source(magic: int, comment: str, bot_of: Callable[[str], str | None] = lambda c: None) -> str:
    """0 = manual; magic Forge + comment td:<client_id> milik bot -> bot:<id>; Forge lain = manual; sisanya 'lain'."""
    if not magic:
        return "manual"
    if magic == TRADEDESK_MAGIC:
        cid = comment[3:] if comment.startswith("td:") and len(comment) > 3 else None
        bot = bot_of(cid) if cid else None
        return f"bot:{bot}" if bot else "manual"
    return "lain"


def r_multiple(side: str | None, open_price: float | None, close_price: float | None, sl: float | None) -> float | None:
    if not sl or not open_price or close_price is None:
        return None
    risk = abs(open_price - sl)
    if risk < EPS:
        return None
    move = close_price - open_price if side == "buy" else open_price - close_price
    return move / risk


def sltp_flags(side: str | None, open_price: float | None, rows: list[dict]) -> tuple[int, int]:
    """D8/F4: (sl_widened, sl_to_be) dari baris journal_sltp urut waktu. null->nilai tidak dihitung melebar."""
    if not open_price:
        return 0, 0
    buy = side == "buy"
    widened = be = 0
    for r in rows:
        sl, prev = r.get("sl"), r.get("prev_sl")
        if sl and (sl >= open_price if buy else sl <= open_price):
            be = 1
        if prev:   # prev null (termasuk baris awal) tidak pernah dihitung melebar
            if not sl or (sl < prev if buy else sl > prev):
                widened = 1
    return widened, be


def _money(d: dict) -> float:
    return (d.get("profit") or 0.0) + (d.get("commission") or 0.0) + (d.get("swap") or 0.0) + (d.get("fee") or 0.0)


def build_trades(deals: list[dict], bot_of: Callable[[str], str | None] = lambda c: None) -> list[dict]:
    """Deal satu posisi (urut waktu) -> daftar trade (seq 0..n). Deal tanpa posisi/entry trading diabaikan.

    Trade baru dimulai oleh deal IN saat volume nol dan oleh sisa volume deal INOUT. Trade ditutup saat volume
    kembali nol. Net = Σ(profit+commission+swap+fee) deal yang jatuh pada trade itu (komisi/profit INOUT ke trade lama).
    """
    rows = sorted((d for d in deals if d.get("entry") in ENTRY_NAMES and d.get("type") in (0, 1)),
                  key=lambda d: (d["time_ms"], d["ticket"]))
    trades: list[dict] = []
    cur: dict | None = None
    vol = 0.0

    def start(d: dict, volume: float, price_of_open: float) -> dict:
        t = {"account_id": d["account_id"], "position_id": d["position_id"], "seq": len(trades), "symbol": d.get("symbol"),
             "side": "buy" if d["type"] == 0 else "sell", "open_ms": d["time_ms"], "close_ms": None, "volume": volume,
             "open_price": price_of_open, "close_price": None, "initial_sl": None, "sl_source": None, "net": 0.0,
             "r_multiple": None, "source": trade_source(d.get("magic") or 0, d.get("comment") or "", bot_of),
             "status": "open", "_in_v": volume, "_in_pv": volume * price_of_open, "_out_v": 0.0, "_out_pv": 0.0,
             "open_order": d.get("order_ticket")}
        trades.append(t)
        return t

    def close_part(t: dict, d: dict, v: float) -> None:
        t["_out_v"] += v
        t["_out_pv"] += v * d["price"]
        t["close_ms"] = d["time_ms"]

    for d in rows:
        e = d["entry"]
        if e == 0:   # IN
            if cur is None or vol <= EPS:
                cur = start(d, d["volume"], d["price"])
                vol = d["volume"]
            else:
                cur["volume"] += d["volume"]
                cur["_in_v"] += d["volume"]
                cur["_in_pv"] += d["volume"] * d["price"]
                vol += d["volume"]
            cur["net"] += _money(d)
        elif e in (1, 3):   # OUT / OUT_BY
            if cur is None:
                continue   # penutupan tanpa pembukaan di jendela data: abaikan
            v = min(d["volume"], vol) if vol > EPS else d["volume"]
            close_part(cur, d, v)
            vol -= v
            cur["net"] += _money(d)
            if vol <= EPS:
                vol = 0.0
                cur["status"] = "closed"
                cur = None
        else:   # INOUT: tutup trade lama dengan volume berjalan, buka trade baru dengan sisa
            if cur is not None and vol > EPS:
                close_part(cur, d, vol)
                cur["net"] += _money(d)
                cur["status"] = "closed"
                rest = d["volume"] - vol
            else:
                rest = d["volume"]
            if rest > EPS:
                cur = start(d, rest, d["price"])
                vol = rest
            else:
                cur, vol = None, 0.0
    for t in trades:
        t["open_price"] = t["_in_pv"] / t["_in_v"] if t["_in_v"] > EPS else t["open_price"]
        t["close_price"] = t["_out_pv"] / t["_out_v"] if t["_out_v"] > EPS else None
        t["volume"] = t["_in_v"]
        for k in ("_in_v", "_in_pv", "_out_v", "_out_pv"):
            del t[k]
    return trades


# ---------- store ----------
def _rows(cur: sqlite3.Cursor) -> list[dict]:
    cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


class JournalStore:
    def __init__(self, path: Path | str, now_ms: Callable[[], int] = lambda: int(time.time() * 1000)) -> None:
        self.conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.now_ms = now_ms
        self.files_dir = Path(path).parent / FILES_DIRNAME
        with self.lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA busy_timeout=5000")
            for stmt in SCHEMA:
                self.conn.execute(stmt)
            self._migrate_tp()
            self._migrate_flags()

    def _migrate_flags(self) -> None:
        """T15A-2: kolom sl_widened/sl_to_be (idempoten); backfill dihitung dari journal_sltp bila kolom baru ditambah."""
        cols = {r[1] for r in self.conn.execute("PRAGMA table_info(journal_trades)")}
        added = False
        for col in ("sl_widened", "sl_to_be"):
            if col not in cols:
                self.conn.execute(f"ALTER TABLE journal_trades ADD COLUMN {col} INTEGER NOT NULL DEFAULT 0")
                added = True
        if not added:
            return
        for r in self.conn.execute("SELECT account_id, position_id, seq, side, open_ms, close_ms, open_price FROM journal_trades").fetchall():
            w, b = self._flags_locked(*r)
            if w or b:
                self.conn.execute("UPDATE journal_trades SET sl_widened=?, sl_to_be=? WHERE account_id=? AND position_id=? AND seq=?",
                                  (w, b, r[0], r[1], r[2]))

    def _sltp_rows_locked(self, acc: str, pid: int, open_ms: int | None, close_ms: int | None, seq: int = 0) -> list[dict]:
        cur = self.conn.execute(
            "SELECT * FROM journal_sltp WHERE account_id=? AND position_id=? "
            "AND (time_ms>=? OR (source='awal' AND time_ms>=?)) AND time_ms<=? ORDER BY time_ms, id",
            (acc, pid, open_ms or 0, max(0, (open_ms or 0) - (BASELINE_SKEW_MS if seq == 0 else 0)), close_ms if close_ms is not None else 2**62))
        rows = _rows(cur)
        for r in rows:   # T16-1: sumber lama 'tradedesk' dibaca sebagai 'forge'
            if r.get("source") == "tradedesk":
                r["source"] = "forge"
        return rows

    def _flags_locked(self, acc, pid, seq, side, open_ms, close_ms, open_price) -> tuple[int, int]:
        return sltp_flags(side, open_price, self._sltp_rows_locked(acc, pid, open_ms, close_ms, seq))

    def sltp_for_trade(self, acc: str, pid: int, seq: int) -> list[dict]:
        """D7: baris journal_sltp posisi itu dalam rentang open_ms..close_ms trade (close null = sekarang)."""
        tr = self._q("SELECT open_ms, close_ms FROM journal_trades WHERE account_id=? AND position_id=? AND seq=?", (acc, pid, seq))
        if not tr:
            return []
        with self.lock:
            return self._sltp_rows_locked(acc, pid, tr[0]["open_ms"], tr[0]["close_ms"], seq)

    def _baseline(self, acc: str, pid: int) -> tuple[float | None, float | None]:
        """R1: baseline 'awal' dengan exact=1 saja; yang terlambat (exact=0) tidak pernah dipakai."""
        r = self._q("SELECT sl, tp FROM journal_sltp WHERE account_id=? AND position_id=? AND source='awal' AND exact=1 "
                    "ORDER BY id LIMIT 1", (acc, pid))
        return (r[0]["sl"], r[0]["tp"]) if r else (None, None)

    def _migrate_tp(self) -> None:
        """D10: kolom initial_tp/tp_source (idempoten), backfill trade lama HANYA dari commands lokal (R4)."""
        cols = {r[1] for r in self.conn.execute("PRAGMA table_info(journal_trades)")}
        added = False
        for col, ddl in (("initial_tp", "REAL"), ("tp_source", "TEXT")):
            if col not in cols:
                self.conn.execute(f"ALTER TABLE journal_trades ADD COLUMN {col} {ddl}")
                added = True
        if not added:
            return
        rows = self.conn.execute("SELECT account_id, position_id FROM journal_trades WHERE seq=0 AND initial_tp IS NULL").fetchall()
        for acc, pid in rows:
            tp = self._command_level(acc, pid, None, "tp", locked=True)
            if tp:
                self.conn.execute("UPDATE journal_trades SET initial_tp=?, tp_source='commands' WHERE account_id=? AND position_id=? AND seq=0",
                                  (tp, acc, pid))

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def _q(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            return _rows(self.conn.execute(sql, params))

    # ---- deals ----
    def upsert_deals(self, account_id: str, deals: list[dict]) -> list[int]:
        """Upsert idempoten per (account_id, ticket). Mengembalikan position_id yang tersentuh."""
        touched: set[int] = set()
        with self.lock:
            self.conn.execute("BEGIN")
            try:
                for d in deals:
                    pid = int(d.get("position_id") or 0)
                    entry = d.get("entry")
                    entry = ENTRY_CODES.get(entry, entry) if isinstance(entry, str) else entry
                    if pid:
                        touched.add(pid)
                    self.conn.execute(
                        """INSERT OR REPLACE INTO journal_deals (account_id, ticket, position_id, order_ticket, time_ms, type,
                           entry, symbol, volume, price, profit, commission, swap, fee, magic, comment, raw)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (account_id, int(d["ticket"]), pid, int(d.get("order") or 0), int(d["time_ms"]), d.get("type"), entry,
                         d.get("symbol"), d.get("volume"), d.get("price"), d.get("profit", 0.0), d.get("commission", 0.0),
                         d.get("swap", 0.0), d.get("fee", 0.0), d.get("magic", 0), d.get("comment", ""),
                         json.dumps(d, separators=(",", ":"))))
                self.conn.execute("COMMIT")
            except Exception:
                self.conn.execute("ROLLBACK")
                raise
        return sorted(touched)

    def deals_for_position(self, account_id: str, position_id: int) -> list[dict]:
        return self._q("SELECT * FROM journal_deals WHERE account_id=? AND position_id=? ORDER BY time_ms, ticket",
                       (account_id, position_id))

    def count_deals(self, account_id: str) -> int:
        return self._q("SELECT COUNT(*) n FROM journal_deals WHERE account_id=?", (account_id,))[0]["n"]

    # ---- sumber SL / bot dari tabel lain di DB yang sama (baca saja) ----
    def _try(self, sql: str, params: tuple) -> list[dict]:
        try:
            return self._q(sql, params)
        except sqlite3.OperationalError:   # tabel milik modul lain belum ada (mis. di tes)
            return []

    def _command_level(self, account_id: str, position_id: int, order_ticket: int | None, key: str,
                       locked: bool = False) -> float | None:
        sql = ("SELECT request FROM commands WHERE account_id=? AND kind='open' AND (position_ticket=? OR order_ticket=?) "
               "ORDER BY created_at LIMIT 1")
        params = (account_id, position_id, order_ticket or -1)
        try:
            if locked:   # dipanggil saat self.lock sudah dipegang (migrasi)
                rows = [{"request": r[0]} for r in self.conn.execute(sql, params)]
            else:
                rows = self._q(sql, params)
        except sqlite3.OperationalError:   # tabel commands belum ada (mis. di tes)
            return None
        if not rows:
            return None
        try:
            v = float(json.loads(rows[0]["request"]).get(key) or 0.0)
        except (ValueError, TypeError, AttributeError):
            return None
        return v if v > 0 else None

    def command_sl(self, account_id: str, position_id: int, order_ticket: int | None) -> float | None:
        return self._command_level(account_id, position_id, order_ticket, "sl")

    def command_tp(self, account_id: str, position_id: int, order_ticket: int | None) -> float | None:
        return self._command_level(account_id, position_id, order_ticket, "tp")

    def bot_of(self, client_id: str) -> str | None:
        rows = self._try("SELECT bot_id FROM bot_commands WHERE client_id=?", (client_id,))
        return rows[0]["bot_id"] if rows else None

    def has_pending_commands(self, account_id: str) -> bool:
        rows = self._try("SELECT 1 FROM commands WHERE account_id=? AND status IN ('QUEUED','SENDING') LIMIT 1", (account_id,))
        return bool(rows)

    # ---- trades ----
    def rebuild_positions(self, account_id: str, position_ids: list[int], orders_sl: dict[int, float] | None = None,
                        orders_tp: dict[int, float] | None = None) -> None:
        """Bangun ulang trade tiap posisi dari journal_deals. SL awal seq 0: commands > history order > (yang sudah tersimpan) > null."""
        orders_sl = orders_sl or {}
        orders_tp = orders_tp or {}
        for pid in position_ids:
            deals = self.deals_for_position(account_id, pid)
            trades = build_trades(deals, self.bot_of)
            old = {r["seq"]: r for r in self._q("SELECT seq, initial_sl, sl_source, initial_tp, tp_source FROM journal_trades WHERE account_id=? AND position_id=?",
                                                (account_id, pid))}
            for t in trades:
                if t["seq"] == 0:
                    sl, src = self.command_sl(account_id, pid, t.get("open_order")), "commands"
                    if not sl:
                        o = orders_sl.get(t.get("open_order") or -1)
                        sl, src = (o, "history") if o else (None, None)
                    base_sl, base_tp = self._baseline(account_id, pid) if t["seq"] == 0 else (None, None)   # baseline milik pembukaan pertama posisi
                    if not sl and base_sl:
                        sl, src = base_sl, "snapshot"
                    if not sl and old.get(0) and old[0]["initial_sl"]:
                        sl, src = old[0]["initial_sl"], old[0]["sl_source"]
                    t["initial_sl"], t["sl_source"] = sl, src
                    tp, tsrc = self.command_tp(account_id, pid, t.get("open_order")), "commands"
                    if not tp:
                        o = orders_tp.get(t.get("open_order") or -1)
                        tp, tsrc = (o, "history") if o else (None, None)
                    if not tp and base_tp:
                        tp, tsrc = base_tp, "snapshot"
                    if not tp and old.get(0) and old[0]["initial_tp"]:
                        tp, tsrc = old[0]["initial_tp"], old[0]["tp_source"]
                    t["initial_tp"], t["tp_source"] = tp, tsrc
                t.setdefault("initial_tp", None)
                t.setdefault("tp_source", None)
                if t["status"] == "closed":
                    t["r_multiple"] = r_multiple(t["side"], t["open_price"], t["close_price"], t["initial_sl"])
                t.pop("open_order", None)
            with self.lock:
                self.conn.execute("BEGIN")
                try:
                    for t in trades:
                        t["sl_widened"], t["sl_to_be"] = self._flags_locked(
                            account_id, pid, t["seq"], t["side"], t["open_ms"], t["close_ms"], t["open_price"])
                    self.conn.execute("DELETE FROM journal_trades WHERE account_id=? AND position_id=?", (account_id, pid))
                    for t in trades:
                        self.conn.execute(
                            """INSERT INTO journal_trades (account_id, position_id, seq, symbol, side, open_ms, close_ms, volume,
                               open_price, close_price, initial_sl, sl_source, initial_tp, tp_source, net, r_multiple, source, status,
                               sl_widened, sl_to_be)
                               VALUES (:account_id,:position_id,:seq,:symbol,:side,:open_ms,:close_ms,:volume,:open_price,
                               :close_price,:initial_sl,:sl_source,:initial_tp,:tp_source,:net,:r_multiple,:source,:status,:sl_widened,:sl_to_be)""", t)
                    self.conn.execute("COMMIT")
                except Exception:
                    self.conn.execute("ROLLBACK")
                    raise

    def trades(self, account_id: str) -> list[dict]:
        return self._q("SELECT * FROM journal_trades WHERE account_id=? ORDER BY position_id, seq", (account_id,))

    # ---- sinkron ----
    def sync_row(self, account_id: str) -> dict | None:
        rows = self._q("SELECT * FROM journal_sync WHERE account_id=?", (account_id,))
        return rows[0] if rows else None

    def save_sync(self, account_id: str, **kw: Any) -> None:
        cols = {"last_ms", "last_run_ms", "error", "start_ms", "initial_done"}
        if not set(kw) <= cols:
            raise ValueError(f"kolom journal_sync tidak dikenal: {sorted(set(kw) - cols)}")
        with self.lock:
            self.conn.execute("INSERT OR IGNORE INTO journal_sync (account_id) VALUES (?)", (account_id,))
            if kw:
                sets = ", ".join(f"{k}=?" for k in kw)
                self.conn.execute(f"UPDATE journal_sync SET {sets} WHERE account_id=?", (*kw.values(), account_id))

    def delete_for_account(self, account_id: str) -> int:
        n = 0
        with self.lock:
            ids = [r[0] for r in self.conn.execute("SELECT id FROM journal_files WHERE account_id=?", (account_id,))]
            for tbl in ("journal_deals", "journal_trades", "journal_sync", "journal_notes", "journal_files", "journal_sltp"):
                n += self.conn.execute(f"DELETE FROM {tbl} WHERE account_id=?", (account_id,)).rowcount
        for fid in ids:   # E10-6: file di disk dihapus SETELAH DB; kegagalan hanya di-log
            self._unlink_file(fid)
        return n

    # ---- filter / daftar (T13B-2) ----
    def _where(self, f: dict) -> tuple[str, list]:
        c, p = ["1=1"], []
        accs = f.get("accounts")
        if accs:
            c.append(f"t.account_id IN ({','.join('?' * len(accs))})")
            p += list(accs)
        ts = "COALESCE(t.close_ms, t.open_ms)"
        if f.get("from_ms") is not None:
            c.append(f"{ts} >= ?")
            p.append(f["from_ms"])
        if f.get("to_ms") is not None:
            c.append(f"{ts} <= ?")
            p.append(f["to_ms"])
        if f.get("symbol"):
            c.append("t.symbol = ?")
            p.append(f["symbol"])
        src = f.get("source")
        if src == "bot":
            c.append("t.source LIKE 'bot:%'")
        elif src in ("manual", "lain"):
            c.append("t.source = ?")
            p.append(src)
        for k in ("sl_widened", "sl_to_be"):
            if f.get(k):
                c.append(f"t.{k} = 1")
        if f.get("tag"):
            c.append("""EXISTS (SELECT 1 FROM journal_notes n, json_each(n.tags) j WHERE n.account_id=t.account_id
                        AND n.position_id=t.position_id AND n.seq=t.seq AND lower(j.value)=?)""")
            p.append(f["tag"].strip().lower())
        return " AND ".join(c), p

    _ORDER = "ORDER BY COALESCE(t.close_ms, t.open_ms) DESC, t.open_ms DESC, t.account_id, t.position_id, t.seq"
    _JOIN = ("FROM journal_trades t LEFT JOIN journal_notes n ON n.account_id=t.account_id "
             "AND n.position_id=t.position_id AND n.seq=t.seq")

    def list_trades(self, f: dict, offset: int = 0, limit: int = PAGE) -> tuple[list[dict], int | None]:
        where, p = self._where(f)
        rows = self._q(
            f"""SELECT t.*, COALESCE(n.note,'') AS note, COALESCE(n.tags,'[]') AS tags, COALESCE(n.version,0) AS note_version,
                  (SELECT COUNT(*) FROM journal_files x WHERE x.account_id=t.account_id AND x.position_id=t.position_id
                   AND x.seq=t.seq) AS files
                {self._JOIN} WHERE {where} {self._ORDER} LIMIT ? OFFSET ?""", (*p, limit + 1, offset))
        nxt = offset + limit if len(rows) > limit else None
        rows = rows[:limit]
        for r in rows:
            r["tags"] = json.loads(r["tags"])
        return rows, nxt

    def all_trades(self, f: dict) -> list[dict]:
        where, p = self._where(f)
        rows = self._q(f"""SELECT t.*, COALESCE(n.note,'') AS note, COALESCE(n.tags,'[]') AS tags
                           {self._JOIN} WHERE {where} {self._ORDER}""", tuple(p))
        for r in rows:
            r["tags"] = json.loads(r["tags"])
        return rows

    def start_balance(self, account_id: str, before_ms: int) -> float:
        """Σ deal BALANCE (type 2) sampai trade pertama yang dihitung."""
        r = self._q("SELECT COALESCE(SUM(profit),0) s FROM journal_deals WHERE account_id=? AND type=2 AND time_ms<=?",
                    (account_id, before_ms))
        return float(r[0]["s"])

    def trade_deals(self, account_id: str, position_id: int, seq: int) -> list[dict]:
        """Deal entry/exit satu trade, urut waktu (D11). Deal INOUT pemecah trade muncul di kedua trade bertetangga."""
        tr = self._q("SELECT open_ms, close_ms FROM journal_trades WHERE account_id=? AND position_id=? AND seq=?",
                     (account_id, position_id, seq))
        if not tr:
            return []
        lo, hi = tr[0]["open_ms"], tr[0]["close_ms"]
        out = []
        for d in self.deals_for_position(account_id, position_id):
            if d["entry"] not in ENTRY_NAMES or d["type"] not in (0, 1):
                continue
            if d["time_ms"] < lo or (hi is not None and d["time_ms"] > hi):
                continue
            out.append({"ticket": d["ticket"], "time_ms": d["time_ms"], "entry": ENTRY_NAMES[d["entry"]],
                        "side": "buy" if d["type"] == 0 else "sell", "price": d["price"], "volume": d["volume"],
                        "profit": d["profit"]})
        return out

    def trade_exists(self, account_id: str, position_id: int, seq: int) -> bool:
        return bool(self._q("SELECT 1 FROM journal_trades WHERE account_id=? AND position_id=? AND seq=?",
                            (account_id, position_id, seq)))

    # ---- catatan ----
    def get_note(self, account_id: str, position_id: int, seq: int) -> dict | None:
        r = self._q("SELECT * FROM journal_notes WHERE account_id=? AND position_id=? AND seq=?", (account_id, position_id, seq))
        if not r:
            return None
        r[0]["tags"] = json.loads(r[0]["tags"])
        return r[0]

    def put_note(self, account_id: str, position_id: int, seq: int, note: str, tags: list[str], version: int | None) -> dict:
        """Versi optimistis: baris belum ada -> version None/0; ada -> harus sama. Beda -> NoteConflict(current)."""
        with self.lock:
            cur = self.conn.execute("SELECT version FROM journal_notes WHERE account_id=? AND position_id=? AND seq=?",
                                    (account_id, position_id, seq)).fetchone()
            have = cur[0] if cur else 0
            conflict = (version or 0) != have
            if not conflict:
                self.conn.execute(
                    """INSERT INTO journal_notes (account_id, position_id, seq, note, tags, version, updated_at) VALUES (?,?,?,?,?,?,?)
                       ON CONFLICT(account_id, position_id, seq) DO UPDATE SET note=excluded.note, tags=excluded.tags,
                       version=excluded.version, updated_at=excluded.updated_at""",
                    (account_id, position_id, seq, note, json.dumps(tags, ensure_ascii=False), have + 1, self.now_ms()))
        if conflict:
            raise NoteConflict(self.get_note(account_id, position_id, seq))
        return self.get_note(account_id, position_id, seq)  # type: ignore[return-value]

    # ---- lampiran ----
    def count_files(self, account_id: str, position_id: int, seq: int) -> int:
        return self._q("SELECT COUNT(*) n FROM journal_files WHERE account_id=? AND position_id=? AND seq=?",
                       (account_id, position_id, seq))[0]["n"]

    def list_files(self, account_id: str, position_id: int, seq: int) -> list[dict]:
        return self._q("SELECT id, mime, bytes, created_at FROM journal_files WHERE account_id=? AND position_id=? AND seq=? "
                       "ORDER BY created_at, id", (account_id, position_id, seq))

    def add_file(self, account_id: str, position_id: int, seq: int, mime: str, data: bytes) -> dict:
        fid = secrets.token_hex(16)
        self.files_dir.mkdir(parents=True, exist_ok=True)
        path = self.files_dir / f"{fid}{MIME_EXT[mime]}"
        path.write_bytes(data)
        try:
            with self.lock:
                self.conn.execute("INSERT INTO journal_files (id, account_id, position_id, seq, mime, bytes, created_at) VALUES (?,?,?,?,?,?,?)",
                                  (fid, account_id, position_id, seq, mime, len(data), self.now_ms()))
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return {"id": fid, "mime": mime, "bytes": len(data)}

    def get_file(self, fid: str) -> tuple[dict, Path] | None:
        r = self._q("SELECT * FROM journal_files WHERE id=?", (fid,))
        if not r:
            return None
        return r[0], self.files_dir / f"{fid}{MIME_EXT[r[0]['mime']]}"

    def delete_file(self, fid: str) -> bool:
        with self.lock:
            n = self.conn.execute("DELETE FROM journal_files WHERE id=?", (fid,)).rowcount
        if n:
            self._unlink_file(fid)
        return bool(n)

    def _unlink_file(self, fid: str) -> None:
        for ext in MIME_EXT.values():
            try:
                (self.files_dir / f"{fid}{ext}").unlink(missing_ok=True)
            except OSError as e:
                log.warning("hapus lampiran %s gagal: %s", fid, e)


# ---------- sinkron ----------
class JournalSync:
    """Tugas latar di proses API. Semua data MT5 datang lewat `history`/`history_orders` (permintaan ke worker)."""

    def __init__(self, store: JournalStore, *, history: Callable[[str, int, int], Awaitable[Any]],
                 history_orders: Callable[[str, int, int], Awaitable[Any]], ready: Callable[[], list[str]],
                 days: int = 365, now_ms: Callable[[], int] = lambda: int(time.time() * 1000),
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
                 emit: Callable[[dict], None] = lambda e: None) -> None:
        self.store, self._history, self._orders, self.ready = store, history, history_orders, ready
        self.days, self.now_ms, self.sleep, self.emit = max(1, days), now_ms, sleep, emit
        self.locks: dict[str, asyncio.Lock] = {}
        self.manual_at: dict[str, float] = {}
        self.wanted: set[str] = set()

    def request(self, account_id: str) -> None:
        """Event posisi tertutup: sinkron pada putaran berikutnya."""
        self.wanted.add(account_id)

    async def run_account(self, account_id: str) -> str:
        """Satu putaran sinkron. Kembali: 'ok' | 'deferred' (ada perintah QUEUED/SENDING) | 'busy' | 'error'."""
        lock = self.locks.setdefault(account_id, asyncio.Lock())
        if lock.locked():
            return "busy"
        async with lock:
            now = self.now_ms()
            row = self.store.sync_row(account_id) or {}
            floor = now - self.days * DAY_MS
            start_ms = row.get("start_ms") or floor
            if row.get("last_ms"):
                cursor = max(row["last_ms"] - OVERLAP_MS, start_ms)
            else:
                cursor = start_ms
            self.store.save_sync(account_id, start_ms=start_ms)
            first = True
            while cursor < now:
                if self.store.has_pending_commands(account_id):
                    self.store.save_sync(account_id, last_run_ms=self.now_ms())
                    return "deferred"
                if not first:
                    await self.sleep(CHUNK_PAUSE_S)
                    if self.store.has_pending_commands(account_id):
                        self.store.save_sync(account_id, last_run_ms=self.now_ms())
                        return "deferred"
                first = False
                end = min(cursor + CHUNK_MS, now)
                try:
                    deals_r = await self._history(account_id, cursor, end)
                    if not deals_r.ok:
                        raise RuntimeError(deals_r.error or "history gagal")
                    orders_r = await self._orders(account_id, max(cursor - DAY_MS, 0), end)
                    orders_sl: dict[int, float] = {}
                    orders_tp: dict[int, float] = {}
                    if orders_r.ok:   # kegagalan order tidak menggagalkan deal: SL awal saja yang null
                        for o in orders_r.data["orders"]:
                            if o.get("sl"):
                                orders_sl[o["ticket"]] = o["sl"]
                            if o.get("tp"):
                                orders_tp[o["ticket"]] = o["tp"]
                    touched = self.store.upsert_deals(account_id, deals_r.data["deals"])
                    self.store.rebuild_positions(account_id, touched, orders_sl, orders_tp)
                except Exception as e:  # noqa: BLE001
                    self.store.save_sync(account_id, error=str(e)[:300], last_run_ms=self.now_ms())
                    return "error"
                self.store.save_sync(account_id, last_ms=end, error=None, last_run_ms=self.now_ms())
                cursor = end
            self.store.save_sync(account_id, initial_done=1, error=None, last_run_ms=self.now_ms())
            return "ok"

    async def manual(self, account_id: str) -> str:
        res = await self.run_account(account_id)
        self.emit({"type": "journal_synced", "account_id": account_id, "result": res})
        return res

    def can_manual(self, account_id: str, now_s: float) -> float:
        """0 bila boleh; selain itu sisa detik tunggu. Mencatat waktu bila boleh."""
        last = self.manual_at.get(account_id)
        if last is not None and now_s - last < MANUAL_MIN_GAP_S:
            return MANUAL_MIN_GAP_S - (now_s - last)
        self.manual_at[account_id] = now_s
        return 0.0

    async def run_all(self) -> None:
        for acc in list(self.ready()):
            self.wanted.discard(acc)
            await self.run_account(acc)

    async def loop(self) -> None:
        last_full = -SYNC_INTERVAL_S
        while True:
            await asyncio.sleep(1.0)
            t = time.monotonic()
            try:
                if t - last_full >= SYNC_INTERVAL_S:
                    last_full = t
                    await self.run_all()
                elif self.wanted:
                    ready = set(self.ready())
                    for acc in list(self.wanted & ready):
                        self.wanted.discard(acc)
                        await self.run_account(acc)
            except Exception:  # noqa: BLE001
                pass

    def status(self, account_ids: list[str]) -> list[dict]:
        now = self.now_ms()
        out = []
        for acc in account_ids:
            r = self.store.sync_row(acc) or {}
            start, last = r.get("start_ms"), r.get("last_ms")
            if r.get("initial_done"):
                pct = 100
            elif start and last and now > start:
                pct = max(0, min(99, int((last - start) * 100 / (now - start))))
            else:
                pct = 0
            out.append({"account_id": acc, "last_ms": last, "last_run_ms": r.get("last_run_ms"), "error": r.get("error"),
                        "initial_done": bool(r.get("initial_done")), "progress_pct": pct,
                        "deals": self.store.count_deals(acc)})
        return out
