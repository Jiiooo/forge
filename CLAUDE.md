# Forge (dulu TradeDesk) — Ringkasan Proyek

Aplikasi trading pribadi bernama Forge (repo `Jiiooo/tradedesk` sampai pengguna menggantinya di GitHub, folder lokal `trading-app`): chart selengkap TradingView (atau lebih) + trading manual ke **beberapa akun MT5** (Exness dan broker MT5 lain), dibuka dari **browser PC dan HP**. Satu pengguna, banyak akun.

## Dokumen acuan (urutan otoritas)
1. **[docs/designs/tradedesk-foundation.md](docs/designs/tradedesk-foundation.md)**: dokumen desain APPROVED (office-hours) + laporan `/plan-eng-review` Tahap 0 + 1a di bagian akhir (keputusan D2–D7, tugas T1–T8, rencana tes). **Tabel tahapan di dokumen ini otoritatif.**
2. [TODOS.md](TODOS.md): pekerjaan tertunda (catatan reviewer untuk review Tahap 2 dan 3).
3. [mockup/index.html](mockup/index.html): acuan tampilan dan perilaku (±80 alat gambar + submenu, replay, panel order, tampilan HP, halaman "Rencana"). Data simulasi; mesin chart mockup hanya peraga, aplikasi nyata memakai KLineChart. Jalankan dengan `python -m http.server 8765 --directory mockup` (`.claude/launch.json`).

4. Untuk pengguna: [docs/panduan-pengguna.md](docs/panduan-pengguna.md) (cara memakai semua fitur + pemecahan masalah) dan [docs/instalasi-laptop-baru.md](docs/instalasi-laptop-baru.md) (pasang dari nol di laptop Windows lain, pindah data, update). Perbarui keduanya bila UI, skrip, atau perintah berubah.

