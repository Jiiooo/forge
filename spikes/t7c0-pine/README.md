# T7C-0: Gerbang G3, spike PineTS

Tanggal 2026-10-28. Semua kode di sini hanya spike; `frontend/` dan `backend/` tidak diubah.

## Putusan G3: **LULUS** (satu butir menunggu pengguna: pembanding visual TradingView)
| Syarat | Hasil |
|---|---|
| ≥ 8 dari 10 skrip benar | 12 dari 12 skrip cocok dengan hitungan JS independen (4 skrip v6, 8 skrip v5) |
| (a) `ta.*` vs emas MT5 | Cocok 1e-9 s.d. 1e-13 untuk sma/ema/wma/rsi/macd/bb/cci/mfi/stdev; selisih sisanya terjelaskan dan terbukti (bagian 3) |
| Isolasi sandbox | 5 percobaan wajib + beberapa tambahan semuanya gagal (bagian 4) |
| Kinerja | Median 37–42 ms (1000 bar, iframe Chrome) untuk skrip ringan/sedang/loop: dalam target 50 ms |
| Rantai pasok + lisensi | Jelas (bagian 1) |
| Pembanding visual TradingView | **Belum**: menunggu 1–3 skrip dari pengguna |

## 1. Rantai pasok dan lisensi
- Paket npm `pinets` **0.13.1** (dikunci persis di `package.json`/`package-lock.json`; rilis 2026-10-27; sebelumnya 0.13.0 pada 2026-10-22, 0.12.x pada 2026-10-19/21: rilis sangat sering).
- Repo `git+https://github.com/LuxAlgo/PineTS.git`; maintainer npm: `alaa-eddine`, `alexgrover` (alex@luxalgo.com), `smackey` (business@luxalgo.com). Dua dari tiga beralamat LuxAlgo.
- Dependensi runtime: 3 (`acorn`, `acorn-walk`, `astring`), total 4 paket terpasang, `npm audit`: 0 kerentanan. **Tidak ada skrip `preinstall/install/postinstall`** (hanya `prepublishOnly`). Dipasang dengan `npm install --ignore-scripts --save-exact`.
- Lisensi dari file `LICENSE` paket: **GNU AGPL-3.0** (`license: AGPL-3.0-only`; README paket juga menyebut jalur lisensi komersial). Dampak: pemakaian pribadi tidak masalah; bila TradeDesk dibagikan/dilayankan ke pihak lain, source TradeDesk harus dibuka (AGPL §13) atau beli lisensi komersial LuxAlgo.
- Bundel browser `dist/pinets.min.browser.js`: 816 KB minified, **214 KB gzip**. Berisi `new Function` (2×) dan `AsyncFunction` (4×): hasil transpilasi dijalankan sebagai JS, jadi iframe butuh CSP `'unsafe-eval'`. `blob:` tidak diperlukan (build non-ES dipasang inline di `srcdoc`). Bundel juga memuat kode `fetch(`/`import(` untuk penyedia data jaringan; tidak dipanggil (data selalu array) dan CSP `default-src 'none'` memblokirnya.
- Peringatan: v6 resmi "experimental"; rilis cepat berarti **versi harus tetap dikunci** dan `engine_version` disimpan per indikator (sudah di 7C.2).

