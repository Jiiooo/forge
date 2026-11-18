# Tugas: T14-2 Aplikasi desktop: jendela, izin, splash, ikon

Status: SIAP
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

## Review (diisi perancang)
