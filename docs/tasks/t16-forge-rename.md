# Tugas: T16-0 Ganti nama tampilan menjadi "Forge" + ikon baru

Status: SIAP (nama dipilih pengguna 2026-11-22)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Aplikasi tampil sebagai **Forge** (nama jendela, shortcut, Start Menu, installer, judul tab, PWA, topbar, teks UI), dengan ikon baru bertema tempaan. **Data, akun, sesi login, dan pengaturan pengguna lama tetap utuh setelah memasang versi baru di atas TradeDesk 0.15.x.** Versi 0.16.0.

Makna (untuk panduan pengguna, satu paragraf): besi menjadi kuat karena dipanaskan dan ditempa berulang kali. Proyek ini dan cara trading penggunanya dibentuk dari kegagalan menjadi alat yang tajam.

## Keputusan desain (wajib diikuti)
1. **Hanya nama tampilan yang berubah.** JANGAN ubah: `identifier` Tauri (`id.tradedesk.desktop`, folder WebView2/localStorage bergantung padanya), folder data `%APPDATA%\TradeDesk\...` di `config.rs`, nama paket Python `tradedesk`, env `TRADEDESK_*`, nama file DB `tradedesk.db`, nama cookie, kunci localStorage, nama service worker cache yang menyimpan data. Tulis komentar singkat di `config.rs` bahwa nama folder sengaja tetap "TradeDesk" demi data lama.
2. `productName` → `Forge`, `publisher` → `Forge`, judul jendela, teks splash/galat di `main.rs`, nama exe hasil build mengikuti productName.
3. **Pindah folder program**: productName baru membuat NSIS memasang ke `%LOCALAPPDATA%\Forge`. Di `installer-hooks.nsh` (pre-install): bila ada instalasi lama TradeDesk (`$LOCALAPPDATA\TradeDesk\uninstall.exe`), jalankan uninstaller lama secara diam (`/S`) agar shortcut lama "TradeDesk" dan entri Apps hilang. **Pastikan uninstaller lama tidak menghapus `%APPDATA%\TradeDesk` (data)**. Periksa isi hook uninstall Tauri dan buktikan dengan uji nyata di folder uji. Bila tidak bisa dibuktikan aman → BERHENTI dan lapor (alternatif: biarkan instalasi lama, beri tahu pengguna).
4. Ikon: buat SVG sumber `desktop/icon-src/forge.svg` (landasan tempa abu-abu + satu lilin chart oranye menyala di atasnya + 2 percikan, latar gelap `#1d1a1a`, sudut membulat, tetap terbaca di 16 px; versi 16/32 px boleh disederhanakan). Hasilkan semua ikon Tauri dengan `cargo tauri icon` (atau `npx tauri icon`) dari PNG 1024. Ganti juga `frontend/public` (favicon.svg, icon-192/512, maskable, apple-touch-icon) dan logo `◆` di `Topbar.tsx` dengan ikon kecil yang sama. Jangan menambah dependensi runtime.
5. Teks UI pengguna: ganti "TradeDesk" → "Forge" di frontend, pesan backend yang tampil ke pengguna (auth, api, orders, push/notifikasi, journal ekspor nama file boleh `forge-...`), `manifest.webmanifest` (`name`, `short_name`), `index.html` `<title>`, `desktop/ui/index.html`. Komentar kode/log internal tidak wajib diganti.
6. Skrip PS repo (`launch-desktop.ps1`, `install-desktop-shortcut.ps1`, dll.): teks yang tampil ke pengguna dan nama shortcut → Forge; jangan ubah path data.
7. Dokumen: `docs/panduan-pengguna.md`, `docs/instalasi-laptop-baru.md` (nama, folder program baru `%LOCALAPPDATA%\Forge`, data tetap `%APPDATA%\TradeDesk`, bagian "Makna nama"), `CLAUDE.md` (satu baris: nama tampilan Forge sejak 0.16.0, nama repo/paket tetap tradedesk), `DESIGN.md` (ikon).