## Status saat ini
- Tahap 0, 1a, 1b selesai. **Tahap 2 (trading manual) selesai dan lulus uji nyata di 2 akun demo** (2026-10-17). Rencana, review, dan hasil uji ada di [docs/designs/tahap-2-plan.md](docs/designs/tahap-2-plan.md). Uji nyata ulang: `scripts/tahap2_check.py`.
- **Tahap 3 dan 4 selesai di PC** (Tahap 4: replay + replay trading + alert server + Web Push, uji nyata T6 2026-10-19). Rencana, review, dan hasil uji ada di [docs/designs/tahap-4-plan.md](docs/designs/tahap-4-plan.md).
- **Tahap 5 selesai di PC (2026-10-20)**: HTTPS-only lewat Tailscale, PWA, backup harian, template gambar, volume profile tick, alert gambar/indikator, risk cockpit multi-akun (uji nyata 2 akun demo Exness). Gerbang G1 (uji HP fisik) lulus. G2/T7 (broker kedua) **dilewati atas pilihan pengguna**, jadi peta simbol lintas-broker belum teruji (sisa risiko di TODOS). Rencana, review, dan hasil uji ada di [docs/designs/tahap-5-plan.md](docs/designs/tahap-5-plan.md). Temuan alert indikator T9a #4 selesai di T5-10 (jam broker Exness ±4,7 dtk lebih cepat dari PC). Masih terbuka: uji HP fitur baru (PWA install, cockpit, template) sebagai tugas pengguna.
- **Tahap 6 (2026-10-20)**: autostart PC (T6-1) dan bot demo-only (T6-2..T6-4c) selesai di PC; T6-4 uji 1 hari masih berjalan. Uji HP (PWA, cockpit, template), uji tutup posisi bot, dan rugi harian masih tertunda. VPS ditunda pengguna (docs/vps-checklist.md). Rencana: docs/designs/tahap-6-plan.md.
- **Tahap 7 selesai di PC (2026-10-28)**: tambah/hapus akun dari UI (uji nyata akun demo ke-3), trading real dengan kunci tiga lapis (belum pernah dipakai; order real pertama oleh pengguna setelah `/cso --code` penuh), 38 indikator MT5 cocok CSV emas MT5 (`tools/mql5/TDExportIndicators.mq5`, `frontend/src/indicators/mt5/`), indikator Pine lewat PineTS 0.13.1 (AGPL-3.0, `THIRD_PARTY_NOTICES.md`) di iframe sandbox (`frontend/src/pine/`, isolasi terbukti di HTTPS PC). Tertunda (TODOS): uji HP Pine (loop, isolasi, waktu), pembanding TradingView. Rencana: docs/designs/tahap-7-plan.md, tugas docs/tasks/t7*.
- **Tahap 8 selesai di PC (2026-11-06)**: alert dan bot server memakai 38 indikator MT5. `backend/forge/mt5ind/` (port Python, lulus CSV emas 1e-9; skema dari `shared/mt5_specs.json` via `npm run export-specs`), `bar_history.py` (riwayat bar bersama, simpan 5000, jendela MT5/bot 2000), alert MT5 4 op di executor 5 dtk (uji nyata demo lulus), strategi bot `indicator_rules` (maks 2 kondisi AND per sisi, niat close, `POST /api/bots/preview`) + UI. Tertunda (TODOS): uji bot nyata oleh pengguna (T8C-2), perbaikan kecil P3. Rencana: docs/designs/tahap-8-plan.md, tugas docs/tasks/t8*.
- **Tahap 9 selesai di PC dan disetujui pengguna (2026-11-11)**: perombakan tampilan (token + tema gelap/terang/sistem, IBM Plex, ikon lucide, tombol primitif, `DESIGN.md`), topbar 3 zona + menu ⚙, panel bisa di-resize/dilipat/disimpan (`Splitter`, `usePanelSize`), bottom sheet order HP, timer candle (extendTexts KLineChart + skew jam broker). Tertunda: uji HP fisik, timer saat pasar tutup, kontras teks up/down tema terang. Rencana: docs/designs/tahap-9-plan.md, tugas docs/tasks/t9*.
- **Tahap 10 selesai di PC (2026-11-16)**: multi-chart 1-4 (chart aktif, 4 sakelar sinkron, HP 1 chart + tab), layout tersimpan di server (autosave, konflik 409, simpan sebagai/ganti nama/hapus), Jurnal baca-saja (sinkron deal MT5, statistik, catatan/tag/lampiran, CSV UTC). Uji QA dengan DB uji tanpa MT5 lulus (docs/tasks/t13-qa-docs.md). Tertunda (TODOS): uji live 4 chart dan sinkron jurnal dari deal demo nyata, uji HP fisik. Rencana: docs/designs/tahap-10-plan.md, tugas docs/tasks/t13*.
- **Tahap 11 dibangun di PC (2026-11-16)**: kalkulator risiko (%/uang, basis balance/equity, lot otomatis, `/api/calc` dari `order_calc_profit`), garis draf entry/SL/TP di chart (tidak mengirim order), jurnal TP awal + "Replay trade ini" (TF otomatis, exit tersembunyi sampai kursor lewat). Tes otomatis lulus; uji nyata akun demo lulus (kalkulator cocok manual di 3 simbol, 1 order demo, 2 replay trade); lihat penanda replay di PC dan uji HP fisik masih tertunda (TODOS). Rencana: docs/designs/tahap-11-plan.md, tugas docs/tasks/t14*.
- **Tahap 12 selesai di PC (2026-11-16)**: jurnal melacak perubahan SL/TP selama posisi terbuka (`sltp.py`, tabel `journal_sltp`, sumber forge (dulu tradedesk)/bot/luar/terdeteksi saat start, SL awal dari baseline hanya bila pasti), Riwayat SL/TP di detail trade, tanda disiplin `sl_widened`/`sl_to_be` (filter, statistik, CSV), garis SL/TP bertangga di Replay trade ini. Uji nyata 1 posisi demo 0,01 lot lulus (1 bug kecil jurnal diperbaiki di T15-QA). Tertunda (TODOS): ubah SL dari MT5 HP, SL ke impas nyata, uji HP fisik. Rencana: docs/designs/tahap-12-plan.md, tugas docs/tasks/t15*.
- **Tahap 13 (audit keamanan `/cso`) selesai (2026-11-17)**: 0 KRITIS/TINGGI, kunci tiga lapis tidak bisa dilewati (tes `test_real_keys.py` + uji demo 15/15). F-A01 (sesi curian bisa order real saat kunci menyala) diterima tertulis pengguna; t16b menambah tes jalur real, CSRF logout/calc, certifi. RENDAH/INFO lain di TODOS. Order real pertama kini hanya menunggu checklist pengguna (docs/designs/tahap-13-cso-plan.md §5 dan §10).
- **Tahap 14 (aplikasi desktop Tauri) selesai di PC (2026-11-18)**: `desktop/` (Tauri v2 + WebView2) membungkus UI yang sama; menjalankan `launch-desktop.ps1 -Headless` dalam Job Object (T14-1), izin/navigasi terbatas, single-instance, window-state, splash/galat, IPC hanya untuk splash (T14-2), notifikasi alert lewat `showNotification` di desktop, menu snapshot tab-baru disembunyikan, installer NSIS per-user `TradeDesk_0.14.0_x64-setup.exe` (T14-3). Build: `cd desktop/src-tauri; cargo tauri build` (atau `cd desktop; npm run tauri build`); hasil di `desktop/src-tauri/target/release/bundle/nsis/` (tidak di-commit). T14-QA (17 butir) dan `/review` LULUS (2026-11-19); temuan kecil B1–B3 di TODOS. Rencana: docs/designs/tahap-14-plan.md, tugas docs/tasks/t14*.
- **Tahap 15 selesai di PC (2026-11-20, T15-QA 11/11 LULUS; temuan B1–B3 di TODOS)**: installer mandiri `TradeDesk_0.15.0_x64-setup.exe` (±29 MB) membawa Python embeddable 3.14.7 + backend + frontend + shared; data di `%APPDATA%\TradeDesk\data`; splash menawarkan salin data lama atau mulai kosong. Build: `powershell -ExecutionPolicy Bypass -File desktop\build-bundle.ps1` (hasil di `desktop/src-tauri/target/release/bundle/nsis/`; `desktop/bundle/` dan `.cache/` tidak di-commit). Rencana: docs/designs/tahap-15-plan.md, tugas docs/tasks/t15*.
- **Nama tampilan Forge sejak 0.16.0 (T16-0)**: aplikasi tampil sebagai "Forge" + ikon baru (`desktop/icon-src/`); nama repo, paket Python `tradedesk`, identifier Tauri, env `TRADEDESK_*`, dan folder data `%APPDATA%\TradeDesk` sengaja tidak berubah. Folder program kini `%LOCALAPPDATA%\Forge`; installer mencopot TradeDesk lama secara diam. Tugas: docs/tasks/t16-forge-rename.md.
- **Nama internal Forge sejak 0.17.0 (T16-1, dibangun di PC 2026-11-22, belum dirilis)**: paket Python `backend/forge/` (`python -m forge.api`), env `FORGE_*` dengan fallback `TRADEDESK_*` (helper `forge.config.env`), data `%APPDATA%\Forge\data\forge.db` (mode repo `backend/data/forge.db`) disalin SEKALI dari nama lama oleh `forge/migrate.py` (folder lama tidak dihapus; gagal = pakai data lama), identifier Tauri `id.forge.desktop` (WebView2 + `desktop.json` disalin), cookie `forge_session`, header `X-Forge`, localStorage `forge.*`, task `Forge`. Penanda order MT5 `td:` dan magic number TIDAK diganti; sumber SL/TP `tradedesk` lama dibaca sebagai `forge`. Pengguna login sekali lagi setelah update. Rencana: docs/designs/tahap-16-plan.md, tugas docs/tasks/t16-1-rename-internal.md.
- **Hemat RAM 0.17.0 (T16-2, dibangun di PC 2026-11-23)**: RAM S1 (1 akun, 1 chart) WebView2+Python+Forge 680 jadi 438 MB (WS), PWS 312 jadi 180 MB; flag WebView2 `--in-process-gpu --enable-low-end-device-mode` (flag lain diukur tak berguna, `--disable-gpu` malah boros), server tanpa PowerShell pembungkus, frontend lazy-load, font woff2, sakelar Mode hemat (`forge/eco.py`, `/api/eco`, `desktop.json` kunci `eco`). Ukur: `desktop/measure-ram.ps1`. Installer `Forge_0.17.0_x64-setup.exe` 29,3 MB. Rencana: docs/designs/tahap-16-plan.md, tugas docs/tasks/t16-2-hemat-ram.md.
- **Tahap 17 (timeframe lengkap), T17-1 dibangun di PC (2026-11-23)**: 21 TF resmi MT5 dari satu sumber `shared/timeframes.json` (`backend/forge/timeframes.py`, `frontend/src/timeframes.ts`; `build-bundle.ps1` menyalin file ini), semua salinan daftar/peta durasi dihapus (tes `test_timeframes.py` gagal bila ada literal daftar TF), `canServe` replay mensyaratkan habis dibagi, Topbar TF favorit + daftar lengkap bergrup (`TfPicker`, pref `tfFavorites`, pintasan angka+huruf). TF kustom menyusul di T17-2/T17-3. Rencana: docs/designs/tahap-17-plan.md, tugas docs/tasks/t17*. **T17-2 dibangun di PC (2026-11-23)**: TF kustom `M<n>` 1..1439, `H<n>` 1..23, `D<n>` 2..7 (`parse_custom`/`source_tf` di `timeframes.py` + cermin TS), `forge/aggregate.py` (`aggregate(bars, tf, offset_ms)`, sejajar awal hari jam broker, D<n> dari epoch, tanpa candle kosong) dipakai worker untuk `/candles` dan candle live (T17-3 memakai jalur yang sama lewat `bar_history`); replay `bucketStart(ts, tf, offsetMs)` memperbaiki H4+ resmi; UI "Buat timeframe sendiri…"; alert/bot masih TF resmi sampai T17-3. **T17-3 dibangun di PC (2026-11-23)**: alert (garis, gambar, indikator MT5) dan bot (`indicator_rules` + preview) menerima TF kustom lewat `is_valid`/`tf_error_text`; `bar_history` memakai `tf_ms()` (celah = lebih dari durasi nominal, kotak terakhir hari yang pendek bukan celah); form alert MT5 memakai `TfSelect` + grup "Buatan sendiri"; timer candle memotong kotak terakhir hari (`barCloseMs(..., offsetMs)`). **T17-QA lulus di PC (2026-11-23)**: uji di 8782 (pemilih TF, M45/H5/M7/D2 live, multi-chart + sinkron TF kustom, replay M45/H4 sejajar broker, visibilitas gambar H5, form alert indikator H5 + alert garis M45, pratinjau bot M7, tampilan HP, data lama); 2 perbaikan CSS HP; installer `Forge_0.18.1_x64-setup.exe` (0.18.1 menambah hook ikon permanen di installer; terpasang di PC pengguna). Tertunda (TODOS): uji HP fisik, topbar HP sempit, slot 1 layout tanpa akun. Tugas: docs/tasks/t17-qa.md.
- Setiap tahap berikutnya: **wajib `/plan-eng-review` sendiri sebelum dibangun**. Jangan eksekusi tahap berikutnya sebelum pengguna menyetujui.
- Uji di luar database pengguna: jalankan server dengan `FORGE_DB=<file lain>` dan password uji sendiri. Jangan pernah menimpa password aplikasi pengguna.

