# Tugas: T8A-1: `mt5ind` Python, 29 indikator sisa + Gator + paritas modul lama

Status: SIAP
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

## Review (diisi perancang)
