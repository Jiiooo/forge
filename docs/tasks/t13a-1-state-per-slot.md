# Tugas: T13A-1 State chart per slot (refaktor murni)

Status: SIAP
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
- [ ] `npm test` dan `npm run build` lulus, dan tidak ada tes lama yang diubah agar lulus kecuali penggantian sumber props
- [ ] `pytest -q` tetap lulus
- [ ] Tidak ada perubahan visual (1 chart)
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Ada konsumen yang ternyata butuh perubahan perilaku, bukan sekadar ganti sumber
- Menyentuh logika order di luar pemilih sumber akun/simbol

## Laporan (diisi pelaksana)

## Review (diisi perancang)