## Tahapan (otoritatif)
| Tahap | Nama | Isi utama |
|---|---|---|
| 0 | Persiapan | Terminal demo portable, venv Python 3.14 + `MetaTrader5`, Vite React-TS, skrip uji 2 terminal × 2 proses dengan cek identitas |
| 1a | Spike multi-terminal | Supervisor + 1 worker per terminal, `/accounts` `/symbols` `/candles` `/ws`, 2 chart live + badge kesehatan, log CSV, uji 48 jam saat pasar buka. Bind `127.0.0.1`, tanpa order |
| 1b | Chart live penuh | Login aplikasi, UI sesuai mockup, ganti simbol/TF, indikator dasar, watchlist per akun, pemetaan simbol, akses dari HP |
| 2 | Trading manual | Panel order + pemilih akun, siklus hidup order + rekonsiliasi, geser-untuk-ubah dengan konfirmasi, blokir akun real di server |
| 3 | Alat gambar | Spike KLineChart (Pitchfork, Fib berlabel, Long/Short), lalu batch alat |
| 4 | Replay & alert | Replay + replay trading simulasi, alert di backend + notifikasi |
| 5 | HP, keamanan, multi-akun lanjutan | PWA, backup, chart lanjutan, risk cockpit (rencana: docs/designs/tahap-5-plan.md) |
| 6 | VPS, EA & bot | VPS + autostart (D2 Tahap 5), lalu EA & bot setelah tahap 0–5 stabil |
| 7 | Akun, indikator MT5, Pine | Tambah/hapus akun dari UI, kunci tiga lapis trading real, 38 indikator MT5 (CSV emas), Pine di sandbox (rencana: docs/designs/tahap-7-plan.md) |
| 8 | Alert & bot indikator MT5 | Port Python 38 indikator, riwayat bar bersama, alert MT5 4 op, bot `indicator_rules` + pratinjau (rencana: docs/designs/tahap-8-plan.md) |
| 9 | Perombakan tampilan | Sistem desain + tema, panel resize, timer candle (rencana: docs/designs/tahap-9-plan.md) |
| 10 | Multi-chart, layout, jurnal | Grid 1-4 chart + sinkron, layout server, Jurnal & statistik (rencana: docs/designs/tahap-10-plan.md) |
| 11 | Kalkulator risiko, garis draf, replay trade | Lot dari risiko %/uang, garis draf SL/TP, Replay trade ini dari jurnal (rencana: docs/designs/tahap-11-plan.md) |
| 12 | Lacak SL/TP | Riwayat perubahan SL/TP, tanda disiplin, garis bertangga di replay (rencana: docs/designs/tahap-12-plan.md) |
| 14 | Aplikasi desktop | Tauri v2 membungkus UI + launcher `-Headless`, installer NSIS per-user (rencana: docs/designs/tahap-14-plan.md) |

