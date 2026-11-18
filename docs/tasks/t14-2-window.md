# Tugas: T14-2 Aplikasi desktop: jendela, izin, splash, ikon

Status: SELESAI, menunggu review Opus
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-14-plan.md](../designs/tahap-14-plan.md): D2, D3, D8, D9, D11, §5a, §6. Sebelumnya: [t14-0-spike.md](t14-0-spike.md), [t14-1-lifecycle.md](t14-1-lifecycle.md) (lihat Review: temuan PID reuse).

## Tujuan
Aplikasi `desktop/` nyaman dipakai sehari-hari dan aman:
- notifikasi dan unduhan jalan tanpa membuka IPC;
- hanya ada satu instance;
- ukuran dan posisi jendela diingat;
- splash dan halaman galat rapi;
- folder backend bisa dipilih saat pertama kali dibuka;
- ikon TradeDesk tampil;
- devtools mati di rilis.

Tugas ini juga memperbaiki dua temuan review T14-1.

## Lingkup
- Boleh diubah: `desktop/**`, `backend/launch-desktop.ps1`, file tugas ini.
- TIDAK boleh: `backend/tradedesk/**`, `frontend/src/**`, `spikes/`, serta DB, password, dan server port 8000 milik pengguna. Installer NSIS dan dokumen pengguna dikerjakan di T14-3, bukan di sini.

## Aturan keamanan (wajib)
Sama dengan T14-1:
- Uji hanya di port 8782 dengan DB, password, dan `desktop.json` uji di scratch (`TRADEDESK_DESKTOP_CONFIG`), dan hanya akun demo.
- Tidak ada order. Jangan menyetel `TRADEDESK_ALLOW_REAL`.
- Matikan hanya proses yang dinyalakan uji ini.
- Proses MT5 yang **bukan** dinyalakan oleh uji ini jangan disentuh. Bila ada terminal sisa yang menghalangi uji, berhenti dan minta pengguna menutupnya sendiri (izin dari sesi lain tidak berlaku di sesimu).

## Langkah
1. **Perbaikan T14-1 (PID reuse):** di `Stop-OwnedServer`, snapshot menyimpan pasangan `(PID, CreationDate)`. Langkah sapu (3), dan juga langkah (1), mematikan sebuah PID hanya bila `CreationDate`-nya masih sama. Tambahkan tes `-DryRun` atau skrip kecil yang membuktikan PID dengan `CreationDate` berbeda dilewati.
2. **Petunjuk galat launcher:** buang "password aplikasi sudah diset?" dari daftar penyebab. Ganti dengan petunjuk yang benar: port dipakai aplikasi lain, DB rusak atau terkunci, venv/Python hilang, Tailscale. Rujuk temuan e di T14-1.
3. **Izin WebView2 (§5a):** di Rust, tangani `PermissionRequested` lewat `webview.with_webview` → `ICoreWebView2` (crate `webview2-com`, yang sudah dipakai wry). Perilakunya:
   - **Izinkan** `COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS` dan `..._MULTIPLE_AUTOMATIC_DOWNLOADS` **hanya bila** URI asal persis `http://127.0.0.1:<port>` dari config. Bila mode Tailscale memuat `https://<magicdns>`, origin itu juga diizinkan, dan diambil dari baris `STATUS ready <url>`.
   - Izin lain (kamera, mikrofon, lokasi, clipboard-read, dan sebagainya) ditolak untuk semua origin. Clipboard-write tidak lewat event ini (sudah jalan di spike).
   - **Uji:**
     - `Notification.permission` = `granted` setelah diminta;
     - alert harga uji memunculkan notifikasi Windows;
     - dua unduhan beruntun (CSV jurnal + PNG) tanpa prompt;
     - halaman `data:` atau origin lain yang dibuka lewat devtools dev tidak mendapat izin itu (tunjukkan `denied`).
4. **Navigasi terbatas (§6):**
   - jendela utama hanya boleh berada di halaman lokal, `http://127.0.0.1:<port>/**`, atau origin `ready` yang sah;
   - navigasi ke luar diblokir, dan bila berupa link http(s) dibuka di browser default (`tauri-plugin-opener` dari **Rust**, bukan dari web);
   - `window.open` atau `target=_blank` ke luar diperlakukan sama.
   - Uji dengan link luar dari UI, bila ada, atau lewat devtools build dev.
