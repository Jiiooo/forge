# Tugas: T14B-1 jurnal: TP awal + endpoint deal per trade

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-11-plan.md (baca §3 keputusan dan §10 ledger R1-R4)

## Tujuan
Jurnal menyimpan TP awal dan menyediakan daftar deal entry/exit per trade untuk penanda replay.

## Lingkup
- Boleh: `backend/tradedesk/journal.py`, `api.py` (route baru + field TP di respons trades), tes jurnal, `frontend/src/api.ts` (tipe saja).
- Tidak boleh: jalur order; worker hanya bila `history_orders` perlu field tp (lapor dulu).

## Langkah
1. Migrasi idempoten: `journal_trades` tambah `initial_tp REAL`, `tp_source TEXT` (cek kolom dulu).
2. Sumber TP seperti SL (E10-2): `commands.request.tp` > history order pembuka (perluas `orders_sl` jadi sl+tp) > null. Trade lama: backfill HANYA dari commands lokal (R4), tanpa memanggil MT5.
3. `GET /api/journal/trades/{account_id}/{position_id}/deals?seq=` baca-saja: deal trade itu urut waktu (time_ms, entry in/out/inout, side, price, volume, profit). 404 bila trade tak ada; akun harus terdaftar (pola `_journal_trade`).
4. Respons `/journal/trades` tambah `initial_tp`, `tp_source`.
5. Tes: migrasi dua kali pada DB lama; prioritas sumber TP; deals dengan partial close; 404.

## Kriteria selesai
- [ ] pytest lulus
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)
- Selesai. pytest penuh: 1063 lulus (3 tes baru di tests/test_journal.py).
- `journal.py`: migrasi idempoten `_migrate_tp` (kolom `initial_tp`, `tp_source`; backfill hanya dari `commands` lokal, tanpa MT5, hanya saat kolom baru ditambahkan); `command_tp`; `rebuild_positions(..., orders_tp)` dengan prioritas commands > history > nilai tersimpan; sinkron mengumpulkan `tp` dari history orders; `trade_deals()`.
- `api.py`: `GET /api/journal/trades/{account_id}/{position_id}/deals?seq=` (404 akun/trade tak ada); `/journal/trades` otomatis memuat `initial_tp`, `tp_source` (SELECT t.*). `frontend/src/api.ts`: tipe saja.
- Worker tidak diubah (`history_orders` sudah mengirim `tp`). CSV ekspor tidak diubah (di luar lingkup).
- Catatan: deal INOUT pemecah trade muncul di kedua trade bertetangga (sebagai exit dan entry).

## Review (diisi perancang)

Review Opus (2026-11-16): **LULUS.** Migrasi idempoten via PRAGMA table_info, backfill hanya dari commands lokal (R4), prioritas TP commands > history (`history_orders` worker sudah mengirim `tp`) > nilai lama; endpoint deals baca-saja, 404 untuk akun/trade tak dikenal; pytest 1063 lulus. Catatan: deal INOUT muncul di dua trade bertetangga (wajar untuk penanda).
