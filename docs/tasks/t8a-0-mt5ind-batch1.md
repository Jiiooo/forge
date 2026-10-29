# Tugas: T8A-0: `mt5ind` Python (ekspor skema + kerangka + 9 spec batch 1 + emas)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Server punya modul Python `backend/tradedesk/mt5ind/` yang menghitung 9 spec batch 1 dengan hasil sama seperti frontend dan MT5 (CSV emas). Skema input dibaca dari satu file JSON hasil ekspor `specs.ts`, sehingga tidak ada daftar yang disalin tangan. Alert dan bot **belum** disentuh.

Acuan:
- docs/designs/tahap-8-plan.md 8A, keputusan R3 (D5) dan F0
- `frontend/src/indicators/mt5/` (`types.ts`, `specs.ts` `coerceInput`/`normalizeInputs`, `common.ts`, `trend.ts`, `oscillator.ts`, `volume.ts`, `billwilliams.ts`, `golden.ts`, `golden.test.ts` dengan `FAMILY`/`TOL_BY`)
- Laporan T7B-1/T7B-2/T7B-2a, yang memuat temuan semantik: ATR = SMA TR; warna "sama → sebelumnya"; Stochastic %D memakai metode input; Gator Teeth = 5; Chikou baris terakhir; dll.

## Lingkup
- Boleh dibuat/diubah:
  - `backend/tradedesk/mt5ind/` (`__init__.py` mengekspor hanya `compute`, `SPECS`/`spec_of`, `normalize_inputs`; `_common.py`, `_trend.py`, `_oscillator.py`, `_volume.py`, `_billwilliams.py`, `_schema.py`)
  - `shared/mt5_specs.json`, `shared/normalize_cases.json`
  - `frontend/scripts/export-specs.ts` + skrip npm `export-specs` di `frontend/package.json`
  - `frontend/src/indicators/mt5/specs.export.test.ts`, `frontend/src/indicators/mt5/normalize.test.ts`
  - `backend/tests/test_mt5ind_golden.py`, `backend/tests/test_mt5ind_normalize.py`, `backend/tests/test_mt5ind_schema.py`
- TIDAK boleh disentuh: `backend/tradedesk/indicators.py` (modul lama, R7), `alerts.py`, `bots.py`, `api.py`, strategi, rumus TS, `__golden__/` (baca saja).
- Tidak ada dependensi Python baru (tanpa numpy); hanya stdlib.

## Desain (ditetapkan)
1. **Ekspor skema.** `npm run export-specs` menjalankan `frontend/scripts/export-specs.ts` (pakai `vite-node`/`vitest` yang sudah terpasang; jangan tambah tsx). Skrip menulis `shared/mt5_specs.json` berisi daftar `{type, label, group, pane, inputs[], buffers[{key,label,style}], levels?, horizon_kind?}` tanpa fungsi. Urutan dan format stabil (`JSON.stringify(x, null, 2)` + newline akhir). `specs.export.test.ts` gagal bila isi file ≠ hasil ekspor saat ini, dengan pesan "jalankan npm run export-specs".
2. **Normalisasi.** `shared/normalize_cases.json` berisi daftar `{type, raw, expected}` (≥ 30 kasus) yang mencakup:
   - tiap jenis input (int/float/enum/bool);
   - di bawah min, di atas max, NaN/Infinity, bool di posisi angka, string di posisi angka;
   - enum tak dikenal, key tak dikenal (dibuang), input hilang (bawaan);
   - **pembulatan .5**: JS `Math.round(2.5)=3`, `Math.round(-2.5)=-2`, sedangkan Python `round` memakai banker's rounding, jadi Python wajib meniru JS (`math.floor(x + 0.5)`).
   Vitest `normalize.test.ts` dan pytest `test_mt5ind_normalize.py` menjalankan tabel yang sama.
3. **API modul.** `compute(type: str, bars: list[dict], inputs: dict) -> dict[str, list[float | None]]`:
   - `bars` berupa `{o,h,l,c,v}` urut lama → baru;
   - input dinormalisasi di dalam;
   - panjang keluaran sama dengan TS (termasuk bar masa depan untuk shift/horizon), sehingga paritas bisa dicek per indeks;
   - tipe tak dikenal → `ValueError`.
   Fungsi internal diawali `_`.
