# Rencana Tahap 6 — Autostart (VPS nanti), lalu bot strategi demo

Status: DRAFT + eng review selesai (D1–D4 dijawab), menunggu persetujuan pengguna (2026-10-20). Jangan dibangun sebelum disetujui.
Dasar:
- docs/designs/tradedesk-foundation.md: tabel tahapan baris 6 ("EA & bot (ditunda) — dikerjakan setelah tahap 0–5 stabil"), CLAUDE.md baris 6 ("VPS + autostart (D2 Tahap 5), lalu EA & bot setelah tahap 0–5 stabil"), "Pengaman wajib" 3 (blokir akun real, foundation:76);
- docs/designs/tahap-5-plan.md: D2 (VPS ditunda ke Tahap 6), hasil G1 dan T9a;
- TODOS.md: "VPS Windows + autostart saat boot (Tahap 6)" (P2, "Jalankan `/cso` sebelum pindah");
- jawaban pengguna 2026-10-20 (sesi koordinator Tahap 6): VPS = **"Autostart dulu, VPS nanti"**; batas bot = **"Bot penuh di demo + rem"**; jenis bot = **"Strategi Python di backend"**.

## Tujuan
1. **Selalu hidup di PC ini:** server TradeDesk + terminal MT5 + `tailscale serve` jalan sendiri setelah boot/login, pulih sendiri bila mati, dan PC tidak tidur selama dipakai. Skrip pasang dibuat portabel supaya pindah ke VPS Windows nanti hanya "salin + jalankan skrip".
2. **Bot strategi Python (demo saja):** modul strategi di backend yang mengirim order sendiri ke akun **demo** lewat jalur order yang sama dengan panel order, dengan rem keras: lot maks, risiko per order, rugi harian maks, jumlah posisi maks, wajib SL, dan saklar mati global.

**Selesai bila:** PC di-restart → tanpa sentuhan, `https://<magicdns>` terbuka dari HP dan kedua akun demo HEALTHY dalam waktu yang terukur; satu bot contoh berjalan ≥ 1 hari pasar di akun demo, rem rugi harian dan saklar mati terbukti menghentikan bot (uji nyata), dan setiap percobaan bot ke akun non-demo ditolak (tes + log).

**Belum termasuk (keputusan pengguna):** sewa dan pindah ke VPS. Rencana hanya menyiapkan skrip pasang + daftar periksa pindah VPS (6C, dokumen saja). Akibatnya bot dan alert tetap berhenti saat PC mati atau listrik padam.

## Gerbang (prasyarat nyata, tidak boleh dianggap lulus tanpa uji)
| Gerbang | Isi | Siapa | Memblokir |
|---|---|---|---|
| **G1 — Uji HP fitur Tahap 5** | (a) pasang PWA ("Add to Home Screen") dari `https://<magicdns>`, buka dari ikon, matikan server → layar "Server tidak terjangkau", nyalakan → pulih; (b) cockpit di 375 px: baris akun, layar konfirmasi (boleh batal, tanpa kirim); (c) menu "Template ▾" dan bilah replay di 375 px; (d) bench banyak gambar terlihat: `?bench=500` sambil menggeser chart ke area yang penuh gambar, catat p95 (G1 Tahap 5 hanya 2 objek tergambar). | pengguna (HP Android + Tailscale) | mulai 6B (bot), karena saklar mati bot akan dipakai dari HP |
| **G2 — Restart nyata** | PC di-restart penuh (bukan tidur) setelah 6A terpasang; ukur waktu boot → HEALTHY dan boot → HTTPS 200 dari HP. | pengguna menekan restart; Sonnet/Opus mencatat log | 6A dianggap selesai |

Status uji HP sebelumnya, apa adanya: bench Tahap 3 dan Web Push Tahap 4 **LULUS** di G1 Tahap 5 (2026-10-19, tahap-5-plan.md "Hasil gerbang G1"), dengan catatan bench hanya 2 objek tergambar. PWA terpasang, cockpit, template, dan bilah replay di HP **BELUM DIUJI**. Tidak boleh diklaim teruji sampai G1 di atas dikerjakan pengguna.

## Hasil tahap sebelumnya yang dipakai ulang
- `run-tailscale.ps1` (HTTPS-only, batas waktu `tailscale serve` 20 dtk, `-DryRun`).
- Supervisor: restart worker berjeda + FAILED, cek identitas login/server, `trade_block_reason` (supervisor.py:278-292: akun non-demo selalu ditolak; `TRADEDESK_ALLOW_REAL` belum diimplementasikan sama sekali).
- `POST /api/commands` (api.py:671-701): idempoten per `client_id`, `validate` + `max_lot` per akun, `CommandStore`, rekonsiliasi, comment `td:<client_id>`, magic `TRADEDESK_MAGIC` (orders.py:38).
- `AlertEngine.on_bar` + `indicators.py` (RSI/SMA/EMA, bar tutup menurut jam broker, T5-10).
- `/api/calc` (lot dari risiko), snapshot posisi/akun, `/api/history`.
- Web Push (`push.py`) untuk kabar bot; backup harian (`backup.py`).

