# Tugas: T13B-1 Jurnal backend: sinkron deal + trade builder

Status: SELESAI (menunggu review Opus)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Server menyalin riwayat deal MT5 tiap akun ke tabel `journal_deals` (hanya baca MT5) dan membangun `journal_trades` per posisi, tanpa pernah menunda order manual. Belum ada UI, statistik, catatan, atau lampiran (itu T13B-2/B3).

Acuan: `docs/designs/tahap-10-plan.md` Fitur B D10-10, E10-1 (CRITICAL: worker berurutan), E10-2 (sumber SL awal), E10-6 (hapus akun), E10-7 (INOUT). Jawaban Q2: sinkron pertama mundur 1 tahun.

## Lingkup
- Boleh diubah/dibuat: `backend/tradedesk/journal.py` (store + builder, fungsi murni bila bisa), tugas sinkron di supervisor (pakai jalur `history`/`GetHistory` yang ada; tambah perintah worker baca-saja untuk `history_orders_get` bila belum ada), `account_admin.py` (hapus baris jurnal akun, pola `drawings.delete_for_account`), `api.py` (hanya `GET /api/journal/sync` dan `POST /api/journal/sync/{account}`), `tests/fake_mt5.py` (deals/orders), tes baru.
- TIDAK boleh disentuh: jalur kirim order (`orders.py` kirim, `bulk.py`, bot), validasi, frontend. Jangan impor fungsi kirim dari `orders.py`. Tidak ada panggilan MT5 di luar worker.

## Langkah
1. Skema D10-10: `journal_deals`, `journal_trades` (+ kolom `sl_source`: `commands` | `history` | null), `journal_sync`. (Tabel `journal_notes`/`journal_files` dibuat di T13B-3, jangan di sini.)
2. Sinkron per akun HEALTHY tiap 5 menit dan saat event posisi tertutup: dari `last_ms − 1 hari` sampai sekarang; pertama kali mundur 1 tahun (env `TRADEDESK_JOURNAL_DAYS`, default 365). **E10-1:** potongan ≤ 7 hari per permintaan, jeda 200 ms antar-potongan, dan lewati/tunda bila akun punya perintah di `commands` berstatus `queued`/`sending`. Sinkron pertama berjalan bertahap; simpan kemajuan per potongan di `journal_sync.last_ms` agar restart melanjutkan.
3. Upsert idempoten per `(account_id, ticket)`; simpan `raw` JSON.
4. Builder per `position_id` yang tersentuh: open = deal IN pertama, close = deal OUT terakhir, net = Σ(profit+commission+swap+fee), status open/closed, `source` dari magic (0 = manual, magic bot → `bot:<id>` memakai peta bot yang ada, lainnya `lain`). Partial close dan OUT_BY di level posisi. **E10-7:** deal INOUT memecah trade (lama ditutup, baru dibuka dengan sisa volume; kunci trade baru harus unik, mis. tambahkan kolom `seq` ke PK bila perlu, catat di Laporan).
5. **E10-2:** SL awal = SL dari `commands` (order pembuka dari TradeDesk) → `history_orders_get` order pembuka → null. R = (close−open)/|open−SL| bertanda sesuai sisi, null bila SL tak ada/0.
6. **E10-6:** hapus akun menghapus semua baris `journal_*` akun itu.
7. API: `GET /api/journal/sync` (status per akun: last_ms, last_run_ms, error, kemajuan sinkron pertama) dan `POST /api/journal/sync/{account}` (CSRF, maks 1×/30 dtk → 429).
8. `fake_mt5`: deals & orders untuk kasus di bawah.
9. pytest:
   - Partial close (2 OUT), OUT_BY, tanpa SL (R null), swap+komisi masuk net, INOUT memecah trade.
   - Urutan sumber SL (commands > history > null).
   - Idempoten: sinkron 2× tidak menggandakan deal/trade.
   - **E10-1:** perintah order yang datang saat sinkron berjalan dieksekusi sebelum potongan berikutnya; sinkron dilewati saat ada `queued/sending`.
   - Restart di tengah sinkron pertama melanjutkan dari `last_ms`.
   - Hapus akun membersihkan jurnal.
   - Rate limit POST sync.

