# Tugas: T7B-2: 29 indikator MT5 sisa + tes emas (menutup gelombang 7B)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Ke-38 indikator bawaan MT5 (7B.2) tersedia di dialog. Nilai semua buffernya terbukti sama dengan CSV emas G2 pada 6 file. Tugas ini memakai kerangka T7B-1 dan tidak mengubah kerangka itu, kecuali sebuah tambahan memang dibutuhkan.

Acuan: docs/designs/tahap-7-plan.md 7B.2–7B.5; Laporan + Review di docs/tasks/t7b-1-indikator-mt5-batch1.md (format spec, temuan semantik, sisa risiko); `frontend/src/indicators/mt5/__golden__/manifest.json`; `frontend/src/indicators/mt5/golden.test.ts` (pola `FAMILY`).

Catatan jumlah: rencana menulis "28 sisa" karena EMA dihitung sebagai butir terpisah di T7B-1. Yang benar 38 − 9 spec yang sudah ada = **29**.

## Lingkup
- Boleh diubah: `frontend/src/indicators/mt5/**` (kecuali isi `__golden__/`), CSS dialog bila perlu, `IndicatorDialog.tsx` hanya untuk dukungan tipe input/gaya baru.
- TIDAK boleh disentuh: `backend/`, `__golden__/`, `store.ts` (kecuali tambahan migrasi tidak diperlukan, jadi jangan), kode order/akun/bot/alert.

## Daftar 29 indikator
- **Trend (10):** Adaptive Moving Average (AMA), ADX, ADX Wilder, DEMA, Envelopes, Fractal Adaptive MA (FrAMA), Parabolic SAR, Standard Deviation, TEMA, VIDYA.
- **Oscillator (11):** Bears Power, Bulls Power, Chaikin Oscillator, CCI, DeMarker, Force Index, Momentum, OsMA, RVI, TRIX, Williams' %R.
- **Volume (3):** Accumulation/Distribution, Money Flow Index, On Balance Volume.
- **Bill Williams (5):** Accelerator Oscillator, Awesome Oscillator, Fractals, Gator Oscillator, Market Facilitation Index (BW MFI).

## Aturan
- Toleransi tetap `1e-9 × max(1, |nilai_mt5|)` pada 1000 bar terakhir. Bila indikator berbibit lain (AMA, FrAMA, VIDYA, SAR, ADX/ADXW) butuh pemanasan atau penanganan khusus, tulis sebagai konstanta **per indikator** dengan komentar alasan, lalu catat di Laporan. Toleransi global tidak boleh dilonggarkan.
- Data emas yang menentukan, bukan dokumentasi. Bila tetap tidak cocok setelah semantik MT5 diikuti, berhenti dan lapor dengan nama buffer, file, bar pertama yang berbeda, dan Δ.
- Input Volume "Real" (AD, MFI, OBV, Force, BW MFI, Chaikin) tetap disembunyikan, dihitung sebagai Tick, sama seperti T7B-1.
- Buffer warna (AO, AC, Gator, BW MFI) ikut dites seperti Volumes. Fractals digambar sebagai panah di atas/bawah bar. Fractals boleh kosong di 2 bar terakhir; ikuti apa adanya dari emas.
- Gator: shift ke depan memakai jalur `horizon` T7B-1. Histogram atas positif, histogram bawah negatif.
- Level bawaan mengikuti MT5: CCI ±100, DeMarker 0,3/0,7, MFI 20/80, WPR −20/−80, RVI tanpa level.

## Langkah
1. Baca kode T7B-1 (`types.ts`, `specs.ts`, `common.ts`, `register.ts`, `golden.test.ts`) dan kolom manifest untuk 29 indikator di atas (nama param di manifest → key input).
2. Kerjakan per kelompok dengan urutan **Oscillator → Volume → Bill Williams → Trend**. Trend terakhir karena AMA/FrAMA/VIDYA/SAR paling berisiko. Selesaikan fungsi murni, spec, entri `FAMILY`, dan tes emas per kelompok sebelum pindah. Commit per kelompok boleh (setiap commit langsung di-push).
3. Pastikan dialog menampilkan semua 38 di kelompok yang benar, dengan input bawaan sama dengan MT5. Tambah tes dialog: jumlah per kelompok 13/15/4/6, dan cari "fractal" menemukan Fractals.
4. **Kinerja:** perluas `perf.test.ts` dengan 20 instance yang termasuk indikator berat (AMA, FrAMA, VIDYA, ADXW, SAR, Ichimoku, Gator) × 5000 bar. Catat median/maks. Bila median > 50 ms, laporkan; jangan mengoptimasi kerangka tanpa izin.
5. Cek tampilan di halaman uji sementara (pola T7B-1, data emas, tidak di-commit): tiap kelompok tampil wajar, Fractals berupa panah, Gator/AO/AC berwarna, dan SAR berupa titik. Ambil tangkapan PC dan lebar 375 px.
6. `npm test`, `npm run build`, dan `backend/.venv/Scripts/python -m pytest -q` (harus tetap 691) lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] 29 indikator baru cocok dengan emas (6 file, semua buffer) dalam toleransi; pengecualian per indikator tercatat
- [ ] Dialog memuat 38 indikator: Trend 13, Oscillator 15, Volume 4, Bill Williams 6
- [ ] Angka kinerja 20 instance berat × 5000 bar tercatat
- [ ] `npm test`, build, dan pytest lulus; commit + push

## Berhenti dan lapor bila
- Ada indikator yang tidak cocok dengan emas (detail seperti di Aturan)
- Kerangka T7B-1 harus diubah besar (bukan sekadar tambahan opsional di skema)
- Median kinerja > 50 ms
- Butuh perubahan backend atau data emas

## Laporan (diisi pelaksana)

## Review (diisi perancang)
