# Tugas: T11 Bulk Operations (tutup/hapus massal seperti MT5)

Status: SELESAI, menunggu /review Opus (disetujui pengguna 2026-11-11)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Dari tabel Posisi/Order di panel bawah, pengguna bisa menutup posisi atau menghapus pending order secara massal, seperti menu Trade > klik kanan > Bulk Operations di MT5. Setiap aksi wajib lewat dialog konfirmasi, dan setiap tiket tetap melewati jalur order bersama (`submit_command`), sehingga kunci real, validasi, rekonsiliasi, dan jurnal tetap berlaku.

## Aksi
| id aksi | Isi | Sasaran |
|---|---|---|
| `close_all` | Close All Positions | semua posisi |
| `close_profit` / `close_loss` | Close Profitable / Losing | `profit+swap > 0` / `< 0` |
| `close_side` (+`side`) | Close Buy / Close Sell | posisi sisi itu |
| `close_symbol` (+`symbol`) | Close <simbol> Positions | posisi simbol itu |
| `close_symbol_side` (+`symbol`,`side`) | Close Buy/Sell <simbol> | gabungan |
| `close_by` (+`symbol`) | Close by <simbol> | pasangan buy↔sell simbol itu, hanya akun hedging |
| `delete_all` / `delete_limit` / `delete_stop` / `delete_stop_limit` | hapus pending order | tipe order itu |

Simbol konteks = simbol baris yang diklik kanan (atau simbol chart aktif bila dibuka dari tombol "Bulk").

## Keputusan desain (review ringkas, lihat bagian Review rencana)
- **D1. Daftar tiket dikunci dari dialog.** Klien mengirim `tickets` yang tampil di dialog konfirmasi. Server menghitung ulang sasaran dari snapshot terbaru, lalu hanya mengeksekusi **irisan** keduanya. Tiket yang sudah hilang dilaporkan `SKIPPED (sudah tidak ada)`. Posisi baru yang muncul setelah dialog dibuka tidak pernah ikut tertutup. Untuk `close_profit`/`close_loss`, filter P/L dievaluasi ulang di server tepat sebelum tiap tiket dikirim; tiket yang berpindah tanda dilewati dengan alasan jelas.
- **D2. Idempotensi.** Klien membuat `bulk_id` (8 karakter, alfabet `ID_ALPHABET`) saat dialog dibuka. Tabel baru `bulk_runs` (bulk_id PK, account_id, action, params, tickets, created_at, status) dan `bulk_items` (bulk_id, ticket, client_id, status, reason). Kirim ulang `bulk_id` yang sama dengan isi sama → kembalikan run yang ada tanpa mengirim apa pun lagi. Isi berbeda → 409. Tiap tiket memakai `client_id` acak 8 karakter (batas comment MT5), dicatat di `bulk_items` **sebelum** submit.
- **D3. Berurutan.** Endpoint `POST /api/bulk` memvalidasi, membuat run, lalu menjalankan task asyncio per run: untuk tiap tiket → `submit_command` → tunggu status akhir perintah (FILLED/DONE/REJECTED/UNKNOWN, batas 20 dtk) → tiket berikutnya. Satu run aktif per akun (run kedua → 409 "Bulk lain masih berjalan"). Respons awal mengembalikan run (status RUNNING). Kemajuan dikirim lewat event WS `bulk` dan `GET /api/bulk/{bulk_id}`.
- **D4. Batas.** Maks 50 tiket per run (lebih → 422, minta pengguna mempersempit). Tiket dengan `UNKNOWN` menghentikan run (`STOPPED`, sisa `SKIPPED`), karena status broker tidak pasti; pengguna menyelesaikannya lewat resolve yang sudah ada.
- **D5. Kunci real tidak dilemahkan.** `trade_block_reason` dicek sekali di awal (gagal → 403, tidak ada run), lalu tetap dicek per tiket oleh `submit_command`. Bulk di akun real hanya jalan bila ketiga lapis kunci terbuka; dialog akun real memakai nada peringatan dan wajib mengetik jumlah tiket. Sesi AI tidak pernah menguji ini di akun real.
- **D6. Close by.** Jenis perintah baru `close_by` di `orders.py` (`{symbol, ticket, ticket_by}`, `TRADE_ACTION_CLOSE_BY`). Hanya bila `account_info().margin_mode == ACCOUNT_MARGIN_MODE_RETAIL_HEDGING` (worker menambah `margin_mode` ke snapshot akun; menu Close by disembunyikan bila bukan hedging; server menolak 422). Pemasangan berurutan: ambil buy dan sell tertua, close-by, baca ulang posisi simbol dari worker (bukan snapshot), ulangi sampai satu sisi habis. Rekonsiliasi `close_by`: berhasil bila salah satu tiket hilang dan volume yang lain berkurang sebesar volume yang lebih kecil (atau keduanya hilang). Sisa posisi satu sisi dibiarkan terbuka dan disebut di hasil.
- **D7. Order stop limit.** `_order` di worker memetakan tipe 6/7 menjadi `stop_limit` (sekarang `other`). Periksa pemakai `type` di frontend agar tidak rusak.
- **D8. Posisi milik bot DIKECUALIKAN** (keputusan pengguna 2026-11-11). Sasaran bulk tidak memuat posisi/order yang `owner` client_id-nya (comment `td:<cid>`) tercatat di `bot_commands` (baca saja lewat `BotStore.owner`). Server menerapkan pengecualian yang sama (tiket bot di `tickets` → SKIPPED "milik bot"). Dialog menyebut "N posisi milik bot tidak ikut". Close by juga hanya memasangkan posisi non-bot.