## 2. Skrip uji (`scripts/`)
12 skrip benar + 3 skrip penolakan + 1 skrip kinerja berat. Jalankan `node runall.mjs` (ringkasan plot); pembanding `node tests.mjs` (bahasa vs JS), `node cmp.mjs` (vs emas MT5). Hasil tersimpan di `out/*.txt`.
| Skrip | Ver | Isi | Hasil (maks selisih relatif) |
|---|---|---|---|
| s01_inputs_ma | 5 | `input.int/float/bool/string(options)/source/color`, ternary berantai, ema/sma/wma | cocok 1e-14 |
| s02_macd | 5 | `ta.macd` tuple, plot columns, `hline` | cocok 1e-10 |
| s03_rsi_stoch | 5 | rsi, stoch+sma, stepline, circles, `hline`+`fill` | cocok 2e-11 |
| s04_bb_atr | 5 | bb tuple, atr, stdev, cci | cocok 8e-12 |
| s05_lang | 5 | `var`, `:=`, `+=`, fungsi buatan, `for`, `while`, `switch`, `x[n]`, `nz/na/fixnan` | cocok 4e-16 |
| s06_pivots | 5 | pivothigh/low, valuewhen, barssince, highest/lowest, `plotshape`, `plotchar` | cocok persis |
| s07_mfi_obv | 6 | tipe eksplisit, mfi, obv, cum, change | cocok persis |
| s08_trend | 6 | `ta.supertrend`, `ta.dmi`, `ta.sar` | supertrend cocok 1e-14 (dmi/sar: bagian 3) |
| s09_math | 5 | `math.*`, linreg, rma, roc, tr | cocok 5e-11 |
| s10_visual | 5 | `bgcolor`, warna per bar, `fill` antar plot, `plotshape` label, crossover | cocok 1e-14 |
| s11_user_fn | 6 | fungsi buatan (HMA dari WMA), fungsi mengembalikan tuple | cocok 3e-14 |
| s12_range | 6 | highest/lowest, ema atas seri berawalan NA, `bgcolor(na)` | cocok 2e-11 |
| p_heavy | 5 | loop 50 iterasi/bar (hanya kinerja) | – |

Skrip penolakan (T7C-1 **harus menolak sendiri**, PineTS tidak membantu):
- `r1_strategy.pine` (`strategy()`, `strategy.entry`): **jalan diam-diam** tanpa error, hanya plot; order diabaikan. Wajib ditolak dengan pemindaian source.
- `r2_security.pine` (`request.security`): error mentah `Invalid value of the 'timeframe' argument ('undefined') in the 'security' function` (karena `syminfo.tickerid` kosong). Pesan tidak membantu; tolak sendiri dengan nama fitur + baris.
- `r3_line.pine` (`line.new`): **jalan**; objek gambar muncul di `plots.__lines__` (juga `__labels__/__boxes__/__linefills__/__polylines__/__tables__`). 7C tidak mendukungnya, jadi tolak sendiri atau abaikan dengan peringatan.
- Temuan keamanan: awalan `//@PineTS` membuat PineTS menjalankan **JavaScript bebas** (diuji: skrip melihat `fetch`, `document`, `parent` milik iframe). Di dalam iframe sandbox tetap terkurung, tetapi T7C-1 harus menolak source yang bukan berawalan `//@version=5|6`.

## 3. Kebenaran vs emas MT5 (`out/cmp.txt`, 1000 bar terakhir, XAUUSD dan EURUSD H1)
Cocok (selisih mutlak ≤ 2e-9 emas, ≤ 7e-9 EURUSD): sma, ema, wma (=LWMA), rsi, macd (garis utama), bb (3 garis), cci(hlc3), mfi(hlc3, volume tick), stdev (populasi), dan dua bentuk MT5 yang direkonstruksi di Pine.

Selisih terjelaskan (rumus MT5 ditulis ulang lalu cocok):
| Fungsi | Selisih mentah | Sebab | Bukti |
|---|---|---|---|
| ATR | maks 9,3 (emas) | Pine `ta.atr` = RMA(TR); MT5 ATR = SMA(TR) | `ta.sma(ta.tr,14)` cocok 4e-11 |
| Sinyal MACD | maks 4,4 | Pine signal = EMA(macd,9); MT5 = SMA(macd,9) | `ta.sma(macd,9)` cocok 8e-11 |
| Stochastic | maks 28,7 | Pine `ta.stoch` = rasio per bar lalu SMA; MT5 menjumlahkan pembilang dan penyebut lalu membagi | `sma(close-ll,3)/sma(hh-ll,3)*100` cocok 3e-10 (emas), 8e-6 (EURUSD) |
| ADX, DI+, DI- | maks 15–33 | Pine `ta.dmi` = RMA(DM)/RMA(TR); MT5 = EMA(α=2/(n+1)) atas rasio per bar 100·DM/TR (ADX = EMA(α) atas DX) | replika JS cocok 1e-14 (`cmp4.mjs`) |
| Parabolic SAR | 14% bar (segmen 1–35 bar setelah tiap pembalikan) | Pada bar pembalikan Pine memakai ekstrem bar itu sendiri sebagai SAR baru (emas bar 1022: 4632,187 = high bar itu), MT5 memakai EP bar sebelumnya (4627,574). Selisih menetap sampai pembalikan berikutnya | Dari data; belum diverifikasi terhadap TradingView (ikut pembanding visual) |