## Arsitektur (Tahap 1a)
```
Browser ──REST/WS (UTC ms, Origin allowlist)──► Supervisor (FastAPI, 1 proses)
                                                 ├ registry.py (sqlite3: akun + offset server)
                                                 ├ metrics.py (CSV per worker per menit)
                                                 └ 1 worker proses per akun ──► mt5.initialize(path, portable=True) ──► terminal MT5 portable
```
- Semua panggilan MT5 hanya di dalam worker (paket tidak thread-safe; satu terminal per proses).
- State akun: STARTING → HEALTHY → DEGRADED → RESTARTING, plus IDENTITY_MISMATCH, NEEDS_LOGIN, dan FAILED.
- Restart dengan jeda 2→4→8→16→32→60 dtk. Lebih dari 5 restart dalam 10 menit → FAILED + tombol "Coba lagi".
- Waktu MT5 = jam server broker. Worker mendeteksi offset (pembulatan 30 menit), lalu semua waktu dikirim/disimpan sebagai **UTC ms**.
- `/candles`: default 1000 bar, maksimum 5000, lazy-load lewat `to`.

## Struktur kode
```
backend/   pyproject.toml, .venv (Python 3.14)
  forge/  config, migrate (salin data TradeDesk lama), registry, protocol, mt5gw, worker, supervisor, api, metrics, alerts, bots, bar_history, mt5ind/ (38 indikator MT5 Python), strategies/
  tests/      fake_mt5.py + test_*.py (pytest, tanpa MT5 nyata)
  scripts/    tahap0_check.py (uji nyata dengan terminal demo)
frontend/  Vite React-TS + KLineChart + Vitest (src/App, LiveChart, HealthBadge, api; indicators/mt5 = 38 indikator MT5 + CSV emas; pine = Pine di sandbox)
tools/mql5/ skrip MQL5 baca-saja untuk ekspor CSV emas
shared/    mt5_specs.json + normalize_cases.json (skema indikator bersama TS/Python)
spikes/    spike lepas (t7c0-pine), tidak dipakai aplikasi
mockup/    mockup interaktif (acuan)
docs/designs/  dokumen desain + laporan review
```

