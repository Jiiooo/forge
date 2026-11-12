# Tugas: T13C-1 Model layout, backend, dan migrasi

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Data chart (akun, simbol, TF, tipe chart, indikator, pengaturan chart, ukuran panel) diambil dari **layout aktif yang disimpan di server** dan tidak lagi dibaca langsung dari `UiPrefs`. Tampilan dan perilaku aplikasi **tidak berubah**: masih 1 chart, belum ada menu layout.

Acuan wajib: `docs/designs/tahap-10-plan.md`, bagian "Fitur C" (D10-1..D10-4) dan keputusan review E10-3, E10-4.

## Lingkup
- Boleh diubah:
  - baru: `backend/tradedesk/layouts.py`, `backend/tests/test_layouts.py`, `frontend/src/layout/layoutDoc.ts`, `frontend/src/layout/useLayout.ts`, beserta tesnya
  - ubah: `backend/tradedesk/api.py` (endpoint + event WS `layouts_changed` + hapus/close store), `frontend/src/api.ts`, `frontend/src/store.ts`, `frontend/src/App.tsx`, dan konsumen state chart seperlunya
- TIDAK boleh disentuh: `orders.py`, `bulk.py`, `bots.py`, worker/supervisor, dan logika validasi order. Pemilih akun panel order hanya boleh berganti sumber data, perilakunya tetap.

## Langkah
1. Backend `LayoutStore` (pola `drawings.py`/`templates_store.py`): tabel `layouts` sesuai D10-2. CRUD dengan nama unik `NOCASE` (409), versi optimistis (`PUT` dengan versi lama → 409 `{current}`), `doc` maks 256 KB (413), maks 50 layout, dan layout terakhir tidak bisa dihapus (422). Endpoint `/api/layouts` sesuai tabel API, dengan CSRF untuk tulis, serta event WS `layouts_changed {id, version}` (tambahkan ke `TRADE_EVENTS`).
2. `layoutDoc.ts`: tipe `ChartSlot`/`LayoutDoc` (`v:1`, `grid`, `slots`, `sync`, `panels`, `autosave`, `parked?`). **`active` slot TIDAK disimpan di doc** (E10-3). Sertakan `normalizeLayout(raw)` (pakai ulang `normalizeIndicators`, `normalizeChartSettings`, `isReadyType`; ekspor dari `store.ts` bila perlu) dan `migrateFromPrefs(prefs)` → 1 slot.
3. `useLayout()`:
   - muat daftar; bila kosong → migrasi dan `POST` "Utama" (bila 409, muat ulang daftar).
   - layout aktif per perangkat disimpan di `localStorage` `td.activeLayout`, dengan cadangan `defaultLayoutId` di `ui_settings`, lalu layout pertama. Semua akses `localStorage` dibungkus `try/catch`.
   - autosave: debounce 1,5 dtk + bandingkan JSON dengan yang terakhir tersimpan (E10-4). Bila 409, simpan state `conflict` (UI banner baru di T13C-2; untuk sekarang cukup `console.warn`, tanpa menimpa).
   - event WS `layouts_changed` dari perangkat lain untuk layout aktif saat tidak ada perubahan lokal yang tertunda → muat versi baru.
4. Pindahkan pembacaan/penulisan `account`, `perAccount[account]` (simbol/TF), `chartType`, `indicators`, `chartSettings`, dan `layout` (ukuran panel) di `App.tsx` ke slot layout aktif. `perAccount` tetap diperbarui di prefs (simbol terakhir per akun). Field lama di prefs **tidak dihapus**.
5. Tes:
   - pytest `LayoutStore` + endpoint (CRUD, 409 nama, 409 versi, 413, 422 hapus terakhir, batas 50, CSRF).
   - Vitest: `migrateFromPrefs` dari prefs lama menghasilkan slot identik, `normalizeLayout` membuang data rusak, autosave debounce tidak menulis bila tidak berubah, 409 tidak menimpa, `active` tidak ikut dikirim.

## Kriteria selesai
- [ ] `backend/.venv/Scripts/python -m pytest -q` lulus
- [ ] `npm test` dan `npm run build` lulus, tanpa tes lama dilemahkan
- [ ] Uji manual dengan `TRADEDESK_DB` terpisah + password uji sendiri: login → layout "Utama" terbentuk dari prefs → ganti simbol/TF/tipe/indikator → reload → sama; buka tab kedua → perubahan muncul. **Tanpa order apa pun.**
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna atau menyentuh order/akun di luar lingkup

## Laporan (diisi pelaksana)

## Review (diisi perancang)