## Keputusan yang diusulkan

### 6A — Autostart dan "selalu hidup" di PC (portabel ke VPS)
1. **Skrip `backend/install-autostart.ps1`** (`-DryRun`, `-Uninstall`; dijalankan **pengguna** sebagai admin karena mengubah pengaturan Windows; Sonnet hanya membangun dan menguji `-DryRun`): membuat Scheduled Task "TradeDesk" pemicu **saat logon pengguna** (bukan service), jalankan `run-tailscale.ps1` dengan restart otomatis bila keluar (Task Scheduler "Restart on failure" tiap 1 menit, 999 kali), tanpa batas waktu eksekusi.
   Alasan bukan Windows Service/NSSM: terminal MT5 adalah aplikasi GUI dan paket `MetaTrader5` butuh terminal di sesi desktop yang sama; service berjalan di Session 0 tanpa desktop (lihat A1).
2. **Terminal MT5:** worker sudah memanggil `initialize(path, portable=True)` yang menyalakan terminal sendiri, jadi tidak perlu tugas terpisah. Login broker tetap lewat "Save password" terminal (aturan proyek).
3. **Tidak tidur:** skrip menyetel rencana daya AC: sleep = Never, hibernate = Never (`powercfg /change`), dan mencetak nilai lama supaya bisa dikembalikan dengan `-Uninstall`. Tidak menyentuh pengaturan keamanan (UAC, firewall, Defender).
4. **Pulih setelah reboot tanpa sentuhan (D1):** login otomatis Windows lewat Sysinternals Autologon (sandi terenkripsi LSA), lalu task kecil "TradeDesk-lock" (at logon) mengunci layar (`rundll32 user32.dll,LockWorkStation`) setelah task utama mulai. **Pengguna sendiri** yang memasang Autologon dan mengetik sandinya; skrip dan sesi AI tidak pernah menyentuh sandi Windows. `install-autostart.ps1` hanya memeriksa apakah autologon aktif dan memberi peringatan bila belum.
5. **Pengawas:** endpoint `GET /api/health` (tanpa login, hanya `ok` + jumlah akun HEALTHY, tanpa data akun) untuk skrip cek; Scheduled Task kedua "TradeDesk-watchdog" tiap 5 menit: bila `/api/health` gagal 3× berturut-turut → hentikan proses server lalu biarkan tugas utama menyalakan ulang; tulis ke `logs/watchdog.log`.
6. **Log server ke file** dengan cap waktu dan rotasi (temuan T9a: log tanpa cap waktu), `logs/server-YYYY-MM-DD.log`, simpan 14 hari.

### 6B — Bot strategi Python (demo saja)
1. **Proses:** bot berjalan di dalam proses supervisor/API (asyncio), bukan proses baru. Bot **tidak pernah** memanggil MT5 langsung; ia membuat perintah lewat fungsi bersama `submit_command(...)` hasil ekstraksi dari `create_command` (api.py:671) sehingga validasi, `max_lot`, `trade_block_reason`, idempotensi, dan rekonsiliasi persis sama dengan order manual.
2. **Identitas order bot:** `client_id = "bot-<bot_id>-<uuid8>"` (muat di comment `td:` batas 31 karakter, dicek tes), magic tetap `TRADEDESK_MAGIC`. Posisi bot dikenali dari perintah di `CommandStore` dengan prefiks itu, bukan dari comment broker saja.
3. **Antarmuka strategi:** `class Strategy: on_bar(ctx, bars) -> list[Intent]`; `Intent` = sisi, entry market, SL (wajib), TP (opsional), risiko % atau lot. Data bar dari jalur `on_bar` yang sama dengan alert indikator (bar tutup menurut jam broker). Satu strategi contoh disertakan (D4): SMA cross (cepat/lambat, SL/TP kelipatan ATR(14)), murni dan bisa diuji dengan deret bar sintetis.
4. **Rem (dicek di server sebelum setiap intent, urutan tetap):**
   1. saklar mati global `bot:kill` (registry setting) → tolak semua;
   2. akun bukan `demo` menurut `trade_mode` heartbeat → tolak, bot ditandai `BLOCKED_REAL`, tanpa pengecualian dan **tanpa** jalur `TRADEDESK_ALLOW_REAL`;
   3. bot berstatus selain `RUNNING` → tolak;
   4. intent tanpa SL → tolak;
   5. lot setelah pembulatan > lot maks bot (dan `max_lot` akun) → tolak;
   6. risiko $ order (jarak SL × nilai tick × lot) > batas risiko per order → tolak;
   7. posisi + order terbuka milik bot ≥ batas → tolak;
   8. rugi harian bot (realisasi hari ini menurut **hari server broker** + floating posisi bot) ≤ −batas → bot `HALTED_DAILY_LOSS` sampai hari broker berikutnya, Web Push dikirim.
   Bawaan rem (D3): lot maks 0,10; risiko per order 1% equity; rugi harian 3% equity; maks 3 posisi terbuka per bot; SL wajib. Semua bisa diubah per bot; nilai di luar batas keras (lot > `max_lot` akun, risiko > 5%, rugi harian > 10%) ditolak.
   Penolakan dicatat di `bot_events` dan tampil di UI; tidak ada percobaan ulang otomatis.