## Menjalankan aplikasi (Tahap 1b)
1. Sekali saja: set password aplikasi (bukan password broker): `cd backend && .venv\Scripts\python -m forge.auth set-password`
2. Build frontend: `cd frontend && npm run build` (backend menyajikan `frontend/dist`).
3. Jalankan: `cd backend && .venv\Scripts\python -m forge.api` → buka http://127.0.0.1:8000 (satu origin; API di `/api/*`, WS di `/api/ws`).
4. Dev frontend: `npm run dev` di 5173, proxy `/api` ke 8000.
5. Dari HP (hanya HTTPS, keputusan D5): `powershell -ExecutionPolicy Bypass -File backend
un-tailscale.ps1` (Tailscale PC `jiiooo-1`). Server bind `127.0.0.1`; `tailscale serve` meneruskan `https://<magicdns>` ke `127.0.0.1:8000` (batas waktu 20 dtk; gagal → keluar kode ≠ 0, tidak jatuh ke http). Cookie sesi `Secure` bila Origin https terdaftar di `FORGE_PUBLIC_ORIGINS`. Saklar darurat `-AllowHttp` (bind IP Tailscale + `FORGE_ALLOW_REMOTE=1`, tanpa HTTPS); `-DryRun` mencetak env/perintah saja. IP LAN dan 0.0.0.0 tetap ditolak.
   Autostart saat logon (opsional, Task Scheduler; Autologon/watchdog/lock dihapus 2026-11-06, pengguna memakai launcher desktop): `backend/install-autostart.ps1` (lihat docs/autostart.md). Restart server: `backend/restart-server.ps1` (jangan End/Run di Task Scheduler).
   Launcher desktop (T7): ikon "Forge" (`backend/install-desktop-shortcut.ps1`) menyalakan server + terminal MT5 saat dibuka dan mematikannya saat jendela ditutup (`backend/launch-desktop.ps1`, lihat docs/autostart.md bagian 7).