## Kriteria selesai
- [x] `pytest -q` lulus (catatan: `test_push.py::test_gone_deletes_other_errors_keep` kadang gagal acak, bukan regresi)
- [x] `npm test` tetap lulus
- [ ] Uji nyata opsional hanya bila terminal demo bebas dipakai dan dengan `TRADEDESK_DB` terpisah + password uji sendiri; jangan pasang supervisor kedua ke terminal yang dipakai server pengguna. Tanpa order apa pun.
- [x] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Perlu mengubah jalur kirim order atau perilaku worker untuk order
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

Hasil: `pytest -q` 1006 lulus; `npm test` 735 lulus (75 berkas). Uji nyata opsional TIDAK dijalankan (tanpa panggilan MT5 nyata, tanpa order).

Dibuat/diubah:
- `backend/tradedesk/journal.py` (baru): skema, `build_trades` (murni), `JournalStore`, `JournalSync`.
- `protocol.py`/`worker.py`/`supervisor.py`: perintah baca-saja `GetHistoryOrders` + `Supervisor.history_orders`; balasan deal ditambah `type` dan `fee` (tidak mengubah jalur order).
- `config.py`: `TRADEDESK_JOURNAL_DAYS` (default 365). `api.py`: wiring + `GET /api/journal/sync`, `POST /api/journal/sync/{account}` (CSRF, 429 bila <30 dtk). `account_admin.py`: hapus jurnal akun (E10-6).
- Tes: `tests/test_journal.py` baru (builder partial/OUT_BY/INOUT/tanpa SL/biaya, urutan SL, idempoten, E10-1, restart, rate limit, hapus akun); `test_account_admin.py` diperluas (baris jurnal ikut terhapus). `fake_mt5.py` tidak perlu diubah (deals/hist_orders sudah ada; tes memakai dict deal langsung).

Keputusan/catatan:
- **E10-7:** PK `journal_trades` = (account_id, position_id, **seq**). INOUT: profit+komisi deal INOUT masuk trade lama; trade baru (seq+1) buka di harga INOUT dengan sisa volume.
- `journal_sync` ditambah kolom `start_ms` dan `initial_done` untuk kemajuan sinkron pertama (progress_pct di GET).
- E10-1: sebelum tiap potongan (dan setelah jeda 200 ms) dicek `commands` berstatus QUEUED/SENDING; bila ada, sinkron berhenti ("deferred") dan lanjut pada putaran berikutnya dari `last_ms − 1 hari`. Tiap potongan = permintaan terpisah ke worker (maks 7 hari), jadi perintah order masuk antrean di antaranya.
- `source`: magic 0 → manual; magic TradeDesk + comment `td:<client_id>` yang ada di `bot_commands` → `bot:<id>`; order TradeDesk lain → manual; magic lain → `lain`. Konstanta magic disalin (tanpa impor `orders.py`).
- SL awal hanya untuk trade seq 0; SL dari order historis dicari di rentang potongan −1 hari, jadi pending order lebih tua dari itu bisa jadi null. SL yang sudah tersimpan dipertahankan saat rebuild.
- Sinkron berkala 5 menit + dipicu bila posisi hilang dari snapshot (`request()`), dijalankan oleh `JournalSync.loop` di lifespan.
- Event WS `journal_synced` diemit setelah sinkron manual, tetapi belum masuk `TRADE_EVENTS` (belum ada konsumen UI; T13B-3).
- `test_push.py` flaky tidak muncul kali ini.

## Review (Opus, 2026-11-16)
LULUS. Commit 3486fd7: worker/supervisor hanya menambah perintah baca-saja `GetHistoryOrders` dan dua field balasan deal; jalur kirim order, bulk, bot tidak berubah; tidak ada impor dari `orders.py`. Tes E10-1 (tunda saat queued/sending, perintah di tengah sinkron menghentikan potongan berikutnya, restart melanjutkan), E10-2, E10-6, E10-7 ada. pytest 1006 + npm 735 lulus menurut laporan. Catatan untuk B2/B3: event `journal_synced` belum di `TRADE_EVENTS`; SL dari pending order tua bisa null (diterima). Uji sinkron terhadap MT5 demo nyata masuk T13-QA.
