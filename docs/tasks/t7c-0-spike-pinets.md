# Tugas: T7C-0: Gerbang G3, spike mesin Pine (PineTS) di sandbox

Status: SELESAI (menunggu review dan pembanding visual TradingView)
Perancang: Opus · Pelaksana: Sonnet (pengguna memberi 1–3 skrip pilihan + cek visual di TradingView)

## Tujuan
Menjawab dengan bukti apakah PineTS (pilihan D5 = A) layak dipakai untuk T7C-1. Ada empat syarat: (1) menjalankan ≥ 10 skrip Pine v5/v6 dengan benar, (2) berjalan di iframe `sandbox="allow-scripts"` tanpa akses ke sesi/API aplikasi dan tanpa akses jaringan, (3) cukup cepat, (4) lisensi dan rantai pasoknya jelas. Tugas ini **tidak** mengubah kode aplikasi.

Acuan: docs/designs/tahap-7-plan.md bagian 7C (cakupan subset, tabel D5, 7C.1–7C.3), G3, R5, A5; kerangka indikator di `frontend/src/indicators/mt5/` (untuk memahami bentuk output yang nanti dipetakan).

## Lingkup
- Boleh dibuat: folder terpisah `spikes/t7c0-pine/` dengan `package.json` sendiri (PineTS **tidak** dipasang ke `frontend/`), skrip uji, halaman HTML uji, folder `spikes/t7c0-pine/scripts/*.pine`, serta `README.md` berisi hasil.
- TIDAK boleh disentuh: `frontend/`, `backend/`, data emas (hanya dibaca), password/DB pengguna.

## Aturan
- **Rantai pasok:** sebelum memasang, cek bahwa paket npm benar milik LuxAlgo (repo `github.com/LuxAlgo/PineTS`, nama paket, maintainer, tanggal rilis, jumlah dependensi, ada tidaknya skrip `postinstall`). Kunci versi persis (tanpa `^`). Pasang dengan `npm install --ignore-scripts`. Catat semuanya di Laporan. Bila ada yang mencurigakan, berhenti dan lapor.
- **Lisensi:** catat lisensi persis (AGPL-3.0?) dari file LICENSE paket yang terpasang, beserta dampaknya. Rencana sudah mencatat: aman untuk pemakaian pribadi; bila TradeDesk dibagikan atau dijual, source harus dibuka atau beli lisensi.
- **Skrip Pine:** tulis sendiri skrip uji yang mencakup fitur subset 7C. Jangan menyalin skrip TradingView milik orang lain ke repo. Skrip pilihan pengguna hanya disimpan bila pengguna mengizinkan; bila tidak, simpan hasilnya saja.
- **Sandbox:** iframe `sandbox="allow-scripts"` (tanpa `allow-same-origin`), `srcdoc` dengan CSP `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'` (tambahkan `blob:` bila PineTS memerlukannya, catat alasannya). Data bar masuk lewat `postMessage`, hasil keluar lewat `postMessage`. Penyedia data jaringan bawaan PineTS (mis. Binance) **tidak boleh** dipakai; hanya data array.
- Uji isolasi ke server memakai server uji (`TRADEDESK_DB=<file lain>`, password uji sendiri, port lain mis. 8011), bukan server pengguna. Jangan menimpa password aplikasi pengguna.

## Langkah
1. **Riset + pasang:** cek paket sesuai Aturan, lalu pasang di `spikes/t7c0-pine/`. Catat ukuran bundle (minified + gzip) bila dibundel untuk browser, dan apakah PineTS memakai `eval`/`new Function`.
2. **10+ skrip uji** di `scripts/` (v5, dan ≥ 2 skrip v6), yang mencakup: `input.*` (int/float/bool/string options/source/color), `var`/`:=`, if/ternary/for/while/switch, fungsi buatan pengguna, `x[n]`, `na/nz/fixnan`, `ta.sma/ema/rma/wma/rsi/macd/stoch/atr/bb/cci/mfi/obv/highest/lowest/crossover/crossunder/valuewhen/barssince/pivothigh/pivotlow/linreg/sar/supertrend/dmi/stdev/cum`, `math.*`, output `plot` (line/histogram/circles/columns/step), `hline`, `fill`, `bgcolor`, `plotshape`/`plotchar`. Ditambah **3 skrip penolakan**: `strategy()`, `request.security`, `line.new`. Catat bagaimana PineTS memperlakukannya (error, diabaikan, atau jalan) supaya T7C-1 tahu apa yang harus ditolak sendiri.
3. **Kebenaran:**
   - (a) Untuk fungsi `ta.*` yang setara MT5 (sma, ema, rsi, atr, macd, stoch, bb, cci, mfi, wma, stdev), jalankan di PineTS dengan OHLCV dari CSV emas `frontend/src/indicators/mt5/__golden__/` (data identik). Bandingkan dengan kolom MT5 pada 1000 bar terakhir. Catat `max|Δ|` relatif. Perbedaan definisi (mis. bibit EMA, ATR Pine = RMA vs MT5 = SMA, stdev populasi vs sampel) harus dijelaskan, bukan dianggap gagal.
   - (b) Untuk fitur bahasa (var, loop, switch, riwayat, na, fungsi), tiap skrip punya hitungan pembanding di JS/TS tes (Node) pada data emas. Hasil wajib identik.
   - (c) **TradingView:** feed data TradingView berbeda dari Exness, jadi nilai persis tidak bisa dibandingkan. Minta pengguna memberi 1–3 skrip pilihan. Pengguna membuka skrip itu di TradingView (mis. OANDA:EURUSD H1), lalu bersama Anda membandingkan **bentuk** plot dan sinyal (crossover, plotshape) di rentang waktu yang sama dengan tangkapan layar halaman uji. Hasilnya dicatat sebagai pembanding visual, bukan angka.