5. **Perintah tidak pasti:** bila perintah bot berakhir `UNKNOWN` atau tertahan `SENDING` (butuh konfirmasi pengguna, alur R3-5 Tahap 2; orders.py:411-446), bot `PAUSED_UNCERTAIN` sampai pengguna menyelesaikan perintah itu.
6. **Penyimpanan:** tabel `bots(id, strategy, account_id, symbol, tf, params JSON, limits JSON, state, updated_at)` dan `bot_events(id, bot_id, t, kind, detail JSON)`; status awal bot baru = `STOPPED`.
7. **UI:** tab "Bot" di panel samping: daftar bot, status, tombol Mulai/Jeda, batas, P/L hari ini, log kejadian; tombol merah **"Matikan semua bot"** di topbar (juga di HP). Mematikan bot **tidak** menutup posisi; tombol terpisah "Tutup posisi bot" dengan konfirmasi.
8. **Setelah restart server (D2 = lanjut sendiri):** bot `RUNNING` dilanjutkan otomatis hanya setelah (a) akunnya HEALTHY dan identitas cocok, (b) rekonsiliasi perintah saat start selesai, (c) tidak ada perintah bot `UNKNOWN`/`SENDING`, (d) rem 4.1–4.8 lolos. Bila salah satu gagal → `PAUSED` + Web Push. Bot `PAUSED`/`STOPPED`/`HALTED_*` tetap seperti sebelumnya. Kejadian "dilanjutkan setelah restart" dicatat di `bot_events`.

### 6C — Persiapan pindah VPS (dokumen saja)
`docs/vps-checklist.md`: spesifikasi minimum (berdasarkan RAM terukur PC saat 2 terminal jalan, diukur di T6-1), langkah salin `backend/` + `frontend/dist` + terminal portable, pemulihan DB dari backup, Tailscale, `install-autostart.ps1`, jalankan `/cso` sebelum pindah (TODOS). Tidak ada sewa atau pemasangan VPS di tahap ini.

## Struktur file
```
backend/
  install-autostart.ps1   (baru: task logon + watchdog + powercfg, -DryRun/-Uninstall)
  watchdog.ps1            (baru: cek /api/health)
  tradedesk/
    logging_setup.py      (baru: log file harian + rotasi)
    bots.py               (baru: BotStore, BotRunner, rem)
    strategies/__init__.py, sma_cross.py (baru: antarmuka + contoh)
    api.py                (+ submit_command bersama, /api/health, /api/bots*, kill switch)
  tests/ test_bots.py, test_bot_limits.py, test_submit_command.py, test_health.py, test_logging_setup.py
frontend/src/bots/ BotsTab.tsx, bots.ts (+ tes), App.tsx (tombol matikan semua)
docs/vps-checklist.md
```

## Risiko
- Login otomatis Windows menyimpan kredensial Windows di PC (R1).
- Bot yang salah logika bisa membuka banyak order demo dengan cepat: dibatasi rem 4.5–4.8 dan tidak ada retry.
- Satu proses server untuk API dan bot: bot yang macet (loop berat) memperlambat API. Mitigasi: `on_bar` strategi diberi batas waktu dan dijalankan di thread pool.
- Tetap di PC: listrik/internet rumah = titik gagal tunggal sampai VPS.

---

# Eng Review — Tahap 6 (/plan-eng-review, 2026-10-20)

Target: docs/designs/tahap-6-plan.md (rencana di atas).

## Scope record
- feature answers (2026-10-20, sebelum review, sesi koordinator): VPS = "Autostart dulu, VPS nanti"; bot = "Bot penuh di demo + rem"; jenis = "Strategi Python di backend".
- structure: Original arrangement (6A autostart → 6B bot → 6C dokumen). Rencana menyentuh ±14 file dan 3 komponen baru (autostart/watchdog, BotRunner, strategi). Susunan lebih kecil yang tetap memenuhi jawaban pengguna tidak ditemukan: ketiga bagian berbeda modul, dan 6C hanya dokumen. Pertanyaan struktur tidak diajukan terpisah; pengguna dapat menolaknya saat persetujuan.
- accepted scope: 6A + 6B + 6C seperti di atas; pending remedies: R1–R4 (D1–D4).