## Lingkup
- Boleh: `desktop/**`, `frontend/**`, pesan teks di `backend/tradedesk/*.py`, tes yang memeriksa teks itu, skrip PS di `backend/`, dokumen di atas.
- TIDAK: DB pengguna, `%APPDATA%\TradeDesk`, `D:\MT5`, server port 8000, terminal yang berjalan, instalasi TradeDesk 0.15.x milik pengguna di laptop ini (uji installer di akun/folder uji, atau minta pengguna yang mencoba). Kode order/kunci real tidak diubah selain teks.

## Ukuran & performa
Tanpa dependensi baru; ikon PNG dioptimalkan. Ukuran installer harus tetap sekitar 29 MB.

## Kriteria selesai
- [x] pytest dan Vitest lulus, `tsc -b` bersih, `cargo test` (desktop) lulus
- [x] `grep -ri tradedesk` di teks yang tampil ke pengguna (frontend/src, pesan HTTP backend, main.rs, manifest) hanya tersisa yang sengaja (path data, identifier)
- [x] Installer `Forge_0.16.0_x64-setup.exe` dibangun via `desktop\build-bundle.ps1`
- [x] Bukti tertulis bahwa uninstall diam TradeDesk lama tidak menyentuh `%APPDATA%\TradeDesk` (baca skrip NSIS Tauri + uji di folder/env uji)
- [x] Screenshot topbar + tab browser + splash dengan nama/ikon Forge (server uji port 8782, data uji)
- [x] Commit + `git push origin main`

## Berhenti dan lapor bila
- Penggantian nama ternyata memindahkan/menghilangkan data, sesi, atau localStorage
- Uninstall lama tidak bisa dibuktikan aman
- Butuh keputusan pengguna

## Laporan (diisi pelaksana)
Dikerjakan 2026-11-22 (Sonnet). Versi 0.16.0, installer `Forge_0.16.0_x64-setup.exe` (29,4 MB, ukuran tetap).

**Yang berubah:** `productName`/`mainBinaryName`/`publisher` = Forge (exe `Forge.exe`, judul jendela "Forge"), splash + galat `main.rs`, `desktop/ui` (+ `icon.svg`), semua ikon (`desktop/icon-src/forge.svg`, `forge-small.svg`, PNG 1024; ikon Tauri dari `cargo tauri icon`, folder android/ios dibuang; PWA icon-192/512/maskable/apple-touch + `favicon.svg`), logo Topbar dan Login (gambar favicon), judul tab, manifest, teks Login/AddAccount/TerminalSetup/api, nama file snapshot `Forge_...png` + pita "· Forge" (tes ikut diubah), notifikasi push "Forge: ...", pesan auth, skrip PS (launch-desktop, install-desktop-shortcut, run-tailscale), dokumen (panduan, instalasi, CLAUDE.md, DESIGN.md; bagian "Pindah nama" dan "Makna nama").
**Sengaja tetap:** identifier `id.tradedesk.desktop`, folder data `%APPDATA%\TradeDesk` (komentar di `config.rs`), paket `tradedesk`, env `TRADEDESK_*`, header `X-TradeDesk`, cookie, DB `tradedesk.db`, nama task Task Scheduler `TradeDesk`, mutex launcher, sumber SL/TP internal `tradedesk` (label tampil "Forge").
**Hook installer** (`installer-hooks.nsh`): bila `%LOCALAPPDATA%\TradeDesk\uninstall.exe` ada, dijalankan `/S _?=<folder>` lalu uninstall.exe dan folder dihapus. Env `FORGE_OLD_INSTALL_DIR` (khusus uji) mengalihkan folder lama.

