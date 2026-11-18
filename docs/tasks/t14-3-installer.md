# Tugas: T14-3 Aplikasi desktop: installer, notifikasi alert, dokumen

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-14-plan.md](../designs/tahap-14-plan.md) (D10, T14-3). Sebelumnya: [t14-2-window.md](t14-2-window.md); lihat Review-nya, tindak lanjut 1–2.

## Tujuan
- TradeDesk bisa dipasang dari installer `.exe` per-user, lalu dibuka dari Start Menu atau desktop.
- Di aplikasi desktop, alert server muncul sebagai notifikasi Windows.
- Menu snapshot yang tidak bisa jalan di desktop disembunyikan.
- Dokumen pengguna diperbarui.

## Lingkup
- Boleh diubah:
  - `desktop/**`;
  - `frontend/src/alerts/**`, `frontend/src/chart/SnapshotMenu.tsx` (+ tesnya), dan satu helper kecil `frontend/src/desktop.ts` bila perlu;
  - `backend/install-desktop-shortcut.ps1` (hanya untuk pesan/opsi, lihat langkah 4);
  - `docs/panduan-pengguna.md`, `docs/instalasi-laptop-baru.md`, `docs/autostart.md`, `CLAUDE.md` (status Tahap 14 + baris tabel tahapan), `TODOS.md`;
  - file tugas ini.
- TIDAK boleh:
  - `backend/tradedesk/**`, `spikes/`;
  - kode order/akun di frontend;
  - DB, password, dan server port 8000 milik pengguna.

## Aturan keamanan (wajib)
- Sama dengan T14-2: uji hanya di port 8782 (**selalu set `TRADEDESK_PORT=8782`** saat menyalakan server uji), dengan DB, password, dan `desktop.json` uji di scratch, dan hanya akun demo.
- Tidak ada order. Jangan menyetel `TRADEDESK_ALLOW_REAL`.
- Jangan menyentuh terminal MT5 yang bukan milik uji.
- **Installer:** boleh dipasang untuk uji (per-user, tanpa admin), tetapi saat uji `desktop.json` harus menunjuk port 8782 lewat `TRADEDESK_DESKTOP_CONFIG`. Setelah uji, **uninstall** lalu pastikan Start Menu, shortcut desktop, dan folder instalasi bersih. Pemasangan final di PC pengguna dilakukan pengguna sendiri mengikuti panduan.
- Shortcut launcher lama milik pengguna ("TradeDesk" di desktop) jangan dihapus atau ditimpa. Bila installer membuat shortcut dengan nama yang sama, beri nama berbeda saat uji, atau cadangkan dulu dan pulihkan. Jelaskan pilihanmu.

## Langkah
1. **Notifikasi alert di desktop:**
   - Deteksi aplikasi desktop dengan `'__TAURI_INTERNALS__' in window`. Tauri menyuntikkannya ke semua halaman, lihat T14-0.
   - Saat event WS `alert_fired` diterima (`useAlerts.ts`), aplikasi desktop dengan `Notification.permission === 'granted'` memanggil `navigator.serviceWorker.ready.then(r => r.showNotification(...))`. Judul dan isi sama dengan notifikasi Web Push yang sudah ada (cek service worker), dengan `tag` = id alert supaya tidak dobel.
   - Di browser biasa tidak ada perubahan perilaku: Web Push tetap jalan dan tidak ada notifikasi dobel.
   - Di pengaturan notifikasi (`notify.ts`), aplikasi desktop tidak mencoba `pushManager.subscribe` (pasti gagal di WebView2). Tampilkan teks "Notifikasi Windows aktif selama aplikasi terbuka" dan tombol minta izin `Notification.requestPermission()`.
   - Tes Vitest:
     - desktop + izin granted → `showNotification` dipanggil sekali per id;
     - browser → tidak dipanggil;
     - desktop + izin denied → tidak dipanggil.
2. **Snapshot:** di desktop, sembunyikan opsi "buka di tab baru" (`SnapshotMenu.tsx:38`). Tes Vitest untuk kedua kondisi.
3. **Installer NSIS (D10):**
   - `tauri.conf.json` `bundle.active=true`, `targets: ["nsis"]`, `nsis.installMode: "currentUser"`, bahasa Indonesia bila tersedia (bila tidak, Inggris), shortcut Start Menu + desktop bernama "TradeDesk", productName "TradeDesk", versi `0.14.0`.
   - Build rilis dengan `cargo tauri build`.
   - Saat pertama kali dibuka tanpa `desktop.json`, aplikasi yang terpasang di `%LOCALAPPDATA%\Programs\TradeDesk` tidak bisa menebak `backend/` dari lokasi exe, jadi tombol "Pilih folder backend…" (T14-2) yang dipakai. Pastikan alur ini jalan dari hasil instalasi.
   - Catat ukuran installer dan lokasinya. Installer **tidak** di-commit: tambahkan `desktop/src-tauri/target/` ke `.gitignore` (sudah ada?).
   - Uji:
     - pasang;
     - buka dari Start Menu dengan config uji (8782) → UI tampil, notifikasi alert uji muncul, tutup tanpa proses tersisa;
     - instance kedua dari shortcut desktop memfokuskan jendela yang sama;
     - uninstall → bersih.
   - Catat peringatan SmartScreen ("unknown publisher") bila muncul.
4. **Launcher lama tetap cadangan:**
   - `install-desktop-shortcut.ps1` tidak diubah perilakunya;
   - hanya tambahkan catatan di keluarannya bahwa aplikasi desktop (installer) kini menjadi cara utama;
   - jangan buat shortcut otomatis.
5. **Dokumen:**
   - `docs/panduan-pengguna.md`: bagian "Aplikasi desktop" (pasang, pertama kali pilih folder backend, notifikasi, layar penuh, tutup = server dan MT5 dimatikan rapi, cadangan launcher lama, SmartScreen, pemecahan masalah: halaman galat, Coba lagi, folder log).
   - `docs/instalasi-laptop-baru.md`: langkah opsional memasang Rust + build installer, atau menyalin installer dari PC lama. Backend dan venv tetap wajib.
   - `docs/autostart.md`: hubungan dengan autostart dan mode "sudah-jalan" (aplikasi meminjam server, tidak mematikannya).
   - `CLAUDE.md`: baris tabel Tahap 14, status, dan cara build (`cd desktop/src-tauri; cargo tauri build`).
   - `TODOS.md`: uji pengguna tertunda, yaitu Tailscale port 8000 lewat aplikasi, pemilih file lampiran native, dan garis Pine terlihat.
6. Tes:
   - `npm test` dan `npm run build` (frontend);
   - `cargo test` (desktop);
   - pytest backend tetap lulus.
7. Commit dan `git push origin main`.

## Kriteria selesai
- [ ] Langkah 1–6 dengan bukti di Laporan
- [ ] Uninstall bersih; shortcut launcher lama pengguna utuh
- [ ] Tidak ada perubahan di `backend/tradedesk/` atau kode order/akun
- [ ] Commit + push

## Berhenti dan lapor bila
- Installer butuh admin/UAC.
- Perubahan notifikasi ternyata harus menyentuh backend.
- Shortcut milik pengguna terancam tertimpa dan tidak ada cara aman.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
