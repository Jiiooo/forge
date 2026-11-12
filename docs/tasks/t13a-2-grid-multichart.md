# Tugas: T13A-2 Grid multi-chart + ChartPane + chart aktif

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
1–4 chart dalam 6 grid (`1`, `2v`, `2h`, `3l`, `3r`, `4`). Klik chart menjadikannya aktif, dan semua kontrol (topbar, panel order, gambar, replay, dll.) bekerja pada chart aktif (sudah lewat jembatan T13A-1). Di HP hanya chart aktif yang dirender, dengan strip tab.

Acuan: `docs/designs/tahap-10-plan.md` D10-6, Komponen, D10-8, D10-9, G10-1..G10-4, E10-3, E10-8. Lihat juga laporan T13A-1 (`docs/tasks/t13a-1-state-per-slot.md`).

## Lingkup
- Boleh diubah: `frontend/src/App.tsx`, `frontend/src/layout/*`, komponen baru `ChartPane`/`GridPicker`/`MobileChartTabs`, judul panel order (teks saja), CSS, tes.
- TIDAK boleh disentuh: `trading/validate.ts`, `realKeys.ts`, logika pengiriman order, backend, `orders.py`, `bulk.py`, bot. Sinkronisasi crosshair/simbol/TF/waktu adalah T13A-3, bukan tugas ini (simpan `sync` di doc apa adanya; sakelar boleh tampil tapi nonaktif/tersembunyi).

## Langkah
1. `LayoutDoc.grid` + rasio `panels.grid`. Ubah grid: tambah slot baru (salin akun/simbol/TF slot aktif) atau pindahkan slot berlebih ke `parked` (maks 3, LIFO) lalu ambil lagi saat grid diperbesar. Slot aktif yang di-park → aktif pindah ke slot pertama. Ubah grid = perubahan doc (autosave).
2. `ChartPane` membungkus `LiveChart` per slot: header 24 px `SIMBOL · TF · tipe` + inisial akun (disembunyikan saat grid `1`, tampilan 1 chart wajib identik dengan sekarang), batas aktif 2 px `--accent`, lainnya 1 px `--border`. `role="region"`, `aria-label="Chart N: SIMBOL TF"`, `aria-current` pada yang aktif. Klik/pointerdown di pane → `setActiveSlot`.
3. Chart non-aktif: render hanya chart + indikator slotnya; replay, volume profile, alat gambar yang sedang digambar, dan menu klik kanan hanya di chart aktif. Bila aktif berganti saat menggambar, batalkan gambar yang belum selesai.
4. Splitter antar sel memakai `Splitter` T9-3; rasio disimpan di doc (debounce sesuai autosave E10-4).
5. `GridPicker` di topbar: popover 6 ikon lucide (G10-4).
6. Panel order: judul `Order · SIMBOL · NamaAkun` dari slot aktif, kedip `--accent` 300 ms saat slot aktif berganti (G10-2).
7. Keyboard: `Alt+1..4` pilih chart (abaikan saat fokus di input).
8. HP (< 768 px): hanya slot aktif dirender; strip tab di atas chart (`EURUSD M15 · XAUUSD H1`), target ≥ 44 px, swipe horizontal hanya di strip. HP tidak mengubah `grid`.
9. Keputusan dari laporan T13A-1: `setAccount` pada slot memulihkan simbol terakhir per akun seperti jembatan lama (perilaku sama dengan sekarang).
10. Tes Vitest:
    - Keselamatan: grid `2v`, slot berbeda akun/simbol; klik pane ke-2 → order terkirim dengan akun+simbol slot ke-2; klik pane ke-1 → slot ke-1.
    - Ubah grid 4 → 2 → 4 mengembalikan slot dari `parked` (urutan + isi).
    - Grid `1` tidak menampilkan header pane.
    - `Alt+2` mengganti slot aktif; tidak ada PUT layout karena ganti aktif.
    - HP: hanya 1 `LiveChart` dirender.

