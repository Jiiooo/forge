# Tugas: T7B-1 — Kerangka indikator MT5 (skema, dialog, banyak instance, migrasi) + 10 indikator pertama dengan tes emas

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Chart bisa memasang indikator MT5 berkali-kali, masing-masing dengan input seperti di MT5 (periode, metode, applied price, shift, level, warna/tebal/gaya). Nilai 10 indikator pertama terbukti sama dengan MT5 terhadap CSV emas G2. Preferensi indikator lama pengguna tidak hilang.

Acuan: docs/designs/tahap-7-plan.md 7B.1–7B.5, Q4–Q6; hasil G2 dan Review di docs/tasks/t7b-0-ekspor-emas-mt5.md; `frontend/src/indicators/mt5/__golden__/manifest.json`.

## Lingkup
- Boleh diubah/dibuat: `frontend/src/indicators/mt5/**` (kecuali isi `__golden__/`), `frontend/src/store.ts` (+ `store.test.ts`), `frontend/src/components/IndicatorDialog.tsx` (boleh diganti total), `frontend/src/components/LiveChart.tsx` (hanya bagian indikator), `frontend/src/App.tsx` (hanya kabel ke dialog/LiveChart), CSS yang diperlukan.
- TIDAK boleh disentuh: semua `backend/`, kode order/akun/bot/alert, `__golden__/` (data acuan baca-saja).

## Keputusan perancang (sudah ditetapkan)
- **`rv` ditunda.** Semua CSV emas `real_volume = 0` dan tidak ada broker lain. Skema tetap punya input `enum` volume Tick/Real (agar format preferensi tidak berubah nanti), tetapi opsi Real **disembunyikan** dan dihitung sebagai Tick selama bar tidak punya `rv`. Tidak ada perubahan backend di tugas ini (pilihan alternatif yang sudah ada di 7B.3).
- **Toleransi emas:** `|Δ| ≤ 1e-9 × max(1, |nilai_mt5|)` pada 1000 bar terakhir tiap file. Bila suatu indikator butuh pemanasan lebih panjang atau toleransi lain, tulis di tes sebagai konstanta per indikator dengan komentar alasan, dan catat di Laporan. Jangan melonggarkan toleransi global.
- Nama tipe `MT5_<NAMA>` (mis. `MT5_MA`, `MT5_BANDS`), tidak bentrok dengan indikator bawaan KLineChart.

## Desain
1. **Skema** (`indicators/mt5/types.ts`): `IndicatorSpec { type, label, group: 'trend'|'oscillator'|'volume'|'billwilliams', pane: 'main'|'sub', inputs: InputDef[], buffers: BufferDef[], levels?: number[], compute(bars, inputs) → Record<bufferKey, (number|null)[]> }`. `InputDef` bertipe `int | float | enum | bool` dengan `default` sama MT5, `min/max`, `options` untuk enum. Enum bersama: metode MA (Simple/Exponential/Smoothed/Linear Weighted), applied price (Close/Open/High/Low/Median/Typical/Weighted), volume (Tick/Real). `BufferDef { key, label, color, width, style: 'line'|'histogram'|'dots'|'arrow' }`.
2. **Fungsi murni** per kelompok (`trend.ts`, `oscillator.ts`, `volume.ts`, `billwilliams.ts`, `common.ts` untuk applied price + SMA/EMA/SMMA/LWMA). Input `bars` = array `{o,h,l,c,v}` urut lama → baru; output panjang sama, `null` untuk bar tanpa nilai. Ikuti semantik MT5 (cara inisialisasi EMA/SMMA, Wilder di RSI/ATR, signal MACD = SMA). Golden yang menentukan, bukan dokumentasi.
3. **Shift**: input `shift` per instance (bawaan sesuai MT5: Alligator 8/5/3, Ichimoku Senkou +26/Chikou −26). Nilai yang digeser ke masa depan harus tampil di kanan bar terakhir. **Cek Q6 lebih dulu** (langkah 2): bila KLineChart v10 tidak bisa menggambar di kanan bar terakhir, berhenti dan lapor sebelum menulis indikator lain.
4. **Daftar instance di prefs**: `IndicatorInstance { id: string, type: string, inputs: Record<string, number|string|boolean>, style: { buffers: Record<key, {color, width, style, visible}>, levels?: number[] }, visible: boolean }`. `UiPrefs.indicators: IndicatorInstance[]`, maksimal 20 per chart (dialog menolak yang ke-21 dengan pesan).
5. **Migrasi** di `normalizePrefs` (7B.4, Q4): bentuk lama `{name, params}` → instance baru: MA "5,10,30,60" → 4× MT5_MA Simple Close; EMA → MT5_MA Exponential per periode; BOLL [n, k] → MT5_BANDS; RSI "6,12,24" → 3× MT5_RSI; MACD [f,s,sig] → MT5_MACD; VOL → MT5_VOLUMES (satu, param lama dibuang). Instance `type` yang tidak dikenal **dipertahankan apa adanya** bila diawali `pine:`; tipe lain yang tidak dikenal dibuang. Input yang tidak valid → bawaan spec. Migrasi idempoten (normalize dua kali = sama). Satu kali tampilkan catatan di dialog bahwa MACD kini mengikuti MT5 (histogram main + signal), simpan penanda di prefs.
6. **KLineChart**: daftarkan satu template `registerIndicator` per tipe; tiap instance dibuat dengan `id`/nama unik dan `extendData` = inputs, sehingga dua MA dengan periode berbeda bisa tampil bersamaan. `applyIndicators` cukup menghapus/menambah instance yang berubah (jangan hapus semua tiap render bila mudah; minimal tetap benar). Level (RSI 30/70, Stochastic 20/80) digambar sebagai garis putus. Indikator `pane: 'main'` di candle pane, `sub` di pane sendiri per instance.
7. **Dialog** (pengganti `IndicatorDialog`): daftar indikator per kelompok + kotak cari; daftar instance aktif dengan tombol ubah/hapus/sembunyikan; form dibangun dari skema (satu komponen generik), dua bagian "Parameter" dan "Gaya" seperti MT5; validasi min/max. Harus bisa dipakai di HP (lebar 375 px, tanpa scroll horizontal).