4. **Batch 1 (9 spec, sama dengan T7B-1):** `MT5_MA` (4 metode, semua applied price), `MT5_BANDS`, `MT5_RSI`, `MT5_MACD`, `MT5_STOCH`, `MT5_ATR`, `MT5_VOLUMES` (termasuk buffer warna), `MT5_ICHIMOKU`, `MT5_ALLIGATOR`. Port baris per baris dari TS; semantik mengikuti TS, bukan dokumentasi.
5. **Tes emas Python.** `test_mt5ind_golden.py` membaca `frontend/src/indicators/mt5/__golden__/*.csv.gz` + `manifest.json` (gzip + csv stdlib). Pemetaan kolom → (type, inputs) meniru `FAMILY` di `golden.test.ts`, hanya untuk batch 1. Kolom indikator yang belum diport dilewati secara eksplisit (daftar), bukan diam-diam. Aturannya sama dengan TS:
   - 1000 bar terakhir;
   - toleransi `1e-9 × max(1, |v|)`;
   - pengecualian Chikou satu baris.
6. **Paritas TS↔Python langsung:** belum. Emas sudah menjadi acuan bersama.

## Langkah
1. Baca semua acuan. Catat di Laporan setiap perbedaan semantik TS vs dokumentasi yang Anda ikuti.
2. Ekspor skema + tes anti-beda (Vitest), lalu commit + push.
3. `normalize_cases.json` + implementasi Python `_schema.py` + kedua tes, lalu commit + push.
4. `_common.py` (applied price, SMA/EMA/SMMA/LWMA, shift) + 9 spec + tes emas, lalu commit + push.
5. Ukur waktu `compute` untuk tiap spec pada 2000 bar (rata-rata 5 kali, Python murni) dan catat sebagai [measured]. Ini masukan awal untuk G2.
6. `backend/.venv/Scripts/python -m pytest -q` dan `npm test` lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] `shared/mt5_specs.json` + tes anti-beda; mengubah `specs.ts` tanpa ekspor membuat Vitest gagal
- [ ] `normalize_cases.json` (≥ 30 kasus, termasuk .5) lulus di Vitest dan pytest
- [ ] 9 spec Python lulus emas di 6 file (+ file Gator untuk Alligator), semua buffer, toleransi 1e-9
- [ ] Waktu `compute` per spec pada 2000 bar tercatat
- [ ] `indicators.py`, alerts/bots/api tidak berubah; pytest + npm test lulus; commit + push

## Berhenti dan lapor bila
- Ada spec Python yang tidak cocok dengan emas padahal sudah sama dengan TS (laporkan buffer, file, bar, Δ)
- Ekspor skema butuh dependensi baru
- Satu `compute` pada 2000 bar > 200 ms [measured]
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
Status: SELESAI. Semua kriteria tercapai; tidak ada kondisi "berhenti dan lapor" yang terpicu.

**Hasil**
- `shared/mt5_specs.json` (38 spec) dibuat oleh `npm run export-specs` (`frontend/scripts/export-specs.ts`, Node 24 + `ssrLoadModule` Vite; tanpa dependensi baru). `specs.export.test.ts` gagal bila file ≠ ekspor saat ini; saya buktikan dengan mengubah label di `trend.ts` sementara (Vitest gagal "jalankan npm run export-specs"), lalu dikembalikan. `horizon_kind` dibaca dari probe: `input:<key>` (MA/Bands/dst `input:shift`, Ichimoku `input:kijun`) atau `custom` (Alligator, Gator).
- `shared/normalize_cases.json`: 52 kasus (int/float/enum/bool, di bawah/atas min-max, tepat min/max, NaN/±Infinity, bool/string/null di posisi angka, enum tak dikenal, key tak dikenal, input hilang, raw bukan objek, pembulatan .5 positif dan negatif). NaN/Infinity ditulis `{"$num":"NaN"}` karena JSON tak punya; dipulihkan di kedua sisi. Lulus di Vitest dan pytest (`test_mt5ind_normalize.py`). Python meniru JS dengan `math.floor(x + 0.5)`; bool ditolak sebagai angka. Satu kasus `-0.5 -> 0` saya buang karena JS menghasilkan `-0` (tak berarti).
- `backend/tradedesk/mt5ind/`: `compute`, `SPECS`, `spec_of`, `normalize_inputs` (hanya itu di `__all__`); 9 spec batch 1 dari port baris per baris. `compute` memanggil `normalize_inputs` lebih dulu; tipe tak dikenal atau belum diport -> `ValueError`.
- `test_mt5ind_golden.py`: 6 file emas + `gator_manifest.json` (21 kolom Alligator; Gator dilewati eksplisit). Daftar `SKIPPED` eksplisit: indikator di manifest yang bukan FAMILY dan bukan SKIPPED membuat tes gagal. Toleransi 1e-9, 1000 bar terakhir, pengecualian Chikou satu baris. **Lulus pada percobaan pertama**, tanpa selisih terhadap emas.
- `test_mt5ind_schema.py`: kontrak panjang keluaran (n + horizon), set buffer = skema, `ValueError`.
- Tes penuh: pytest 777 lulus, `npm test` 525 lulus.

