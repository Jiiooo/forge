# Tugas: T6-4 uji nyata bot di akun demo

Status: SIAP (langkah pengguna + pemeriksaan Opus)
Perancang: Opus · Pelaksana: pengguna (UI/HP) + Opus (memeriksa DB, log, dan event)

## Tujuan
Membuktikan dengan MT5 demo nyata bahwa bot contoh SMA cross mengirim order lewat jalur yang sama dengan panel order, bahwa rem dan saklar mati menghentikan bot, dan bahwa restart server mengikuti D2. Acuan: docs/designs/tahap-6-plan.md T6-4, "Selesai bila", G1.

## Aturan
- Hanya akun demo `exness-demo-1` / `exness-demo-2` (`trade_mode: demo`). Tidak ada akun real.
- Uji memakai server pengguna sendiri, yang dinaikkan task autostart, karena login aplikasi butuh password pengguna. Opus hanya membaca DB (`backend/data/tradedesk.db`, read-only), log `logs/server-*.log`, dan `GET /api/health`; Opus tidak membuat bot atau order.
- Bot boleh membuka order demo sungguhan. Lot kecil (lihat langkah 2).

## Langkah
| # | Siapa | Langkah | Bukti yang dicatat |
|---|---|---|---|
| 0 | pengguna | Muat kode baru: Task Scheduler → task **TradeDesk** → End, lalu Run (frontend sudah di-build 18:12). Tunggu badge kedua akun HEALTHY. | Opus: waktu start proses di log, health `healthy: 2` |
| 1 | pengguna | Buka aplikasi di PC → tab **Bot**. Pastikan tombol merah "Matikan semua bot" terlihat di topbar. | screenshot / jawaban YA |
| 2 | pengguna | Buat bot: strategi `sma_cross`, akun `exness-demo-1`, simbol yang ramai saat itu (mis. BTCUSD bila akhir pekan, EURUSD bila hari kerja), TF **M1**, params `fast 3`, `slow 8` (supaya cepat silang). Batas: lot maks 0,01; risiko 0,1%; rugi harian **0,3%**; posisi maks 1. Tekan **Mulai**. | Opus: baris `bots` RUNNING, event `started` |
| 3 | Opus | Tunggu silang pertama (biasanya < 30 menit di M1). Periksa event `order_sent` → perintah di `commands` FILLED, comment `td:<client_id>`, posisi muncul di panel Posisi dengan SL/TP. | client_id, tiket, lot, SL/TP |
| 4 | pengguna | Saat posisi terbuka: tekan **Matikan semua bot** (dari HP bila bisa; bagian G1). Biarkan ±5 menit. | Opus: event `rejected` kode `kill` bila ada silang; tidak ada order baru; posisi tetap ada |
| 5 | pengguna | Matikan lagi saklar. Restart server (End + Run task TradeDesk) saat bot RUNNING. | Opus: event `resumed_after_restart` atau `resume_blocked` + alasan; Web Push bila jeda |
| 6 | Opus | Rugi harian: dengan batas 0,3%, posisi yang kena SL atau floating minus memicu `HALTED_DAILY_LOSS` + Web Push. Bila belum terpicu dalam 1 hari pasar, catat "belum terpicu" (jangan dipaksa). | event `halted_daily_loss`, nilai pnl |
| 7 | pengguna | Tekan **Tutup posisi bot** (dengan konfirmasi) bila masih ada posisi. | perintah close FILLED |
| 8 | pengguna | Biarkan bot jalan sampai ≥ 1 hari pasar (boleh dengan PC tetap menyala), lalu **Jeda**. | Opus: ringkasan event, jumlah order, P/L |
| 9 | Opus | Akun non-demo: dibuktikan lewat tes (`test_rem2_*`, `test_route_buat_bot_akun_non_demo_403`), tidak diuji nyata karena tidak ada akun real. | nama tes + hasil pytest |
| 10 | pengguna | Opsional G1: lihat tab Bot dan tombol Matikan semua di HP 375 px. | jawaban YA/TIDAK |

## Kriteria selesai
- [ ] Langkah 0–8 tercatat di bagian "Hasil" dengan bukti; yang tidak terjadi ditulis BELUM, bukan LULUS
- [ ] Tidak ada order ke akun selain demo (cek `commands.account_id`)
- [ ] Temuan bug → tugas perbaikan terpisah

## Hasil (diisi Opus)
Uji dijalankan Opus lewat browser pane atas permintaan pengguna. Pengguna sendiri memberi password aplikasi di chat untuk server lokal dan akan menggantinya.

