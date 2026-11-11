# Tugas: T11 Bulk Operations (tutup/hapus massal seperti MT5)

Status: SIAP (disetujui pengguna 2026-11-11)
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

## Review (diisi perancang)
