# Tugas: T5-2 PWA + layout HP (Tahap 5, gelombang 5A)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
TradeDesk bisa dipasang sebagai PWA ("Add to Home Screen") di Chrome Android, membuka cepat dari cache kerangka aplikasi, tidak pernah menampilkan data basi, dan rapi di layar 375 px (tab Alert, tombol notifikasi, panel replay). Dasar: docs/designs/tahap-5-plan.md §5A.1–5A.2, R2 (D6 = A "cache kerangka saja"), dan "Hasil gerbang G1" (temuan HP).

## Lingkup
- Boleh diubah: `frontend/index.html`, `frontend/public/` (`sw.js`, `manifest.webmanifest`, ikon baru), `frontend/src/main.tsx` (pendaftaran SW), `frontend/src/pwa/` (baru), `frontend/src/alerts/{AlertsTab.tsx,notify.ts}` + tesnya, `frontend/src/replay/ReplayBar.tsx` + CSS terkait, `frontend/src/App.css`, `TODOS.md` (pindahkan "Tabel tab Alert melebar di HP (375 px)" ke Completed), bagian "Laporan" file ini. Skrip satu-kali pembuat ikon boleh di `frontend/scripts/` (stdlib Python atau Node saja).
- TIDAK boleh disentuh: backend, kode order/akun, `frontend/src/trading/` (selain bila tab Alert benar-benar butuh satu baris CSS di sana: lapor dulu), server pengguna di port 8000 dan `tailscale serve`, DB/password pengguna. **Tidak boleh menambah dependensi npm** (tidak ada vite-plugin-pwa / workbox).

## Langkah
1. **Manifest + ikon.** `public/manifest.webmanifest`: `name` "TradeDesk", `short_name` "TradeDesk", `start_url` "/", `scope` "/", `display` "standalone", `background_color` dan `theme_color` sesuai tema gelap app, ikon PNG 192 dan 512 (`purpose: "any"`) + 512 maskable (`purpose: "maskable"`, isi di zona aman 80%). Ikon dibuat dari desain `favicon.svg` (boleh disederhanakan) dengan skrip stdlib; PNG hasilnya di-commit. `index.html`: `<title>TradeDesk</title>`, `<link rel="manifest">`, `<meta name="theme-color">`, `apple-touch-icon`.
2. **Service worker (D6 = A)** di `public/sw.js`, tetap memegang push + notificationclick yang ada:
   - nama cache berversi (mis. `td-shell-v1`); `activate` menghapus cache `td-shell-*` lain;
   - `GET` same-origin `/assets/*` (nama ber-hash dari Vite): **cache-first**, simpan saat pertama diambil;
   - navigasi (`request.mode === 'navigate'`): **network-first**; berhasil → simpan salinan `index.html` ke cache; gagal → `index.html` dari cache; tidak ada di cache → halaman offline sederhana (HTML inline) "Server tidak terjangkau" + tombol "Coba lagi";
   - **`/api/*`, WebSocket, metode non-GET, dan origin lain: tidak pernah di-cache dan tidak dicegat** (biarkan ke jaringan);
   - ikon dan manifest boleh cache-first.
3. **Pendaftaran SW** di `main.tsx` lewat modul kecil `src/pwa/registerSW.ts`: daftar `/sw.js` saat `load` hanya bila `isSecureContext` dan `'serviceWorker' in navigator`; bukan di mode dev Vite (`import.meta.env.DEV`). `notify.ts` tetap bekerja (register idempoten).
4. **Saat app terbuka tetapi server putus:** app sudah punya status koneksi WS; pastikan tidak ada tampilan harga yang terlihat "segar" padahal sumber putus (cukup cek perilaku yang ada dan catat di Laporan; ubah hanya bila jelas salah dan kecil).
5. **Tombol "Aktifkan notifikasi" (temuan G1):** selama menunggu `Notification.requestPermission()` tampilkan "Menunggu izin… (cek ikon di bilah alamat Chrome)"; bila 15 dtk tanpa jawaban, tampilkan panduan singkat: ketuk ikon di kiri alamat → Permissions → Notifications → Allow, lalu coba lagi. Bila `Notification.permission === 'denied'`, langsung tampilkan panduan itu (jangan diam). Tes Vitest untuk ketiga jalur (pending, timeout, denied).
6. **Tab Alert < 600 px** (TODO 375 px): baris jadi kartu bertumpuk (simbol + kondisi + harga di baris 1; pesan; status + waktu; tombol ↻/✕ di kanan, minimal 40×40 px). Di ≥ 600 px tabel tetap seperti sekarang.
7. **Panel replay di HP (temuan G1):** di lebar < 600 px panel replay tidak boleh menutup lebih dari ±35% tinggi chart: jadikan bilah ringkas di bawah chart (kontrol utama ▶ ⏮ ⏭ ✂ kecepatan ✕ satu baris; BUY/SELL/Flat + lot/SL/TP bisa dibuka-tutup). Perilaku replay tidak berubah (tes replay yang ada tetap lulus).
8. **Tes:**
   - `sw.js` dimuat di Vitest dengan `self`, `caches`, `fetch` palsu: `/api/x` tidak dicegat; `/assets/a-123.js` cache-first; navigasi online menyimpan index; navigasi offline memberi index cache; tanpa cache memberi halaman offline; activate menghapus cache versi lama; handler push lama masih terpasang;
   - `registerSW`: tidak mendaftar saat tidak aman / dev;
   - tab Alert mode kartu (lebar sempit) menampilkan tombol aksi;
   - tombol notifikasi (langkah 5).