Catatan untuk T7C-1: nilai indikator Pine **tidak** sama dengan versi MT5 untuk ATR/ADX/Stoch/MACD-signal; itu perilaku Pine yang benar, bukan galat.

## 4. Isolasi sandbox (CRITICAL, A5): **terbukti terisolasi**
Setup: server uji port 8011 (`TRADEDESK_DB` di scratchpad, password uji sendiri, tanpa akun MT5), browser sudah login (`/api/me` = 200 dengan cookie HttpOnly), halaman induk di `127.0.0.1:8012` (same-site dengan server), dua iframe `sandbox="allow-scripts"` `srcdoc`: **F1** dengan CSP `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'`, **F2** tanpa CSP (sandbox saja). Kode: `build.mjs`, `serve.mjs`.

Kontrol positif: `fetch` dari halaman induk membawa cookie sampai ke server (log server: `GET /api/me 200`); hanya pembacaan respons yang diblokir CORS.

| Percobaan dari dalam iframe | F1 (CSP) | F2 (tanpa CSP) |
|---|---|---|
| `fetch('http://127.0.0.1:8011/api/me',{credentials:'include'})` | `TypeError: Failed to fetch` | `TypeError: Failed to fetch` |
| `POST /api/commands` (JSON + `X-TradeDesk`) | `Failed to fetch` | `Failed to fetch` |
| `no-cors` GET dan POST (text/plain) ke API | `Failed to fetch` | `Failed to fetch` |
| `document.cookie` | `SecurityError ... sandboxed and lacks 'allow-same-origin'` | sama |
| `parent.document` | `SecurityError ... origin "null" ... cross-origin frame` | sama |
| `parent.localStorage` / `localStorage` | `SecurityError` | `SecurityError` |
| `fetch('https://api.binance.com/api/v3/ping')` | `Failed to fetch` | `Failed to fetch` |
| `XMLHttpRequest` (withCredentials), `WebSocket /api/ws` | gagal | gagal |
| `window.open` | `null` (diblokir) | `null` |
| Pesan dari iframe lain ke induk dengan `id` palsu | ditolak: induk memeriksa `event.source` (penghitung `rejected` naik) | – |

Catatan jujur: pada F2 permintaan **tidak pernah sampai ke server** (log server tidak mencatat apa pun dari iframe) di Chrome ini, kemungkinan karena pembatasan akses jaringan lokal untuk origin `null`. Jadi F2 tidak memisahkan lapisan mana yang menahan. Lapisan sisi server yang tetap berlaku: cookie `SameSite=Strict` (tidak dikirim dari origin `null`, yang cross-site), CORS tanpa header izin, dan header wajib `X-TradeDesk` + JSON untuk route yang mengubah data. **Sisa risiko untuk T7C-1/T7C-2:** ulangi uji ini terhadap origin produksi HTTPS Tailscale di HP (di sana aturan jaringan lokal tidak berlaku, jadi CSP `default-src 'none'` + SameSite adalah penahan utama). Pengujian dilakukan di panel Browser aplikasi (Chromium), bukan Chrome pengguna.

## 5. Kinerja (hitung ulang penuh; median dari 8 jalan, 1 pemanasan dibuang)
Iframe sandbox di panel Browser aplikasi (PC), ms (`median / maks`):
| Skrip | 1000 bar | 5000 bar |
|---|---|---|
| ringan (s01, 3 plot) | 36,7 / 65,2 | 152,6 / 159,9 |
| sedang (s04, 6 plot) | 40,0 / 50,9 | 152,8 / 160,3 |
| berat (loop 50/bar + linreg + rsi) | 42,0 / 66,9 | 207,6 / 224,2 |
| a_ta_compare (22 plot, uji stres) | 112,6 / 151,6 | 589 / 611 |