## Langkah
1. Baca kode saat ini: `store.ts` (INDICATORS, normalizePrefs), `LiveChart.tsx` (`applyIndicators`), `IndicatorDialog.tsx`, `App.tsx`. Baca manifest emas.
2. **Spike Q6 (≤ 30 menit):** buat MT5_ALLIGATOR minimal, gambar dengan shift ke depan di LiveChart dev; catat cara yang berhasil (mis. `shouldOhlc`/titik di luar data, `setOffsetRightDistance`, atau perpanjang array dengan bar kosong). Gagal → berhenti dan lapor.
3. Loader emas untuk Vitest (`indicators/mt5/golden.ts`, hanya dipakai tes): baca `.csv.gz` dengan `zlib.gunzipSync`, kembalikan bars + kolom berdasarkan manifest.
4. Tulis `common.ts` + 10 indikator: **MA** (4 metode, semua applied price), **Bollinger Bands**, **RSI**, **MACD**, **Stochastic**, **ATR**, **Volumes**, **Ichimoku**, **Alligator**; EMA dipenuhi lewat MA Exponential. Tes emas per indikator untuk **semua 6 file** (set bawaan + alt sesuai manifest) dan semua buffer, termasuk buffer warna Volumes.
5. Prefs + migrasi + tes migrasi (`store.test.ts`): bentuk lama tiap jenis, campuran, `pine:x` dipertahankan, tipe asing dibuang, input rusak, idempoten, batas 20.
6. KLineChart + dialog + kabel App. Tes komponen dialog (tambah 2 MA berbeda periode, ubah input, hapus, batas 20, opsi volume Real tersembunyi).
7. **Kinerja:** tes Vitest menghitung 20 instance campuran pada 5000 bar dan mencatat waktu (target ≤ 50 ms total di PC [estimated]). Catat angka di Laporan.
8. Cek tampilan di browser (`npm run dev` + server uji dengan `TRADEDESK_DB=<file lain>` dan password uji sendiri, atau server pengguna bila sedang jalan, hanya membaca): pasang 2 MA, BB, RSI, MACD, Ichimoku, Alligator; tangkapan layar PC dan lebar 375 px. Jangan menimpa password aplikasi pengguna.
9. `npm test`, `npm run build`, dan `backend/.venv/Scripts/python -m pytest -q` (harus tetap 691) lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] Q6 terbukti: Alligator/Ichimoku tampil di kanan bar terakhir
- [ ] 10 indikator cocok dengan emas (6 file, semua buffer) dalam toleransi; pengecualian per indikator tercatat
- [ ] Banyak instance: dua MA berbeda periode tampil bersamaan; batas 20
- [ ] Migrasi preferensi lama lulus tes, `pine:*` dipertahankan, idempoten
- [ ] Dialog dari skema, Parameter + Gaya, layak di 375 px
- [ ] Angka kinerja 20 instance × 5000 bar tercatat
- [ ] `npm test`, build, pytest lulus; commit + push