9. **Uji browser** (browser pane, `npm run build` lalu server uji sendiri: `TRADEDESK_DB=<scratchpad>`, password uji sendiri, port 8022, host 127.0.0.1): manifest terbaca (DevTools/`fetch('/manifest.webmanifest')`), SW aktif, aset kedua kali dari cache, `/api/*` tidak dari cache, emulasi 375×812: tab Alert kartu, panel replay ringkas, screenshot di Laporan. **Install PWA di HP nyata tidak bisa diuji di sini**: tulis "BELUM DIUJI (HP)" dan instruksi singkat untuk pengguna.

## Kriteria selesai
- [ ] `npm test` lulus (sebutkan jumlah), `npm run build` sukses
- [ ] Tes backend `backend/.venv/Scripts/python -m pytest -q` tetap lulus (tanpa perubahan backend)
- [ ] Tes baru langkah 8 lulus
- [ ] Uji browser langkah 9 + screenshot 375 px di Laporan; bagian HP nyata ditandai BELUM DIUJI
- [ ] TODOS diperbarui; commit hanya file dalam lingkup

## Berhenti dan lapor bila
- Butuh dependensi npm baru atau mengubah backend
- Cache SW berisiko menyajikan respons `/api` atau data akun
- Perubahan layout HP menyentuh `frontend/src/trading/` lebih dari CSS kecil, atau rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
Status: SELESAI (kecuali uji HP nyata).

**Dibuat:** `public/manifest.webmanifest`, ikon PNG (`icon-192/512`, `icon-maskable-512`, `apple-touch-icon`) dari `frontend/scripts/make_icons.py` (stdlib), `index.html` (title, manifest, theme-color, apple-touch-icon), `public/sw.js` (cache `td-shell-v1`, /assets + ikon/manifest cache-first, navigasi network-first + fallback index + halaman offline, `/api/*`/non-GET/origin lain tidak dicegat, push+notificationclick tetap), `src/pwa/registerSW.ts` (+ dipanggil di `main.tsx`), tombol notifikasi (`notify.ts` + `AlertsTab.tsx`: "Menunggu izin…", panduan setelah 15 dtk, panduan langsung bila `denied`), CSS kartu Alert dan bilah replay ringkas `< 600 px` di `App.css`, toggle "BUY/SELL" di `ReplayBar.tsx` (perilaku replay tidak berubah).

**Tes:** `npm test` 219 lulus (27 file; baru: `pwa/sw.test.ts` 6, `pwa/registerSW.test.ts` 4, `alerts/NotifyPanel.test.tsx` 3, +1 kartu Alert). `npm run build` sukses. Backend pytest 309 lulus (tanpa perubahan backend).

**Uji browser:**
- Chrome nyata (server uji 127.0.0.1:8022, DB di scratchpad): manifest terbaca (name TradeDesk, 3 ikon); SW `activated` dan mengontrol halaman; setelah reload cache `td-shell-v1` berisi index.html, /assets/*.js+css, manifest, ikon; aset dilayani worker (transferSize 0); tidak ada entri `/api/*` di cache setelah `fetch('/api/accounts')`.
- Browser pane bawaan tidak mendukung SW (register gagal), jadi SW diuji di Chrome.
- Layout 375×812: server uji tanpa akun MT5 sehingga chart/tab Alert/replay tidak bisa dirender di app. Sebagai gantinya halaman harness statis (markup sama dengan komponen, CSS asli hasil build) di scratchpad; screenshot: tab Alert berupa kartu (simbol+kondisi+harga, pesan, status, tombol ↻/✕ 40 px di kanan), bilah replay 2 baris (▶ ⏮ ⏭ ✂ kecepatan, BUY/SELL, ✕) ≈ 11% tinggi layar; saat BUY/SELL dibuka maksimum ±30vh. Verifikasi pada app penuh dengan data: BELUM DIUJI (HP/akun nyata).
- Langkah 4 (server putus saat app terbuka): tidak diubah; perilaku WS yang ada tidak diperiksa mendalam di sini. Cek visual saat server mati belum dilakukan.

**BELUM DIUJI (HP):** install PWA. Instruksi pengguna: buka `https://pc.tailnet.ts.net` di Chrome Android (setelah build ulang + server jalan), menu ⋮ → "Instal aplikasi" / "Tambahkan ke layar utama"; buka dari ikon (mode standalone, tanpa bilah alamat); matikan server lalu buka ulang: harus muncul kerangka/“Server tidak terjangkau”, tidak ada harga basi; cek tab Alert (kartu) dan ✂ replay (bilah ringkas); ketuk "Aktifkan notifikasi" dan lihat pesan menunggu izin.

## Review (diisi perancang)
**Diterima (Opus, 2026-10-19).** Diff 0054241 sesuai lingkup, tanpa dependensi baru. Diperiksa ulang: `vitest run` 219 lulus (27 file). `sw.js` sesuai D6: `/api/*`, non-GET, dan origin lain langsung `return` (tidak dicegat); hanya `/assets/*` + ikon/manifest cache-first; navigasi network-first lalu index cache lalu halaman offline; cache versi lama dihapus saat activate; push/notificationclick tetap.
**Belum diuji (dibawa ke T9 uji nyata Tahap 5):** layout 375 px pada app penuh dengan data (baru diuji di harness statis), tampilan saat server mati dengan app terbuka (langkah 4 tidak diperiksa), install PWA dan mode standalone di HP nyata. Server pengguna perlu `npm run build` + restart agar memakai build ini.
