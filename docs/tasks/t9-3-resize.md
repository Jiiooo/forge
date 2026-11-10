# Tugas: T9-3 Panel bisa di-resize, dilipat, disimpan; responsif

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa menyeret pembatas untuk mengubah ukuran kolom kanan, pembagi watchlist↔order, panel bawah, dan dialog besar; panel bisa dilipat; ukuran tersimpan di server (prefs) dan dipulihkan; chart ikut mengubah ukuran; tampilan HP tetap memakai tab + bottom sheet order.

## Acuan wajib dibaca dulu
- `docs/designs/tahap-9-plan.md`: D9-6 (tabel ukuran, `Splitter`, `usePanelSize`), D9-7 (breakpoint, bottom sheet, target sentuh), review eng #3 (prefs: validasi di `normalizePrefs`, seret hanya state lokal, simpan saat `pointerup`) dan #6 (kanvas/iframe Pine menelan pointer), diagram alur, rencana tes.
- `DESIGN.md`; Review di `docs/tasks/t9-2a-kerangka.md` dan `docs/tasks/t9-2b-dialog-panel.md`.

## Lingkup
- Boleh diubah/dibuat: `frontend/src/components/Splitter.tsx`, `frontend/src/layout/usePanelSize.ts`, `frontend/src/App.tsx` (susunan layout), `frontend/src/App.css`, `frontend/src/styles/*`, `frontend/src/components/Modal.tsx` (pegangan ubah ukuran), `frontend/src/store.ts` (field `layout` + normalisasi saja), `frontend/src/components/LiveChart.tsx` (hanya `ResizeObserver` → `chart.resize()`), `frontend/src/components/Topbar.tsx` (perbaiki ⚙ HP yang menutupi nama akun), `frontend/src/trading/OrderPanel.tsx` (hanya pembungkus bottom sheet HP, bukan logika), `DESIGN.md`, tes baru.
- TIDAK boleh disentuh: backend, `api.ts`, logika order/akun/bot/alert/replay.

## Langkah
1. `prefs.layout` di `store.ts`: `{ sideW?, splitRatio?, bottomH?, sideCollapsed?, bottomCollapsed?, orderCollapsed?, dialog?: {w,h} }`; `normalizePrefs` membuang nilai rusak/non-angka dan meng-clamp ke batas tabel D9-6.
2. `usePanelSize(key, def, min, max)`: state lokal saat seret, tulis ke prefs hanya saat lepas; clamp ulang saat jendela mengecil; default berbeda untuk 821–1279 (kanan 260, bawah 200).
3. `Splitter`: pointer events + `setPointerCapture`, keyboard panah 16 px, `Home` = lipat, dobel-klik = default, `role="separator"` + `aria-orientation` + `aria-valuenow/min/max` + `aria-label`. Selama seret: kelas di `<body>` yang memberi `pointer-events:none` pada kanvas chart dan iframe Pine, kursor resize, `user-select:none`.
4. Pasang 3 splitter (kolom kanan, watchlist↔order, panel bawah) lewat CSS var `--side-w/--bottom-h`. Tombol lipat/buka terlihat (ikon lucide, `aria-label`). Toolbar gambar: tombol lipat.
5. `LiveChart`: `ResizeObserver` pada wadah → `chart.resize()` maksimal sekali per frame.
6. `Modal`: pegangan sudut untuk dialog besar (indikator dll.), 640×560 default, min 420×320, maks 95vw×90vh, ukuran disimpan di `prefs.layout.dialog`.
7. HP (≤820): splitter dimatikan; panel order jadi bottom sheet dengan pegangan seret (tertutup/setengah/penuh) mengikuti mockup; target sentuh ≥40 px di `pointer: coarse`. Perbaiki tombol ⚙ sticky yang menutupi nama akun (beri latar/pemisah atau pindahkan agar teks tidak tertimpa).
8. Tes: `usePanelSize.test.tsx` (clamp, lipat, prefs rusak), `Splitter.test.tsx` (panah, Home, dobel-klik, ARIA), `store.test.ts` (normalisasi layout).
9. Verifikasi manual di browser server uji: seret di atas chart dan di atas iframe Pine tidak tersangkut; ukuran pulih setelah reload; jendela dikecilkan → ukuran ter-clamp.
10. Screenshot server uji (`TRADEDESK_DB` uji di scratchpad, password uji sendiri; jangan menimpa password pengguna, jangan kirim order, jangan setel `TRADEDESK_ALLOW_REAL`): PC 1440×900 ukuran default, ukuran diubah, panel dilipat; 1024×768; HP 390×844 bottom sheet setengah dan penuh. Simpan di `docs/tasks/t9-3-shots/`.