## Berhenti dan lapor bila
- Q6 tidak bisa dipenuhi KLineChart v10
- Suatu indikator tidak cocok dengan emas walau sudah mengikuti semantik MT5 (laporkan buffer, file, bar pertama yang beda, Δ)
- Perlu mengubah backend atau format data emas
- Tampilan bertentangan dengan mockup atau butuh keputusan desain pengguna

## Laporan (diisi pelaksana)
Status: SELESAI. `npm test` 318 lulus (sebelumnya 291), `npm run build` lulus, `pytest -q` **691** lulus. Backend dan `__golden__/` tidak disentuh.

- **Q6 (spike) lulus [measured]:** KLineChart v10 menggambar di kanan bar terakhir dengan (a) `draw` kustom per indikator yang memakai `xAxis.convertToPixel(dataIndex)` (menerima indeks di luar data), dan (b) `chart.setOffsetRightDistance((horizon+2) × barSpace)` dari `maxHorizon(instances)` di `LiveChart`. Nilai masa depan dihitung `compute()` (panjang keluaran = bar + `spec.horizon`), disimpan di WeakMap per instance. Dicek visual dengan Alligator + Ichimoku (Senkou 26 bar, Alligator 8 bar di kanan bar terakhir).
- **Tes emas [measured]:** 9 spesifikasi (MA 4 metode lewat `MT5_MA`, BANDS, ICHIMOKU, RSI, MACD, STOCH, ATR, VOLUMES, ALLIGATOR) × 6 file × semua buffer (23 kolom per file termasuk buffer warna Volumes), 1000 bar terakhir, toleransi `1e-9 × max(1,|v|)` **tanpa pengecualian toleransi**; `golden.test.ts`. Temuan semantik dari data emas (bukan dokumentasi): (1) ATR MT5 = **SMA** dari True Range, bukan Wilder (tugas menyebut Wilder; golden menentukan); (2) warna Volumes: naik → 0, turun → 1, **sama → warna bar sebelumnya**; (3) Stochastic: sinyal %D memakai metode MA input (SMMA di set alt cocok), slowing = jumlah-rasio sederhana, `CLOSECLOSE` memakai close sebagai high/low; (4) MACD signal = SMA dari main; EMA/SMMA berbibit SMA (sama kalibrasi G2). Pengecualian satu-satunya: baris Chikou `n−kijun` memakai close bar 0 yang tidak diekspor, jadi hitungan kosong di satu baris itu (tes mengizinkan tepat 1 baris untuk kolom CHIKOU).
- **Format:** `IndicatorSpec` + `InputDef`/`BufferDef` di `indicators/mt5/types.ts`; fungsi murni di `common/trend/oscillator/volume/billwilliams.ts`; `specs.ts` (daftar, normalisasi input/gaya, `makeInstance`); `register.ts` (registerIndicator + draw + sinkronisasi). Tambahan skema di luar rancangan: `horizon`, `precision`, `yMin`, `BufferDef.colorFrom/palette` (histogram Volumes berwarna), `style: 'none'` untuk buffer warna. Nama tipe `MT5_MA`, `MT5_BANDS`, `MT5_ICHIMOKU`, `MT5_RSI`, `MT5_MACD`, `MT5_STOCH`, `MT5_ATR`, `MT5_VOLUMES`, `MT5_ALLIGATOR`. Key input: `period/shift/method/price` (MA), `jawPeriod…lipsShift` (Alligator), `tenkan/kijun/senkouB` (Ichimoku; shift Senkou/Chikou = kijun, bukan input), `volume` (TICK/REAL; Real disembunyikan, dihitung Tick selama bar tanpa `rv`; backend tidak diubah).
- **Prefs + migrasi:** `UiPrefs.indicators: IndicatorInstance[]`, catatan sekali `indicatorNote: 'macd'` (diset bila migrasi menemukan MACD lama, dihapus saat dialog dibuka). Bentuk lama dimigrasi sesuai tugas (id deterministik `MA-0`, `RSI-1`, …; MA/EMA diberi warna berbeda per periode); `pine:*` dipertahankan apa adanya; tipe asing dibuang; input rusak → bawaan spec (daftar periode tanpa satu pun valid → satu instance bawaan); id kembar dibuat unik; batas 20 di normalisasi dan di dialog. `store.test.ts` +10 tes (semua jenis lama, campuran, pine, asing, rusak, idempoten, id kembar, batas 20). Indikator bawaan baru = VOL + MA 5/10/30/60 bentuk baru.
- **KLineChart:** satu `registerIndicator` per tipe; skala harga mengikuti digit simbol (`series: 'price'`) kecuali spec punya `precision`; inputs di `calcParams` (memicu hitung ulang), gaya di `extendData` (hanya gambar ulang); `syncMt5Indicators` menambah/menghapus/menimpa hanya instance yang berubah (tanda tangan JSON per id); level RSI/Stochastic digambar garis putus; tooltip kustom (nama, parameter, nilai per buffer). Indikator `main` di `candle_pane`, `sub` di pane sendiri per instance.
- **Dialog:** `IndicatorDialog.tsx` diganti total: kotak cari + daftar per kelompok, daftar aktif (sembunyikan/ubah/hapus, hitungan n/20), form generik Parameter (int/float/enum/bool, validasi min/max dengan pesan) + Gaya (tampil, warna, tebal, gaya gambar, level). `IndicatorDialog.test.tsx` 8 tes (2 MA beda periode, ubah input, hapus, validasi, batas 20, Real tersembunyi, gaya/level, cari, catatan MACD, `pine:`).
- **Kinerja [measured]:** 20 instance campuran × 5000 bar (`perf.test.ts`): median **±12 ms** (min 8, maks 22) di PC ini, target ≤ 50 ms tercapai. Belum diukur di HP.
- **Tampilan browser:** karena aplikasi nyata butuh login pengguna dan akun MT5 hidup, dicek dengan halaman uji sementara (Vite, data emas EURUSD H1 nyata, tanpa backend; **dihapus, tidak di-commit**): 10 indikator sekaligus (2 MA, BB, Ichimoku, Alligator, RSI, MACD, Stochastic, ATR, Volumes) tampil benar; dialog di 375 px: tanpa scroll horizontal (scrollWidth 375 = clientWidth), form edit terbaca. Belum dicoba di aplikasi penuh dengan akun hidup (pengguna): mis. perilaku saat bar live masuk, ganti simbol/TF, mode replay, dan tombol "Sembunyikan indikator" (jalur kodenya `syncMt5Indicators(chart, [])`).
- **tsconfig:** `golden.ts`, `golden.test.ts`, `perf.test.ts` dikecualikan dari `tsconfig.app.json` karena memakai modul Node (`tsc -b` untuk build aplikasi tidak memuat tipe Node); Vitest tetap menjalankannya.
- **Di luar tugas / sisa:** (1) `precision` sub-pane memakai desimal simbol; label sumbu Y memakai lipat desimal bawaan library (mis. `0.0{3}60`). (2) Offset kanan hanya disetel saat daftar indikator berubah; setelah zoom lebar bar berubah jadi ruang kanan bisa kurang/lebih (kosmetik). (3) `hideIndicators` dan perubahan TF membuat chart baru, jadi `applied` direset; berjalan lewat jalur yang sudah ada. (4) Kolom `rv` backend belum ada (ditunda sesuai keputusan perancang).

