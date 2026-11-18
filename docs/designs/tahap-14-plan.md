# Tahap 14 — Aplikasi desktop (Tauri)

Status: **RENCANA, sudah `/plan-eng-review` (2026-11-17), menunggu persetujuan pengguna untuk mulai T14-0.** Belum ada kode.
Tanggal: 2026-11-17.

## 1. Tujuan

TradeDesk dibuka seperti aplikasi Windows biasa, bukan tab atau jendela `--app` di Edge. Artinya:
- jendela sendiri dengan ikon TradeDesk di taskbar dan Start;
- installer `.exe`;
- satu klik menyalakan server dan terminal MT5, dan menutup jendela mematikan keduanya, sama seperti launcher Tahap 7 tetapi tanpa jendela PowerShell.

Yang **tidak** berubah:
- Backend Python, terminal MT5, database, dan akses HP lewat Tailscale (HTTPS) tetap sama.
- Aplikasi desktop hanya membungkus tampilan (UI) dan mengatur hidup-matinya server.
- Kunci tiga lapis trading real tetap utuh. Aplikasi desktop tidak pernah menyetel `TRADEDESK_ALLOW_REAL`.

Di luar lingkup:
- Membundel Python atau MT5 ke dalam installer. Installer hanya untuk PC yang sudah punya repo + venv; laptop baru tetap mengikuti `docs/instalasi-laptop-baru.md`.
- macOS dan Linux.
- Auto-update.
- Tanda tangan kode berbayar.
- Ikon tray. Bisa menjadi P2 bila diminta.

## 2. Kondisi sekarang (yang dibungkus)

`backend/launch-desktop.ps1` (219 baris) sudah menangani:
1. Server sudah jalan di port → hanya buka jendela, jangan matikan apa pun saat ditutup.
2. Server belum jalan:
   - nyalakan dalam mode Tailscale (`run-tailscale.ps1`) bila tersambung, kalau tidak dalam mode PC (`python -m tradedesk.api`);
   - tunggu `/api/health` maksimal 60 dtk, dengan splash;
   - bila gagal, tampilkan 20 baris terakhir log.
3. Buka Edge/Chrome `--app` dengan profil tersendiri, lalu tunggu jendelanya ditutup.
4. Selama jendela terbuka, jalankan watchdog: cek health tiap 5 menit; 3 kali gagal berturut-turut → server dinyalakan ulang.
5. Saat ditutup:
   - `taskkill /T /F` pada server yang dinyalakan launcher;
   - tutup `terminal64.exe` yang path-nya terdaftar di registry akun (kecuali `-KeepTerminals`).
6. Mutex mencegah dua instance.

Tahap 14 **memakai ulang** launcher ini (keputusan review D1=B): Tauri menjalankan `launch-desktop.ps1` dalam mode baru tanpa browser, sehingga logika mode, health, watchdog, dan penutupan MT5 tetap satu sumber.

## 3. Keputusan desain