## Kriteria selesai
- [ ] `npm test` lulus (tes lama tidak diubah maknanya)
- [ ] `npm run build` lulus
- [ ] 3 splitter + lipat + simpan/pulih bekerja; chart ikut resize; dialog besar bisa diubah ukurannya
- [ ] HP: bottom sheet order bekerja; ⚙ tidak lagi menutupi nama akun
- [ ] Screenshot lengkap
- [ ] Commit dengan pesan jelas + `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode
- Butuh keputusan pengguna atau perubahan menyentuh logika order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)
**Selesai kecuali sebagian screenshot (lihat "Belum").** `npm test` 580 lulus (57 berkas), `npm run build` lulus.

Dibuat:
- `store.ts`: `LayoutPrefs`, `LAYOUT_LIMITS`, `normalizeLayout` (nilai non-angka dibuang, angka di-clamp; dialog harus lengkap w+h).
- `layout/usePanelSize.ts` (hook: state lokal saat seret, tulis prefs hanya saat `commit`, clamp ulang tiap render, lipat/reset) + `DialogSizeContext`.
- `components/Splitter.tsx`: pointer capture, panah 16 px, Home = lipat, dobel-klik = default, ARIA lengkap, kelas `resizing` di `<body>` (canvas/iframe `pointer-events:none`, kursor, `user-select:none`), tombol lipat/buka berlabel.
- `App.tsx`: 3 splitter (kolom kanan, watchlist↔order, panel bawah), CSS var `--side-w/--bottom-h`, default 260/200 di 821-1279 px, batas dinamis (45% viewport, 70% tinggi body, rasio dari tinggi kolom). Panel bawah terlipat = tinggal baris tab (34 px); order terlipat = hanya header.
- `LiveChart.tsx`: `ResizeObserver` sudah ada, kini dibatasi satu `chart.resize()` per frame.
- `Modal.tsx`: prop `resizable` + pegangan sudut (min 420x320, maks 95vw x 90vh, default 640x560, disimpan di `prefs.layout.dialog`; nonaktif di HP). Hanya aktif bila ada `DialogSizeContext`, jadi tes Modal lama tidak berubah.
- HP: splitter mati; bottom sheet order kini 3 tahap (tertutup/setengah/penuh): ketuk = buka/tutup, seret ≥24 px naik/turun = ganti tahap. Target sentuh 40 px di `pointer: coarse`. Tombol ⚙ sticky diberi pemisah + latar opaque (bayangan lama dibuang) dan lebar pemilih akun dibatasi agar nama tidak tertimpa.
- Tes baru: `usePanelSize.test.tsx`, `Splitter.test.tsx`, tambahan di `store.test.ts`.

Di luar daftar "boleh diubah" (satu baris): `IndicatorDialog.tsx` diberi `resizable` pada `<Modal>` agar dialog indikator bisa diubah ukurannya. Dialog besar lain (mis. peta simbol) belum.

Verifikasi di server uji (port 8767, DB scratchpad, password uji, akun dengan terminal fiktif): seret dengan event pointer nyata mengubah lebar 300→400 dan tinggi bawah 240→340, tersimpan di `/api/settings/ui` dan pulih setelah reload; tombol lipat/buka untuk 3 panel bekerja; kelas `resizing` dibersihkan setelah lepas; HP 390 px: splitter tersembunyi, sheet berganti tertutup→setengah→penuh→setengah lewat ketuk dan seret.

Belum / catatan:
- Screenshot di `docs/tasks/t9-3-shots/`: ada `pc-1440-default`, `hp-390-sheet-setengah`, `hp-390-sheet-penuh`, `hp-390-topbar-menu`. TIDAK ada: PC ukuran diubah, PC panel terlipat, 1024x768. Pane browser fisik hanya 480x300 dan jendela sering tersembunyi, jadi tangkapan di emulasi besar terpotong/timeout. Perilaku itu diverifikasi lewat DOM (angka di atas), bukan gambar.
- Seret langsung di atas iframe Pine tidak diuji dengan iframe nyata; mekanismenya (kelas body) diuji unit dan dicek di DOM.
- Animasi tinggi sheet tidak jalan di pane tersembunyi (transisi CSS tertahan); di browser terlihat normal secara desain, belum dilihat langsung.


## Review (diisi perancang)
**LULUS (Opus, 2026-11-10).** 45891ca: 17 file +490/−20. `npx vitest run` 57/580 lulus, build lulus. `OrderPanel.tsx` hanya state sheet HP (0/1/2) + handler pointer pada pegangan; tidak ada logika order yang berubah. Perilaku resize/lipat/simpan/pulih diverifikasi pelaksana lewat DOM dan API. Diterima dengan catatan ke T9-5: screenshot PC ukuran diubah, panel terlipat, 1024×768 belum ada (pane browser kecil); seret di atas iframe Pine nyata dan animasi sheet belum dilihat langsung; dialog besar lain selain indikator belum `resizable`.
