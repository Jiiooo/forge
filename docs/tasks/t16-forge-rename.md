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
- [ ] pytest dan Vitest lulus, `tsc -b` bersih, `cargo test` (desktop) lulus
- [ ] `grep -ri tradedesk` di teks yang tampil ke pengguna (frontend/src, pesan HTTP backend, main.rs, manifest) hanya tersisa yang sengaja (path data, identifier)
- [ ] Installer `Forge_0.16.0_x64-setup.exe` dibangun via `desktop\build-bundle.ps1`
- [ ] Bukti tertulis bahwa uninstall diam TradeDesk lama tidak menyentuh `%APPDATA%\TradeDesk` (baca skrip NSIS Tauri + uji di folder/env uji)
- [ ] Screenshot topbar + tab browser + splash dengan nama/ikon Forge (server uji port 8782, data uji)
- [ ] Commit + `git push origin main`

## Berhenti dan lapor bila
- Penggantian nama ternyata memindahkan/menghilangkan data, sesi, atau localStorage
- Uninstall lama tidak bisa dibuktikan aman
- Butuh keputusan pengguna

## Laporan (diisi pelaksana)

## Review (diisi perancang)
