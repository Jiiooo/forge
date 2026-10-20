# Tugas: T6-3 bot strategi Python demo-only (rem, SMA cross, tab Bot)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Bot strategi berjalan di proses server, mengirim order **hanya** ke akun demo lewat `st["submit_command"]` (T6-2), dengan rem keras, saklar mati global, perilaku restart D2, satu strategi contoh SMA cross, dan tab "Bot" di UI. Acuan wajib: docs/designs/tahap-6-plan.md bagian 6B (termasuk koreksi 6B.2), R2 (D2 = lanjut sendiri dengan 4 syarat), R3 (D3 bawaan rem), R4 (D4), Q2–Q4, P1, Section 3 (daftar tes), Failure modes.

## Lingkup
- Boleh diubah/dibuat: `backend/tradedesk/bots.py` (baru), `backend/tradedesk/strategies/__init__.py`, `strategies/sma_cross.py` (baru), `backend/tradedesk/api.py` (route `/api/bots*`, kill switch, pasang BotRunner di lifespan, teruskan event bar/health/command ke BotRunner, **dan** perbaikan kosmetik baris kondisi 409 di `_submit_command` kembali ke dua baris dengan `\`), `backend/tests/test_bots.py`, `test_bot_limits.py`, `test_sma_cross.py` (baru), `frontend/src/bots/*` (baru), `frontend/src/App.tsx` + `App.css` (tab Bot + tombol "Matikan semua bot"), `frontend/src/api.ts` bila perlu, bagian "Laporan".
- TIDAK boleh disentuh: `orders.py`, `supervisor.py`, `worker.py`, `mt5gw.py`, `alerts.py` (boleh dibaca dan dipakai ulang lewat antarmukanya), tes lama.
- Kode order/akun: jalankan `/careful`. Tidak ada jalur ke akun non-demo, tidak ada `TRADEDESK_ALLOW_REAL`, tidak memanggil MT5 langsung, tidak mengirim order ke terminal nyata (uji nyata adalah T6-4 terpisah). Jangan sentuh server/DB pengguna.

## Rancangan yang mengikat
1. **Tabel** (pola store SQLite WAL yang ada, ikut backup): `bots(id TEXT PK [a-z0-9]{1,8}, strategy, account_id, symbol, tf, params JSON, limits JSON, state, state_reason, updated_at)`, `bot_commands(client_id PK, bot_id, created_at)`, `bot_events(id, bot_id, t, kind, detail JSON)`; event dibatasi (mis. simpan 2000 terbaru per bot).
2. **client_id bot**: 8 karakter acak `[a-z0-9]` (aturan CommandStore), dicatat di `bot_commands` **sebelum** `submit_command` dipanggil agar perintah yatim tidak ada; bila submit ditolak, baris tetap ada dengan kejadian `rejected`.
3. **State**: `STOPPED` (bawaan bot baru) → Mulai → `RUNNING`; `PAUSED` (Jeda / restart gagal syarat / strategi error 3×), `PAUSED_UNCERTAIN` (perintah bot `UNKNOWN` atau `SENDING` > 30 dtk), `HALTED_DAILY_LOSS` (otomatis `RUNNING` lagi saat hari server broker berganti), `BLOCKED_REAL` (akun bukan demo; hanya bisa dihapus). Diagram ada di rencana Section 1.
4. **Rem, urutan tetap, dicek di server sebelum setiap intent** (rencana 6B.4): kill switch `bot:kill` (registry setting) → akun demo menurut `trade_mode` heartbeat → state RUNNING → SL wajib → lot (dibulatkan ke volume_step, ≤ lot maks bot dan ≤ `max_lot` akun) → risiko $ per order ≤ % equity → posisi+order terbuka milik bot < batas → rugi harian (realisasi hari broker ini + floating posisi bot) > −batas. Bawaan D3: lot 0,10; risiko 1%; rugi harian 3%; posisi 3. Batas keras saat simpan: risiko ≤ 5%, rugi harian ≤ 10%, lot ≤ max_lot akun, posisi ≤ 10. Penolakan → `bot_events`, tanpa retry.
5. **Hari broker**: pakai offset broker yang tersimpan (`accounts.offset_s` di registry), bukan tanggal PC (Q2).
6. **Realisasi harian**: cache per bot, diperbarui saat perintah bot selesai dan tiap 60 dtk dari riwayat deal (jalur `/api/history` yang sudah ada); floating dari snapshot posisi yang sudah ada (P1). Deal/posisi bot = tiket yang tertaut ke `client_id` di `bot_commands`.
7. **Data bar**: bot butuh OHLC (ATR), sedangkan riwayat alert hanya menyimpan close. BotRunner memegang riwayat sendiri: berlangganan bar lewat mekanisme subscribe yang dipakai AlertEngine/Hub, muat riwayat awal dengan pola `set_history` di api.py (±baris 225–255), evaluasi hanya saat bar tutup menurut jam broker (pola `on_bar` alerts.py:494). Bila riwayat kurang dari kebutuhan strategi → tidak ada intent.
8. **Strategi**: `class Strategy` dengan `on_bar(ctx, bars) -> list[Intent]`; `Intent(side, sl, tp|None, risk_pct|lot)` hanya market. Dijalankan di thread pool dengan batas waktu 2 dtk; exception/timeout 3× berturut → `PAUSED` + `strategy_error` (Q4). `sma_cross`: params `fast`(9) `slow`(21) `atr`(14) `sl_atr`(1.5) `tp_atr`(3.0); silang naik → buy, silang turun → sell; satu sisi per bot (bila ada posisi berlawanan, tidak membuka baru; penutupan otomatis **tidak** di tugas ini).
9. **Restart (D2)**: saat start, bot yang tersimpan `RUNNING` dilanjutkan otomatis hanya bila: akun HEALTHY + identitas cocok, rekonsiliasi start supervisor selesai, tidak ada perintah bot `UNKNOWN`/`SENDING`, dan rem lolos. Selain itu → `PAUSED` + Web Push (`push.notify`) + kejadian `resume_blocked` dengan alasan. Berhasil → kejadian `resumed_after_restart`.
10. **Web Push**: kirim saat `HALTED_DAILY_LOSS`, `PAUSED_UNCERTAIN`, `BLOCKED_REAL`, `PAUSED` karena error/restart.
11. **API** (login + `require_csrf` untuk yang mengubah): `GET/POST /api/bots`, `PUT/DELETE /api/bots/{id}` (DELETE ditolak bila bot punya posisi terbuka), `POST /api/bots/{id}/start|pause`, `GET /api/bots/{id}/events`, `GET/PUT /api/bots/kill` (`{"killed": bool}`), `POST /api/bots/{id}/close-positions` (tutup posisi milik bot lewat `submit_command` kind close; butuh konfirmasi di UI). Membuat bot untuk akun non-demo ditolak 403.
12. **UI**: tab "Bot" di panel samping (daftar, state + alasan, Mulai/Jeda, ubah batas dengan nilai bawaan terisi, P/L hari ini, 50 kejadian terakhir), tombol merah "Matikan semua bot" di topbar dengan status menyala/mati (terlihat di 375 px). Mematikan **tidak** menutup posisi. Tombol "Tutup posisi bot" dengan dialog konfirmasi.

## Langkah
1. Baca rencana 6B + bagian yang dirujuk, api.py (submit_command, lifespan, on_sup_event, Hub subscribe, set_history), alerts.py (on_bar, subscribe), orders.py (status, magic), registry.py (setting, offset).
2. `strategies/` + `test_sma_cross.py` lebih dulu (murni).
3. `bots.py` (store + runner + rem) + `test_bot_limits.py` (tabel satu baris per rem: tolak dan izinkan; akun `real` dan `contest` → 0 perintah, `BLOCKED_REAL`) + `test_bots.py` (state machine, restart 4 syarat masing-masing, UNKNOWN/SENDING → PAUSED_UNCERTAIN, strategi error/timeout, rugi harian melewati tengah malam broker dengan offset +3 jam, kill switch saat intent diproses, hari broker baru → RUNNING).
4. API + pemasangan di lifespan + tes route (CSRF, 403 non-demo, DELETE ditolak dengan posisi).
5. Frontend + Vitest (BotsTab: tombol, tampil alasan; Matikan semua).
6. Jalankan semua tes + `npm run build`.

## Kriteria selesai
- [ ] `backend/.venv/Scripts/python -m pytest -q` lulus (sebelum 410, sesudah dicatat); tes lama tidak diubah
- [ ] `npm test` dan `npm run build` lulus
- [ ] Semua tes di rencana Section 3 untuk bot ada (sebutkan nama tes per baris diagram di Laporan)
- [ ] Tidak ada perubahan di file terlarang (`git diff --stat` di Laporan)
- [ ] Commit hanya file di lingkup, diakhiri baris Co-Authored-By sesuai pengingat sistem

## Berhenti dan lapor bila
- Butuh mengubah supervisor/worker/orders/alerts atau perilaku `submit_command`
- Rancangan di atas bertentangan dengan kode (mis. tidak ada cara aman berlangganan bar OHLC tanpa mengubah alerts.py)
- Butuh keputusan pengguna

## Laporan (diisi pelaksana)

## Review (diisi perancang)