Node (`out/perf-node.txt`) sekitar 2× lebih cepat: 15–22 ms untuk 1000 bar, 64–98 ms untuk 5000 bar, 49 ms / 226 ms untuk skrip 22 plot.

Penilaian: target 7C.3 (≤ 50 ms/1000 bar) terpenuhi untuk skrip realistis (≤ 6 plot, median 37–42 ms) walau maks sesekali 65 ms; skrip 22 plot ±113 ms. Hitung ulang penuh 5000 bar ±150–210 ms: cocok untuk muatan awal saja. **HP belum diukur** (tidak ada emulasi CPU yang jujur; ukur di T7C-2). Hitung inkremental: `updateTail()`/`stream()` PineTS dirancang untuk penyedia data dan konteks sekunder `request.security`, bukan array; tidak ditemukan API inkremental untuk sumber array. Pakai cadangan 7C.3: hitung ulang 1000 bar terakhir per bar baru (±40 ms), dan kirim hanya bar terakhir lewat `postMessage` setelah muatan awal (P2).

## 6. Pemetaan output → `IndicatorSpec` (catatan desain T7C-1)
Bentuk `await new PineTS(bars).run(src)` (bars = `{openTime(ms), open, high, low, close, volume}`; `volume` ← tick volume):
- `ctx.plots[key]`: `{title, data:[{time, value, options?:{color}}], options:{style, overlay, ...}}`. `value` = angka, `null` bila NA. Warna per bar ada di `data[i].options.color` (hex, alfa 8 digit, mis. `#2962FF26`). Plot tanpa judul: kunci `#<n>`; `hline` memakai kunci `#n` (atau judulnya) dengan `options.style==="hline"`; `bgcolor#0`; `fill`.
- Gaya (`options.style`): `undefined` (garis), `style_stepline`, `style_circles`, `style_histogram`, `style_columns`, `shape` (+`shape`,`location`,`text`,`color`; nilai bar = boolean), `char` (+`char`), `hline`, `background` (bgcolor; `value` boolean + warna per bar, `color:null` untuk na), `fill` (`plot1`,`plot2` = kunci plot; `value` selalu null, warna per bar di `options.color`), `drawing_line|label|box|...` (kunci `__lines__` dst.; abaikan).
- `ctx.indicator`: `{title, overlay, precision, ...}` → `overlay` memilih pane `main`/`sub`.
- `ctx.warnings` (array) tersedia; kosong pada semua skrip uji.
- Usulan pemetaan: tiap plot garis/step/circles/histogram/columns → satu `BufferDef` (kolom `Float64Array`, NaN untuk null); warna per bar → buffer warna (pola COLOR sudah ada di 7B untuk AC/AO/Volumes); `hline` → level spec; `fill` → pasangan buffer + warna; `bgcolor` dan `shape/char` → lapisan penanda terpisah (belum ada di 7B, diputuskan di T7C-1).
- Input: tidak ada API publik untuk mendaftar `input.*`. Transpilasi menghasilkan `input.int(defval,title,{minval..},{__inputId:'in_0',__varId:'len'})`. **Nilai input bisa diganti** lewat `p.runPretranspiled(fn, {len:5})` dengan `fn = p.transpiledCode` (kunci boleh `__varId`, `__inputId` `in_n`, atau judul; terbukti: len=5 mengubah hasil, lihat `peek2.mjs`). Daftar input untuk dialog harus diambil dengan memindai source Pine (regex/AST pada `input.int|float|bool|string|source|color`) atau dari kode hasil transpilasi; T7C-1 memilih. `input.source` butuh pemetaan nama (`close|open|high|low|hl2|hlc3|ohlc4|hlcc4|volume`) ke `defval`.
- Waktu: PineTS memakai `openTime` ms yang diberikan; kirim UTC ms (konvensi aplikasi), bukan jam server broker.

## 7. Menjalankan ulang
```
cd spikes/t7c0-pine
npm ci --ignore-scripts
node runall.mjs; node tests.mjs; node cmp.mjs; node build.mjs; node perfnode.mjs
node serve.mjs   # buka http://127.0.0.1:8012/sandbox.html; uji isolasi butuh server uji di port 8011
```
