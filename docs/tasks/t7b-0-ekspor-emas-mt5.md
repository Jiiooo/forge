# Tugas: T7B-0 — Gerbang G2: skrip MQL5 ekspor nilai indikator emas + CSV acuan

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet (memandu pengguna menjalankan skrip di terminal demo)

## Tujuan
Menghasilkan data acuan ("CSV emas") berisi OHLCV dan semua buffer dari 38 indikator bawaan MT5, langsung dari terminal MT5 demo. T7B-1/T7B-2 memakai data ini untuk membuktikan rumus indikator di frontend sama dengan MT5 (keputusan D7, rencana 7B.5). Tugas ini **tidak** menulis rumus indikator di frontend.

Acuan: docs/designs/tahap-7-plan.md bagian "Gerbang" (G2), 7B.2 (daftar 38), 7B.3 (input), 7B.5 (toleransi), R7.

## Lingkup
- File baru yang boleh dibuat:
  - `tools/mql5/TDExportIndicators.mq5` (skrip MQL5, tipe *Script*, bukan EA)
  - `tools/mql5/README.md` (cara compile/jalankan, singkat)
  - `frontend/src/indicators/mt5/__golden__/` (CSV emas + `manifest.json`)
  - `backend/scripts/t7b0_check.py` (pemeriksa CSV, hanya stdlib, tanpa MT5)
- File yang TIDAK boleh disentuh: semua kode `backend/tradedesk/`, kode `frontend/src/` di luar folder `__golden__`, terminal `_template`, akun di registry.

