# Tugas: T6-3 bot strategi Python demo-only (rem, SMA cross, tab Bot)

Status: SELESAI (menunggu review Opus)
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

Hasil: pytest **506 lulus** (sebelum 410; +16 `test_sma_cross`, +26 `test_bot_limits`, +54 `test_bots` = 96 tes baru; 410 lama tidak diubah). `npm test` 254 lulus (+8 `BotsTab.test.tsx`), `npm run build` lulus, `tsc --noEmit` bersih. Satu kali `npm test` sempat 1 gagal saat dijalankan bersamaan dengan pytest (beban CPU, tes tidak teridentifikasi); dua kali ulang sendirian 254/254 lulus.

`git diff --stat` (file tersentuh): `backend/tradedesk/api.py` (+88/−1; baris 409 `_submit_command` dikembalikan jadi dua baris dengan `\`), `frontend/src/App.css`, `App.tsx`, `api.ts`; baru: `backend/tradedesk/bots.py`, `strategies/__init__.py`, `strategies/sma_cross.py`, `backend/tests/test_bots.py`, `test_bot_limits.py`, `test_sma_cross.py`, `frontend/src/bots/{BotsTab,KillSwitch}.tsx`, `BotsTab.test.tsx`. Tidak menyentuh supervisor/worker/orders/alerts/mt5gw/push dan tes lama.

Pemetaan Section 3 → nama tes:
- rem 4.1–4.8 tolak/izinkan: `test_bot_limits.py::test_rem1_kill_switch`, `test_rem2_*`, `test_rem3_state_bukan_running_ditolak`, `test_rem4_*`, `test_rem5_*`, `test_rem6_*`, `test_rem7_*`, `test_rem8_*`, `test_urutan_rem_tetap_kill_sebelum_demo`
- akun non-demo → BLOCKED_REAL, 0 perintah: `test_rem2_akun_non_demo_nol_perintah_blocked_real[real1|cont1]`, `test_create_akun_non_demo_403_dan_batas_keras`, `test_route_buat_bot_akun_non_demo_403`, `test_tick_akun_jadi_real_blocked_real_dan_hanya_hapus`
- rugi harian lintas tengah malam broker (offset +3 jam): `test_hari_broker_offset_plus_3_jam`, `test_rugi_harian_reset_lintas_tengah_malam_broker` (HALTED → RUNNING saat hari broker berganti)
- UNKNOWN/SENDING → PAUSED_UNCERTAIN: `test_unknown_membuat_paused_uncertain_lalu_pulih`, `test_sending_lebih_30_detik_paused_uncertain_tapi_baru_tidak`
- restart D2, 4 syarat: `test_restart_semua_syarat_terpenuhi_lanjut_otomatis`, `test_restart_syarat_a_*` (menunggu, batas waktu, identitas), `test_restart_syarat_b_rekonsiliasi_belum_selesai_menunggu`, `test_restart_syarat_c_*` (UNKNOWN, SENDING), `test_restart_syarat_d_*` (kill, rugi harian), `test_restart_bot_paused_stopped_halted_tetap`, `test_restart_akun_berubah_jadi_real_blocked`
- strategi error/lambat → PAUSED: `test_strategi_error_atau_lambat_3x_paused[error|slow]`, `test_sukses_mengatur_ulang_hitungan_gagal`
- kill switch saat intent diproses: `test_kill_switch_saat_intent_diproses` (saklar dinyalakan di tengah `calc_risk`; 0 submit, state tidak berubah)
- submit_command dipanggil bot / ditolak: `test_submit_ditolak_baris_tetap_ada_dan_kejadian_rejected`, `test_client_id_bot_8_karakter_dan_dicatat_sebelum_submit`, `test_integrasi_intent_lewat_submit_command_sampai_fake_mt5` (bot → rem → `submit_command` asli → worker → FakeMT5)
- SMA cross: `test_sma_cross.py` (silang naik/turun, ATR, data kurang, sisi berlawanan, parameter)
- route: `test_route_bot_wajib_sesi`, `test_route_bot_mengubah_wajib_csrf`, `test_route_buat_mulai_jeda_event_hapus`, `test_route_kill_switch`, `test_route_delete_ditolak_bila_ada_posisi_terbuka`
- Vitest: `BotsTab.test.tsx` (state+alasan+P/L, Mulai/Jeda, galat server, batas terisi bawaan, konfirmasi Tutup posisi bot, bot baru, Matikan semua bot)

Keputusan implementasi / hal yang perlu dilihat reviewer:
1. **Kepemilikan posisi** dikenali lewat `bot_commands` + tabel `commands` (tiket order/deal/position) **atau** comment `td:<client_id>` pada posisi/order snapshot. Jalur normal `outcome_from_result` tidak mengisi `position_ticket`, jadi comment menjadi penentu utama (akun hedging; akun netting belum diuji).
2. **Syarat (b) rekonsiliasi start**: tidak ada sinyal "selesai" dari supervisor, jadi dipakai proksi: akun tidak punya perintah `QUEUED`/`SENDING` (milik siapa pun). (c) tambahan: perintah bot `UNKNOWN`/`SENDING`. Syarat belum terpenuhi (akun belum HEALTHY, rekonsiliasi berjalan) → **menunggu** sampai `resume_wait_s` (120 dtk) lalu PAUSED + Push; kegagalan pasti (IDENTITY_MISMATCH/NEEDS_LOGIN/FAILED, UNKNOWN, kill, rugi harian, posisi penuh) → PAUSED seketika. "Rem lolos" untuk resume = kill, demo, rugi harian, posisi < batas (rem SL/lot/risiko spesifik-intent tidak relevan).
3. Bot `RUNNING` di DB saat start tetap tertulis RUNNING dengan alasan "Menunggu syarat lanjut setelah restart" dan masuk `resuming` (tak mengevaluasi bar, tak mengirim intent) sampai lolos.
4. **Web Push**: `compose()` di push.py (di luar lingkup) memakai `kind` sebagai judul dan body kosong untuk jenis tak dikenal. Jadi `kind` yang dikirim berisi kalimat lengkap ("Bot abc123 (XAUUSD): batas rugi harian tercapai…"). Saran tugas lanjutan: tambahkan cabang `bot` di `compose()`.
5. **UI**: `.side` hanya punya Watchlist/OrderPanel, jadi "tab Bot" dibuat sebagai tab di panel samping (Watchlist | Bot) dari `App.tsx`; tombol "Matikan semua bot" dibungkus `div.topwrap` di samping `<Topbar>` tanpa mengubah `Topbar.tsx` (di luar lingkup). Daftar bot di-poll 5 dtk (tanpa event WS baru). **Belum diverifikasi visual di 375 px / browser** (butuh server + password uji; tidak dijalankan di sesi ini). Perlu dicek di T6-4.
6. Timeout strategi 2 dtk memakai `wait_for` pada thread pool: thread yang lambat tidak bisa dibunuh (hanya hasilnya diabaikan); batas 4 thread, skala ≤ 5 bot.
7. Bar yang terlewat (gap) membuang riwayat bot dan memuat ulang tanpa evaluasi (pola alerts.py). `max_lot` akun dibaca dari `trade_settings` saat membuat/ubah batas dan saat tiap intent.
8. `POST /api/bots` mengembalikan `{"bot": ...}`; `GET /api/bots` mengembalikan `{"bots", "killed", "defaults"}`.
9. `bot_commands` dipertahankan saat bot dihapus (jejak audit); `bot_events` ikut dihapus. Hapus bot ditolak 409 bila ada posisi/order terbuka atau perintah dalam perjalanan (kecuali `BLOCKED_REAL`).

Perbaikan pasca-review (`_owned_rows`): baris perintah bot kini diambil berdasarkan `client_id` dari `bot_commands` (query IN per 400 id lewat `CommandStore._query`, orders.py tidak diubah), bukan 500 perintah terbaru akun. Tes regresi `test_bot_limits.py::test_posisi_bot_lama_tetap_terhitung_walau_ada_500_perintah_lain_yang_lebih_baru` (gagal sebelum, lulus sesudah). pytest penuh lulus.

## Review (diisi perancang)
Opus, 2026-10-20: **DITERIMA** (8beaff8 + f6529da). Skill `/review` berhenti di Step 1 karena proyek commit langsung ke `main`, jadi review dilakukan manual atas commit, fokus kode order.
- Diperiksa: `_brake` (bots.py:381-449) urutan rem 1..8 sesuai rencana; akun non-demo diblokir dua lapis (rem 2 + `trade_block_reason` di `submit_command`); cek ulang kill/state tepat sebelum submit; `client_id` dicatat di `bot_commands` sebelum submit; tidak ada retry; tidak ada pemanggilan MT5 langsung; file terlarang tidak berubah. pytest 507 lulus (diulang sendiri).
- Temuan diperbaiki: [P2] `_owned_rows` hanya membaca 500 perintah terbaru akun → posisi bot lama hilang dari rem posisi/rugi harian. Diperbaiki f6529da (query per `client_id`) + tes regresi `test_posisi_bot_lama_tetap_terhitung_*`.
- Catatan kecil (bukan blocker): `bots.py` memakai `CommandStore._query` (privat); kepemilikan posisi bergantung pada comment `td:` karena `position_ticket` tidak terisi (akun netting belum diuji); judul Web Push memakai kalimat penuh sampai `push.compose` punya cabang `bot`.
- Belum teruji nyata: tampilan tab Bot dan tombol Matikan semua di browser/375 px, dan semua perilaku dengan MT5 demo nyata → T6-4.