| # | Hasil | Bukti |
|---|---|---|
| 0 | LULUS dengan temuan | "End" task tidak menghentikan proses python (lihat t6-1 temuan 18:38); Opus `taskkill /T` + Start-ScheduledTask; server baru 18:38:38, `healthy: 2`, `/api/bots` ada |
| 1 | LULUS | tab Bot + tombol saklar di topbar terlihat (PC, 1024 px). Kondisi awal: saklar mati **aktif** ("Bot MATI") |
| 2 | LULUS dengan catatan | bot `wortlf` sma_cross XAUUSD M1 di **exness-demo-2** (bukan demo-1, mengikuti akun yang terbuka), params bawaan 9/21 (UI tidak menyediakan ubah params). Batas: lot 0,01; risiko 0,5%; rugi harian 1%; posisi 1 (risiko 0,1% tidak cukup untuk SL ATR XAUUSD dengan equity 999,81). Daftar bot di UI baru muncul ±5 dtk setelah "Buat bot" (polling) |
| 3a | Jalur LULUS, broker menolak | 18:57 order_sent BUY 0,01, risiko $2,55 → perintah `ki9n7ph1` REJECTED retcode 10004 requote (deviation akun 10 point vs spread 168). Tanpa retry (sesuai rancangan) |
| 3b | **LULUS** | order_sent SELL 0,01, risiko $2,89, SL 4122,53 / TP 4113,36 → `x26f1j52` **FILLED** 10009, order 5286919815 |
Temuan → T6-4a: SL/TP tidak dibulatkan ke digits; tidak ada UI untuk deviation/max_lot. Deviation demo-2 diubah 10 → 200 atas pilihan pengguna (lewat API, `max_lot` 1 dan `one_click` false tetap).
| 3c | LULUS (rem) | posisi SELL tertutup sendiri, realisasi hari ini +$6,16; sinyal BUY berikutnya ditolak `lot_min` (risiko 0,5% ±$5 < risiko 0,01 lot dengan SL 1,5×ATR). **Temuan:** ukuran order memakai `params.risk_pct` strategi (0,5), bukan `limits.risk_pct`, dan params tidak bisa diubah dari UI; menaikkan batas risiko ke 1% tidak mengubah ukuran |
| 4 | SEBAGIAN | saklar mati dinyalakan dari PC (event `kill_on`); belum ada sinyal selama saklar aktif, jadi penolakan kode `kill` dengan intent nyata BELUM terlihat (teruji di `test_rem1_kill_switch`). Dari HP: BELUM |
| 5a | **LULUS** | restart 19:27:25 dengan saklar aktif → server `healthy: 2` 19:27:31 → `resume_blocked` "Saklar mati global aktif", bot PAUSED, 0 order |
| 5b | **LULUS** | saklar off + Mulai → restart 19:28:46 → `healthy: 2` 19:28:51 → `resumed_after_restart`, bot RUNNING |
Server kini memuat d526da2 (T6-4a). pytest 510 lulus, build ulang frontend 19:2x.
| 3d | **LULUS** | sebelum restart 20:08: order_sent SELL 0,01 risiko $5,02 → `fgxfcjne` **FILLED** 10009, order 5287398135; request membawa SL 4121.926 / TP 4106.134 (dibulatkan, T6-4a) dan deviation 200 |
| 5c | **GAGAL (rancangan)** | restart 20:08:32 (memuat T6-4b e1b0b5e) dengan 1 posisi terbuka dan batas posisi 1 → `resume_blocked` "Posisi terbuka sudah mencapai batas", bot PAUSED. Posisi penuh adalah keadaan normal, bukan alasan menjeda → T6-4c. Opus menekan Mulai lagi 20:09 (RUNNING, params kini tanpa risk_pct) |
| 5d | **LULUS** | memuat c17e1c8 (T6-4c): restart 20:15:14 dengan 1 posisi bot terbuka (SELL 5287398135, batas 1) → `healthy: 2` 20:15:19 → `resumed_after_restart`, RUNNING |
| 8 | BERJALAN | uji 1 hari pasar dimulai 2026-10-20 20:16 (bot `wortlf` RUNNING, saklar off, batas lot 0,01 / risiko 1% / rugi harian 2% / posisi 1). Diperiksa setelah pengguna mengabari |
| 4b, 6, 7, 10 | TERTUNDA | saklar mati dari HP, penolakan `kill` dengan intent nyata, rem rugi harian, tombol Tutup posisi bot, tampilan HP: menunggu pengguna setelah uji 1 hari (instruksi pengguna 2026-10-20 lewat sesi koordinator: "tinggalkan dulu karena harus menunggu pantauan") |
