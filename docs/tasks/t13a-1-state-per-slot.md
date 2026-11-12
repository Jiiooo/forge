# Tugas: T13A-1 State chart per slot (refaktor murni)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Semua state dan konsumen chart di `App.tsx` membaca **slot aktif** (`doc.slots[activeSlotId]`) dari `useLayout()` (T13C-1). Masih 1 chart, dan tampilan/perilaku **tidak berubah sama sekali**. Tugas ini menyiapkan T13A-2 (grid 2–4 chart).

Acuan: `docs/designs/tahap-10-plan.md` Fitur A, E10-3, dan E10-8 (risiko order ke chart yang salah).

## Lingkup
- Boleh diubah: `frontend/src/App.tsx`, `frontend/src/layout/*`, serta konsumen yang membaca akun/simbol/TF/tipe/indikator chart (panel order, `TradeTabs`, alat gambar, replay, snapshot, menu klik kanan, `AlertChartLines`, volume profile) **hanya untuk mengganti sumber data** lewat props/hook, beserta tesnya.
- TIDAK boleh disentuh: validasi order (`trading/validate.ts`, `realKeys.ts`), backend, `orders.py`, `bulk.py`, bot.

## Langkah
1. Tambahkan `activeSlotId` sebagai state per perangkat (localStorage `td.activeSlot.<layoutId>`, try/catch, cadangan slot pertama). Nilainya **tidak** ditulis ke server.
2. Buat helper `updateSlot(id, patch)` dan hook `useActiveSlot()` (`slot`, `setSymbol`, `setTf`, `setAccount`, `setChartType`, `setIndicators`, `setChartSettings`) di atas `useLayout().update`.
3. Arahkan semua konsumen ke slot aktif. Cari dengan grep setiap pembacaan `account`, `symbol`, `tf`, `chartType`, `indicators`, dan `chartSettings` di `App.tsx` dan anak-anaknya.
4. Tes baru (Vitest):
   - Dengan doc berisi 2 slot (akun/simbol berbeda) dan slot aktif = slot ke-2: panel order mengirim `account_id` dan `symbol` milik slot ke-2, bukan slot pertama. Ini tes keselamatan wajib.
   - Mengganti `activeSlotId` tidak memicu `PUT /api/layouts`.
   - `setSymbol` hanya mengubah slot aktif.

## Kriteria selesai
- [x] `npm test` dan `npm run build` lulus, dan tidak ada tes lama yang diubah agar lulus kecuali penggantian sumber props
- [x] `pytest -q` tetap lulus
- [x] Tidak ada perubahan visual (1 chart)
- [x] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Ada konsumen yang ternyata butuh perubahan perilaku, bukan sekadar ganti sumber
- Menyentuh logika order di luar pemilih sumber akun/simbol

## Laporan (diisi pelaksana)
- `layout/useActiveSlot.ts` baru: `activeSlotId` per perangkat (localStorage `td.activeSlot.<layoutId>`, try/catch, cadangan slot pertama, tidak ke server) + `setSymbol/setTf/setAccount/setChartType/setIndicators/setChartSettings` di atas `useLayout().update`.
- `layoutDoc.ts`: `slotIndex`, `updateSlot(doc,id,patch)`; `overlayPrefs` dan `splitUpdate` menerima `activeId` (default slot pertama) dan menulis balik hanya ke slot aktif.
- `App.tsx`: hanya meneruskan `activeSlotId` ke jembatan itu. Karena semua konsumen (panel order, TradeTabs, gambar, replay, alert, menu, volume profile) sudah membaca `prefs` hasil overlay, semuanya kini mengikuti slot aktif tanpa menyentuh file konsumen. Tidak ada konsumen yang butuh perubahan perilaku; validasi order/backend tidak disentuh.
- Tes baru `layout/activeSlot.test.tsx` (6): keselamatan (OrderPanel mengirim akun+simbol slot ke-2 via `createCommand`), ganti slot aktif tanpa update layout/PUT, `setSymbol` hanya slot aktif, cadangan slot, `splitUpdate`/`updateSlot`.
- Hasil: vitest 711 lulus, build OK, pytest 992 lulus. Tes lama tidak diubah. Catatan: `setAccount` pada hook tidak memulihkan simbol terakhir per akun (jembatan lama tetap melakukannya); T13A-2 perlu memutuskan itu.

## Review (diisi perancang)

## Review (Opus, 2026-11-12)
LULUS. Commit 7c3a1cd menyentuh hanya App.tsx, layoutDoc.ts, useActiveSlot.ts dan tes baru; validate.ts, realKeys.ts, backend, order, bulk, bot tidak berubah. Tes keselamatan order (akun+simbol slot aktif) ada di activeSlot.test.tsx. Vitest 711, pytest 992, build lulus menurut laporan sesi.