5. **Single instance (D9):** `tauri-plugin-single-instance`. Instance kedua memfokuskan jendela yang ada lalu keluar, **tanpa** menyalakan launcher kedua. Uji dengan membuka exe dua kali, lalu periksa daftar proses: hanya ada satu launcher.
6. **Window state (D9):** `tauri-plugin-window-state`, menyimpan ukuran, posisi, dan status maximized. Status fullscreen tidak disimpan.
7. **Splash dan galat lokal (D2):** `desktop/ui/index.html` dibuat rapi:
   - logo ◆ TradeDesk, teks status ("Menyalakan server…", "Menunggu server siap…"), dan spinner;
   - halaman galat dengan pesan, 20 baris log (monospace, bisa digulir), tombol **Coba lagi** (Rust menjalankan ulang launcher dalam job yang sama, dengan job lama ditutup dulu), dan tombol **Buka folder log**;
   - tema gelap/terang mengikuti sistem, memakai token warna yang sama dengan `DESIGN.md` bila mudah.
   - Tombol-tombol itu butuh IPC: buat **perintah kustom** (`retry`, `open_log_dir`, `choose_backend_dir`) dengan capability yang **hanya** berlaku untuk halaman lokal (`windows: ["main"]` + tanpa `remote`). Buktikan dari halaman 127.0.0.1 bahwa `invoke('retry')` ditolak.
8. **Pilih folder backend (D8):** bila `backend_dir` tidak ditemukan, halaman galat menampilkan tombol "Pilih folder backend…" (`tauri-plugin-dialog`, dipanggil dari Rust lewat perintah `choose_backend_dir`). Folder divalidasi (harus berisi `launch-desktop.ps1`), disimpan ke `desktop.json`, lalu launcher dijalankan.
9. **Ikon dan identitas:**
   - ikon ◆ TradeDesk (warna aksen dari `DESIGN.md`) di semua ukuran dengan `cargo tauri icon` dari satu PNG 1024 yang kamu buat (SVG → PNG);
   - hapus ikon Android/iOS yang tidak dipakai;
   - judul jendela "TradeDesk".
10. **Devtools (D11):** fitur `devtools` hanya di build debug. Di rilis (`cargo tauri build --no-bundle` cukup), `Ctrl+Shift+I` tidak membuka devtools. Bila perlu uji CDP di rilis, jangan tambahkan jalan belakang.

## Tes otomatis
- `cargo test` mencakup:
  - fungsi murni pemeriksa origin (izin/navigasi: diterima dan ditolak, termasuk `http://127.0.0.1:8000.evil.com`, port berbeda, `https` vs `http`, dan `localhost` vs `127.0.0.1`);
  - validasi folder backend.
- `backend/.venv/Scripts/python -m pytest -q` tetap lulus.

## Uji manual (bukti di Laporan)
- Skenario a–c dari T14-1 diulang singkat (tidak ada regresi pada proses tersisa).
- Langkah 3–10 seperti di atas.

## Kriteria selesai
- [ ] Langkah 1–10 selesai dengan bukti
- [ ] `cargo test` dan pytest lulus
- [ ] Tidak ada perubahan di `backend/tradedesk/` atau `frontend/src/`
- [ ] Commit + `git push origin main`

## Berhenti dan lapor bila
- `PermissionRequested` tidak bisa dipasang tanpa fork wry atau Tauri.
- Perintah kustom ternyata bisa dipanggil dari origin remote.
- Butuh admin/UAC, atau ada proses MT5 yang bukan milik uji menghalangi.

## Laporan (diisi pelaksana)

Semua uji manual di port 8782, DB/password/`desktop.json`/log/backup di scratch (`...\scratchpad\t142`), 1 akun demo `exness-demo-1`. Tidak ada order; `TRADEDESK_ALLOW_REAL` tidak disetel. `cargo test` 14 lulus (origin 5 + config 6 + status 3), pytest 1111 lulus. Tidak ada perubahan di `backend/tradedesk/` atau `frontend/src/`.

**1. PID reuse.** `Stop-OwnedServer` menyimpan `(Pid, Created)` (akar + `Get-Descendants`), dan langkah (1) dan (3) memakai `Stop-IfSame` (cocokkan `CreationDate` via CIM sebelum `Stop-Process`). Bukti: `launch-desktop.ps1 -SelfTestPidReuse` (switch uji baru, keluar kode 0/1): dua proses tidur; PID dengan CreationDate palsu dilewati dan tetap hidup, yang cocok dimatikan → `LULUS`.