## Aturan
- Skrip **baca-saja**: tidak boleh memanggil `OrderSend`, `OrderSendAsync`, `CTrade`, `PositionClose`, atau fungsi trading lain; tidak mengubah chart/setelan. Buktikan dengan grep di Laporan.
- Hanya dijalankan di terminal **demo** (`D:\MT5\exness-demo-1` atau `-2`). Pengguna yang men-drag skrip ke chart; sesi AI tidak menutup/merestart terminal atau server tanpa "ya" dari pengguna.
- Jangan menyalin file dari folder terminal selain hasil di `MQL5\Files\tdexport\`.

## Langkah
1. **Nama simbol:** cek nama simbol emas & EURUSD yang ada di terminal demo yang dipakai (mis. `EURUSDm`/`XAUUSDm` atau tanpa akhiran), baca-saja (mis. `GET /api/symbols` atau `symbol_info` lewat skrip uji). Skrip menerima daftar simbol sebagai input.
2. **Tulis skrip** `TDExportIndicators.mq5`:
   - Untuk tiap kombinasi simbol × TF (M15, H1): ambil **2000 bar tertutup terakhir** (bar 0 yang sedang terbentuk tidak ikut), urut lama → baru.
   - Kolom dasar: `time` (detik, jam server broker), `open, high, low, close, tick_volume, real_volume, spread`.
   - Untuk 38 indikator (7B.2) pakai fungsi bawaan `iAMA, iADX, iADXWilder, iBands, iDEMA, iEnvelopes, iFrAMA, iIchimoku, iMA (SMA/EMA/SMMA/LWMA), iSAR, iStdDev, iTEMA, iVIDyA, iATR, iBearsPower, iBullsPower, iChaikin, iCCI, iDeMarker, iForce, iMACD, iMomentum, iOsMA, iRSI, iRVI, iStochastic, iTriX, iWPR, iAD, iMFI, iOBV, iVolumes, iAC, iAlligator, iAO, iFractals, iGator, iBWMFI` + `CopyBuffer` untuk **semua** buffer tiap indikator (termasuk buffer warna Gator/Volumes/AO/AC/BWMFI). Tunggu `BarsCalculated` siap sebelum `CopyBuffer`; gagal → tulis error ke log dan lewati kombinasi itu, jangan menulis CSV setengah.
   - `EMPTY_VALUE` (dan `DBL_MAX`) ditulis sebagai sel kosong. Angka ditulis dengan presisi penuh (mis. `DoubleToString(v, 10)` atau `%.17g`), titik desimal, pemisah koma.
   - Indikator dengan shift (Ichimoku, Alligator, Gator, Envelopes/MA dengan shift) diekspor apa adanya dari `CopyBuffer` untuk bar yang sama; catat di manifest bagaimana shift tampak di data (mis. Chikou/Senkou), karena T7B-1 harus mencocokkannya (Q6).
   - **Dua set parameter:** (a) bawaan MT5 untuk keempat kombinasi; (b) satu set non-bawaan per indikator (periode/metode/applied price/volume berbeda, mis. MA 21 LWMA Typical, RSI 9 Weighted, Stochastic 10/5/4 SMMA Close/Close, OBV/MFI/Force/AD dengan `VOLUME_REAL` hanya bila real_volume ≠ 0) untuk **EURUSD H1 dan XAUUSD M15** saja. Total 6 file.
   - Tulis ke `MQL5\Files\tdexport\<SIMBOL>_<TF>_<default|alt>.csv` + `manifest.json` (per kolom: indikator, nama buffer MT5, indeks buffer, semua parameter, shift). Satu kolom = satu buffer, nama kolom stabil mis. `MA_SMA_14.0`, `MACD_12_26_9_SIGNAL`.
3. **Compile**: coba MetaEditor CLI (`MetaEditor64.exe /portable /compile:"…\TDExportIndicators.mq5" /log` di folder terminal demo; file `.mq5` disalin ke `MQL5\Scripts\` terminal itu). 0 error, catat jumlah warning. Bila CLI tidak jalan, minta pengguna compile di MetaEditor (F7).
4. **Pengguna menjalankan** skrip: Navigator → Scripts → drag ke chart mana pun di terminal demo → OK. Catat waktu jalan dan isi log tab Experts.
5. **Salin hasil** ke `frontend/src/indicators/mt5/__golden__/`. Bila satu file > 1 MB, simpan sebagai `.csv.gz` (gzip) agar repo kecil; catat ukuran total (target < 10 MB).
6. **Pemeriksa** `backend/scripts/t7b0_check.py <folder>`: baca semua CSV (gz atau tidak) + manifest; cek jumlah baris 2000, kolom sesuai manifest, waktu naik tegas, tidak ada baris kosong total setelah 300 bar pertama untuk tiap kolom yang bukan Fractals; lalu **uji kalibrasi**: hitung SMA(14) Close, EMA(14) Close (mulai dari SMA), dan RSI(14) Wilder dari OHLCV di CSV dengan Python, bandingkan dengan kolom MT5 pada 1000 bar terakhir, cetak `max|Δ|` dan `max|Δ|/max(1,|v|)`. Hasil ini menetapkan toleransi 7B.5 yang sebenarnya (rencana masih [estimated] 1e-6).
7. Isi Laporan, commit (file di Lingkup + file tugas ini), lalu **`git push origin main`**.

## Kriteria selesai
- [ ] `TDExportIndicators.mq5` compile 0 error, grep membuktikan tidak ada fungsi trading
- [ ] 6 CSV + manifest di `__golden__/`, 38 indikator, semua buffer
- [ ] `t7b0_check.py` lulus; angka kalibrasi SMA/EMA/RSI tercatat [measured]
- [ ] Tes yang ada tetap lulus: `backend/.venv/Scripts/python -m pytest -q` dan `npm test` (tidak boleh berubah karena tugas ini)
- [ ] Laporan terisi; commit + push

## Berhenti dan lapor bila
- Ada indikator dari 7B.2 yang tidak punya fungsi `i*` bawaan atau bufernya tidak jelas
- History terminal < 2000 bar tertutup untuk suatu kombinasi
- Kalibrasi SMA/EMA/RSI berselisih > 1e-4 relatif (tanda ada salah penjajaran bar atau presisi)
- Pengguna tidak bisa compile/menjalankan skrip, atau terminal yang tersedia bukan demo

## Laporan (diisi pelaksana)
Status: SELESAI.

- **Simbol:** terminal exness-demo-1 (Exness-MT5Trial7) memakai `EURUSD` dan `XAUUSD` tanpa akhiran (dari folder `Bases\...\history`), bukan `...m`. Default input skrip sudah memakai nama itu.
- **Skrip:** `tools/mql5/TDExportIndicators.mq5` + `README.md`. Compile lewat MetaEditor CLI: **0 error, 0 warning** [measured]. Grep `OrderSend|CTrade|PositionClose|PositionOpen|OrderCheck|PositionModify|OrderDelete|Trade.mqh` di skrip: **tidak ada hasil** (baca-saja).
- **Dijalankan** pengguna di exness-demo-1 (12:37 waktu PC, ±25 dtk untuk 6 file). 6 CSV + `manifest.json`, 38 indikator (MA 4 metode = 4 variant), 65 kolom indikator per file (semua buffer termasuk buffer warna Gator/Volumes/AO/AC/BWMFI), 2000 bar tertutup, `real_volume` = 0 di semua file (jadi set alt memakai volume Tick; tes VOLUME_REAL tidak terwakili). Build terminal 6230.
- **Golden:** `frontend/src/indicators/mt5/__golden__/` berisi 6 `*.csv.gz` (semua > 1 MB mentah, ±2,3 MB) + `manifest.json`; total **5,8 MB** [measured].
- **Pemeriksa:** `backend/scripts/t7b0_check.py <folder>` **LULUS**: 2000 baris, kolom = manifest, waktu naik tegas, tidak ada kolom kosong total setelah 300 bar; satu-satunya sel kosong sebagian = `ICHIMOKU_*_CHIKOU` (25 bar terakhir kosong).
- **Kalibrasi [measured]** (1000 bar terakhir, set bawaan, 4 kombinasi): SMA(14) max|Δ| ≤ 3,6e-11, relatif ≤ 1e-14; EMA(14) (bibit SMA) max|Δ| ≤ 1,8e-12, relatif ≤ 6e-16; RSI(14) Wilder max|Δ| = 2,8e-14, relatif ≤ 9e-16. Artinya penjajaran bar dan presisi benar; **toleransi 7B.5 dapat diperketat dari 1e-6 menjadi sekitar 1e-9 relatif** untuk indikator rekursif sederhana setelah pemanasan (indikator yang bibitnya beda, mis. FrAMA/VIDYA/AMA, perlu pemanasan lebih panjang; ditetapkan T7B-1/2).
- **Shift [measured]:** nilai di baris t = yang digambar MT5 pada bar t. Chikou di baris t = close baris t+26 (kosong di 25 bar terakhir karena bar 0 tidak diekspor); Senkou A/B tidak kosong sama sekali (sudah digeser ke depan oleh MT5, tampil di bar t dari bar t-26). Shift lain (Alligator/Gator, MA/Envelopes/Bands/AMA/FrAMA/VIDYA alt) tercatat per kolom di `manifest.json` (`params`, `shift`).
- **Tes:** `pytest -q` 691 passed. `npm test` 291 passed.
- **Di luar tugas:** tidak ada. `compile.log` dan `.ex5` hanya di folder terminal demo, tidak disalin.

## Review (diisi perancang)
2026-10-28, Opus: **diterima. Gerbang G2 lulus.**
- Dicek ulang sendiri: `t7b0_check.py` LULUS (6 file × 2000 baris × 65 kolom, 38 indikator unik); grep fungsi trading di skrip kosong (baca-saja); commit f852da9 hanya berisi file di Lingkup; ter-push.
- Kalibrasi SMA/EMA/RSI ≤ 1e-14 relatif membuktikan penjajaran bar benar. Untuk T7B-1/2: toleransi awal **1e-9 relatif** setelah pemanasan; indikator dengan bibit berbeda (AMA, FrAMA, VIDYA, SAR, ADX) boleh pemanasan lebih panjang, tetapi wajib dicatat per indikator, bukan melonggarkan toleransi diam-diam.
- Sisa risiko: `real_volume` = 0 di semua file, jadi opsi "Volume: Real" tidak punya acuan emas. Ikuti 7B.3: sembunyikan opsi Real bila semua `rv` 0, dan uji jalur Real hanya terhadap rumus.
- Simbol di terminal ini tanpa akhiran (`EURUSD`, `XAUUSD`), ini hanya catatan.