**Waktu `compute` pada 2000 bar [measured]**, Python murni, rata-rata 5 kali, input bawaan, data acak sintetis (bukan data emas), PC pengembangan:
| spec | ms |
|---|---|
| MT5_MA | 0,58 |
| MT5_BANDS | 4,37 |
| MT5_ICHIMOKU | 22,92 |
| MT5_RSI | 0,90 |
| MT5_MACD | 0,97 |
| MT5_STOCH | 3,26 |
| MT5_ATR | 0,79 |
| MT5_VOLUMES | 0,33 |
| MT5_ALLIGATOR | 1,26 |
Terburuk Ichimoku 22,9 ms (jauh di bawah batas 200 ms). Ichimoku lambat karena tiga pemindaian high/low O(n·p) murni Python; wajar, masukan awal G2.

**Perbedaan semantik TS vs dokumentasi yang diikuti (semua mengikuti TS/emas)**
- ATR = SMA dari True Range (bukan Wilder); TR bar 0 kosong.
- Volumes: warna "sama -> warna sebelumnya"; REAL dihitung sebagai TICK bila tak ada `rv` > 0.
- Stochastic: %D memakai metode input (`ma`); main memakai `bars[t].c` dikurangi low, `sumHigh == 0 -> 100`.
- Ichimoku: Senkou digeser +kijun, Chikou -kijun (bukan input terpisah); Chikou dibuang di bar masa depan (index >= n); satu baris Chikou terakhir boleh kosong di emas.
- Alligator memakai shift input apa adanya (aturan shift efektif Gator berbeda; Gator belum diport).
- EMA/SMMA berbibit SMA(p) di bar valid pertama; SMA berjalan memakai jumlah berjalan seperti TS (urutan operasi dijaga agar hasil sama persis).

**Catatan untuk T8A-1**
- Panjang keluaran = n + horizon (sama dengan TS); pemanggil alert/bot perlu membuang bar masa depan.
- `bars` boleh berisi kunci `rv` opsional.
- Penanganan `-0` JS vs Python tidak diuji (tidak relevan untuk nilai indikator).

## Review (diisi perancang)
2026-10-29, Opus: **diterima.**
- Dicek ulang: 73 tes Python baru lulus, Vitest skema/normalisasi 54 lulus. `indicators.py`, `alerts.py`, `bots.py`, `api.py`, rumus TS, dan `__golden__/` tidak berubah (diff 951b835..219dca0). `__all__` hanya `compute`, `SPECS`, `spec_of`, `normalize_inputs`. Kedua commit ter-push.
- Port lulus emas 1e-9 tanpa pengecualian baru. Pembulatan .5 ala JS dan penolakan bool sebagai angka ditiru dan dites.
- Waktu terburuk Ichimoku 22,9 ms per 2000 bar [measured, data sintetis]. Ini masukan G2 yang baik, tetapi G2 tetap diukur di T8B-0 dengan banyak alert.
- Catatan untuk T8A-1/T8B-0: keluaran n + horizon, jadi pemanggil server wajib membaca indeks bar tutup terakhir (`n-1`), bukan elemen terakhir. Ini dicek di tes T8B-0.