## API
- `POST /api/bulk` (CSRF) `{account_id, bulk_id, action, symbol?, side?, tickets:[int]}` → `{run, created}`.
- `GET /api/bulk/{bulk_id}` → run + items (status, reason, client_id, P/L terealisasi bila ada).
- Event WS `{type:"bulk", account_id, bulk_id, status, done, total}`.
- Jurnal: `registry.add_account_event(acc, "bulk", {bulk_id, action, total, ok, failed})` di akhir run (semua mode akun).

## Frontend
- `frontend/src/trading/bulk.ts`: fungsi murni `bulkTargets(action, positions, orders, {symbol, side})` + `summarize(targets)` (jumlah, simbol, total lot, perkiraan P/L = Σ profit+swap). Diuji Vitest.
- `BulkMenu.tsx`: menu dengan submenu, dibuka dari klik kanan baris/area tabel Posisi/Order, tombol "Bulk" di header tab, dan tekan lama 500 ms di HP (pakai pola long-press T10-1). Item tanpa sasaran tampil nonaktif dengan jumlah `(0)`, seperti MT5. Tiap item menampilkan jumlah sasaran.
- `BulkDialog.tsx` (pakai `ConfirmDialog`/`Modal`): ringkasan (jumlah, simbol, lot, perkiraan P/L berwarna, jumlah milik bot), daftar tiket bisa dilipat, tombol konfirmasi bernada sell. Setelah kirim, dialog berubah menjadi daftar hasil per tiket (berjalan → berhasil/gagal + alasan dari `status_text`). Tidak ada aksi tanpa klik konfirmasi; one-click trading **tidak** berlaku untuk bulk.
- Nonaktif saat replay trading, saat akun tidak bisa trading (`canTrade`), dan saat ada run berjalan.

## Lingkup
- Boleh diubah: `backend/tradedesk/{orders.py,worker.py,api.py,mt5gw.py}`, file baru `backend/tradedesk/bulk.py`, `backend/tests/fake_mt5.py`, tes baru `backend/tests/test_bulk.py`, `frontend/src/trading/*` (+ tes), `frontend/src/api.ts`, `docs/panduan-pengguna.md` + PDF-nya, file tugas ini.
- Tidak boleh: logika kunci real (`trade_block_reason`, saklar real), bots.py (hanya membaca `owner`, tidak mengubah), password/DB pengguna.

