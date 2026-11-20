# Tugas: T15-1 Launcher + pencarian bundel + folder data

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-15-plan.md](../designs/tahap-15-plan.md) (D2, D5, D8, §9 F1–F3). Sebelumnya: [t15-0-spike.md](t15-0-spike.md) (tata letak `runtime/ backend/ frontend/dist/ shared/` terbukti).

## Tujuan
Aplikasi desktop bisa menjalankan server dari **tata letak bundel** (Python embeddable di `runtime/`) dengan data di `%APPDATA%\TradeDesk\data`, tanpa memilih folder. Mode repo/dev (`.venv`, data `backend/data`) tetap bekerja persis seperti sekarang.

## Lingkup
- Boleh: `backend/launch-desktop.ps1`, `desktop/src-tauri/src/{config.rs,main.rs,status.rs}` (seperlunya), tes Rust, file tugas ini.
- TIDAK: backend Python (`backend/tradedesk/`), salin data lama (itu T15-2), `tauri.conf.json` resources / installer / build skrip (T15-3), DB/password/server port 8000 pengguna.

## Kerjakan
1. **Launcher (F3):** satu variabel `$py`: `..\runtime\python.exe` (relatif ke folder launcher) bila ada, selain itu `.venv\Scripts\python.exe`. Ganti semua pemakaian path keras: baris path (`:19`), perintah jendela server (`:237`, gunakan `$py` lengkap, `-I` hanya untuk runtime embeddable), pemeriksaan venv (`:270`), dan cek `frontend\dist` (`:271`). Parameter baru `-DataDir <folder>`: bila diberikan, buat foldernya lalu setel `TRADEDESK_DB=<DataDir>\tradedesk.db`, `TRADEDESK_ACCOUNTS=<DataDir>\accounts.json`, `TRADEDESK_METRICS=<DataDir>\metrics` (backup/log otomatis ikut `db_path.parent`). `TRADEDESK_FRONTEND` disetel ke `..\frontend\dist` hasil resolve. Fungsi registry/terminal di launcher (`:44-61`) harus memakai env yang sama (pastikan env disetel sebelum dipanggil). Tanpa `-DataDir` = perilaku lama. `-DryRun` mencetak python, DataDir, dan env yang dipakai.
2. **Rust `config.rs`:** urutan resolve backend: (a) folder resource Tauri `resource_dir()/backend` bila berisi `launch-desktop.ps1` DAN `resource_dir()/runtime/python.exe` ada → mode **bundel**; (b) `backend_dir` di `desktop.json`; (c) leluhur exe (dev). Kembalikan juga mode (bundel/repo). Tombol "Pilih folder backend…" tetap ada (D8) tetapi tidak dibutuhkan pada mode bundel.
3. **Rust `main.rs`:** pada mode bundel, oper `-DataDir %APPDATA%\TradeDesk\data` (pakai `app.path().app_config_dir()`? TIDAK: harus `%APPDATA%\TradeDesk\data`, folder yang sama dengan `desktop.json` — gunakan fungsi yang sama dengan `config_path`, bukan identifier `id.tradedesk.desktop`). Mode repo tidak mengoper `-DataDir`. Splash menampilkan baris kecil lokasi data (F5).
4. **Tes:** Rust unit untuk urutan resolve (bundel > config > leluhur; bundel tanpa `runtime/python.exe` tidak dianggap bundel) dan untuk path data; `cargo test` lulus. Launcher: `-DryRun` dua kali (repo dan tata letak bundel dari `spikes/t15-0-bundle/out` hasil `build.ps1`, salin launcher baru ke sana) — tempel output di Laporan.
5. **Uji nyata (port 8782, scratch):** jalankan exe debug dengan `TRADEDESK_DESKTOP_CONFIG` uji; (a) mode repo → server `.venv`, data `backend/data`? **TIDAK**: untuk uji pakai `TRADEDESK_DB` scratch lewat env seperti T14; (b) mode bundel → simulasikan dengan menaruh bundel spike sebagai resource dev, atau jalankan launcher `-Headless -Port 8782 -DataDir <scratch>` dari `out/backend` langsung bila simulasi resource Tauri sulit (catat cara yang dipakai). Buktikan: server dari `runtime\python.exe`, DB tercipta di DataDir, login uji, chart tampil, tutup → tidak ada proses tersisa. **Tanpa order.** Jangan pernah menyentuh `%APPDATA%\TradeDesk\data` asli pengguna kecuali membaca bahwa ia tidak ada/tidak berubah.
6. Tes penuh: `cargo test`, backend `pytest -q`, frontend `npm test` lulus.

