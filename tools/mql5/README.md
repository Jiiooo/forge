# tools/mql5

`TDExportIndicators.mq5` — skrip MQL5 **baca-saja** (tanpa fungsi trading) untuk gerbang G2 / T7B-0: mengekspor OHLCV + semua buffer 38 indikator bawaan MT5 sebagai data acuan.

## Compile
Salin ke `<terminal demo>\MQL5\Scripts\`, lalu:

```
cd D:\MT5\exness-demo-1
.\MetaEditor64.exe /portable "/compile:D:\MT5\exness-demo-1\MQL5\Scripts\TDExportIndicators.mq5" "/log:compile.log"
```
Atau buka di MetaEditor (F7).

## Jalankan (hanya terminal demo)
Navigator → Scripts → drag `TDExportIndicators` ke chart mana pun → OK (input bawaan: `EURUSD,XAUUSD`, alt `EURUSD:H1,XAUUSD:M15`, 2000 bar). Pantau tab Experts (baris `TDEXPORT ...`).

## Mode GatorOnly (T7B-2a)
Set input `GatorOnly = true` saat menjalankan: skrip hanya mengekspor 7 set parameter Gator + Alligator (set A–G, lihat tugas `docs/tasks/t7b-2a-gator-shift.md`) pada EURUSD H1 ke `MQL5\Files\tdexport\GATOR_EURUSD_H1.csv` + `gator_manifest.json`. Ekspor 38 indikator tidak berjalan pada mode ini dan tidak berubah pada mode bawaan (`false`).

## Hasil
`<terminal>\MQL5\Files\tdexport\<SIMBOL>_<TF>_<default|alt>.csv` (6 file) + `manifest.json`. Salin ke `frontend/src/indicators/mt5/__golden__/`, lalu periksa dengan `backend/scripts/t7b0_check.py <folder>`.
