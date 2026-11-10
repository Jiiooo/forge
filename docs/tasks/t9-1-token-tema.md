# Tugas: T9-1 Token, tema gelap/terang, font, primitif tombol

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Fondasi sistem desain Tahap 9: semua warna/jarak/sudut lewat token, tema gelap + terang (+ ikut sistem) dengan toggle, font IBM Plex, kelas tombol primitif dengan state lengkap, fokus terlihat, chart ikut tema, dan `DESIGN.md`. Tampilan kerangka (topbar 3 zona, resize, timer) BUKAN tugas ini.

## Acuan wajib dibaca dulu
- `docs/designs/tahap-9-plan.md`: D9-1, D9-2, D9-3, D9-4, D9-5, D9-10, bagian review eng (#3, #4, #5) dan kontrak regresi.
- `CLAUDE.md` (aturan kerja), `mockup/index.html` (acuan visual).

## Lingkup
- File yang boleh diubah/dibuat: `frontend/src/styles/tokens.css`, `frontend/src/styles/primitives.css`, `frontend/src/App.css`, `frontend/src/store.ts` (field `theme` + normalisasi saja), `frontend/src/components/Topbar.tsx` (pasang toggle tema sementara + ikon), `frontend/src/components/LiveChart.tsx` (styles chart saja), `frontend/src/components/Button.tsx` (baru), `frontend/src/main.tsx`, `frontend/index.html`, `frontend/package.json` (+lock), tes baru di `frontend/src`, `DESIGN.md` (akar repo).
- Ganti emoji ke `lucide-react` hanya di file dalam lingkup di atas; sisanya di T9-2.
- File yang TIDAK boleh disentuh: semua backend, logika order/akun/bot/alert, `api.ts`, nilai label/role/aria yang dipakai tes.

## Langkah
1. Catat ukuran `frontend/dist/` sebelum (`npm run build`).
2. `styles/tokens.css`: token warna (gelap default, `[data-theme=light]` palet D9-2: `#ffffff/#f8f9fd/#e0e3eb/#131722/#5d606b/#2962ff/#089981/#f23645`; teks redup gelap `#8f93a0`), jarak, radius, bayangan, font, durasi. Pertahankan nama variabel lama sebagai alias agar CSS lama tidak rusak.
3. Font: `@fontsource/ibm-plex-sans` + `@fontsource/ibm-plex-mono`, subset latin, bobot 400/500/600 saja. Angka harga pakai Mono + `tabular-nums`.
4. `styles/primitives.css`: `.btn` + `--primary|--secondary|--ghost|--danger|--buy|--sell`, `.icon-btn`, ukuran sm/md; state hover/active/focus-visible/disabled. Hapus `input:focus{outline:none}` dan ganti cincin fokus token. Scrollbar, `::selection`, `caret-color` lewat token.
5. `Button.tsx` / `IconButton` (IconButton wajib `aria-label`).
6. Tema: `prefs.theme: 'system'|'dark'|'light'` (default `system`), validasi di `normalizePrefs` (nilai rusak → `system`). Terapkan `data-theme` di `<html>`, dengarkan `prefers-color-scheme`, set `meta theme-color`.
7. `chartStyles(theme)` di LiveChart: grid, sumbu, teks, crosshair dari palet tema; panggil `setStyles` saat tema berubah. Jangan ubah logika data chart.
8. Pindahkan warna heksa hard-code di `App.css` ke token. Jalankan `grep -rnE "#[0-9a-fA-F]{3,8}\b|rgba?\(" frontend/src --include=*.css --include=*.tsx` dan catat sisa yang disengaja di laporan.
9. `DESIGN.md`: token, komponen + state, aturan tema, pola tata letak, contoh benar/salah.
10. Tes: `store.test.ts` (normalisasi theme), tes penerapan tema (data-theme + system).
11. Screenshot: jalankan server uji dengan `TRADEDESK_DB=<file uji di scratchpad>` dan password uji sendiri (JANGAN menimpa password pengguna), foto PC 1440×900 dan HP 390×844, gelap dan terang. Simpan di `docs/tasks/t9-1-shots/`.

## Kriteria selesai
- [ ] Tes frontend: `npm test` lulus (tes lama tidak diubah maknanya)
- [ ] `npm run build` lulus; ukuran `dist/` sebelum/sesudah dicatat
- [ ] Tema gelap/terang/system bekerja dan tersimpan; chart ikut tema
- [ ] Fokus keyboard terlihat di tombol dan input
- [ ] `DESIGN.md` ada
- [ ] Screenshot 4 kombinasi ada
- [ ] Commit dengan pesan jelas + `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna atau perlu menyentuh order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)
Selesai (2026-11-10). `npm test`: 53 file, 561 tes lulus (tes lama tidak diubah; ditambah `theme.test.tsx` dan blok theme di `store.test.ts`). `npm run build` lulus.

**Ukuran `dist/`:** sebelum 1598 KB, sesudah 1854 KB (+256 KB, hampir semuanya 12 file font Plex woff+woff2 yang dibundel Vite; browser modern hanya memuat woff2 ±14–24 KB/berkas). CSS 30,4 → 36,4 kB (gzip 6,4 → 7,7); JS utama 735,8 → 744,6 kB (lucide per-ikon + tema).

**Yang dikerjakan**
- `styles/tokens.css` (gelap + `[data-theme=light]`, alias `--panel/--panel2/--muted`), `styles/primitives.css` (`.btn` 6 varian × 3 ukuran, `.icon-btn`, fokus terlihat, scrollbar/selection/caret), `components/Button.tsx` (`Button`, `IconButton` dengan `aria-label` wajib).
- Font IBM Plex Sans 400/500/600 + Mono 400/500/600 subset latin, lokal. Lisensi dicatat di `THIRD_PARTY_NOTICES.md`.
- Tema: `prefs.theme` (`system|dark|light`, default `system`, rusak → `system`) di `store.ts`; `src/theme.ts` (`useApplyTheme`, `useResolvedTheme`) menulis `data-theme` + `meta theme-color` dan mengikuti `prefers-color-scheme`. Toggle siklus sementara di Topbar (ikon lucide Monitor/Moon/Sun, `aria-label` "Tema: …").
- `chartStyles(theme)` di `LiveChart.tsx` (grid, sumbu, teks, crosshair, separator, candle bar/last price, tooltip, font Plex) diterapkan saat init dan saat tema berubah. Logika data tidak disentuh.
- `App.css`: blok `:root`, font body, dan `input:focus{outline:none}` dihapus; semua heksa/rgba pindah ke token. Emoji Topbar → lucide.
- `DESIGN.md` di akar repo.

**Penyimpangan kecil dari lingkup (perlu dikabari):** `App.tsx` disentuh minimal (panggil `useApplyTheme`, oper `theme/onTheme` ke Topbar) karena toggle butuh akses `updatePrefs`; `src/theme.ts` dan `theme.test.tsx` file baru; `THIRD_PARTY_NOTICES.md` ditambah catatan lisensi (D9-3). Tidak ada backend/api.ts/logika order disentuh.

**Sisa warna hard-code yang disengaja** (di luar lingkup T9-1, ikut T9-2): `LiveChart.tsx` palet kanvas (sengaja, tidak bisa `var()`); `HealthBadge.tsx` (peta warna status + DEMO/REAL, inline); `alerts/AlertChartLines.tsx`, `replay/ReplayLines.tsx` (label overlay kanvas `#fff` + `SIM_COLORS`); `drawing/FloatingProps.tsx` (`COLORS` palet pilihan warna gambar, data pengguna, tetap); `trading/TradeSettingsForm.tsx:42` (fallback `var(--up, #2a9d5c)`); file `*.test.*`.

**Verifikasi visual:** server uji port 8765, DB di scratchpad, password uji sendiri, akun palsu tanpa terminal MT5 (password/DB pengguna dan server port 8000 tidak disentuh; server uji sudah dimatikan). Karena tanpa terminal, chart tidak punya data ("Menunggu akun terhubung…"), jadi **tampilan kanvas chart bertema belum dilihat langsung** (hanya diuji unit `chartStyles`). Dicek di browser: `data-theme` berganti dark/light, font "IBM Plex Sans" aktif, cincin fokus 2 px terlihat saat Tab. Screenshot: `docs/tasks/t9-1-shots/` (`pc-1440x900-dark|light.jpg`, `hp-390x844-dark|light.jpg`; HP gelap resolusi rendah).
- Catatan HP: toggle tema ada di topbar yang bisa digulir; di 390 px terpotong dari layar (T9-2 memindahkannya ke menu ⚙). Nav HP masih emoji (T9-2).
- Pengamat: transisi tema terlihat satu frame lag pada screenshot pertama (tangkapan terlalu cepat), bukan bug.


## Review (diisi perancang)
**LULUS (Opus, 2026-11-10).** Diff 57f8fb0 dicek: 21 file, +595/−60, tanpa churn CRLF; `store.ts` normalisasi `theme` benar; backend/api.ts/logika order tidak disentuh. `npx vitest run` 53 file / 561 tes lulus, `npm run build` lulus. Screenshot PC terang dicek: token dan font terpasang. Penyimpangan lingkup (`App.tsx` 2 baris, `theme.ts`, NOTICES) diterima. Dibawa ke T9-2a: toggle tema pindah ke menu ⚙ (terpotong di 390 px), nav HP emoji, warna inline `HealthBadge`. Dibawa ke T9-4/T9-5: lihat kanvas chart bertema dengan data nyata.