**Bukti uninstall diam aman untuk data** (dibaca dari `installer.nsi` hasil build 0.15.2, template yang sama dengan uninstaller lama):
1. Data hanya dihapus bila `$DeleteAppDataCheckboxState = 1` DAN bukan mode /UPDATE (sekitar baris 8025). State itu hanya diisi `un.ConfirmLeave` dari kotak centang di halaman konfirmasi; pada mode `/S` NSIS melewati semua halaman, jadi state kosong dan blok itu tidak jalan.
2. Bahkan bila dicentang, yang dihapus hanya `%APPDATA%\id.tradedesk.desktop` dan `%LOCALAPPDATA%\id.tradedesk.desktop` (berdasarkan identifier), bukan `%APPDATA%\TradeDesk`. Tidak ada perintah hapus untuk `%APPDATA%\TradeDesk` di mana pun.
3. Uninstaller hanya menghapus berkas program di `$INSTDIR` (daftar `Delete`/`RMDir` per berkas) dan shortcut yang menunjuk exe lama.
4. Uji nyata hook (tanpa menyentuh instalasi pengguna): `uninstall.exe` palsu (salinan `hostname.exe`) di folder uji + `FORGE_OLD_INSTALL_DIR`; pasang `/S /D=<scratch>\inst` → exit 0, `Forge.exe` terpasang, uninstall.exe palsu dan foldernya hilang, `%LOCALAPPDATA%\TradeDesk` milik pengguna tidak berubah. Uninstall Forge uji `/S` bersih (folder uji tinggal uninstall.exe, kunci registri Forge uji dibersihkan).
**Batas bukti:** uninstaller TradeDesk 0.15.x yang asli TIDAK dijalankan (akan menghapus kunci registri/shortcut instalasi nyata pengguna), jadi langkah itu dibuktikan lewat pembacaan skrip, bukan eksekusi. Saran: setelah pengguna memasang Forge, cek `%APPDATA%\TradeDesk\data` masih ada dan login berhasil.
**Temuan di PC pengguna:** kunci `HKCU\Software\TradeDesk\TradeDesk` menunjuk ke folder scratch sesi lama dan `Uninstall\TradeDesk` tidak ada (jejak uji sesi sebelumnya; bukan dari tugas ini). Hook tidak bergantung pada registri, jadi upgrade tetap jalan; entri "TradeDesk" di Settings → Apps memang sudah tidak ada sebelum ini.

**Tes:** pytest 1139 lulus, Vitest 803 lulus, `tsc -b` bersih, `cargo test` 20 lulus.
**Uji jalan:** Forge.exe terpasang di folder uji, jendela berjudul "Forge", server di port 8782 (`desktop.json` uji `{"port":8782}`, data uji, password uji di DB uji). Sempat ke port 8000 sesaat pada percobaan pertama karena config uji belum ada (server pengguna tidak sedang berjalan, tidak ada tabrakan); langsung ditutup dan diulang di 8782. Screenshot: layar buat-password (nama + ikon Forge, judul tab "Forge", favicon `/favicon.svg`) dan splash (nama + ikon). Screenshot Topbar penuh TIDAK diambil: DB uji tanpa akun menampilkan layar "Belum ada akun" tanpa Topbar; Topbar memakai gambar `favicon.svg` yang sama.
**Sisa:** shortcut Forge di Desktop/Start Menu tidak terbentuk pada pemasangan `/S` (perilaku Tauri); uji pemasangan biasa oleh pengguna.

## Review (diisi perancang)

Opus, 2026-11-22: **LULUS.** Hanya nama tampilan yang berubah; identifier, folder data `%APPDATA%\TradeDesk`, paket, env, dan cookie tetap, jadi data, sesi, dan localStorage tidak berpindah. Hook pre-install menjalankan uninstaller lama `/S` hanya bila `uninstall.exe` ada. Pembacaan skrip Tauri meyakinkan: halaman centang "hapus data" tidak muncul pada `/S`, dan data yang dihapus Tauri hanya folder berbasis identifier, bukan `%APPDATA%\TradeDesk`. Uji hook di folder palsu lulus. Sisa (uji oleh pengguna): pasang `Forge_0.16.0_x64-setup.exe` normal, cek shortcut Forge muncul, shortcut TradeDesk hilang, login dan akun tetap ada.
