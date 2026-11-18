# Tugas: T14-3 Aplikasi desktop: installer, notifikasi alert, dokumen

Status: SELESAI, menunggu review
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
- [x] Langkah 1–6 dengan bukti di Laporan
- [x] Uninstall bersih; shortcut launcher lama pengguna utuh
- [x] Tidak ada perubahan di `backend/tradedesk/` atau kode order/akun
- [x] Commit + push

## Berhenti dan lapor bila
- Installer butuh admin/UAC.
- Perubahan notifikasi ternyata harus menyentuh backend.
- Shortcut milik pengguna terancam tertimpa dan tidak ada cara aman.

## Laporan (diisi pelaksana)

Semua uji di port 8782 (`TRADEDESK_PORT=8782`), DB/password/`desktop.json`/log di scratch `t143`, akun demo `exness-demo-1`, port debug WebView2 9343. Tidak ada order, `TRADEDESK_ALLOW_REAL` tidak disetel, server/DB/password pengguna di port 8000 tidak disentuh. Tidak ada perubahan di `backend/tradedesk/` maupun kode order/akun.

**1. Notifikasi alert desktop.** `frontend/src/desktop.ts` (`isDesktopApp()` = `'__TAURI_INTERNALS__' in window`), `showDesktopAlert` di `alerts/notify.ts` dipanggil dari `useAlerts.ts` pada `alert_fired` (judul/isi sama dengan `push.compose`: "⏰ SIMBOL harga" / pesan, `tag` = `alert-<id>`). `NotifyPanel` di desktop tidak memanggil `pushManager.subscribe`; menampilkan "Notifikasi Windows aktif selama aplikasi terbuka." atau tombol "Izinkan notifikasi". Tes `alerts/desktopNotify.test.tsx`: desktop+granted → 1 panggilan dengan tag id; browser → 0; desktop+denied → 0. Uji nyata di aplikasi terpasang: 4 alert cross BTCUSD (demo), 2 terpicu → `registration.getNotifications()` memuat 2 notifikasi `alert-t143-n64401` dan `alert-t143-n64407` (satu per id, tidak dobel), toast Windows terlihat di layar.

**2. Snapshot.** "Buka di tab baru" disembunyikan di desktop (`SnapshotMenu.tsx`); 2 tes (browser ada, desktop tidak ada, Unduh PNG tetap ada).