6. **Backup & pemulihan (T5-3):** server membuat backup DB otomatis saat start (bila yang terbaru > 24 jam) lalu tiap 24 jam ke `<folder db>/backups` (`FORGE_BACKUP_DIR`), menyimpan `FORGE_BACKUP_KEEP` (14) terbaru; status di `GET /api/backup/status`. CLI (dari `backend/`): `python -m forge.backup now | list | restore <file>`. `restore` hanya jalan saat server mati, memeriksa integritas sumber, dan menyimpan DB lama ke `backups/pre-restore-*`. CSV metrik kini per bulan (`metrics/<akun>-YYYY-MM.csv`), disimpan `FORGE_METRICS_KEEP_MONTHS` (3) bulan.

## Testing
- Backend: `backend/.venv/Scripts/python -m pytest -q` (dari folder `backend/`). Tes memakai `tests/fake_mt5.py`, tidak butuh terminal MT5.
- Frontend: `npm test` (Vitest) dari folder `frontend/`.
- Uji nyata: `backend/.venv/Scripts/python backend/scripts/tahap0_check.py` dengan terminal demo portable.

## Aturan kerja (wajib)
- Semua pengujian di akun **demo**. Sesi AI **tidak pernah** mengirim order ke akun real, tidak menyetel `FORGE_ALLOW_REAL`, dan tidak menyalakan saklar real akun/bot. Pengguna sendiri boleh membuka trading real lewat kunci tiga lapis Tahap 7 (7A.7): env `FORGE_ALLOW_REAL=1` + saklar per akun (re-auth) + saklar per bot; `contest` diperlakukan sebagai real.
- Password broker **tidak pernah** disimpan aplikasi. Login dilakukan pengguna di terminal; fitur "Save password" milik terminal boleh dipakai.
- Hanya jalur resmi (terminal MT5 + paket `MetaTrader5`). Tidak ada klien tiruan atau layanan cloud penyimpan kredensial.
- Worker wajib cek `account_info().login/server` setelah setiap initialize/reconnect. Mode akun dibaca dari `trade_mode`, bukan diketik.
- Tiap tahap selesai dengan uji coba dan demo ke pengguna sebelum lanjut.
- Komunikasi dengan pengguna dalam **Bahasa Indonesia**.
- **Ramah orang awam (permintaan pengguna 2026-11-20):** semua teks UI, galat, dan alur ditulis untuk orang awam (bahasa sehari-hari, apa yang terjadi + langkah berikutnya, tanpa path/modul/perintah CLI di UI, tanpa jalan buntu). Aplikasi harus ringan dan lancar: setiap rencana mencantumkan dampak ukuran/performa, hindari dependensi berat.

