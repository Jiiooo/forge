# Tugas: T14-0 Spike Tauri + WebView2

Status: SIAP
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

| # | Hasil | Bukti / catatan |
|---|---|---|
| R1 | | |
| R2 | | |
| R3 | | |
| R4 | | |
| R5 | | |
| R6 | | |
| R7 | | |
| R8 | | |
| IPC | | |

Rekomendasi:

## Review (diisi perancang)