## Kriteria selesai
- [x] `npm test` dan `npm run build` lulus, tes lama tidak diubah agar lulus
- [x] `pytest -q` tetap lulus
- [x] Uji manual di server uji terpisah (`TRADEDESK_DB=<scratchpad>`, password uji sendiri, port lain, akun demo saja, **tanpa mengirim order**): grid 4 tampil, klik pindah aktif, judul panel order berganti, reload mempertahankan grid. Screenshot di laporan.
- [x] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Butuh mengubah logika order selain sumber akun/simbol
- KLineChart 4 instance terlihat macet berat (catat angka, jangan optimasi besar; itu T13A-3)
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

**Hasil:** grid 6 jenis + ChartPane + chart aktif + GridPicker + Alt+1..4 + tab HP, semua di frontend. Backend/order/validasi tidak disentuh.

**Berkas:** baru `layout/ChartGrid.tsx` (ChartGrid, ChartPane, GridPicker, MobileChartTabs), `layout/PaneData.tsx` (satu chart per slot; slot non-aktif memuat posisi/order + digits akunnya sendiri, `canTrade=false`, tanpa replay/gambar/menu klik kanan), `layout/useSlotHotkeys.ts`, `layout/chartGrid.test.tsx` (6 tes). Diubah: `layoutDoc.ts` (`setGrid`: park maks 3 LIFO, slot baru menyalin akun/simbol/TF/tipe aktif), `store.ts` + `usePanelSize.ts` (rasio `gridC`/`gridR` di `panels`, batas 0.2–0.8), `LiveChart.tsx` (prop `active`: `onChart` dipanggil ulang saat aktif berganti), `OrderPanel.tsx` (prop `accountName`/`flashKey`, hanya teks judul), `Topbar.tsx` (slot `gridPicker`), `App.tsx`, `App.css`.

**Keputusan:**
- Satu pohon komponen untuk slot aktif dan non-aktif (`PaneData` → `LiveChart`) supaya chart tidak dibuat ulang saat aktif berpindah. Saat aktif berganti `chart` di App di-null-kan lalu diisi chart slot baru (lapisan gambar tidak pernah memakai chart slot lain); gambar yang belum selesai dibatalkan.
- Judul panel order `Order · SIMBOL · Akun` hanya tampil bila grid bukan `1` (grid 1 identik dengan sekarang). Pada lebar sempit judul membungkus 2 baris.
- Grid `1` tanpa header dan tanpa batas pane. Sakelar `sync` belum tampil (T13A-3). `setAccount` slot tetap memulihkan simbol terakhir per akun lewat jembatan lama (item 9).
- Splitter memakai `Splitter` T9-3 + `usePanelSize` (rasio ikut autosave layout). HP (<768 px): hanya slot aktif + strip tab 44 px, `grid` tidak diubah; GridPicker disembunyikan.

**Tes:** `npm test` 717 lulus (tes lama tidak diubah), `npm run build` lulus, `tsc -b` bersih; `pytest -q` 992 lulus.

**Uji manual** (server uji port 8782, DB + accounts di scratchpad, 2 akun palsu tanpa terminal MT5, password uji, **tanpa order**): grid 4 tampil, klik pane memindah batas aktif (`aria-current`), judul panel order berganti, ganti TF hanya mengubah slot aktif, Alt+2 memindah aktif, reload mempertahankan grid + TF slot + slot aktif. Screenshot: folder catatan sesi, `t13a2-grid4.jpg`.

**Belum teruji (butuh akun/terminal nyata):** 4 instance KLineChart dengan data (performa tidak diukur; chart hanya menampilkan "Menunggu akun terhubung"), garis posisi di pane non-aktif lintas akun, pembatalan gambar saat aktif berganti, tampilan HP fisik, drag splitter grid.

## Review (Opus, 2026-11-12)
LULUS. Commit 7bab74a tidak menyentuh backend, validate.ts, realKeys.ts. Perubahan OrderPanel hanya judul (`accountName`, `flashKey`), tanpa logika kirim. Tes keselamatan klik pane → akun+simbol slot ada di chartGrid.test.tsx. Vitest 717, pytest 992, build lulus menurut laporan. Pengukuran performa 4 chart berdata MT5 dipindah ke T13A-3.
