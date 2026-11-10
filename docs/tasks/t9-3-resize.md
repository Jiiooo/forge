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

## Review (diisi perancang)