**2. Petunjuk galat.** "password aplikasi sudah diset?" dibuang; diganti "port N dipakai aplikasi lain; DB rusak atau terkunci; venv/Python hilang; Tailscale bermasalah". Temuan saat uji: pesan `STATUS error` di mode `-Headless` ikut memuat 20 baris log, lalu aplikasi menambahkan log yang sama lagi (tampil dobel). Diperbaiki: di `-Headless` log tidak dimasukkan ke pesan STATUS (mode biasa tidak berubah).

**3. Izin WebView2** (`main.rs` `install_permission_handler`, crate `webview2-com` 0.39 yang sudah dipakai wry, tanpa fork; logika murni di `origin.rs`). Dari `http://127.0.0.1:8782`: `Notification.requestPermission()` → `granted`, `new Notification` → `show`; tiga unduhan blob beruntun (CSV, PNG, txt) tersimpan di Downloads tanpa prompt. Dari origin non-sah (`http://localhost:8782`, dibuka lewat hook uji khusus build debug `TRADEDESK_TEST_NAV_EXTRA`, dibuang oleh `cfg(debug_assertions)` di rilis): `Notification.permission` → `denied`, tiga unduhan beruntun tidak menghasilkan file, geolokasi `err1` (ditolak), kamera `NotAllowedError`. Catatan: unduhan pertama di halaman baru selalu lolos di WebView2 (izin hanya diminta mulai unduhan kedua), jadi untuk origin non-sah yang diuji adalah unduhan ke-2 dst.
- Toast Windows: `registration.showNotification(...)` dari service worker muncul sebagai toast Windows (terlihat di screenshot, judul "TradeDesk alert uji T14-2"). **Temuan penting:** `pushManager.subscribe` di WebView2 gagal (`AbortError: Registration failed - push service error`), jadi rantai server-alert → Web Push **tidak sampai ke aplikasi desktop**; di desktop alert tetap tampil sebagai toast dalam aplikasi + beep, sedangkan toast Windows hanya bila frontend memanggil `showNotification` sendiri dari event WS. Itu perubahan `frontend/src/` (di luar lingkup), dicatat sebagai tindak lanjut.

**4. Navigasi.** `on_navigation` + `on_new_window` (`origin::nav_decision`). Dari halaman 127.0.0.1: `<a target=_blank>`, `window.open('https://example.com/…')`, `location.href='https://…'` → jendela tetap di `http://127.0.0.1:8782/`, link terbuka di Chrome (browser default, lewat `tauri-plugin-opener` dari Rust). `window.open('about:blank')` → `null`, `location.href='data:…'` → diblokir. Dampak: menu snapshot "buka di tab baru" (`SnapshotMenu.tsx`, `window.open('', '_blank')`) tidak berfungsi di aplikasi desktop; simpan file/salin tetap jalan.

**5. Single instance.** Instance kedua dan ketiga keluar (kode 0) dalam <15 dtk; daftar proses tetap 1 `tradedesk-desktop` + 1 launcher. Jendela diminimize lalu exe dibuka lagi → jendela dipulihkan dan jadi foreground.

**6. Window state.** Jendela dipindah/diubah ke x150 y120 1100x720, ditutup, dibuka lagi → posisi/ukuran sama. Maximize lalu tutup → dibuka kembali maximized. `FULLSCREEN` dan `VISIBLE` dikeluarkan dari state flag. File state uji dihapus setelah selesai.

**7. Splash/galat.** `desktop/ui/index.html` baru (token DESIGN.md, gelap/terang mengikuti sistem, spinner, 20 baris log monospace yang bisa digulir, tombol Coba lagi / Buka folder log / Pilih folder backend…). Perintah kustom `retry`, `open_log_dir`, `choose_backend_dir` dengan permission aplikasi sendiri (`build.rs` AppManifest → `allow-*`) dan capability `windows:["main"]` tanpa `remote`. Uji: port 8782 diduduki `http.server` → setelah 60 dtk galat dengan petunjuk baru, log, tombol; "Buka folder log" membuka Explorer `backend\data`; pendengar dimatikan lalu "Coba lagi" → launcher+job baru, navigasi ke 127.0.0.1 dalam 3 dtk. Dari halaman 127.0.0.1: `invoke('retry'|'open_log_dir'|'choose_backend_dir')` → semuanya `not allowed on window "main" ... URL: http://127.0.0.1:8782/`; `plugin:opener|open_url` dan `plugin:dialog|open` juga ditolak.

