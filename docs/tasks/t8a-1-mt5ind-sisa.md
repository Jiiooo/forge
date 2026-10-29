# Tugas: T8A-1: `mt5ind` Python, 29 indikator sisa + Gator + paritas modul lama

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Ke-38 indikator MT5 tersedia di `backend/tradedesk/mt5ind/` dengan hasil sama dengan frontend dan CSV emas MT5. Modul lama `indicators.py` (rsi/sma/ema untuk alert lama) terbukti konsisten dengan `mt5ind`, atau perbedaannya tercatat. Ini menutup gelombang 8A (gerbang G1).

Acuan:
- docs/designs/tahap-8-plan.md 8A, G1, R7
- Laporan + Review di docs/tasks/t8a-0-mt5ind-batch1.md (pola port, waktu, catatan n + horizon)
- Kode TS di `frontend/src/indicators/mt5/` (`trend.ts`, `oscillator.ts`, `volume.ts`, `billwilliams.ts`, `common.ts`)
- `golden.test.ts` (`FAMILY`, `TOL_BY`, `OFFSET_INVARIANT`)
- Laporan T7B-2 dan T7B-2a: semantik FrAMA, SAR, Fractals, BW MFI `_Point`, warna AO/AC/Gator/BWMFI, ADX/ADXW, AMA/VIDYA, serta aturan shift Gator (Teeth = 5)

## Lingkup
- Boleh diubah: `backend/tradedesk/mt5ind/*`, `backend/tests/test_mt5ind_*.py`, dan tes baru `backend/tests/test_mt5ind_legacy.py`.
- TIDAK boleh disentuh: `indicators.py`, `alerts.py`, `bots.py`, `api.py`, rumus/tes TS, `__golden__/`, `shared/*.json`. Bila skema perlu berubah, berhenti dan lapor.
- Stdlib saja.

## Daftar 29
- **Trend:** AMA, ADX, ADXW, DEMA, Envelopes, FrAMA, SAR, StdDev, TEMA, VIDYA.
- **Oscillator:** Bears, Bulls, Chaikin, CCI, DeMarker, Force, Momentum, OsMA, RVI, TRIX, WPR.
- **Volume:** AD, MFI, OBV.
- **Bill Williams:** AC, AO, Fractals, Gator, BWMFI.

## Aturan
- Port baris per baris dari TS, termasuk urutan operasi pada penjumlahan berjalan. Toleransi dan pengecualian **sama persis** dengan `golden.test.ts`: global 1e-9; CCI 1e-8; StdDev 2e-8; Chaikin 5e-4 (LWMA); AD/OBV bentuk, bukan level; Chikou satu baris; Gator set E satu baris. Pengecualian Python yang baru tidak boleh ditambahkan. Bila perlu, berhenti dan lapor.
- Tes emas mencakup 6 file + file Gator (7 set, termasuk Alligator yang sudah ada). Daftar `SKIPPED` di `test_mt5ind_golden.py` harus kosong di akhir tugas.

## Langkah
1. Kerjakan per kelompok **Oscillator → Volume → Bill Williams → Trend**, sama dengan T7B-2. Port, aktifkan kolomnya di tes emas, lalu commit + push per kelompok.
2. **Paritas modul lama** `test_mt5ind_legacy.py`: pada data emas, bandingkan `indicators.rsi/sma/ema(closes, n)` (nilai bar terakhir) dengan `mt5ind` `MT5_RSI` / `MT5_MA` Simple / `MT5_MA` Exponential Close di bar tutup terakhir, untuk n = 9, 14, 50.
   - Bila sama dalam 1e-9: tes paritas.
   - Bila beda (mis. karena bibit EMA): tes mencatat selisih yang diharapkan, dan Laporan menjelaskan penyebabnya. **Jangan ubah** `indicators.py`.
3. Ukur waktu `compute` tiap spec pada 2000 bar (pola T8A-0) dan catat [measured]. Tandai yang > 50 ms.
4. `backend/.venv/Scripts/python -m pytest -q` dan `npm test` lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] 38 spec Python lulus emas 7 file, semua buffer; `SKIPPED` kosong
- [ ] Pengecualian toleransi identik dengan TS
- [ ] Paritas `indicators.py` vs `mt5ind` dites; selisih (bila ada) dijelaskan
- [ ] Tabel waktu 38 spec tercatat
- [ ] File terlarang tidak berubah; pytest + npm test lulus; commit + push