## gstack (terpasang 2026-10-16, kini v1.91.293.0, auto-upgrade aktif)
- Lokasi: `~/.claude/skills/gstack`. Di Windows memakai file copy, jadi jalankan ulang `./setup` setelah `git pull` atau pakai `/gstack-upgrade`.
- Bun ada di `C:/Users/HP/AppData/Local/Microsoft/WinGet/Links`; tambahkan ke PATH di Git Bash bila perlu.
- Pengaturan: review Codex **dimatikan**, telemetry anonim, saran proaktif aktif. `/cso` memakai workload C++ VS 2022 (sudah terpasang 2026-10-19).
- Alur per tahap: `/plan-eng-review` → implementasi → `/review` → `/qa` → `/ship`. Tambahkan `/plan-design-review` untuk tahap UI, dan `/careful` atau `/guard` saat menyentuh kode order/akun.

## Alur dua model (Opus merancang, Sonnet mengerjakan)
- **Sesi Opus = koordinator.** Menulis rencana ke `docs/tasks/<nama>.md` (salin dari `docs/tasks/_template.md`), lalu memulai sesi anak Sonnet (`start_session`, `model: sonnet`, context `fresh`) yang briefnya menunjuk file itu. Sesi Opus tidak mengubah kode saat sesi anak bekerja. Saat laporan sesi anak masuk, Opus mereview `git diff`/tes terhadap kriteria selesai, lalu mencatat hasilnya di bagian "Review" file tugas.
- **Sesi Sonnet = pelaksana.** Hanya mengerjakan isi file tugas, tidak menambah lingkup. Berhenti dan lapor bila: kriteria selesai tercapai (tes lulus + commit), rencana tidak jelas atau bertentangan dengan kode, atau perlu keputusan pengguna. Isi bagian "Laporan" di file tugas sebelum berhenti.
- Satu penulis kode dalam satu waktu. Commit sebelum serah terima, lalu **langsung `git push origin main`** setelah setiap commit (permintaan pengguna 2026-10-28). Keputusan penting ditulis ke file, bukan hanya di chat.
- Kode order/akun: sesi Opus wajib `/review` sebelum dianggap selesai.

## Batasan yang perlu diingat
- Komputer/VPS harus tetap menyala selama terminal MT5 dipakai.
- Tick MT5 diambil dengan polling (100–250 ms), bukan push.
- Untuk pemakaian pribadi tidak ada masalah lisensi; kalau dibagikan/dijual, urusan lisensi data & regulasi berbeda.

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. Route only to skills in the session's available-skills list; answer directly for quick questions or small scoped edits.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec
