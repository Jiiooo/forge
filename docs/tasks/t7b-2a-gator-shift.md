# Tugas: T7B-2a — Pastikan aturan shift Gator dengan ekspor emas khusus

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet (memandu pengguna menjalankan skrip di terminal demo)

## Tujuan
Gator di aplikasi harus sama dengan MT5 untuk **setelan shift apa pun**, bukan hanya untuk set bawaan. Saat ini aturan `gatorShifts` di `billwilliams.ts` (shift Teeth dipaku 5) hanya cocok dengan 2 titik data, sehingga belum terbukti.

Acuan: Laporan + Review di docs/tasks/t7b-2-indikator-mt5-sisa.md (bagian "MASALAH TERBUKA"); `tools/mql5/TDExportIndicators.mq5`; `frontend/src/indicators/mt5/billwilliams.ts`, `golden.test.ts`.

## Lingkup
- Boleh diubah:
  - `tools/mql5/TDExportIndicators.mq5`: tambah mode/input baru. Ekspor yang sudah ada **tidak boleh berubah**.
  - `tools/mql5/README.md`
  - `frontend/src/indicators/mt5/__golden__/`: hanya **menambah** file Gator baru dan entri manifest-nya. File lama tidak boleh diubah.
  - `frontend/src/indicators/mt5/billwilliams.ts` (Gator saja), `golden.test.ts`, `golden.ts` bila perlu memuat file baru.
- TIDAK boleh disentuh: `backend/`, indikator lain, `store.ts`, dialog.

## Aturan
- Skrip tetap **baca-saja**: tidak boleh ada fungsi trading. Buktikan dengan grep, seperti di T7B-0.
- Hanya terminal demo. Pengguna yang menjalankan skrip.
- Toleransi tetap `1e-9 × max(1,|v|)`.

## Langkah
1. Tambah input `GatorOnly` (bool, bawaan false) di skrip. Bila true, skrip hanya menulis `GATOR_<SIMBOL>_<TF>.csv` + `gator_manifest.json` untuk **EURUSD H1** (2000 bar tertutup, kolom dasar sama dengan T7B-0). Isinya iGator **dan iAlligator dengan parameter yang sama** untuk setiap set di bawah. Alligator ikut supaya buffer Gator bisa dibandingkan langsung dengan Jaw/Teeth/Lips milik MT5.
   Set (jaw_p, jaw_s, teeth_p, teeth_s, lips_p, lips_s), SMMA Median kecuali disebut lain:
   - A (13,8,8,5,5,3): kontrol bawaan
   - B (21,13,13,8,8,5): set alt T7B-0, kontrol
   - C (13,0,8,0,5,0): semua shift 0
   - D (13,8,8,5,5,3) dengan EMA Close: metode/harga lain, shift sama
   - E (13,12,8,7,5,1): shift lebar
   - F (13,3,8,8,5,5): urutan shift terbalik
   - G (30,10,20,5,10,5): periode jauh dari bawaan
2. Compile (MetaEditor CLI, 0 error), grep fungsi trading, lalu minta pengguna menjalankan skrip di terminal demo dengan `GatorOnly = true`. Salin hasil ke `__golden__/` (gzip bila > 1 MB).
3. **Analisis:** untuk tiap set, cari shift efektif (js, ts, ls) yang membuat |Jaw−Teeth| dan −|Teeth−Lips| cocok dengan buffer Gator. Pakai MA hasil `ma()` yang sudah lulus emas, dan bandingkan juga dengan buffer Alligator MT5 di file yang sama. Tulis tabel set → shift efektif di Laporan.
4. Rumuskan aturan yang cocok dengan **ketujuh** set, termasuk A dan B. Ganti `gatorShifts`, tulis komentar yang menjelaskan aturan itu beserta buktinya, lalu tambah tes emas untuk file baru (semua buffer, termasuk warna). Tes Gator lama di 6 file tetap harus lulus.
5. `npm test`, `npm run build`, dan `backend/.venv/Scripts/python -m pytest -q` (tetap 691) lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] Skrip compile 0 error, tetap baca-saja, ekspor lama tidak berubah
- [ ] File emas Gator baru (7 set) + manifest di `__golden__/`
- [ ] Tabel shift efektif per set di Laporan; aturan cocok dengan 7 set dalam toleransi global
- [ ] Tes emas Gator lulus di file baru dan 6 file lama; npm test, build, dan pytest lulus; commit + push

## Berhenti dan lapor bila
- Tidak ada aturan sederhana yang cocok dengan ketujuh set. Lapor dengan tabelnya; jangan menebak.
- Gator MT5 ternyata tidak dibangun dari MA yang sama dengan Alligator (selisih tidak bisa dijelaskan oleh shift)
- Pengguna tidak bisa menjalankan skrip atau terminal yang tersedia bukan demo

## Laporan (diisi pelaksana)
Status: SELESAI. Aturan lama `gatorShifts` ternyata **sudah benar** untuk ketujuh set; yang berubah hanya komentar (bukti) dan tes emas baru.

- **Skrip:** `TDExportIndicators.mq5` + input `GatorOnly` (bawaan false; ekspor lama tidak berubah). Compile MetaEditor CLI: **0 error, 0 warning**. Grep `OrderSend|CTrade|PositionClose|PositionOpen|OrderCheck|PositionModify|OrderDelete|Trade.mqh`: kosong (baca-saja). Dijalankan pengguna di exness-demo-1: `GATOR_EURUSD_H1.csv` (2000 bar, 57 kolom = 7 set × 7 buffer + dasar) + `gator_manifest.json`, build terminal 6230. Disalin ke `__golden__/` sebagai `GATOR_EURUSD_H1.csv.gz` (541 KB). File lama tidak berubah.
- **Shift efektif [measured]** (MA hitung sendiri, cocok dalam 1e-9 relatif pada 1000 bar terakhir; pencarian shift 0–39 tanpa asumsi aturan):

| Set | Input shift (J,T,L) | Alligator MT5 (J,T,L) | Gator efektif (J,T,L) |
|---|---|---|---|
| A | 8,5,3 | 8,5,3 | 8,5,3 |
| B | 13,8,5 | 13,8,5 | 10,5,2 |
| C | 0,0,0 | 0,0,0 | 5,5,5 |
| D (EMA Close) | 8,5,3 | 8,5,3 | 8,5,3 |
| E | 12,7,1 | 12,7,1 | 10,5,−1 (Lips negatif; tidak ketemu di rentang ≥0, terbukti lewat tes) |
| F | 3,8,5 | 3,8,5 | 0,5,2 |
| G | 10,5,5 | 10,5,5 | 10,5,5 |

- **Aturan:** Alligator MT5 memakai shift input apa adanya; Gator MT5 memakai Teeth = 5 selalu, Jaw = 5 + (js − ts), Lips = 5 − (ts − ls). Cocok dengan 7 set (seperti `gatorShifts` yang sudah ada), jadi kode aturan tidak diganti; komentarnya diperbarui dengan bukti 7 set.
- **Tes:** `golden.test.ts` + `loadGatorGolden()` (golden.ts): 7 set × 7 buffer (Jaw/Teeth/Lips Alligator, Upper/Lower Gator, kedua warna) pada 1000 bar terakhir, toleransi global 1e-9. Satu pengecualian terukur: set E, baris terakhir buffer LOWER kosong di aplikasi karena Lips[t+1] butuh bar 0 yang tidak diekspor (pola Chikou). Tes Gator di 6 file lama tetap lulus.
- **Hasil tes:** `npm test` 370 lulus, `npm run build` ok, `pytest -q` 691 lulus.
- **Sisa:** tidak ada untuk Gator. Verifikasi hanya EURUSD H1 (satu simbol/TF); aturan tidak bergantung simbol/TF dari sisi rumus.

## Review (diisi perancang)
2026-10-28, Opus: **diterima. Shift Gator terbukti untuk 7 set.**
- Dicek ulang: commit 4aec9d0 hanya di Lingkup; di `__golden__/` hanya file baru yang ditambah, file lama tidak diubah; grep fungsi trading di skrip kosong; tes indikator 58/58 lulus; ter-push.
- Temuan diterima: Alligator MT5 memakai shift input apa adanya, sedangkan Gator MT5 memaku Teeth = 5 dan memakai selisih input untuk Jaw/Lips (set C: input 0,0,0 → efektif 5,5,5). Aturan `gatorShifts` tetap; komentar memuat bukti tujuh set. Pengecualian satu baris di set E (Lips negatif butuh bar 0) mengikuti pola Chikou.
- Catatan untuk pengguna: setelan shift Gator di dialog tidak berarti sama seperti di Alligator; perilakunya mengikuti MT5. Sisa risiko Gator dari review T7B-2 ditutup.