## Kriteria selesai
- [ ] Langkah 1–6 + output bukti di Laporan
- [ ] Mode repo tidak berubah perilakunya (DryRun sebelum/sesudah identik kecuali baris tambahan)
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Terminal MT5 atau server milik pengguna menghalangi.
- Rencana bertentangan dengan kode.

## Laporan (diisi pelaksana)

- **Launcher** `backend/launch-desktop.ps1`: variabel `$py` (`..untime\python.exe` bila ada, `-I` hanya untuk bundel, selain itu `.venv`), `$frontendDist`, parameter `-DataDir` (alias dari `$DataDirArg`; PowerShell tidak peka huruf besar, jadi `$DataDir` bertabrakan dengan `$dataDir` internal). Env `TRADEDESK_DB/ACCOUNTS/METRICS` disetel sebelum `Get-TerminalPaths`/`Start-Server`; `TRADEDESK_FRONTEND` disetel di mode bundel. Stop file, log, dan profil ikut `$dataDir`. `-DryRun` mencetak python, DataDir, dan env.
- **Keputusan di luar teks tugas:** di mode bundel `Test-TailscaleUp` mengembalikan false (selalu mode PC) karena `run-tailscale.ps1` masih memakai `.venv` dan di luar Lingkup. Tailscale bundel perlu tugas tersendiri (T15-3 atau sesudahnya).
- **Rust:** `config.rs` `Mode{Bundle,Repo}`, `resolve_backend(cfg, resource_dir, exe_dir)` (bundel > `backend_dir` > leluhur; bundel tanpa `runtime/python.exe` bukan bundel), `data_dir(cfg_path)` = `<folder desktop.json>/data` (ikut `TRADEDESK_DESKTOP_CONFIG`, jadi aman diuji). `main.rs`: mode bundel mengoper `-DataDir`; stop file, `log_tail`, dan "Buka folder log" memakai folder data aktif; splash menampilkan "Data: <path>". Mode repo tidak mengoper `-DataDir`.
- **Bukti:** `cargo test` 18 lulus (5 baru). `pytest -q` 1111 lulus, `npm test` lulus.
- **DryRun repo sebelum/sesudah:** beda hanya 6 baris tambahan (Python/DataDir/env) dan baris keputusan kini menyebut path python lengkap; DataDir `backend\data (default repo)`, env DB/ACCOUNTS/METRICS/FRONTEND kosong.
- **DryRun tata letak bundel** (`spikes/t15-0-bundle/out`, launcher baru disalin): `Python: ...\outuntime\python.exe (bundel embeddable, -I)`, `TRADEDESK_DB = <scratch>\data	radedesk.db`, `TRADEDESK_FRONTEND = ...\outrontend\dist`, perintah `...python.exe -I -m tradedesk.api`.
- **Uji nyata (cara: launcher `-Headless -Port 8782 -DataDir <scratch>` dari `out/backend`; simulasi resource Tauri tidak dilakukan, jalur Rust bundel hanya teruji unit):** `STATUS starting pc` lalu `ready`; proses server `outuntime\python.exe -I -m tradedesk.api`; `/api/health` ok; login uji ok; UI 200; DB, backups, logs, launcher log tercipta di DataDir scratch; stdin ditutup -> `stopping/stopped`, tidak ada proses server tersisa, port 8782 tidak listen. `accounts.json` uji `[]`, jadi tidak ada terminal MT5 disentuh dan chart/worker tidak diuji. Tanpa order, `TRADEDESK_ALLOW_REAL` tidak disetel. `%APPDATA%\TradeDesk` hanya berisi `desktop.json` (tidak berubah).
- Belum diuji: exe Tauri sungguhan dalam mode bundel (butuh resource terinstal, T15-3).

## Review (diisi perancang)

Opus, 2026-11-20: **LULUS.** Diff hanya di file Lingkup (`launch-desktop.ps1`, `config.rs`, `main.rs`). Urutan resolve dan `data_dir` benar dan teruji (5 tes Rust baru); mode repo tidak berubah (DryRun hanya menambah baris info). Data mode bundel mengikuti folder `desktop.json` sehingga uji dengan `TRADEDESK_DESKTOP_CONFIG` aman. Keputusan pelaksana diterima: Tailscale dimatikan di mode bundel sampai `run-tailscale.ps1` mendukung runtime (dibawa ke T15-3 atau TODOS). Belum terbukti: exe Tauri mode bundel sungguhan (T15-3/T15-QA); worker MT5 dari bundel sudah terbukti di T15-0.
