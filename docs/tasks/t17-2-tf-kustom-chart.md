# Tugas: T17-2 Timeframe kustom di chart, replay, dan gambar

Status: SELESAI, menunggu review Opus (2026-11-23)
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
- [x] pytest: `aggregate()` (sejajar jam broker, akhir pekan, candle berjalan, batas), validasi TF kustom di semua endpoint; Vitest: parser + UI buat TF
- [x] Pembanding nyata: H2 dan H4 hasil `aggregate()` dari H1 identik dengan `copy_rates` H2/H4 terminal (10 candle tertutup); M10 dari M5 identik dengan M10 resmi
- [x] Uji nyata demo: chart M45, H5, M7, D2 tampil dan bergerak live; replay di M45; gambar hanya-TF di H5; indikator MT5 di M45
- [x] pytest, Vitest, `tsc -b` lulus; commit + `git push origin main`

## Berhenti dan lapor bila
Penyejajaran tidak bisa dibuat cocok dengan MT5, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)
**Hasil:** semua kriteria tercentang. pytest 1174 lulus, Vitest 823 lulus, `tsc -b` bersih. Tanpa kode order; port 8000 dan `D:\MT5` tidak disentuh.

**Rancangan (untuk T17-3):**
- `forge/timeframes.py`: `parse_custom`, `is_custom`, `is_valid` (resmi + kustom), `tf_ms` (kustom juga), `source_tf`, `tf_error_text`. Kustom yang durasinya sama dengan TF resmi di bawah 1 hari (M60, M120, ...) ditolak; `D7` sengaja boleh (sejajar epoch, beda dengan W1). Cermin TS: `parseCustom`, `makeCustomTf`, `describeCustom`.
- `forge/aggregate.py`: `aggregate(bars_utc, tf, server_offset_ms)` murni, bar bentuk `{t,o,h,l,c,v[,rv]}` UTC ms; `bucket_start(t, tf, offset_ms)`. Intraday: awal hari jam broker, hari baru selalu kotak baru; `D<n>`: kelipatan n hari dari epoch (hari broker); tanpa kotak kosong.
- Penggabungan dilakukan di **worker** (`custom_candles`, `poll_custom_bar`), jadi `/candles`, WS `bar`, dan `bar_history` (T17-3) otomatis dapat TF kustom: T17-3 cukup mengganti validasi `tf not in TIMEFRAMES` di `alerts.py` (3 tempat), `bots.py`, `api.py` (bot preview, baris ~1707), `alerts.drawing_ref` menjadi `is_valid`. `bar_history` memakai `TF_MS` (dict resmi saja): pakai `tf_ms()` untuk kustom.
- `/candles` kini mengirim `offset_s`. Batas: butuh > 100 000 bar sumber -> pesan ramah "Pilih timeframe kustom yang lebih besar". Live: cek 1 candle sumber dulu, gabung ulang hanya bila berubah.
- Replay: `bucketStart(ts, tf, offsetMs)` (sejajar jam broker; memperbaiki H4/H6/H8/H12 resmi, D1, W1, MN1); `ReplayController.offsetMs` diisi dari `offset_s`; `ReplayTradeMarks` menerima `offsetMs`.
- UI: "Buat timeframe sendiri…" di `TfPicker` (pratinjau, pesan ramah, otomatis jadi favorit), grup "Buatan sendiri", pintasan sampai 4 digit; properti gambar punya bagian "Buatan sendiri" + isian tambah. Gambar menyimpan `tf_visibility` kustom, urut menurut durasi.

**Uji nyata (demo Exness, port 8782, akun sementara; server + terminal uji dimatikan):**
- Pembanding `aggregate()` vs `copy_rates` terminal: H1->H2, H1->H4, M5->M10, M1->M2: masing-masing 10/10 candle tertutup identik (OHLC + tick_volume).
- API: M45, H5, M7, D2 tampil; WS `bar` live masing-masing 17 pembaruan dalam 12 dtk.
- UI: M45 di chart (indikator MA + timer candle jalan), replay M45 maju 3 bar = 135 menit lalu pindah ke H5 saat replay (rebase jalan), gambar dibatasi H5/M45 tampil di H5 dan tidak tampil di M7.

**Batas yang perlu diketahui:**
1. Offset broker Exness = 0, jadi penyejajaran dengan offset non-nol hanya teruji lewat tes unit (offset +3j, -5j, +2j30), bukan terminal nyata. Broker UTC+2/+3 sebaiknya dibandingkan saat ada broker kedua.
2. Alert dan bot belum menerima TF kustom (T17-3); `Mt5AlertForm` kembali ke H1 bila TF chart kustom. Alert gambar di TF kustom ditolak server dengan pesan lama sampai T17-3.
3. Timer candle di TF kustom intraday: kotak terakhir tiap hari lebih pendek dari durasi nominal, jadi hitung mundur sedikit melebihi penutupan hari (kosmetik, belum diperbaiki).
4. Header chart menampilkan periode KLineChart ("45", "5H") untuk TF kustom, sama gaya dengan TF resmi.
5. Tidak ada uji HP fisik untuk form "Buat timeframe sendiri" (menu bisa terpotong di layar pendek tapi bisa di-scroll).

## Review (diisi perancang)

Opus, 2026-11-23: **LULUS.** pytest 1174 dan Vitest 823 dijalankan ulang, lulus. `aggregate()` murni, sejajar awal hari jam broker, D<n> dari epoch, tanpa kotak kosong; pembanding nyata H2/H4/M10/M2 identik dengan terminal. Kode order tidak disentuh. Batas 1-5 di Laporan diterima: offset non-nol belum diuji di broker nyata dan timer di kotak terakhir hari (TODOS); alert/bot lanjut di T17-3.
