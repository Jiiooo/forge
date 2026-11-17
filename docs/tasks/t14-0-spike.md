# Tugas: T14-0 Spike Tauri + WebView2

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-14-plan.md](../designs/tahap-14-plan.md) (§4 R1–R8, D1–D12, keputusan review D1=B, D2=A)

## Tujuan
Membuktikan bahwa aplikasi Tauri v2 minimal yang memuat UI TradeDesk dari server uji lokal bisa menjalankan fitur-fitur penting (R1–R8). Hasilnya dipakai untuk memutuskan apakah T14-1 dilanjutkan.
Ini **spike**: kode di `spikes/t14-0-tauri/`, bukan aplikasi akhir.

## Lingkup
- Boleh dibuat/diubah: `spikes/t14-0-tauri/**` (proyek Tauri minimal), file tugas ini (bagian Laporan), `.gitignore` (abaikan `spikes/t14-0-tauri/src-tauri/target/`).
- Boleh dipasang: Rust lewat `rustup` resmi (https://rustup.rs, toolchain `stable-x86_64-pc-windows-msvc`) dan Tauri CLI (`cargo install tauri-cli --version "^2" --locked`, atau `npm` `@tauri-apps/cli@2` di dalam folder spike). Workload C++ VS 2022 sudah terpasang.
- TIDAK boleh disentuh:
  - `backend/**`, `frontend/src/**`;
  - database dan password aplikasi pengguna, `backend/data/tradedesk.db`;
  - server pengguna di port 8000;
  - `launch-desktop.ps1`.

## Aturan keamanan (wajib)
- Server uji: port **8782**, `TRADEDESK_DB`, `TRADEDESK_ACCOUNTS`, `TRADEDESK_BACKUP_DIR`, `TRADEDESK_LOG_DIR`, dan `TRADEDESK_METRICS` diarahkan ke folder scratch di luar repo, dengan password uji sendiri (`python -m tradedesk.auth set-password` dengan `TRADEDESK_DB` uji). Akun di `accounts.json` uji boleh berisi akun demo pengguna yang terminalnya ada, atau kosong/palsu bila cukup untuk R1 (chart butuh data: pakai akun demo bila tersedia).
- **Jangan pernah** menyetel `TRADEDESK_ALLOW_REAL` dan **jangan mengirim order** apa pun. Alert uji boleh dibuat lalu dihapus.
- Jangan matikan terminal MT5 atau proses milik pengguna. Matikan hanya server uji yang kamu nyalakan.
- Spike memakai `devtools` dan boleh `cargo tauri dev`; installer belum perlu.

## Langkah
1. Pasang Rust + Tauri CLI. Catat versi (`rustc -V`, `cargo tauri -V`).
2. Buat proyek minimal di `spikes/t14-0-tauri/`:
   - jendela utama memuat `http://127.0.0.1:8782` (`tauri.conf.json` `app.windows[0].url` sebagai URL eksternal);
   - **tanpa** capability `remote` apa pun.
3. Nyalakan server uji (lihat Aturan), jalankan aplikasi, lalu isi tabel di bawah dengan bukti nyata:
   - **R1** Login dengan password uji: cookie sesi tersimpan, chart memuat, WebSocket `/api/ws` tersambung, harga bergerak bila pasar buka. Catat juga header `Origin` yang terlihat server.
   - **R2** Tombol "Layar penuh" / Shift+F / F11: apakah `requestFullscreen` membuat jendela penuh layar? Bila tidak, coba tangani event fullscreen WebView2 di Rust (`ContainsFullScreenElementChanged` lewat `webview.with_webview` / controller) lalu `window.set_fullscreen`, dan catat hasilnya.
   - **R3** Unduhan: ekspor CSV jurnal dan simpan PNG snapshot. Ke mana file tersimpan, dan apakah perlu handler?
   - **R4** Clipboard: salin snapshot ke clipboard.
   - **R5** Alert:
     - `'PushManager' in window` dan `navigator.serviceWorker`;
     - status izin `Notification`;
     - buat alert harga uji lalu lihat apakah notifikasi Windows muncul;
     - catat apakah toast di dalam aplikasi tetap muncul.
   - **R6** Pine: jalankan indikator Pine contoh dari aplikasi. Apakah iframe sandbox jalan dan isolasinya sama (lihat tes isolasi Tahap 7 bila ada)?
   - **R7** Unggah lampiran gambar ke catatan jurnal.
   - **R8** Versi toolchain berhasil build (`cargo tauri build --debug` cukup, atau `dev`).
   - **Keamanan IPC (§6 rencana):** di devtools halaman 127.0.0.1, `typeof window.__TAURI_INTERNALS__` dan hasil `window.__TAURI_INTERNALS__.invoke('plugin:app|version')` atau perintah bawaan lain. Harapan: **ditolak**. Tempel pesan galatnya.
4. Matikan server uji, pastikan tidak ada proses tersisa di port 8782.
5. Commit hanya folder spike, `.gitignore`, dan file tugas ini. Lalu `git push origin main`.

## Kriteria selesai
- [ ] Tabel R1–R8 + IPC terisi dengan bukti (perintah, keluaran, atau tangkapan layar di folder spike/`docs/tasks/t14-0-assets/` bila perlu, kecil saja)
- [ ] Rekomendasi pelaksana: lanjut T14-1 apa adanya / lanjut dengan perubahan (sebutkan) / berhenti
- [ ] Tidak ada perubahan di `backend/` atau `frontend/src/`
- [ ] Commit + push

## Berhenti dan lapor bila
- Pemasangan Rust atau Tauri gagal, atau butuh hak admin atau persetujuan pengguna (misalnya UAC).
- R1 gagal (login/WS tidak jalan): ini blocker, laporkan temuan tanpa memperbaiki backend.
- Ada godaan mengubah backend/frontend agar spike lulus: jangan, laporkan saja.

## Laporan (diisi pelaksana)

Dijalankan 2026-11-17. Toolchain: rustc 1.100.0, cargo 1.100.0, tauri-cli 2.12.5 (npm `@tauri-apps/cli@^2` di folder spike), crate `tauri` 2.x, WebView2 Edg/157.0.4341.46. Rust dipasang lewat rustup per-pengguna (tanpa UAC). Server uji: port 8782, DB/password/backup/log/metrik di scratch, 1 akun demo (`exness-demo-1`). Aplikasi dikendalikan lewat CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`), jadi semua bukti berasal dari WebView2 Tauri yang sebenarnya, bukan browser lain.

| # | Hasil | Bukti / catatan |
|---|---|---|
| R1 | LULUS | Login password uji lewat UI → `/api/login` OK, chart muat (10 canvas, XAUUSD M15), cookie sesi httpOnly (`document.cookie` kosong, sesi tetap jalan). WS `/api/ws` "accepted" di log server; harga bergerak (3859.328 → 3859.855 dalam 8 dtk). `location.origin` = `http://127.0.0.1:8782`, jadi `Origin` yang dilihat server sama dengan browser biasa. |
| R2 | LULUS tanpa handler Rust | Klik "Layar penuh": `document.fullscreenElement` ada, `innerWidth/Height` 1536x864 = `screen`, rect jendela Win32 (0,0)-(1536,864) penuh layar; `exitFullscreen()` mengembalikan jendela. WebView2 menerjemahkan `requestFullscreen` ke jendela native sendiri. Fallback `ContainsFullScreenElementChanged` tidak perlu. |
| R3 | LULUS dengan catatan | CSV jurnal (`<a download>`) langsung tersimpan senyap ke `~/Downloads/jurnal.csv` tanpa dialog. Unduhan kedua dalam sesi memunculkan prompt WebView2 native "http://127.0.0.1:8782 wants to Download multiple files" (Block/Allow); PNG baru tersimpan setelah Allow (`TradeDesk_XAUUSD_M15_..png` di Downloads). Perlu keputusan T14-1: tangani `DownloadStarting`/izin "automatic downloads" di Rust, atau terima prompt sekali. |
| R4 | LULUS | "Salin gambar" di dialog Snapshot: `[Clipboard]::ContainsImage()` = True di Windows (STA). `isSecureContext` true, izin `clipboard-write` granted. |
| R5 | SEBAGIAN | `PushManager` dan `serviceWorker` ada (SW terdaftar), tetapi `Notification.requestPermission()` langsung `denied` tanpa prompt (default wry menolak), `pushManager.permissionState` = prompt, belum ada langganan. Alert harga uji (`cross`) menembak di server (status `fired`) dan toast di dalam aplikasi muncul ("⏰ XAUUSD spike T14b @ 3861.447", ditangkap MutationObserver). Notifikasi sistem Windows TIDAK dapat dicoba karena izin ditolak. Web Push lewat WebView2 belum terbukti. Rekomendasi: T14-1 menambah notifikasi native lewat plugin Tauri notification (IPC hanya untuk jendela lokal) atau andalkan HP sebagai kanal push. |
| R6 | LULUS | Skrip Pine `ta.sma(close,20)` disimpan dan dipasang dari dialog Indikator. Ada 1 iframe `sandbox="allow-scripts"` (srcdoc). Dari dalam iframe: `location.origin` = `null`, `document.cookie` → SecurityError (tanpa allow-same-origin), `window.parent.document` → SecurityError, `fetch('http://127.0.0.1:8782/api/accounts')` → Failed to fetch, `localStorage` → SecurityError. Isolasi sama seperti di Chrome. Catatan: garis SMA tidak diverifikasi secara visual (chart canvas), hanya pemasangan dan iframe aktif. |
| R7 | LULUS (picker native tidak diuji) | Ada trade jurnal (sinkron deal demo, 43 baris). Detail trade → `<input type=file accept=image/png,image/jpeg>`; file di-set lewat CDP `DOM.setFileInputFiles` (dialog pemilih file native tidak dibuka). Log server: `POST /api/journal/files/exness-demo-1/5063272044` lalu `GET .../files/<id>` 200; UI "Lampiran (1/5)", `<img>` naturalWidth 512. Perlu uji manual pemilih native oleh pengguna. |
| R8 | LULUS | `cargo build` (profil dev) selesai 1 mnt 59 dtk; `target/debug/t14-0-tauri.exe` berjalan. Layout: `spikes/t14-0-tauri/` (package.json, dist/index.html placeholder, src-tauri/{Cargo.toml,build.rs,src/main.rs,tauri.conf.json,icons}). Tanpa capability `remote`. |
| IPC | DITOLAK (sesuai harapan) | Halaman 127.0.0.1: `typeof window.__TAURI_INTERNALS__` = `object` (objek ada, tetapi semua perintah ditolak). `invoke('plugin:app|version')` → `app.version not allowed. Permissions associated with this command: core:app:allow-version, core:app:default`; `plugin:app|name`, `plugin:window|set_title`, `plugin:event|listen` ditolak dengan pola pesan sama; `nonexistent_cmd` → `not allowed. Plugin not found`. Di iframe sandbox (origin null) `__TAURI_INTERNALS__.invoke` ada tetapi panggilan menggantung 8 dtk tanpa hasil (tidak ada jalur IPC). |

Catatan lain:
- Server uji menyalakan terminal demo `exness-demo-1` (PID 7284) lewat worker; terminal itu tidak ada sebelum spike dan sengaja tidak saya matikan (aturan: jangan matikan proses MT5). Server 8782 sudah dimatikan; port 8782 kosong, port 8000 tidak disentuh.
- Berkas tes di `~/Downloads` (`jurnal.csv`, 2 PNG) sudah saya hapus. DB uji berisi alert/skrip Pine/lampiran uji (di scratch, bukan DB pengguna).
- `.gitignore`: ditambah `spikes/t14-0-tauri/src-tauri/target/` dan `node_modules/`. Juga `src-tauri/gen/` dan `build.log` tidak di-commit.

Rekomendasi: **lanjut T14-1 dengan perubahan kecil**: (1) tambah penanganan izin unduhan dan notifikasi di Rust (`DownloadStarting` atau auto-izin untuk origin 127.0.0.1:port, serta notifikasi native karena Web Push `denied` di WebView2/wry); (2) tetap tanpa capability `remote` (IPC terbukti ditolak); (3) layar penuh tidak perlu fallback Rust; (4) uji manual pemilih file native dan garis Pine oleh pengguna di T14-1.

## Review (diisi perancang)

**LULUS (Opus, 2026-11-17).** Lingkup bersih: commit 903b33a hanya mengubah `spikes/t14-0-tauri/`, `.gitignore`, dan file tugas ini. Bukti R1–R8 + IPC dari WebView2 asli (CDP) meyakinkan.

Keputusan yang dibawa ke T14-1:
- **Notifikasi (R5):** jangan pakai plugin notification. Plugin itu butuh IPC dari halaman, padahal D3 menolak semua IPC remote. Sebagai gantinya, Rust menangani event WebView2 `PermissionRequested`: izinkan `Notifications` hanya untuk origin `http://127.0.0.1:<port>`, tolak izin lain. Dengan begitu `new Notification()` dari UI jalan tanpa IPC. Web Push ke desktop tidak dikejar; HP tetap menjadi kanal push.
- **Unduhan (R3):** di handler yang sama, izinkan `MultipleAutomaticDownloads` hanya untuk origin itu. File tetap disimpan ke Downloads seperti di browser.
- **Fullscreen (R2):** tidak perlu fallback Rust.
- **Pengguna (uji manual di T14-QA):** pemilih file native untuk lampiran, dan garis Pine terlihat di chart.
- Terminal demo `exness-demo-1` yang dinyalakan server uji dibiarkan menyala (sesuai aturan). Pengguna boleh menutupnya sendiri.