## Langkah
1. Backend `close_by` (orders: KINDS, validate, build_request, reconcile) + `margin_mode` snapshot + `stop_limit`; fake_mt5 mendukung CLOSE_BY dan margin_mode. Tes.
2. `bulk.py`: target, store (`bulk_runs`/`bulk_items`, migrasi idempoten), runner berurutan, batas, idempotensi. Endpoint + event WS + jurnal. Tes: irisan tiket, filter profit dievaluasi ulang, 50 batas, run ganda 409, bulk_id ulang, UNKNOWN menghentikan run, akun real diblokir (403, tanpa submit), posisi bot dikecualikan, close_by pasangan tidak sama volume, akun netting menolak close_by.
3. Frontend `bulk.ts` + menu + dialog + hasil. Tes Vitest (target tiap aksi, ringkasan P/L, dialog tidak mengirim tanpa klik, hasil per tiket, menu nonaktif saat replay).
4. `npm run build`, pytest, vitest.
5. Uji nyata DEMO saja: server dengan `TRADEDESK_DB=<file uji>` dan password uji sendiri, akun demo Exness hedge. Buka 4 posisi 0,01 (3 buy + 1 sell XAUUSD) + 2 pending (limit, stop). Uji: Close Losing, Close by XAUUSD, Delete Limit, Close All, kirim ulang bulk_id. Simpan screenshot ke `docs/tasks/t11-shots/`. Pastikan akhirnya tidak ada posisi/order uji tersisa.
6. Panduan pengguna (bagian Bulk Operations) + regenerasi PDF dengan cara yang sama seperti T10-2.
7. Isi Laporan, commit, `git push origin main`.

## Kriteria selesai
- [ ] `backend/.venv/Scripts/python -m pytest -q` lulus (termasuk `test_bulk.py`)
- [ ] `npm test` lulus (tes bulk baru) dan `npm run build` lulus
- [ ] Uji nyata demo langkah 5 lulus, DB uji terpisah, tanpa sisa posisi
- [ ] Panduan + PDF diperbarui
- [ ] Commit + push ke main
- [ ] Opus menjalankan `/review` atas diff (kode order) sebelum SELESAI

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode
- Rekonsiliasi `close_by` tidak bisa dibuat andal di fake_mt5 atau terminal nyata
- Perlu menyentuh kunci real atau akun non-demo

## Review rencana (Opus, ringkas)
Risiko utama dan penangkalnya: (1) menutup tiket yang tidak dilihat pengguna → D1 irisan tiket; (2) klik ganda / jaringan putus mengirim ulang → D2 bulk_id; (3) banjir order ke worker → D3 berurutan + satu run per akun + D4 batas 50; (4) status tidak pasti → UNKNOWN menghentikan run; (5) jalan pintas kunci real → D5 tetap lewat `submit_command`; (6) close-by di akun netting → D6 dicek margin_mode di server. Celah yang diterima: harga bisa berubah antara dialog dan eksekusi, jadi P/L di dialog hanya perkiraan (ditulis jelas di dialog).

## Laporan (diisi pelaksana)
Selesai langkah 1-7. Tes: pytest 986 lulus (23 baru di `test_bulk.py`), Vitest 659 lulus (14 baru di `bulk.test.tsx`), `npm run build` lulus.