## Review (diisi perancang)
2026-10-28, Opus: **diterima.**
- Dicek ulang: `npx vitest run` 318/318 lulus, `npm run build` OK; commit 1f265b3 hanya di Lingkup (backend dan `__golden__/` tidak berubah), ter-push.
- Kode dibaca: `register.ts` (gambar sendiri + `convertToPixel` di luar data untuk Q6, sinkron per id dengan tanda JSON, `overrideIndicator` untuk perubahan), migrasi `store.ts` (bentuk lama → instance, `pine:*` dipertahankan, id kembar dibuat unik, batas 20), `LiveChart` (ruang kanan dari `maxHorizon`). Sesuai desain.
- Temuan semantik dari emas diterima (golden menentukan): ATR = SMA dari True Range (bukan Wilder seperti tulisan tugas), warna Volumes sama → warna sebelumnya, Stochastic memakai metode MA input untuk %D.
- Sisa risiko (tidak memblokir T7B-2): (1) belum dicoba di aplikasi penuh dengan bar live, ganti simbol/TF, replay, dan HP, jadi pengguna perlu cek visual; (2) setiap update data semua instance dihitung ulang penuh (±12 ms untuk 20 × 5000 bar di PC), jadi di HP bisa beberapa kali lebih lambat; bila terasa berat, pertimbangkan hitung inkremental di T7B-2 atau T7-Z; (3) ruang kanan tidak disetel ulang saat zoom (kosmetik).