| # | Keputusan | Alasan |
|---|---|---|
| D1 | **Tauri v2**, folder baru `desktop/` (`src-tauri/` + ikon). Tidak ada frontend terpisah: jendela utama langsung memuat `http://127.0.0.1:<port>`. | Satu origin dengan server, sehingga cookie sesi, CSRF/Origin allowlist, WebSocket, dan service worker berjalan seperti di browser. Frontend di-update cukup dengan `npm run build`, tanpa build ulang aplikasi desktop. |
| D2 | Halaman splash/error **lokal** dibundel kecil (`desktop/splash/index.html`, HTML statis). Jendela berpindah ke URL server setelah health OK. | Pengguna melihat "TradeDesk sedang dinyalakan…" dan pesan galat di jendela yang sama, tanpa MessageBox PowerShell. |
| D3 | **Origin remote (127.0.0.1:port) tidak mendapat akses IPC Tauri sama sekali.** Capability hanya untuk jendela splash lokal, dan itu pun hanya perintah `retry`/`open_log`. | Bila UI web disusupi (XSS), penyerang tidak mendapat jembatan ke shell, proses, atau file sistem. Ini lapisan keamanan baru dan wajib dicek di review. |
| D4 | Rust menjalankan proses `powershell launch-desktop.ps1 -Headless` di dalam **Windows Job Object** dengan `KILL_ON_JOB_CLOSE`. Server, worker, dan terminal MT5 yang dinyalakan worker ikut masuk job. **Urutan tutup normal (review D2=A):** Rust mengirim sinyal stop ke launcher → launcher menutup MT5 rapi (`CloseMainWindow`, Kill setelah 5 dtk, seperti sekarang) dan mematikan server → launcher keluar → job ditutup. Job hanya membunuh paksa bila aplikasi crash. `-KeepTerminals` tidak tersedia di aplikasi desktop (tetap ada di launcher lama). | Tidak ada proses yatim saat crash, dan penutupan normal tetap rapi. |
| D5 | Logika "server sudah jalan → pinjam saja, jangan matikan" dipertahankan, dengan cek `/api/health` (bukan hanya port terbuka). | Sama dengan launcher dan tidak mengganggu autostart Task Scheduler. |
| D6 | Mode Tailscale vs PC tetap diputuskan oleh `launch-desktop.ps1` (tidak ditulis ulang). Catatan: `tailscale serve --bg` tetap aktif setelah aplikasi ditutup, sama seperti sekarang. | Satu sumber logika (D1=B). |
| D7 | `launch-desktop.ps1` mendapat mode `-Headless`: tanpa membuka browser, tanpa splash WinForms, menulis status baris per baris ke stdout (`STATUS starting|ready|error <pesan>`), dan berhenti rapi saat menerima sinyal stop (file sinyal `data/desktop-stop-<port>` atau stdin ditutup). Perilaku tanpa `-Headless` tidak berubah. | Splash Tauri membaca status dari stdout; launcher lama tetap jalan seperti biasa. |
| D8 | Lokasi repo/backend dibaca dari `%APPDATA%\TradeDesk\desktop.json` (`backend_dir`, `port`, `keep_terminals`). Bila belum ada, saat pertama dibuka aplikasi menebak dari lokasi exe (`..\backend` saat dev) atau meminta folder lewat dialog di halaman splash. | Installer tidak membawa backend, jadi aplikasi perlu tahu letaknya. |
| D9 | Plugin resmi saja: `single-instance` (pengganti mutex; instance kedua memfokuskan jendela), `window-state` (ukuran dan posisi), `dialog` (pilih folder di splash). Tidak memakai `shell` plugin di sisi web. | Permukaan serangan kecil. |
| D10 | Installer **NSIS** per-user (tanpa admin), tanpa tanda tangan. Shortcut Start + desktop "TradeDesk" menggantikan shortcut launcher lama. Launcher lama **tidak dihapus**, tetap menjadi cadangan. | SmartScreen akan memperingatkan "unknown publisher"; ini wajar untuk pemakaian pribadi dan dicatat di panduan. |
| D11 | Devtools dimatikan di build rilis. `Ctrl+Shift+I` hanya ada di build dev. | Kebersihan dan keamanan. |
| D12 | Watchdog tetap di launcher (loop yang sama), di mode `-Headless` menunggu sinyal stop alih-alih jendela browser. | Perilaku sama, satu sumber. |

## 4. Risiko dan hal yang wajib dibuktikan dulu (spike T14-0)

WebView2 adalah Chromium, tetapi ada fitur yang berbeda dari Edge biasa. Sebelum membangun lebih jauh, buktikan:

| Risiko | Cara cek | Bila gagal |
|---|---|---|
| R1 Login, cookie sesi, CSRF/Origin, WebSocket `/api/ws` | Login dengan DB uji, chart live bergerak | Blocker. Selidiki header Origin WebView2. |
| R2 Mode fokus/layar penuh (`requestFullscreen`, Shift+F, F11) | Tekan tombol Layar penuh | Tanpa IPC remote (D3): tangani event `ContainsFullScreenElementChanged` WebView2 di sisi Rust lalu panggil `window.set_fullscreen`; bila tetap gagal, tombol hanya menyembunyikan panel (mode fokus) |
| R3 Unduhan (CSV jurnal, PNG snapshot) | Ekspor CSV, simpan snapshot | Aktifkan handler unduhan Tauri ke folder Downloads |
| R4 Clipboard (salin snapshot) | Salin gambar snapshot | Terima: fitur salin tidak berfungsi di desktop, simpan file tetap jalan |
| R5 Notifikasi alert: Web Push/service worker di WebView2 **kemungkinan tidak didukung** | Buat alert harga uji, lihat apakah notifikasi Windows muncul | Terima: di desktop, alert tampil sebagai toast di dalam aplikasi (sudah ada) dan Web Push tetap jalan di HP/Edge. Dicatat di panduan. |
| R6 iframe sandbox Pine (isolasi, CSP) | Jalankan indikator Pine contoh | Blocker untuk Pine; selidiki CSP |
| R7 Lampiran jurnal (unggah file) | Unggah gambar ke catatan trade | Perbaiki dialog file |
| R8 Rust + MSVC terpasang | `rustup` + `cargo tauri --version` | Workload C++ VS 2022 sudah ada (2026-10-19) |

Spike memakai DB uji (`TRADEDESK_DB=<file lain>`, password uji sendiri) dan akun demo saja. **Tidak ada order.**

## 5. Tugas