## Scope Challenge findings
- **S1** [P1] (confidence: 9/10) brief koordinator meminta "bench Tahap 3, Web Push Tahap 4, PWA Tahap 5" sebagai uji HP tertunda; tahap-5-plan.md "Hasil gerbang G1" mencatat bench dan Web Push **LULUS** 2026-10-19. Koreksi fakta tanpa pertanyaan: G1 Tahap 6 berisi bagian yang benar-benar belum diuji (PWA terpasang, cockpit, template, bilah replay di HP, bench banyak gambar terlihat).
- **S2** [P2] (confidence: 9/10) foundation:76 menyebut kunci ganda `TRADEDESK_ALLOW_REAL` + flag akun; kode tidak punya jalur itu (`grep ALLOW_REAL backend/tradedesk` kosong; supervisor.py:290 `if mode != "demo": return ...`). Untuk bot ini lebih aman. Rencana menegaskan bot tidak akan pernah memakai jalur itu walau kelak dibuat (rem 4.2).
- **S3** [P2] (confidence: 8/10) tabel tahapan foundation:138 masih "EA & bot (ditunda)"; CLAUDE.md sudah "VPS + autostart, lalu EA & bot". Setelah disetujui: samakan foundation dengan CLAUDE.md dan tandai VPS sebagai "nanti" (jawaban pengguna).
- Search check: tidak dijalankan (Aside tidak dicek; pengetahuan bawaan). [Layer 1] Task Scheduler "At log on" + "Restart on failure" adalah cara baku menjalankan aplikasi GUI saat boot di Windows; Windows Service tidak punya desktop interaktif (Session 0 isolation).

REALITY: premise-table finding 5 klaim; 4 terverifikasi (trade_block_reason supervisor.py:278-292, create_command api.py:671, TRADEDESK_MAGIC orders.py:38, G1 lulus tahap-5-plan.md:82-94); unverified=1 (MT5 tidak jalan dari Session 0 [pengetahuan umum, belum diuji di PC ini]) docs/designs/tahap-6-plan.md:39
REALITY: already-done pass tidak ada autostart/bot di repo; git log run-tailscale.ps1 terakhir a68e838 backend/run-tailscale.ps1:1
REALITY: surface-check pass `powercfg /change standby-timeout-ac`, `schtasks`/`Register-ScheduledTask` adalah perintah Windows bawaan; route baru (/api/health, /api/bots) belum ada dan ditandai baru docs/designs/tahap-6-plan.md:33
REALITY: binding-decisions finding foundation:138 "EA & bot (ditunda)" vs CLAUDE.md tahap 6; jawaban pengguna 2026-10-20 mengikat (S3) docs/designs/tradedesk-foundation.md:138
REALITY: numbers pass semua batas (1 menit restart, 5 menit watchdog, 14 hari log, nilai rem D3) adalah [estimated]; waktu boot → HEALTHY akan diukur di G2 docs/designs/tahap-6-plan.md:28
REALITY: deferred-asks pass brief koordinator: VPS (ditunda pengguna, 6C dokumen), bot demo-only (6B), uji HP (G1); tanpa issue tertaut docs/designs/tahap-6-plan.md:9
REALITY: pr-count pass tidak ada .gstack/ship-policy.json; proyek commit langsung ke main per tugas docs/designs/tahap-6-plan.md:1