4. **Sandbox (CRITICAL, A5):** halaman uji menjalankan PineTS di iframe sesuai Aturan. Dari dalam iframe, buktikan bahwa semua ini gagal, dengan pesan error tercatat:
   - `fetch('http://127.0.0.1:8011/api/me', {credentials:'include'})` saat browser sudah login ke server uji
   - `POST /api/commands`
   - `document.cookie`, `parent.document`, `localStorage`
   - `fetch('https://api.binance.com')`

   Pemanggilan hanya lewat `postMessage`; halaman induk memeriksa `event.source` dan menolak pesan dari sumber lain.
5. **Kinerja:** di iframe (Chrome), hitung ulang penuh 1000 dan 5000 bar untuk 3 skrip (ringan, sedang, dan berat dengan loop). Catat median/maks. Cek apakah PineTS mendukung hitung inkremental bar baru dan berapa biayanya. Target 7C.3: ≤ 50 ms untuk 1000 bar di PC [estimated]. Ukur juga di emulasi HP bila bisa; bila tidak, tandai sebagai belum diukur.
6. **Pemetaan output:** dokumentasikan bentuk keluaran PineTS (plot, warna per bar, hline, fill, shape) dan usul pemetaannya ke `IndicatorSpec`/`register.ts` T7B (kolom → buffer, gaya → `BufferDef`, `overlay` → pane main/sub, `input.*` → `InputDef`). Cukup sebagai catatan desain untuk T7C-1; jangan menulis kode aplikasi.
7. **Putusan G3** di `spikes/t7c0-pine/README.md` dan Laporan: **LULUS** bila ≥ 8 dari 10 skrip benar, (a) cocok atau perbedaannya terjelaskan, sandbox terbukti terisolasi, dan kinerja dalam target. Bila tidak, tulis **GAGAL** dengan alasannya. Opsi B tidak dipilih otomatis; keputusan kembali ke pengguna.
8. Commit `spikes/t7c0-pine/` (tanpa `node_modules`, tambahkan `.gitignore`) + file tugas ini, lalu **`git push origin main`**.

## Kriteria selesai
- [x] Cek rantai pasok + lisensi tercatat; versi dikunci; terpasang dengan `--ignore-scripts`
- [x] ≥ 10 skrip + 3 skrip penolakan dijalankan; hasil per skrip tercatat
- [x] Perbandingan `ta.*` vs emas MT5 tercatat dengan penjelasan perbedaan definisi
- [x] Isolasi sandbox terbukti untuk kelima percobaan di langkah 4
- [x] Angka kinerja 1000/5000 bar tercatat
- [x] Catatan pemetaan output untuk T7C-1
- [x] Putusan G3 tertulis; `frontend`/`backend` tidak berubah; tes lama tetap lulus; commit + push

## Berhenti dan lapor bila
- Paket npm tidak jelas asalnya, punya `postinstall` mencurigakan, atau lisensinya bukan seperti yang dicatat
- PineTS tidak bisa berjalan tanpa `allow-same-origin` atau tanpa akses jaringan
- Ada percobaan isolasi yang berhasil menembus (mis. `/api/me` membalas data dengan cookie pengguna)
- Kurang dari 8 skrip berjalan benar

## Laporan (diisi pelaksana)
Selesai 2026-10-28. Semua bukti di `spikes/t7c0-pine/README.md` dan `spikes/t7c0-pine/out/*.txt`. `frontend/` dan `backend/` tidak diubah.

