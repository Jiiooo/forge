# Tugas: T17-2 Timeframe kustom di chart, replay, dan gambar

Status: SIAP (Tahap 17 disetujui pengguna 2026-11-23)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Kerjakan bagian **B** (butir 1-4) di `docs/designs/tahap-17-plan.md`, khusus chart, replay, dan gambar. Alert dan bot untuk TF kustom adalah T17-3, tetapi `aggregate()` harus dirancang agar T17-3 bisa langsung memakainya di `bar_history`.

## Langkah
1. `forge/timeframes.py`: `parse_custom(tf)` untuk `M<n>` (1..1439, bukan TF resmi), `H<n>` (1..23), `D<n>` (2..7); `source_tf(tf)` = TF resmi terbesar yang membagi habis durasi; `is_valid(tf)` menerima TF resmi + kustom. Cermin TS di `frontend/src/timeframes.ts`. TF resmi tetap memakai jalur lama (tanpa penggabungan).
2. `forge/aggregate.py`: `aggregate(bars_src, tf, server_offset_ms)`:
   - intraday disejajarkan ke awal hari **jam broker** (pakai offset server yang sudah dideteksi worker);
   - `D<n>` disejajarkan ke epoch 1970-01-01;
   - akhir pekan tanpa candle kosong;
   - OHLC, tick_volume, dan real_volume dijumlahkan dengan benar;
   - candle terakhir boleh belum selesai.
3. `/api/candles` untuk TF kustom: ambil dari `source_tf` sebanyak yang perlu (maks 5000 hasil; bila sumber > 100 000 bar → pesan ramah "Pilih timeframe yang lebih kecil/besar..."). Lazy-load `to` tetap jalan. Live: candle berjalan diperbarui dari tick/candle sumber lewat jalur WS yang sudah ada.
4. Replay: `bucketStart` memakai penyejajaran jam broker yang sama (perbaiki juga H4/H6/H8/H12 resmi, catatan T17-1 #1); `canServe` untuk TF kustom (habis dibagi).
5. Gambar: visibilitas per-TF menerima TF kustom.
6. UI: di daftar TF ▾ ada "Buat timeframe sendiri…" (angka + satuan menit/jam/hari, pratinjau "1 candle = 45 menit", pesan ramah bila di luar batas), bisa ☆ favorit, pintasan ketik juga menerima TF kustom (mis. `4` `5` `m`).
7. Indikator MT5/Pine dan timer candle berjalan di TF kustom.
8. Dokumen: panduan pengguna (TF kustom), `CLAUDE.md` status.

## Lingkup larangan
Seperti T17-1: tanpa kode order, tanpa data/instalasi pengguna, `D:\MT5` hanya baca/salin ke scratch, port 8000 tidak disentuh. Uji di 8782. Matikan server dan terminal uji milik sendiri setelah selesai.

## Kriteria selesai
- [ ] pytest: `aggregate()` (sejajar jam broker, akhir pekan, candle berjalan, batas), validasi TF kustom di semua endpoint; Vitest: parser + UI buat TF
- [ ] Pembanding nyata: H2 dan H4 hasil `aggregate()` dari H1 identik dengan `copy_rates` H2/H4 terminal (10 candle tertutup); M10 dari M5 identik dengan M10 resmi
- [ ] Uji nyata demo: chart M45, H5, M7, D2 tampil dan bergerak live; replay di M45; gambar hanya-TF di H5; indikator MT5 di M45
- [ ] pytest, Vitest, `tsc -b` lulus; commit + `git push origin main`

## Berhenti dan lapor bila
Penyejajaran tidak bisa dibuat cocok dengan MT5, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