## Section 1 — Architecture review
```
Boot ─► Windows auto-logon (D1) ─► Task "TradeDesk" (at logon, restart on failure)
          └─► run-tailscale.ps1 ─► tailscale serve (HTTPS) + python -m tradedesk.api
                                        ├ Supervisor ─► worker × akun ─► terminal MT5 (GUI, sesi desktop)
                                        ├ AlertEngine.on_bar ──┐
                                        └ BotRunner ◄──────────┘ (bar tutup)
                                             └─ rem 1..8 ─► submit_command() ─► trade_block_reason ─► worker.order_send
Task "TradeDesk-watchdog" (5 mnt) ─► GET /api/health ─► 3× gagal ─► hentikan server ─► task utama menyalakan ulang

State bot: STOPPED ─Mulai─► RUNNING ─Jeda─► PAUSED
                RUNNING ─rugi harian─► HALTED_DAILY_LOSS ─hari broker baru─► RUNNING
                RUNNING ─perintah tidak pasti─► PAUSED_UNCERTAIN ─diselesaikan─► RUNNING
                * ─akun non-demo─► BLOCKED_REAL (hanya bisa dihapus/diganti akun)
                * ─kill switch─► (semua intent ditolak; state tidak berubah)
```
- **A1** [P1] (confidence: 7/10) rencana 6A.1. Menjalankan server sebagai Windows Service (NSSM, saran TODOS "Task Scheduler/NSSM") akan membuat `mt5.initialize` gagal atau menyalakan terminal tanpa desktop. Disposisi: rencana memakai task "at logon" (sudah di 6A.1); bukti nyata di T6-1 dengan restart PC. Tanpa pertanyaan (perilaku tetap sama, hanya mekanisme).
- **A2** [P1] (confidence: 9/10) api.py:671-701 `create_command` memuat semua pengaman order di handler HTTP. Bot yang menyalin logika ini akan menyimpang. Disposisi: ekstrak `submit_command(acc_id, cid, kind, request)` yang dipakai handler dan bot; handler HTTP tetap sama perilakunya (regresi dilindungi tes lama `test_api_orders*`). Tanpa pertanyaan: implementasi wajib dari jawaban "Strategi Python di backend".
- **A3** [P1] (confidence: 8/10) setelah reboot tanpa login Windows, tidak ada yang berjalan. Lihat R1/D1.
- **A4** [P1] (confidence: 8/10) bot dan restart server: lihat R2/D2.
- **A5** [P2] (confidence: 7/10) `/api/health` tanpa login membocorkan status. Disposisi: hanya `{"ok": true, "healthy": n}`, tanpa id/login akun, dan hanya dari 127.0.0.1 (watchdog lokal); tes.


## Decision ledger

### R1: Login otomatis Windows setelah reboot
Finding: A3, P1, 8/10, rencana 6A.4, Opus
Plan baseline: belum ada; jawaban "Autostart dulu, VPS nanti" (2026-10-20)
Runtime evidence: tidak ada autostart di repo; task "at logon" butuh sesi login
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Setelah reboot | aplikasi mati sampai dijalankan manual | Windows login sendiri (Sysinternals Autologon, sandi terenkripsi LSA, dipasang pengguna), lalu layar langsung dikunci | aplikasi menunggu sampai pengguna login sendiri |
Question D1: D1 — Setelah PC restart (mis. Windows Update malam hari), apakah Windows boleh login otomatis? Rekomendasi A, karena tujuan tahap ini "jalan sendiri setelah restart".
Header: Autologon
Options:
A) Autologon + kunci layar (Recommended)
Pakai Sysinternals Autologon (sandi Windows disimpan terenkripsi LSA, pengguna yang mengetik sendiri), lalu layar langsung dikunci setelah login. Pulih tanpa sentuhan. Risiko: siapa pun yang memegang PC saat boot melihat desktop sebentar.
B) Tunggu login manual
Tidak ada kredensial Windows tersimpan. Setelah restart aplikasi baru jalan saat pengguna login.
State: approved
Actual answer: A "Autologon + kunci layar" (pengguna, 2026-10-20)
Accepted scope: 6A.4: pengguna memasang Autologon sendiri; task "TradeDesk-lock" mengunci layar saat logon; install-autostart.ps1 memeriksa dan memperingatkan bila autologon belum aktif; panduan di docs/autostart.md.
History: —

### R2: Bot setelah server/PC restart
Finding: A4, P1, 8/10, rencana 6B.8, Opus
Plan baseline: belum ada
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Bot setelah restart | — | bot RUNNING menjadi PAUSED, pengguna menekan Mulai (Web Push) | bot RUNNING lanjut sendiri bila rem belum tercapai dan tidak ada perintah tidak pasti |
Question D2: D2 — Setelah server atau PC restart, bot lanjut sendiri atau menunggu Anda? Rekomendasi A, karena restart bisa terjadi saat harga sudah jauh bergerak.
Header: Bot restart
Options:
A) Jeda, tunggu saya (Recommended)
Bot yang tadinya RUNNING jadi PAUSED; Web Push memberi tahu; pengguna menekan Mulai.
B) Lanjut sendiri
Bot RUNNING lanjut otomatis bila rem belum tercapai dan tidak ada perintah tidak pasti. Cocok untuk VPS nanti.
State: approved
Actual answer: B "Lanjut sendiri" (pengguna, 2026-10-20; bukan rekomendasi)
Accepted scope: 6B.8: lanjut otomatis hanya bila akun HEALTHY + identitas cocok, rekonsiliasi start selesai, tidak ada perintah bot UNKNOWN/SENDING, dan rem lolos; selain itu PAUSED + Web Push. Kejadian dicatat. Tes untuk tiap syarat.
History: —