**Putusan G3: LULUS** (kecuali pembanding visual TradingView, menunggu 1–3 skrip dari pengguna).
- Rantai pasok: `pinets` 0.13.1 dikunci, repo LuxAlgo/PineTS, 3 dependensi, tanpa skrip install, `npm audit` 0, dipasang `--ignore-scripts`. Lisensi AGPL-3.0-only (LICENSE paket). Bundel browser 816 KB / 214 KB gzip, memakai `new Function` (perlu `'unsafe-eval'`, `blob:` tidak perlu).
- 12 skrip (8 v5, 4 v6) cocok 12/12 dengan hitungan JS independen (maks rel 1e-10). `ta.*` vs emas MT5 cocok untuk sma/ema/wma/rsi/macd/bb/cci/mfi/stdev (≤ 2e-9). Selisih ATR, sinyal MACD, Stoch, ADX/DI terjelaskan dan dibuktikan dengan rumus MT5 yang ditulis ulang (cocok 1e-10..1e-14). SAR berbeda di bar pembalikan (EP bar itu vs bar sebelumnya); belum diverifikasi terhadap TradingView.
- Penolakan: `strategy()` jalan diam-diam (tolak sendiri), `request.security` error mentah tak informatif (tolak sendiri), `line.new` jalan dan menghasilkan objek gambar. **Temuan**: awalan `//@PineTS` menjalankan JS bebas; T7C-1 harus menolak source yang bukan `//@version=5|6`.
- Isolasi (server uji port 8011, DB scratchpad, password uji sendiri; password pengguna tidak disentuh): `fetch /api/me` dengan credentials, `POST /api/commands`, `no-cors`, XHR, WebSocket, `document.cookie`, `parent.document`, `localStorage`, `fetch api.binance.com`, `window.open` semuanya gagal di iframe berCSP dan tanpa CSP. Pesan dari sumber lain ditolak lewat `event.source`. Catatan: iframe tanpa CSP bahkan tidak mengirim permintaan ke loopback di Chrome ini, jadi lapisan penahannya tidak terpisah; ulangi di origin HTTPS Tailscale di HP (T7C-2).
- Kinerja (iframe, Chrome pane aplikasi): 1000 bar median 37/40/42 ms (ringan/sedang/loop), maks 51–67 ms; 5000 bar 153–208 ms; skrip 22 plot 113 ms / 589 ms. Node ±2× lebih cepat. HP belum diukur. Tidak ada API inkremental untuk sumber array; pakai cadangan hitung ulang 1000 bar terakhir.
- Pemetaan output dan cara mengganti input (`runPretranspiled(p.transpiledCode, {len:5})`; tidak ada API daftar input, perlu pindai source) ada di README bagian 6.
- Sisa untuk pengguna: beri 1–3 skrip pilihan untuk dibandingkan bentuknya di TradingView (OANDA:EURUSD H1) dengan halaman uji; skrip hanya disimpan bila diizinkan.
- Server uji (8011) dan server statis (8012) sudah dimatikan.

## Review (diisi perancang)
2026-10-28, Opus: **diterima. G3 LULUS dengan catatan.**
- Dicek: commit 3aef38e hanya `spikes/t7c0-pine/` + file tugas (frontend/backend tidak berubah); `pinets` dikunci 0.13.1 di package.json; README berisi tabel isolasi lengkap dengan kontrol positif (cookie terkirim dari induk), dan pesan error per percobaan.
- Pembanding visual TradingView dipindah ke **T7C-2** (uji nyata skrip pengguna), tidak memblokir T7C-1.
- **Syarat wajib T7C-1** (dari temuan spike):
  1. Tolak source yang tidak diawali `//@version=5|6`, termasuk awalan `//@PineTS` yang menjalankan JS bebas, serta `strategy(`, `request.*`, `line.new/label.new/box.new/table.*/polyline`, dengan pesan + nomor baris (PineTS tidak menolaknya sendiri). Penolakan ini hanya untuk UX; sandbox tetap jadi penahan keamanan.
  2. Iframe `sandbox="allow-scripts"` tanpa `allow-same-origin` + CSP `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'`; induk memeriksa `event.source`; bundel PineTS (214 KB gzip) hanya dimuat di iframe dan secara lazy.
  3. Kinerja: 1000 bar ±40 ms di PC, sehingga di HP perkiraannya beberapa kali lebih lambat. Jangan hitung ulang per tick: hitung ulang saat bar baru tertutup dan saat input berubah, debounce ≥ 1 dtk untuk bar berjalan, cukup 1000 bar terakhir, batas waktu 3 dtk per hitung (7C.1).
  4. Uji isolasi diulang di origin HTTPS Tailscale (HP) di T7C-2, karena di sana aturan jaringan lokal Chrome tidak ikut menahan.
- SAR Pine berbeda dari MT5 di bar pembalikan. Bukan masalah, karena skrip Pine mengikuti TradingView, bukan MT5; dicek visual di T7C-2.