| ID | Isi | Selesai bila |
|---|---|---|
| T14-0 | Spike: pasang Rust (`rustup`, toolchain MSVC) dan Tauri CLI; aplikasi minimal memuat `http://127.0.0.1:8782` (server uji). Isi tabel R1–R8 dengan hasil nyata di `docs/tasks/t14-0-spike.md`. | Tabel R terisi, keputusan lanjut/ubah ditulis, pengguna setuju |
| T14-1 | `launch-desktop.ps1 -Headless` (D7) + Rust: spawn launcher ke Job Object (D4), baca baris `STATUS`, sinyal stop saat jendela ditutup lalu tunggu launcher keluar (maks 30 dtk) baru tutup job, `desktop.json` (D8). | Tes Pester/skrip `-Headless -DryRun` untuk keluaran STATUS; uji manual: tutup normal (MT5 ditutup tanpa Kill, tidak ada proses tersisa), kill paksa aplikasi (server, worker, MT5 ikut mati), server pinjaman tidak dimatikan, launcher lama tanpa `-Headless` tetap sama |
| T14-2 | Splash + halaman galat lokal (D2), IPC hanya untuk splash (D3), `single-instance`, `window-state`, ikon TradeDesk (dari logo ◆), judul jendela, devtools mati di rilis (D11). | Uji: instance kedua memfokuskan jendela; galat (port bentrok, password belum diset, venv hilang) tampil jelas dengan tombol Coba lagi/Lihat log; dari UI web `invoke` ditolak (lihat §6) |
| T14-3 | Installer NSIS per-user (D10), shortcut Start + desktop, pemilih folder backend saat pertama dibuka (D8). Perbarui `docs/panduan-pengguna.md`, `docs/instalasi-laptop-baru.md`, `docs/autostart.md`, CLAUDE.md. | Pasang dari installer di PC pengguna, buka dari Start, semua fitur R1–R7 lulus |
| T14-QA | Uji penuh dengan DB uji + akun demo: chart live, multi-chart, replay, Pine, jurnal (CSV, lampiran), layar penuh, alert, tutup/buka berulang 5x tanpa proses yatim (cek `tasklist`). Lalu `/review` Opus (menyentuh proses server dan terminal akun). | Semua lulus, tidak ada proses `python`/`terminal64` tertinggal |

Urutan: T14-0 → (persetujuan) → T14-1 → T14-2 → T14-3 → T14-QA. T14-1 dan T14-2 menyentuh file yang sama di `src-tauri/`, jadi dikerjakan berurutan oleh satu sesi Sonnet, bukan paralel.

## 5a. Hasil spike T14-0 (2026-11-17, docs/tasks/t14-0-spike.md)

| Risiko | Hasil |
|---|---|
| R1, R4, R6, R8 | Lulus |
| R2 | Lulus tanpa fallback |
| R3 | Lulus, tetapi unduhan kedua memunculkan prompt |
| R5 | Toast di dalam aplikasi jalan, tetapi `Notification` ditolak default wry |
| R7 | Lulus lewat CDP; pemilih native diuji manual |
| IPC remote | Terbukti ditolak |

Tambahan untuk T14-2: handler `PermissionRequested` WebView2 di Rust yang mengizinkan `Notifications` dan `MultipleAutomaticDownloads` hanya untuk origin `http://127.0.0.1:<port>` dan menolak izin lain. Ini tanpa plugin notification, sehingga D3 tetap berlaku.

## 6. Keamanan (wajib dicek di review)

- Origin web tidak punya IPC (D3). Tes: Tauri v2 tetap menyuntikkan `__TAURI_INTERNALS__` ke semua halaman, jadi yang diuji bukan keberadaannya, melainkan bahwa `__TAURI_INTERNALS__.invoke(...)` dari origin `127.0.0.1` **ditolak** (tidak ada capability `remote`).
- Navigasi jendela utama dibatasi ke `http://127.0.0.1:<port>` dan `https://<magicdns>`. Link luar dibuka di browser default, bukan di jendela aplikasi.
- Aplikasi tidak menyetel atau menghapus `TRADEDESK_ALLOW_REAL`; env pengguna diteruskan apa adanya ke server. Tes: env proses server = env aplikasi, tanpa variabel `TRADEDESK_*` tambahan selain `TRADEDESK_PORT`.
- `desktop.json` hanya berisi path dan port. Tidak ada password atau token.
- Bind tetap `127.0.0.1`. Aplikasi tidak membuka port baru.

## 7. Perkiraan

T14-0: setengah hari (sebagian besar pemasangan Rust dan pembuktian R1–R8). T14-1 sampai T14-3: 2–3 sesi Sonnet. QA dan review: 1 sesi.

## 8. Laporan /plan-eng-review (2026-11-17)