### R3: Nilai bawaan rem bot
Finding: rencana 6B.4, P1, Opus
Comparison grid:
| Rem | A (bawaan ketat) | B |
|---|---|---|
| lot maks | 0,10 | wajib diisi per bot |
| risiko per order | 1% equity | wajib diisi |
| rugi harian | 3% equity → HALTED_DAILY_LOSS | wajib diisi |
| posisi terbuka maks | 3 per bot | wajib diisi |
Question D3: D3 — Nilai bawaan rem bot?
Header: Rem bot
Options:
A) Bawaan ketat (Recommended)
Lot maks 0,10; risiko per order 1% equity; rugi harian 3% → berhenti sampai hari broker berikutnya; maks 3 posisi; SL wajib.
B) Wajib isi sendiri
Tanpa bawaan; bot tidak bisa dimulai sebelum keempat batas diisi.
State: approved
Actual answer: A "Bawaan ketat" (pengguna, 2026-10-20)
Accepted scope: bawaan seperti kolom A; batas keras (risiko ≤ 5%, rugi harian ≤ 10%, lot ≤ max_lot akun); tes batas.
History: —

### R4: Strategi pertama
Finding: rencana 6B.3, P2, Opus
Comparison grid:
| Pilihan | A | B |
|---|---|---|
| Strategi awal | kerangka + contoh SMA cross (SL/TP kelipatan ATR) | kerangka + strategi pengguna |
Question D4: D4 — Strategi pertama untuk bot?
Header: Strategi
Options:
A) Contoh SMA cross (Recommended)
Kerangka + satu contoh sederhana untuk membuktikan alur dan rem di demo.
B) Strategi saya sendiri
Kerangka + strategi yang dijelaskan pengguna.
State: approved
Actual answer: A "Contoh SMA cross" (pengguna, 2026-10-20)
Accepted scope: strategies/sma_cross.py murni + tes; strategi pengguna menyusul sebagai tugas baru.
History: —

Catatan proses: D1–D4 dikirim dalam satu panggilan AskUserQuestion (empat pertanyaan terpisah yang tidak saling bergantung) agar pengguna menjawab sekali.

Approval readiness: PASS — R1 (D1 = A), R2 (D2 = B), R3 (D3 = A), R4 (D4 = A); koreksi tanpa pertanyaan: S1–S3, A1, A2, A5, Q1–Q4, P1.

## Section 2 — Code quality review
- **Q1** [P1] (confidence: 9/10) api.py:671-701: ekstraksi `submit_command` (A2) memakai helper di dalam `create_app` (`account`, `trade_settings`, `fresh_symbol_info`, `on_sup_event`). Disposisi: `submit_command` didefinisikan di dalam `create_app` dan disimpan di `st["submit_command"]` supaya BotRunner memakainya tanpa memindahkan helper; handler HTTP memetakan error ke HTTPException seperti sekarang; bot menerima exception bertipe. Implementasi A2, tanpa pertanyaan.
- **Q2** [P2] (confidence: 8/10) rem 4.8 "hari server broker": pakai offset broker dari registry (`save_offset`), bukan tanggal PC. Tes dengan offset +3 jam di batas tengah malam.
- **Q3** [P2] (confidence: 7/10) `client_id` bot `bot-<id>-<uuid8>` harus muat di batas comment `td:` (R3-3); id bot ≤ 8 karakter, tes panjang maksimum.
- **Q4** [P2] (confidence: 7/10) strategi melempar exception atau lambat: `on_bar` dibungkus try + batas waktu 2 dtk; 3 kegagalan berturut-turut → bot `PAUSED` dengan kejadian `strategy_error`.