**Backend:** `close_by` (orders.py: KINDS, validate, build_request `TRADE_ACTION_CLOSE_BY`, rekonsiliasi `_reconcile_close_by`), `margin_mode` di snapshot akun (`hedging/netting/exchange`), `stop_limit` di `_order` worker, perintah worker baru `GetPositions` (baca posisi langsung, dipakai close by), `bulk.py` (store `bulk_runs`/`bulk_items`, runner berurutan, recover saat start), `POST /api/bulk`, `GET /api/bulk/{id}`, jurnal `bulk`, event WS `bulk`. `_submit_command` menolak `close_by` bila bukan hedging (422). Tambahan kecil di luar daftar lingkup tetapi diperlukan D8: `api.py` menandai tiap posisi/order di snapshot dengan `bot: true/false` (lewat `BotStore.owner`, hanya baca) agar dialog bisa menyebut jumlah milik bot; `protocol.py` dan `supervisor.py` ikut diubah untuk `GetPositions`/`margin_mode`. bots.py tidak diubah.
**Frontend:** `trading/bulk.ts`, `BulkMenu.tsx`, `BulkDialog.tsx`, tombol Bulk + klik kanan + tekan lama di `TradeTabs`. Kemajuan dialog memakai polling `GET /bulk/{id}` tiap 500 ms (event WS `bulk` dikirim server tetapi belum dipakai UI). "Ubah" order dinonaktifkan untuk Stop Limit (tipe baru terbaca, dulu `other`).
**Uji nyata demo (server uji 8771, DB uji terpisah, password uji sendiri, akun exness-demo-1 hedging):** Close Losing dengan tiket sudah hilang/tidak lagi sesuai (dilewati), kirim ulang bulk_id (created=false, tanpa perintah baru; isi beda 409), Close by (pasangan buy-sell, sisa buy dibiarkan), Delete Limit, Close All + hapus order: semua lulus, akhirnya 0 posisi/0 order. UI (menu klik kanan, dialog, hasil per tiket) diperiksa di browser; screenshot di `docs/tasks/t11-shots/`.
**INSIDEN (wajib dibaca):** sebelum uji, exness-demo-1 sudah berisi 4 posisi buy XAUUSD 0,01 yang dibuka manual (comment kosong, ±25 menit sebelumnya, bukan dari TradeDesk). Skrip uji saya tidak memeriksa akun kosong dulu, sehingga Close by dan Close All ikut menutup keempatnya (akun DEMO, hasil ±+12 USD). Posisi uji milik saya sendiri semua tertutup. exness-demo-2 juga berisi 4 posisi lama; itu tidak saya sentuh. Server uji sudah dimatikan; server pengguna (port 8000) tidak disentuh.
**Sisa risiko:** (1) Close by di terminal nyata hanya diuji sekali dengan lot sama; sisa-volume diuji di fake_mt5/stub saja. (2) Bulk di akun real belum pernah dijalankan (sesuai aturan). (3) Uji HP (tekan lama) belum. (4) Event WS `bulk` belum dipakai UI. (5) Pengecualian bot memakai `bot_commands`; posisi yang dibuka bot lalu dibuka ulang oleh restart tanpa catatan tidak dikenali.

## Review (diisi perancang)
**LULUS** (Opus, 2026-11-11). Diff 7e91b57 dibaca; pytest 986 dan Vitest 659 lulus ulang. Pengaman sesuai rencana: irisan tiket D1, bulk_id D2, berurutan + satu run per akun + batas 50, UNKNOWN/BLOCKED menghentikan run, `trade_block_reason` di awal dan per tiket lewat `submit_command`, close_by ditolak di non-hedging (di bulk dan `/commands`), bot dikecualikan via `BotStore.owner`, akun real wajib ketik jumlah tiket. Tambahan di luar lingkup (penanda `bot` di snapshot, `GetPositions`) wajar dan hanya baca.
Catatan kecil (tidak memblokir): validasi `close_by` di `/commands` tidak memeriksa simbol/arah kedua tiket (MT5 yang menolak); UI memakai polling 500 ms, bukan event WS `bulk`; close_by sisa-volume baru teruji di fake_mt5.
Insiden uji: 4 posisi demo manual pengguna di exness-demo-1 ikut tertutup (demo, ±+12 USD). Pelajaran untuk uji nyata berikutnya: skrip wajib memastikan akun uji kosong atau memfilter tiket milik uji sebelum bulk.
Sisa (TODOS): uji HP tekan lama, close_by lot berbeda di terminal nyata.
