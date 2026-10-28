# Tugas: T7B-2: 29 indikator MT5 sisa + tes emas (menutup gelombang 7B)

Status: SELESAI (menunggu review)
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
- [x] 29 indikator baru cocok dengan emas (6 file, semua buffer) dalam toleransi; pengecualian per indikator tercatat
- [x] Dialog memuat 38 indikator: Trend 13, Oscillator 15, Volume 4, Bill Williams 6
- [x] Angka kinerja 20 instance berat × 5000 bar tercatat
- [x] `npm test`, build, dan pytest lulus; commit + push

## Berhenti dan lapor bila
- Ada indikator yang tidak cocok dengan emas (detail seperti di Aturan)
- Kerangka T7B-1 harus diubah besar (bukan sekadar tambahan opsional di skema)
- Median kinerja > 50 ms
- Butuh perubahan backend atau data emas

## Laporan (diisi pelaksana)
Status: SELESAI. `npm test` **362** lulus (sebelumnya 318), `npm run build` lulus, `pytest -q` **691** lulus. `backend/`, `__golden__/`, `store.ts` tidak disentuh.

- **Tes emas [measured]:** 29 indikator baru (47 buffer termasuk buffer warna) × 6 file, 1000 bar terakhir, toleransi global `1e-9 × max(1,|v|)` **tidak dilonggarkan**. Semua cocok. Kelompok dikerjakan Oscillator → Volume → Bill Williams → Trend; Ichimoku/Alligator/dll. T7B-1 tetap lulus. Dialog: Trend 13, Oscillator 15, Volume 4, Bill Williams 6 (tes `IndicatorDialog.test.tsx` +2; `specs.test.ts` baru: 38 spec punya bawaan sah, buffer sepanjang bar+horizon, level MT5).
- **Pengecualian per indikator (konstanta di `golden.test.ts`, `TOL_BY` / `OFFSET_INVARIANT`, masing-masing beralasan terukur):**
  1. **CCI → 1e-8** (terukur terburuk 3,9e-9): MT5 menjumlah SMA berjalan sepanjang seluruh riwayat; galat pembulatan ±4e-9 diperkuat pembagi kecil (0,015 × deviasi rata-rata) saat CCI dekat 0. Jumlah langsung per jendela dan jumlah berjalan sama-sama ±1e-9..5e-9.
  2. **Chaikin → 5e-4** (terburuk 5,2e-5 relatif; hanya set LWMA): AD MT5 berawal di seluruh riwayat (level beda ±3,6e6) dan LWMA inkremental di nilai sebesar itu menyisakan galat ±1,6e-4. Set EMA lulus di 1e-9.
  3. **StdDev → 2e-8** (terburuk 9,8e-9; hanya set LWMA pada XAU): urutan penjumlahan LWMA inkremental pada harga ±4000.
  4. **AD dan OBV: dites bentuk, bukan level** (selisih terhadap MT5 diratakan di bar pertama yang dicek, lalu toleransi global dipakai relatif ke nilai): MT5 mengakumulasi dari awal seluruh riwayat (offset AD ≈ 3,58e6), aplikasi dari bar pertama yang dimuat. Konsekuensi untuk pengguna: level absolut AD/OBV di aplikasi tidak sama dengan MT5, bentuk dan selisih antar-bar sama. Bukan bug; tak ada cara mereproduksi tanpa riwayat penuh broker.
- **Temuan semantik dari emas (bukan dokumentasi):**
  - **FrAMA:** N1 = rentang `period` bar terakhir, N2 = `period` bar sebelumnya, N3 = 2×`period` bar (bukan setengah-setengah seperti buku/dokumentasi); D = (ln(N1+N2) − ln N3)/ln2, α = exp(−4,6(D−1)) di-klem 0,01..1, bibit = harga. Lulus 1e-9 termasuk bibit.
  - **Parabolic SAR:** reversal bila SAR yang sudah di-klem (ke low/high 2 bar sebelumnya) ATAU SAR bar sebelumnya melewati ekstrem bar ini; SAR reversal = EP, AF kembali ke step. Aturan "hanya klem" atau "hanya SAR lama" masing-masing gagal di bar tertentu (diuji 3 varian × 6 file). Arah awal tidak berpengaruh setelah reversal pertama.
  - **Fractals:** sisi kiri `>=` / `<=`, sisi kanan ketat; dua bar terakhir kosong (sesuai aturan tugas).
  - **BW MFI:** nilai = (H−L)/`_Point`/volume tick (`_Point` simbol tidak ada di bar, dicari dari jumlah desimal terbanyak di 500 bar terakhir, maks 8: EURUSD 1e-5, XAU 1e-3). Warna: arah MFI dan arah volume **bertahan bila sama** dengan bar sebelumnya; naik/naik 0, turun/turun 1, MFI naik/volume turun 2, MFI turun/volume naik 3.
  - **Warna AO/AC/Gator:** naik 0, turun 1, sama → warna sebelumnya; Gator lower memakai kebalikannya (nilai negatif).
  - **ADX:** DI per bar dan DX dihaluskan EMA (α=2/(p+1)); **ADXW:** jumlah Wilder (s − s/p + x), ADXW = rata-rata Wilder dari DX. Bibit tidak berpengaruh dalam 1000 bar.
  - AMA bibit = harga bar ke-`period`; VIDYA bibit = harga bar ke-`cmo`; Bears/Bulls pakai EMA close; Force = volume × Δ MA(close); RVI sinyal = rata-rata berbobot 1-2-2-1; DeMarker/MFI/Momentum/WPR/TRIX/OsMA/Envelopes (deviasi dalam %)/DEMA/TEMA standar.