## Section 3 — Test review
Kerangka: pytest (`backend/tests`, `fake_mt5.py`), Vitest (`frontend`).
```
CODE PATHS                                              USER FLOWS
[+] api.submit_command (ekstraksi)                       [+] Autostart setelah reboot
  ├─ [★★★ TESTED] handler HTTP lama — test_trade_api.py    ├─ [GAP][→E2E] restart PC → HTTPS 200 + 2 akun HEALTHY (G2, manual)
  ├─ [GAP] dipanggil bot: block / validasi / 409           ├─ [GAP][→E2E] server dibunuh → task menyalakan ulang (T6-1)
  └─ [GAP] regresi HTTP identik (CRITICAL)                 └─ [GAP] watchdog 3× gagal → hentikan server
[+] bots.BotRunner                                       [+] Bot di UI
  ├─ [GAP] rem 4.1..4.8 masing-masing tolak/izinkan        ├─ [GAP] Mulai/Jeda/Matikan semua (Vitest)
  ├─ [GAP] akun non-demo → BLOCKED_REAL, 0 perintah        ├─ [GAP] alasan tolak + P/L hari ini
  ├─ [GAP] rugi harian lintas tengah malam broker          └─ [GAP][→E2E] HP: Matikan semua bot (pengguna)
  ├─ [GAP] UNKNOWN/SENDING → PAUSED_UNCERTAIN
  ├─ [GAP] restart: 4 syarat lanjut (D2)
  ├─ [GAP] strategi error/lambat → PAUSED
  └─ [GAP] kill switch saat intent sedang diproses
[+] strategies.sma_cross                                 [+] Uji nyata demo
  └─ [GAP] silang naik/turun, ATR, data kurang             └─ [GAP][→E2E] bot ≥ 1 hari pasar, rem rugi harian dipicu
[+] /api/health — [GAP] hanya 127.0.0.1, tanpa data akun
[+] logging_setup — [GAP] rotasi 14 hari
COVERAGE: 1/24 jalur teruji | GAPS: 23 (5 E2E manual/pengguna)
```
Tes wajib (semuanya masuk tugas):
- test_submit_command.py — CRITICAL regresi: semua kasus `test_trade_api.py` tetap lulus tanpa diubah; bot memanggil fungsi yang sama dan mendapat exception bertipe. Value: protects=pengaman order sama untuk bot dan manual; fails_when=bot melewati trade_block_reason/validate; why_new=tes lama hanya lewat HTTP; seam=none; no_claim=MT5 nyata (fake_mt5).
- test_bot_limits.py — tabel satu baris per rem (tolak + izinkan); akun `real`/`contest` → 0 perintah. Value: protects=bot tidak pernah melewati rem; fails_when=urutan/kondisi rem diubah; why_new=belum ada; seam=none; no_claim=nilai tick broker nyata.
- test_bots.py — state machine, restart D2 (4 syarat), UNKNOWN → PAUSED_UNCERTAIN, strategi error, hari broker baru → RUNNING.
- test_sma_cross.py — sinyal murni dari bar sintetis.
- test_health.py, test_logging_setup.py; Vitest BotsTab.
- Uji nyata (T6-4): bot contoh di akun demo, rem rugi harian diset kecil agar terpicu, kill switch dari HP, restart server saat bot RUNNING.
Tests made obsolete: tidak ada.

## Section 4 — Performance review
- **P1** [P2] (confidence: 7/10) rem 4.8 menghitung realisasi hari ini; memanggil `history_deals_get` di setiap intent membebani worker. Disposisi: cache realisasi per bot, diperbarui saat perintah bot selesai dan tiap 60 dtk; floating dari snapshot posisi yang sudah ada.
- **P2** [P3] (confidence: 6/10, medium confidence) strategi di thread pool; skala yang diharapkan ≤ 5 bot.
- **P3** [P3] (confidence: 6/10, medium confidence) RAM PC dengan 2 terminal + server belum diukur; diukur di T6-1 untuk spesifikasi VPS (6C).

## Outside Voice
Dinonaktifkan (`codex_reviews` = disabled oleh pengguna). Tidak ada reviewer pengganti.

## Final planning decisions
TODOS.md: tidak ada TODO baru. Item "VPS Windows + autostart saat boot (Tahap 6)" diperbarui di T6-5: autostart masuk Tahap 6 (6A), sewa/pindah VPS tetap TODO (P2) dengan acuan docs/vps-checklist.md.

## NOT in scope
- Sewa dan pindah ke VPS: pilihan pengguna "VPS nanti" (6C hanya dokumen).
- EA MQL5: pengguna memilih strategi Python; order EA tidak bisa diblokir server TradeDesk.
- Bot di akun real dan jalur `TRADEDESK_ALLOW_REAL`: tetap tidak ada (aturan proyek).
- Backtest strategi di replay: belum diminta; kandidat tahap berikutnya.
- Strategi buatan pengguna: tugas baru setelah kerangka jadi (D4).
- Uji peta simbol lintas-broker: tetap sisa risiko di TODOS (satu bot = satu akun, tidak memakai peta).

## What already exists
- `create_command` → diekstrak jadi `submit_command`, dipakai ulang bot (A2/Q1).
- `trade_block_reason` → lapis blok demo untuk bot.
- `AlertEngine.on_bar` + `indicators.py` → sumber bar tutup untuk bot.
- `push.py` → kabar bot berhenti/jeda.
- `run-tailscale.ps1` → dipanggil task autostart apa adanya.
- `backup.py` → tabel bot ikut backup harian tanpa perubahan.

## Failure modes
| Jalur | Kegagalan nyata | Tes / penanganan | Terlihat? |
|---|---|---|---|
| Autostart | Windows Update reboot jam 3 pagi | autologon + task + G2 | ya, log + HEALTHY |
| Autostart | `tailscale serve` gagal (20 dtk) | run-tailscale keluar ≠ 0 → task restart tiap 1 mnt | ya, log |
| Autostart | terminal MT5 minta login ulang | NEEDS_LOGIN (sudah ada) → bot tidak lanjut (D2) | ya, badge + Web Push |
| Watchdog | server hang, proses hidup | 3× health gagal → bunuh → restart | ya, watchdog.log |
| Bot | strategi buka order beruntun | rem posisi maks + lot maks | ya, bot_events |
| Bot | rugi besar | HALTED_DAILY_LOSS + Web Push | ya |
| Bot | perintah tidak pasti | PAUSED_UNCERTAIN | ya |
| Bot | login terminal diganti ke akun real | cek identitas worker + BLOCKED_REAL | ya |
| Bot | restart saat RUNNING | 4 syarat D2 | ya, bot_events |
| Bot | strategi exception | 3× → PAUSED | ya |