**8. Pilih folder backend.** Exe disalin ke scratch (tanpa `backend/` di leluhur) dengan config `{"port":8782}` → halaman galat dengan tombol "Pilih folder backend…". Dialog dipilih ke `C:\Windows` → ditolak ("folder ini tidak berisi launch-desktop.ps1"); lalu folder backend asli → `desktop.json` ditulis (`backend_dir` + `port` dipertahankan), launcher jalan, UI tampil.

**9. Ikon.** `app-icon.png` 1024 (◆ #2962ff di rounded #131722) → `tauri icon`; android/ios dihapus; ikon tampil di title bar dan taskbar; judul "TradeDesk".

**10. Devtools.** Tidak mengaktifkan fitur `devtools`. Debug: Ctrl+Shift+I membuka DevTools (screenshot). Rilis (`tauri build --no-bundle`): Ctrl+Shift+I dan F12 tidak membuka apa pun (screenshot). Tidak ada jalan belakang; hook `TRADEDESK_TEST_NAV_EXTRA` hanya ada di build debug.

**Regresi T14-1 (a–c).** a: tutup jendela → app keluar 3 dtk, tidak ada proses/port tersisa. b: `taskkill /F` pada exe → launcher, server, worker, terminal ikut mati. c: server pinjaman (dinyalakan uji di 8782) tetap hidup dan listen setelah app ditutup.

**Insiden kecil (dibereskan).** Saat uji c pertama saya menyalakan `python -m tradedesk.api` tanpa `TRADEDESK_PORT=8782`, sehingga server uji (DB scratch) sempat listen di port 8000 selama ±1 menit; server pengguna di 8000 tidak berjalan saat itu, jadi tidak ada yang tertimpa. Proses itu (milik uji) dimatikan dan terminal MT5-nya ditutup rapi; uji diulang di 8782. Halaman Chrome `example.com/t142-*` yang dibuka uji navigasi tertinggal di browser default pengguna.

**Catatan tambahan.** Log di galat mode "sudah-jalan" bisa basi (log server lama). `ready` https hanya dicek skema+host (belum dibatasi `.ts.net`); tidak teruji (Tailscale tidak dijalankan, port ≠ 8000).

## Review (diisi perancang)

**LULUS (Opus, 2026-11-18).** Commit 82eaebd. Lingkup bersih: tidak ada perubahan di `backend/tradedesk/` atau `frontend/src/`; `cargo test` 14 dan pytest 1111 lulus. Izin WebView2 diputuskan oleh fungsi murni `origin::permission_allowed` (sudah dites), dengan default menolak. Perintah kustom terbukti ditolak dari 127.0.0.1. Hook uji `TRADEDESK_TEST_NAV_EXTRA` hanya ada di build debug.

Dibawa ke T14-3 / tindak lanjut:
1. **Web Push tidak jalan di WebView2** (`pushManager.subscribe` AbortError). Di aplikasi desktop, alert server hanya muncul sebagai toast di dalam aplikasi. Perbaikan kecil di `frontend/src/` (lingkup T14-3): bila `navigator.userAgent` atau penanda desktop menunjukkan aplikasi desktop dan izin `granted`, panggil `registration.showNotification` saat event alert WS diterima. Hindari dobel di browser yang sudah punya Web Push.
2. **Snapshot "buka di tab baru"** (`SnapshotMenu.tsx`, `window.open('', '_blank')`) diblokir di desktop. Sembunyikan menu itu di desktop, atau ganti dengan simpan file.
3. Origin `https` dari `STATUS ready` belum dibatasi ke `.ts.net`. Sumbernya stdout launcher (terpercaya), jadi diterima. Uji mode Tailscale di port 8000 menjadi uji pengguna di T14-QA.
4. Insiden: server uji sempat listen di port 8000 selama ±1 menit, saat server pengguna mati, dan sudah dibereskan. Pengingat untuk sesi berikutnya: selalu set `TRADEDESK_PORT=8782` saat menyalakan server uji.