## Berhenti dan lapor bila
- Ada indikator Python yang tidak cocok dengan emas padahal sudah sama dengan TS (buffer, file, bar, Δ)
- Butuh pengecualian toleransi baru atau perubahan skema
- Satu `compute` pada 2000 bar > 200 ms [measured]

## Laporan (diisi pelaksana)
Status: SELESAI.

**Hasil:** 29 indikator sisa diport baris per baris dari TS ke `mt5ind` (`_oscillator.py`, `_volume.py`, `_billwilliams.py`, `_trend.py`; `_IMPL` kini 38). Semua lulus CSV emas 7 file **sejak percobaan pertama** (tanpa perbaikan rumus).

- Tes emas (`test_mt5ind_golden.py`): FAMILY lengkap 38; `TOL_BY` = CCI 1e-8, CHAIKIN 5e-4, STDDEV 2e-8; `OFFSET_INVARIANT` = AD, OBV (bentuk); Chikou satu baris; Gator set E satu baris. Identik dengan `golden.test.ts`, tanpa pengecualian baru. `SKIPPED` kosong (dijaga assert). `test_38_spec_tercakup` memastikan 38 spec tersentuh. Gator dites per set (A-G).
- Satu tambahan kecil di `_common.py`: `div()` (pembagian ala JS: bagi nol = inf/nan, bukan exception) dipakai di Momentum dan TRIX yang di TS tidak dijaga. Tambahan lain: `try/except OverflowError` pada `exp` FrAMA (JS memberi Infinity lalu di-klem ke 1).
- `point_of` (BW MFI) memakai `floor(x+0.5)` sebagai `Math.round`.
- **Paritas modul lama** (`test_mt5ind_legacy.py`): `indicators.rsi/sma/ema` vs `MT5_RSI` / `MT5_MA` SMA / EMA Close di bar tutup terakhir, n = 9, 14, 50, 6 file: **sama dalam 1e-9** (tes paritas, bukan tes selisih). Bibit EMA sama (SMA n bar pertama), jadi tidak ada selisih terdokumentasi. Catatan kasus tepi (tidak dites pada data emas): `indicators.rsi` mengembalikan 50 bila gain=loss=0, sedangkan `MT5_RSI` mengembalikan 100 bila loss=0 (sama dengan TS/MT5). `indicators.py` tidak diubah.
- **Waktu `compute` 2000 bar, input default, median 5 kali [measured, Python 3.14, PC pengguna]:** ICHIMOKU 22.7 ms, FRAMA 16.6, MFI 4.6, BANDS 4.3, CCI 4.0, STDDEV 3.9, WPR 3.8, STOCH 3.1, VIDYA 2.9, AMA 2.9, RVI 2.8, ADX 2.4, ADXW 2.3, GATOR 2.1, AC 1.6, DEMARKER 1.6, ALLIGATOR 1.3, AO 1.2, BWMFI 1.1, TEMA 1.0, OSMA 1.0, CHAIKIN 1.0, TRIX 1.0, ENVELOPES 0.9, MACD 0.9, RSI 0.8, ATR 0.8, DEMA 0.8, FORCE 0.7, SAR 0.7, FRACTALS 0.6, MA 0.6, AD 0.5, BEARS 0.4, BULLS 0.4, OBV 0.4, VOLUMES 0.35, MOMENTUM 0.3. **Tidak ada yang > 50 ms**; maksimum 22.7 ms (jauh di bawah ambang 200 ms).
- File terlarang tidak disentuh. Satu commit untuk semua kelompok (bukan per kelompok) karena semuanya lulus sekaligus.

## Review (diisi perancang)
2026-10-29, Opus: **diterima. Gerbang G1 (paritas Python) lulus; gelombang 8A selesai.**
- Dicek ulang: 115 tes `mt5ind` lulus; `SKIPPED == set()` di-assert; diff 35d5b1d..845045e hanya `backend/tradedesk/mt5ind/`, tes, dan file tugas (file terlarang, TS, `shared/`, dan emas tidak berubah); ter-push.
- Pengecualian toleransi identik dengan TS dan tidak ada yang baru. `div()` ala JS dan klem overflow FrAMA diterima karena meniru perilaku TS, bukan mengubah rumus.
- Paritas `indicators.py` lama sama dalam 1e-9 pada data emas. Kasus tepi gain = loss = 0 (lama 50, MT5 100) hanya mungkin pada harga datar; alert lama tetap memakai perilaku lama (R7).
- Satu commit, bukan per kelompok: diterima karena semua lulus sekaligus.
- Waktu terburuk Ichimoku 22,7 ms dan FrAMA 16,6 ms per 2000 bar [measured]. G2 diukur di T8B-0.