- **MASALAH TERBUKA, perlu keputusan perancang: shift Gator [measured, hanya 2 titik data].** Set bawaan (13,8,8,5,5,3) cocok dengan rumus dokumentasi `upper=|Jaw[t-8]-Teeth[t-5]|`, `lower=-|Teeth[t-5]-Lips[t-3]|`. Set alt (21,13,13,8,8,5) **tidak**: emas menunjukkan shift efektif (10,5,2) bukan (13,8,5). Selisih relatif (Jaw−Teeth, Teeth−Lips) tetap sesuai input, tetapi shift mutlak Teeth = 5 pada kedua set. Aturan yang cocok dengan semua 6 file dan sekarang dipakai (`gatorShifts` di `billwilliams.ts`, bertanda komentar): shift Teeth selalu 5, Jaw = 5+(jawShift−teethShift), Lips = 5−(teethShift−lipsShift). Alternatif yang juga cocok dengan data: offset = lipsPeriod−5. Dengan 2 titik data tidak bisa dibedakan, dan untuk input non-bawaan lain (mis. semua shift 0) hasilnya belum terbukti. Saran: ekspor emas ke-3 untuk Gator saja (mis. shift 0/0/0, periode berbeda) lewat `TDExportIndicators.mq5`. Indikator lain tidak terpengaruh.
- **Kinerja [measured, PC ini, 3 kali jalan]:** 20 instance campuran × 5000 bar: median 12,8–15,8 ms (maks ≤ 26 ms). 20 instance **berat** (2 AMA, 2 FrAMA, 2 VIDYA, 2 ADXW, 2 SAR, 2 Ichimoku, 2 Gator, 2 CCI, 2 MFI, 2 StdDev) × 5000 bar: **median 18,5–19,4 ms**, min 16,8, maks ≤ 25 ms. Di bawah target 50 ms; kerangka tidak dioptimasi. Belum diukur di HP (sisa risiko T7B-1 tetap).
- **Tambahan kerangka (opsional, di skema):** `BufferDef.palette` kini `string[]` (BW MFI 4 warna; histogram memilih warna dengan indeks nilai buffer warna), `BufferDef.arrow: 'up'|'down'` (Fractals: panah di luar bar, atas di atas high, bawah di bawah low). Label OsMA = "OsMA (Moving Average of Oscillator)" agar tidak bentrok dengan pencarian "Moving Average".
- **Tampilan [measured]:** halaman uji sementara (Vite, data emas EURUSD H1 nyata, dihapus, tidak di-commit): Trend (10 indikator: SAR berupa titik, ADX/ADXW/StdDev di sub-pane), Oscillator, Volume, dan Bill Williams (Fractals panah, AO/AC/Gator histogram dua warna, BW MFI empat warna, Gator menjulur ke kanan bar terakhir) tampil wajar di PC dan lebar 375 px (tanpa scroll horizontal). Belum dicoba di aplikasi penuh dengan bar live/HP (tugas pengguna).
- **Di luar tugas / sisa:** (1) Gator seperti di atas. (2) `_Point` BW MFI hasil tebakan dari data; bila 500 bar terakhir semua berharga bulat, titik bisa terlalu besar (sangat jarang). (3) Real volume masih dihitung sebagai Tick.

## Review (diisi perancang)
2026-10-28, Opus: **diterima. Gelombang 7B selesai (38 indikator).**
- Dicek ulang: `npx vitest run` 362/362 lulus; commit 8bf2559 hanya di Lingkup; ter-push.
- Pengecualian toleransi diterima karena masing-masing beralasan terukur dan sempit: CCI 1e-8, StdDev 2e-8 (urutan penjumlahan), Chaikin 5e-4 hanya set LWMA (offset AD seluruh riwayat lalu galat pembulatan di level ±3,6e6; secara matematis offset hilang di selisih MA). AD/OBV dites bentuknya, bukan levelnya. Ini batas yang memang tidak bisa dihindari: MT5 mengakumulasi dari awal seluruh riwayat broker. Akibatnya angka AD/OBV di aplikasi berbeda dari MT5 walau bentuk grafiknya sama.
- Gator: skrip ekspor sudah dicek (baris 148 memanggil `iGator` dengan param manifest yang benar), jadi shift efektif (10,5,2) pada set alt adalah perilaku MT5, bukan salah ekspor. Aturan `gatorShifts` cocok dengan 2 titik data tetapi **belum terbukti** untuk input lain. Usul perbaikan: T7B-2a, ekspor emas khusus Gator dengan beberapa set shift lalu cocokkan aturannya. Sebelum itu Gator dengan input non-bawaan dianggap belum terverifikasi.
- Sisa risiko yang dibawa ke T7-Z: belum dicek di aplikasi penuh (bar live, ganti simbol/TF, replay) dan di HP; `_Point` BW MFI ditebak dari harga.