Critical gaps: 0.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| 6A autostart/log/health | backend/*.ps1, backend/tradedesk (api, logging) | — |
| 6B bot | backend/tradedesk (api, bots, strategies), frontend/src | 6A (api.py) |
| 6C dokumen VPS | docs | 6A (ukuran RAM) |

Sequential implementation, no parallelization opportunity (aturan proyek: satu penulis kode; api.py disentuh 6A dan 6B).

## Implementation Tasks
Asumsi effort: fitur ~30x, tes ~50x (human ÷ CC).

- [ ] **T6-0 (P1, human: ~45 menit)** — pengguna — G1 uji HP (PWA terpasang + offline, cockpit 375 px, template, bilah replay, bench banyak gambar)
  - Surfaced by: S1
- [ ] **T6-1 (P1, human: ~1 hari / CC: ~40 menit)** — autostart — install-autostart.ps1 (+ lock task, watchdog, powercfg, -DryRun/-Uninstall), /api/health lokal, log file + rotasi, docs/autostart.md (panduan Autologon)
  - Surfaced by: A1, A3/D1, A5, temuan T9a (log tanpa cap waktu)
  - Files: backend/install-autostart.ps1, backend/watchdog.ps1, backend/tradedesk/{logging_setup,api}.py, tes, docs/autostart.md
  - Verify: pytest; `install-autostart.ps1 -DryRun`; pengguna menjalankan skrip lalu G2 (restart nyata), ukur boot → HEALTHY, catat RAM
- [ ] **T6-2 (P1, human: ~4 jam / CC: ~20 menit)** — order — ekstraksi `submit_command` tanpa perubahan perilaku HTTP (CRITICAL regresi); `/review` Opus wajib
  - Surfaced by: A2, Q1
  - Files: backend/tradedesk/api.py, backend/tests/test_submit_command.py
  - Verify: pytest (test_trade_api.py tidak diubah dan lulus)
- [ ] **T6-3 (P1, human: ~2 hari / CC: ~1,5 jam)** — bot — bots.py (store, runner, rem D3, restart D2), strategies/sma_cross.py, /api/bots*, kill switch, BotsTab + tombol Matikan semua; `/review` Opus wajib
  - Surfaced by: R2–R4, Q2–Q4, P1, Section 3
  - Files: backend/tradedesk/{bots,api}.py, backend/tradedesk/strategies/*, backend/tests/test_bot*.py, test_sma_cross.py, frontend/src/bots/*, frontend/src/App.tsx
  - Verify: pytest + npm test + build
- [ ] **T6-4 (P1, human: ~1 hari pasar)** — uji nyata demo: bot contoh ≥ 1 hari pasar, rem rugi harian dipicu, restart saat RUNNING, kill switch dari HP (pengguna), percobaan akun non-demo ditolak (tes)
- [ ] **T6-5 (P2, human: ~2 jam / CC: ~15 menit)** — docs/vps-checklist.md + perbarui TODOS, foundation:138 (S3), CLAUDE.md status

Urutan: T6-0 kapan saja tetapi wajib sebelum T6-4. T6-1 → G2 → T6-2 → T6-3 → T6-4 → T6-5.

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (jawaban pengguna; S1–S3 koreksi)
- Reality rows: 7/7 applicable rows emitted, 1 unverified premise
- Architecture Review: 5 issues found
- Code Quality Review: 4 issues found
- Test Review: diagram produced, 23 gaps identified
- Performance Review: 3 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 0 items proposed to user (1 item diperbarui di T6-5)
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex, disabled
- Parallelization: 3 langkah, 0 parallel / 3 sequential
- Lake Score: 3/4 (D2 memilih opsi tanpa rekomendasi; opsi itu diberi 4 syarat pengaman)

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (`codex-plan-review`, otomatis setelah eng review) | Independent 2nd opinion | 7 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 7 | ISSUES OPEN (PLAN) | 35 issues, 0 critical gaps (semua diputuskan; 23 celah tes masuk tugas) |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (`codex_reviews` dimatikan pengguna); tidak ada reviewer pengganti.
- **VERDICT:** belum ada review yang CLEAR; eng review required (issues_open = temuan dipetakan ke T6-0..T6-5, bukan keputusan terbuka). Implementasi menunggu persetujuan pengguna. Saran: `/plan-design-review` untuk tab Bot sebelum T6-3.

NO UNRESOLVED DECISIONS
