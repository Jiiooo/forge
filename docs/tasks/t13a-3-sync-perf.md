# Tugas: T13A-3 Sinkronisasi antarchart + pengukuran performa

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
4 sakelar sinkron (crosshair, simbol, interval, waktu) bekerja antar chart di grid, tanpa loop dan tanpa membuat UI macet. Beban 4 chart diukur dan angkanya dicatat.

Acuan: `docs/designs/tahap-10-plan.md` D10-7, D10-8, E10-5 (spike API crosshair KLineChart dulu), G10-4. Grid/ChartPane/GridPicker dari T13A-2 (`frontend/src/layout/ChartGrid.tsx`).

## Lingkup
- Boleh diubah: `frontend/src/layout/*`, `LiveChart.tsx` (hanya kait sinkron: emit/terima crosshair, scroll/zoom), `GridPicker`, `App.tsx`, CSS, tes.
- TIDAK boleh disentuh: order, `validate.ts`, `realKeys.ts`, backend, bulk, bot, gambar (gambar sudah sinkron per akun+simbol lewat tabel `drawings`).

## Langkah
1. **Spike E10-5 (dulu, maks ~30 menit):** pastikan API KLineChart v10.1 untuk menampilkan crosshair secara program (mis. `executeAction`/`ActionType.OnCrosshairChange` atau setara) dan untuk `scrollToTimestamp`/zoom. Catat temuan di Laporan. Bila tidak ada jalur resmi untuk crosshair, pakai cadangan E10-5: garis vertikal overlay sendiri (overlay KLineChart, bukan hack DOM).
2. `LayoutDoc.sync` (`crosshair`, `symbol`, `tf`, `time`, default semua false). Sakelar di popover `GridPicker` sebagai checkbox berlabel (G10-4). Hanya tampil bila grid > 1.
3. Crosshair: hover di satu pane → pane lain menampilkan crosshair pada waktu yang sama (bar terdekat ≤ waktu itu), dibatasi rAF. Hanya pane sumber yang memancarkan; pane penerima tidak memancarkan ulang (cegah loop).
4. Simbol: ganti simbol chart aktif → semua slot ikut, tiap slot tetap memakai akunnya. Bila simbol tidak ada di akun slot itu (pakai peta simbol yang ada), slot itu tidak diubah dan tampilkan petunjuk kecil di headernya. Satu perubahan doc (satu autosave), bukan 4.
5. Interval: ganti TF → semua slot.
6. Waktu: scroll/zoom chart aktif → chart lain `scrollToTimestamp` ke bar kanan yang sama (rAF, hanya sumber memancarkan). Replay di chart aktif mematikan sinkron waktu selama berjalan.
7. Performa D10-8: chart non-aktif menghitung ulang indikator berat/Pine hanya saat bar tutup; timer candle memakai satu interval global 1 dtk.
8. **Pengukuran** (catat angka di Laporan): di server uji terpisah dengan terminal demo bila tersedia (bila tidak, data uji/replay), grid 4 × 1000 bar × 3 indikator: waktu frame saat tick (Performance panel / `performance.now`), CPU proses worker sebelum/sesudah 4 simbol, latensi tick. Target: frame < 16 ms di PC.
9. Tes Vitest:
   - Sync crosshair tidak loop (penerima tidak memancarkan).
   - Sync simbol: satu `update` doc; slot yang tak punya simbol tidak berubah.
   - Sync off: ganti simbol hanya slot aktif (perilaku T13A-2 tetap).
   - Replay aktif menonaktifkan sinkron waktu.
   - Keselamatan: setelah sync simbol, panel order tetap memakai akun slot aktif (bukan akun slot lain).

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus; tes lama tidak diubah agar lulus
- [ ] `pytest -q` tetap lulus
- [ ] Uji manual di server uji terpisah (`TRADEDESK_DB=<scratchpad>`, password uji sendiri, port lain, akun demo, **tanpa order**), angka pengukuran di Laporan
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Tidak ada API KLineChart resmi untuk scroll/zoom program (crosshair punya cadangan overlay)
- Frame jauh di atas target dan butuh perubahan arsitektur
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
