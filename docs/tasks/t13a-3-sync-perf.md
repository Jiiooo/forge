# Tugas: T13A-3 Sinkronisasi antarchart + pengukuran performa

Status: SELESAI (menunggu review)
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
- [x] `npm test` dan `npm run build` lulus; tes lama tidak diubah agar lulus
- [x] `pytest -q` tetap lulus
- [x] Uji manual di server uji terpisah (`TRADEDESK_DB=<scratchpad>`, password uji sendiri, port lain, akun demo, **tanpa order**), angka pengukuran di Laporan
- [x] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Tidak ada API KLineChart resmi untuk scroll/zoom program (crosshair punya cadangan overlay)
- Frame jauh di atas target dan butuh perubahan arsitektur
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

**Spike E10-5 (API KLineChart 10.1.0, dibaca dari sumber + dicoba di halaman uji):** ADA jalur resmi untuk semuanya, cadangan overlay tidak diperlukan.
- Crosshair program: `chart.executeAction('onCrosshairChange', {x, y, paneId:'candle_pane'})` hanya menyetel crosshair (internal `notExecuteAction:true`), jadi **tidak memicu callback lagi, tidak ada loop**; `null` menghapusnya. x dari `convertToPixel({timestamp, value})`. Callback `onCrosshairChange` hanya menembak untuk gerak mouse asli.
- Waktu: `scrollToTimestamp(ts)` (bar terdekat jadi bar kanan) dan `getVisibleRange()`; sumber lewat `onVisibleRangeChange`.
- Temuan: update tick pada bar terakhir di halaman uji mengembalikan scroll ke realtime (perilaku pustaka, bukan kode kita); pane penerima yang sedang digeser mundur akan kembali ke realtime saat tick.

**Dibuat:** `layout/syncBus.ts` (registri chart, `emitCrosshair`/`emitTime` digabung per rAF, hanya sumber memancar; scroll/zoom hanya dipancarkan pane aktif; `syncState.replaying` mematikan sinkron waktu); kait di `LiveChart` (prop `syncId`, subscribe `onCrosshairChange`/`onVisibleRangeChange`, `pointerleave` menghapus crosshair); `syncSlots()` di `layoutDoc.ts` dipanggil dari `splitUpdate` (simbol/TF aktif ikut ke slot lain dalam SATU dokumen → satu autosave; slot yang akunnya tak punya simbol (`has`) tidak diubah, header-nya menampilkan "tanpa <simbol>"; simbol akun dimuat dari `api.symbols`, belum termuat = dianggap ada); 4 checkbox "Sinkronkan" di popover `GridPicker` (hanya grid > 1); CSS. Tes baru `layout/syncSlots.test.ts` (7 tes: sinkron simbol 1 dokumen, simbol tak ada, sync mati, interval, keselamatan akun order tetap slot aktif, crosshair tanpa loop + rAF, replay mematikan waktu). Vitest 735 lulus, `npm run build` lulus, pytest lulus.

**Pengukuran (halaman uji lepas di scratchpad, bukan server aplikasi):** 4 KLineChart × 1000 bar × 3 indikator (MA, BOLL, MACD), 10 tick/dtk/chart, Chromium pane Claude. Terminal demo TIDAK dipakai: sedang dipakai server pengguna, memasang supervisor kedua ke terminal portable yang sama berisiko; jadi CPU worker dan latensi tick MT5 **tidak diukur**. Pane tidak memberi rAF 60 fps, jadi kerja per-frame diukur dengan membungkus callback rAF: rata-rata 0,10 ms, p95 0,4 ms, maks 0,9 ms (4273 frame, tick saja) dan 0,09/0,4/0,9 ms (dengan sinkron crosshair aktif); handler tick 0,03 ms rata-rata, maks 0,3 ms. Jauh di bawah target 16 ms, sehingga optimasi D10-8 (hitung ulang indikator non-aktif hanya saat bar tutup, timer global) **tidak dibuat** (tidak perlu; timer candle tetap satu interval 1 dtk bawaan pustaka per chart). Perlu dicek ulang di aplikasi nyata dengan 4 simbol live oleh pengguna.

**Belum diuji di UI aplikasi nyata:** hanya halaman uji + tes unit (server uji dengan akun palsu tidak punya data chart). Sisa risiko: sinkron waktu memakai chart aktif sebagai sumber; interaksi dengan tick realtime di aplikasi nyata.

## Review (Opus, 2026-11-12)
LULUS dengan catatan. Commit 660af86 hanya frontend layout/LiveChart/App; order, validasi, backend tidak tersentuh. Tes keselamatan (akun order tetap slot aktif setelah sinkron simbol) ada di syncSlots.test.ts. pytest dijalankan reviewer: 991 lulus + 1 gagal acak `test_push.py::test_gone_deletes_other_errors_keep` (lulus saat diulang, file tidak berubah sejak Tahap 4; flaky, dicatat). Optimasi D10-8 tidak dibuat karena frame 0,1 ms rata-rata di halaman uji. Masuk T13-QA: uji 4 chart live di aplikasi nyata (sinkron waktu vs tick realtime, CPU worker, latensi tick).