**3. Installer.** `tauri.conf.json`: `bundle.active=true`, `targets:["nsis"]`, `nsis.installMode=currentUser`, versi 0.14.0 (juga `Cargo.toml`), publisher TradeDesk. Bahasa: **Inggris** (Tauri belum menerjemahkan Indonesia; build dengan Indonesian memberi peringatan "not translated"). Build: `cd desktop; npm run tauri build` (cargo tauri tidak terpasang sebagai subperintah; CLI dari npm), hasil `desktop/src-tauri/target/release/bundle/nsis/TradeDesk_0.14.0_x64-setup.exe`, **2,04 MiB**, tidak di-commit (`desktop/src-tauri/target/` sudah di `.gitignore`).
- Pasang `/S`: exit 0 dalam 1,8 dtk, tanpa UAC/admin. **Lokasi sebenarnya `%LOCALAPPDATA%\TradeDesk`** (bukan `Programs\TradeDesk`): `tradedesk-desktop.exe` + `uninstall.exe`. Shortcut `Desktop\TradeDesk.lnk` dan `Start Menu\Programs\TradeDesk.lnk` (nama sama dengan launcher lama).
- Pertama dibuka tanpa `desktop.json`, dari Start Menu: halaman galat "folder backend TradeDesk tidak ditemukan" dengan tombol Coba lagi / Buka folder log / Pilih folder backend… (screenshot scratch `first-run.png`). Dialog native tidak saya klik (akan menulis `%APPDATA%\TradeDesk\desktop.json` pengguna); logika pemilih sudah lulus uji di T14-2 dengan build yang sama.
- Dengan config uji: UI tampil 4 dtk (`desktop=true`, izin Notification bisa `granted`), login uji, alert → notifikasi (butir 1). Instance kedua dari shortcut Desktop: tetap 1 proses (instance kedua keluar, jendela yang ada difokuskan). Tutup jendela (WM_CLOSE): app keluar 3 dtk, tidak ada `tradedesk-desktop`/`python`/`terminal64`/launcher tersisa, port 8782 bebas.
- SmartScreen: tidak muncul pada pemasangan senyap `/S` di PC ini; pada pemasangan interaktif tanpa tanda tangan kemungkinan "unknown publisher" (dicatat di panduan).
- Uninstall `/S`: exit 0; folder instalasi hilang, kedua shortcut hilang, entri Uninstall HKCU hilang. Tersisa hanya data aplikasi yang sudah ada sejak T14-2 (`%APPDATA%\id.tradedesk.desktop\.window-state.json`, `%LOCALAPPDATA%\id.tradedesk.desktop\EBWebView`), tidak dihapus.
- **Shortcut launcher lama pengguna:** karena installer memakai nama yang sama, sebelum pasang saya memindahkan `Desktop\TradeDesk.lnk` dan `Programs\TradeDesk.lnk` milik pengguna ke scratch (salinan cadangan juga dibuat), lalu setelah uninstall mengembalikannya. SHA256 sama dengan sebelum uji (Desktop `9C6EE711…375A`, Programs `CE715338…4746`). Pada pemasangan nyata oleh pengguna shortcut lama memang tertimpa; ini dijelaskan di panduan beserta cara memasang ulang launcher.
- Catatan uji: percobaan pertama CDP gagal karena port debug 9333 dipakai proses WebView2 lain di PC (bukan milik uji ini), jadi saya pakai 9343. Peluncuran lewat `.lnk` tidak mewarisi env uji (tetap membuka halaman pilih-folder, tidak ada server dinyalakan); uji dengan config 8782 dilakukan dengan menjalankan exe terpasang yang sama langsung.

**4. Launcher lama.** `install-desktop-shortcut.ps1` hanya ditambah catatan di keluarannya; perilaku tidak berubah, tidak ada shortcut otomatis.

**5. Dokumen.** `docs/panduan-pengguna.md` bagian 17 (Aplikasi desktop), `docs/instalasi-laptop-baru.md` bagian 13, `docs/autostart.md` bagian 8, `CLAUDE.md` (status + baris tabel Tahap 14 + cara build), `TODOS.md` (uji pengguna tertunda).

**6. Tes.** `npm test` 794 lulus (79 file), `npm run build` OK, `cargo test` 14 lulus, pytest 1111 lulus.

**Catatan untuk perancang.** Lokasi instalasi per-user Tauri v2 adalah `%LOCALAPPDATA%\TradeDesk` (instruksi tugas menyebut `Programs\TradeDesk`). Peringatan Windows "Chrome PWA TradeDesk" di daftar Uninstall adalah milik pengguna dan tidak disentuh.

## Review (diisi perancang)

**LULUS (Opus, 2026-11-18).** Commit a9e9077. Lingkup bersih: tidak ada perubahan di `backend/tradedesk/` atau kode order/akun.
- `npm test` 794, `cargo test` 14, dan pytest 1111 lulus.
- Notifikasi desktop dideduplikasi per `tag` id, dan browser biasa tidak berubah (tes 3 kondisi).
- Uninstall bersih. Shortcut launcher lama pengguna dicadangkan lalu dipulihkan (hash sama).

Catatan:
- Lokasi instalasi yang benar adalah `%LOCALAPPDATA%\TradeDesk`; rencana menyebut `Programs`, tetapi itu salah.
- Shortcut installer menimpa shortcut launcher lama yang bernama sama. Ini sudah dijelaskan di panduan.

Sisa Tahap 14: T14-QA (uji penuh + `/review` Opus) dan uji pengguna di TODOS.