Temuan:
1. [CRITICAL] (8/10) D4 vs `backend/launch-desktop.ps1:213`: terminal MT5 dinyalakan worker (`backend/tradedesk/worker.py:134`) sehingga ikut Job Object; menutup job duluan berarti MT5 dimatikan paksa dan `-KeepTerminals` mustahil. **Diputuskan D2=A**: tutup rapi dulu, job terakhir; `-KeepTerminals` tidak ada di aplikasi desktop.
2. [INFORMATIONAL] (8/10) Struktur: rencana awal menulis ulang 219 baris launcher di Rust (logika ganda). **Diputuskan D1=B**: pakai ulang launcher lewat mode `-Headless`.
3. [INFORMATIONAL] (7/10) §6 tes IPC salah: Tauri v2 menyuntikkan `__TAURI_INTERNALS__` ke semua origin; IPC remote ditolak oleh ACL bila tidak ada capability `remote` (v2.tauri.app/reference/acl/capability). Koreksi faktual, tes diganti menjadi "invoke ditolak".
4. [INFORMATIONAL] (7/10) `backend/run-tailscale.ps1:52` `tailscale serve --bg` bertahan setelah aplikasi ditutup. Sama dengan perilaku sekarang; dicatat di D6, tidak diubah.
5. [INFORMATIONAL] (5/10) R2 fullscreen dan R5 Web Push di WebView2 tidak terkonfirmasi dari dokumentasi; sudah menjadi pembuktian spike T14-0.

Uji yang wajib: lihat T14-1..T14-QA. Regresi yang dijaga: launcher lama tanpa `-Headless` berperilaku sama (DryRun membandingkan keluaran sebelum/sesudah).
Performa: tidak ada jalur panas baru; aplikasi hanya membungkus UI yang sama.

## 9. /review Opus atas kode Tahap 14 (2026-11-18)

Cakupan:
- `backend/launch-desktop.ps1` (`-Headless`, `Stop-OwnedServer`, `Stop-IfSame`);
- `desktop/src-tauri/src/{main,origin,config,status,job}.rs`;
- capability;
- `frontend/src/{desktop.ts,alerts/notify.ts,alerts/useAlerts.ts,chart/SnapshotMenu.tsx}`.

Tidak ada kode order/akun yang tersentuh. Kunci tiga lapis tidak terpengaruh: aplikasi tidak menyetel env `TRADEDESK_*` apa pun selain lewat launcher (`TRADEDESK_PORT`).

Temuan:
1. [INFORMATIONAL] (7/10) `desktop/src-tauri/src/main.rs:21` `STOP_WAIT` = 30 dtk, sedangkan `launch-desktop.ps1:202-212` menutup terminal **berurutan**, maksimal 5 dtk per terminal, setelah server dimatikan. Dengan 5 atau lebih terminal yang lambat menutup, batas 30 dtk terlewati dan job membunuh sisa terminal secara paksa (D2 hanya mengizinkan itu saat crash). Pengguna sekarang punya 2–3 akun, jadi belum terjadi. Perbaikan murah: kirim `CloseMainWindow` ke semua terminal dulu, lalu tunggu bersama dengan batas 10 dtk total. Masuk TODOS.
2. [INFORMATIONAL] (5/10) `main.rs` spawn lalu assign ke job (bukan suspended). Ada jendela milidetik sebelum assign, tetapi PowerShell belum menyalakan anak. Risiko diterima dan alasannya tertulis di kode.
3. [INFORMATIONAL] (6/10) `launch-desktop.ps1` `Get-Terminals` menutup **semua** terminal terdaftar yang sedang jalan, termasuk yang dibuka manual oleh pengguna sebelum aplikasi dibuka. Ini perilaku lama yang dipertahankan dan sudah dijelaskan di panduan.

Positif:
- `origin.rs` murni dan dites (termasuk `127.0.0.1:8000.evil.com`);
- izin WebView2 default menolak;
- capability kosong untuk remote, perintah kustom hanya untuk halaman lokal (terbukti ditolak dari 127.0.0.1);
- `eval` memakai string yang di-escape `serde_json`;
- `Stop-IfSame` mencegah PID reuse;
- generation counter mencegah pembaca stdout lama mengubah UI setelah "Coba lagi".

VERDICT /review: LULUS, tanpa temuan KRITIS atau TINGGI.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| Eng Review | `/plan-eng-review` | Wajib sebelum tahap dibangun | 1 | CLEAR | 5 temuan, 2 keputusan (D1=B, D2=A), 1 koreksi tes |

VERDICT: ENG CLEARED, siap T14-0 setelah persetujuan pengguna.
OUTSIDE COVERAGE / CROSS-MODEL: dimatikan (review Codex dinonaktifkan pengguna).

NO UNRESOLVED DECISIONS
