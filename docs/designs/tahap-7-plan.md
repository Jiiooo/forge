# Rencana Tahap 7 — Kelola akun dari aplikasi, indikator MT5, indikator kustom Pine

Status: **SELESAI di PC (2026-10-28)**. APPROVED 2026-10-27; semua tugas T7A-0..T7-Z selesai (lihat docs/tasks/t7*). Sisa uji pengguna (HP Pine, TradingView, trading real pertama) ada di TODOS.md.
Dasar:
- permintaan pengguna 2026-10-27 (diteruskan sesi koordinator): (1) tambah/hapus akun dari aplikasi, terminal portable disalin otomatis, login tetap di terminal, minimal satu akun tersisa; (2) semua indikator bawaan MT5 dengan input seperti di MT5; (3) tombol "Tambah indikator kustom" dari source Pine Script TradingView;
- CLAUDE.md "Aturan kerja": hanya akun demo untuk order, password broker tidak pernah disimpan, cek `account_info().login/server` setelah setiap initialize, mode akun dibaca dari `trade_mode`;
- docs/designs/tradedesk-foundation.md: 1 terminal portable = 1 worker = 1 akun (foundation:64, :581 `portable=True`), RAM terminal ±150–400 MB (foundation:38);
- T7 launcher desktop (commit 01c742b): terminal ditutup berdasarkan `terminal_path` di tabel `accounts` (backend/launch-desktop.ps1:36-60).
- Catatan nama: "T7" sudah dipakai untuk tugas launcher desktop (docs/tasks/t7-launcher-desktop.md). Tugas tahap ini diberi awalan **T7A-**, **T7B-**, **T7C-** supaya tidak bentrok.

## Tujuan
1. **7A — Kelola akun:** tombol "Tambah akun" menyalin terminal MT5 portable baru, menyalakannya, menunggu pengguna login di terminal (dengan "Save password" milik terminal), membaca identitas dari `account_info`, lalu mendaftarkan akun tanpa restart server. "Hapus akun" menghentikan worker, menutup terminal, membersihkan data akun, dan menghapus folder terminal permanen (D3). Server menolak menghapus akun terakhir. Akun real boleh ditambahkan dan, setelah kunci tiga lapis (7A.7), dipakai trading manual dan bot seperti demo (D2, D8).
2. **7B — Indikator MT5 lengkap:** 38 indikator bawaan MT5 (Trend 13, Oscillator 15, Volume 4, Bill Williams 6), rumus sama dengan MT5, dialog input seperti MT5 (periode, shift, metode MA, applied price, level, warna/gaya), bisa dipasang berkali-kali (mis. dua MA berbeda periode).
3. **7C — Indikator kustom Pine:** dialog "Tambah indikator kustom": tempel source Pine v5/v6 → indikator tampil di chart, tersimpan, inputnya bisa diubah. Hanya cakupan subset yang dijelaskan di bawah.

**Selesai bila:**
- 7A: dari UI, akun demo ketiga ditambahkan sampai HEALTHY tanpa restart server, lalu dihapus; launcher desktop menutup terminal akun baru saat jendela ditutup; penghapusan akun terakhir ditolak (tes + uji nyata); folder terminal akun yang dihapus tidak dipakai lagi dan tidak menyisakan worker/terminal hidup.
- 7B: 38 indikator tampil; nilai buffer cocok dengan ekspor MT5 (CSV emas) dalam toleransi yang ditetapkan, untuk minimal 2 simbol × 2 TF.
- 7C: sekumpulan skrip uji (≥ 10, termasuk skrip pilihan pengguna) tampil benar; skrip yang memakai fitur tidak didukung ditolak dengan pesan jelas (nama fitur + baris), tidak diam-diam salah.

**Belum termasuk:** alert/bot memakai indikator baru (alert server tetap RSI/SMA/EMA), `strategy()` Pine (backtest/order), pemasangan terminal dari installer broker lain secara otomatis, uji trading real oleh sesi AI (hanya pengguna).

## Gerbang (prasyarat nyata, tidak boleh dianggap lulus tanpa uji)
| Gerbang | Isi | Siapa | Memblokir |
|---|---|---|---|
| **G1 — Spike salin terminal** | Salin template bersih ke folder baru, jalankan `terminal64.exe /portable`, login akun demo yang sudah ada **di folder baru**, cek: (a) `mt5.initialize(path, portable=True)` sukses dan `account_info()` None sebelum login lalu terisi sesudah login; (b) "Save password" bertahan setelah terminal ditutup/dibuka; (c) dua terminal dari template yang sama jalan bersamaan tanpa konflik; (d) ukuran folder awal dan setelah 1 hari. Premis (a) **belum pernah diuji**: kode NEEDS_LOGIN (worker.py:133-138) ada tetapi tidak tercatat uji nyatanya. | Sonnet menyiapkan skrip; pengguna login di terminal | 7A implementasi |
| **G2 — Ekspor MT5 emas** | Skrip MQL5 baca-saja `TDExportIndicators.mq5` dijalankan di terminal demo, menulis OHLCV + semua buffer 38 indikator (parameter bawaan + 1 set non-bawaan) untuk EURUSDm/XAUUSDm × M15/H1 ke CSV. | Sonnet menulis skrip; pengguna compile/jalankan (atau MetaEditor CLI) | 7B dianggap lulus |
| **G3 — Spike mesin Pine** | Jalankan ≥ 10 skrip Pine (sumber: skrip open-source TradingView umum + skrip pilihan pengguna) di mesin terpilih (D5), bandingkan dengan nilai di TradingView (tangkapan nilai data window di 3 bar). | Sonnet; pengguna memberi skrip + nilai pembanding | 7C implementasi penuh |

### Hasil gerbang G1 (T7A-0, 2026-10-27, uji nyata, docs/tasks/t7a-0-spike-terminal.md)
- Template `D:\MT5\_template` **279,7 MB** [measured], dibuat 7,9 dtk; salin per akun 0,5 dtk. Login lama hanya ada di `Config\common.ini` (`Login`/`Server`, UTF-16) dan `accounts.dat`; keduanya ditangani, cek "tanpa login lama" lulus.
- (a) **Premis salah:** `initialize` pada terminal yang belum login **gagal** `(-10005, 'IPC timeout')` setelah 65–68 dtk; terminal tetap hidup. Setelah pengguna login, `initialize` langsung sukses dan `account_info()` terisi. 7A.3 butir 3–4 diubah (luncurkan terminal sendiri + initialize berulang). `mt5.shutdown()` tidak menutup terminal; perlu `CloseMainWindow()`.
- (b) Save password **lulus**: terminal ditutup → `initialize` menyalakan lagi dalam 2,9 dtk dan login otomatis.
- (c) Bersamaan **lulus**: `/api/health` `healthy:2` sebelum/saat/sesudah. Catatan: log terminal salinan mencatat `MCP bind error on 127.0.0.1:22346` (port fitur terminal bertabrakan dengan terminal pengguna); tidak terbukti berdampak.
- (d) RAM terminal 137–150 MB [measured]; folder 308,6 MB setelah login + chart 2,5 menit; pertumbuhan 1 hari belum diukur.
- Akun demo ketiga dibuat pengguna di terminal spike: login 10000003 @ Exness-MT5Trial7 (demo). Dipakai untuk uji T7A-4.
- **Temuan untuk kode yang ada:** worker.py:128-131 `if not self.gw.initialize(...)` → `DEGRADED`; jadi terminal yang kehilangan login di dunia nyata menjadi DEGRADED + restart berulang (lalu FAILED), bukan `NEEDS_LOGIN` (worker.py:133-138 hanya tercapai dengan fake). Ditangani di T7A-2: `-10005` saat proses terminal hidup → `NEEDS_LOGIN` (tanpa restart cepat), dengan tes.

## Hasil tahap sebelumnya yang dipakai ulang
- `Registry` tabel `accounts` (registry.py:47-50, `upsert`, `list`), `load_accounts_file` dengan larangan kunci password (registry.py:17-43).
- Supervisor + `AccountSupervisor` (supervisor.py:44-150), cek identitas dan `trade_mode` di `WorkerCore.start` (worker.py:128-145), `trade_block_reason` (supervisor.py:278-292: non-demo selalu ditolak).
- Launcher membaca `terminal_path` dari DB (launch-desktop.ps1:36-60) — otomatis ikut akun baru selama tabel `accounts` benar.
- `metrics.terminal_usage` (psutil, cocokkan path terminal) → dipakai juga untuk menutup terminal saat hapus akun.
- `BotStore`/`BotRunner` (bots.py), `AlertStore` (alerts.py), backup harian (backup.py).
- Frontend: `IndicatorDialog.tsx`, `INDICATORS` di store.ts:13-21 (6 indikator bawaan KLineChart), `applyIndicators` di LiveChart.tsx:24-31.

## Keputusan yang diusulkan

### 7A — Tambah/hapus akun

**7A.1 Sumber kebenaran akun pindah ke DB (wajib, temuan A1).** Sekarang setiap start server `accounts.json` di-upsert lalu `specs = registry.list(only=<id di file>)` (api.py:178-183). Akibatnya akun dari UI **tidak pernah dijalankan**, dan akun yang dihapus dari UI **hidup lagi** saat restart. Perubahan: kolom baru `accounts.deleted_at`, `accounts.created_by` (`file`/`app`), `accounts.label`; `accounts.json` tetap dibaca tiap start tetapi hanya untuk akun `created_by=file` yang belum terhapus (id baru di-insert, akun file aktif di-update, baris terhapus dan akun `app` tidak pernah disentuh; aturan rinci di docs/tasks/t7a-1-registry-db-otoritatif.md, menggantikan rencana awal "impor sekali" supaya alur edit accounts.json lama tetap jalan); `registry.list()` mengabaikan baris terhapus. Launcher: query diubah ke `WHERE deleted_at IS NULL` (launch-desktop.ps1:47).

**7A.2 Template terminal (D1).** Folder template `<TRADEDESK_TERMINALS_DIR>\_template` (bawaan `D:\MT5\_template`), dibuat sekali oleh skrip `backend/make-terminal-template.ps1` dari terminal yang ada **tanpa** `Config\accounts.dat` (kredensial tersimpan), `Bases\` (riwayat harga), `logs\`, `MQL5\Logs`, `Tester\`, `Profiles\Charts` milik akun lama. Ukuran terukur di PC ini: folder terminal 484–527 MB, di antaranya `Bases` 203 MB, `terminal64.exe` 117 MB, `MetaEditor64.exe` 111 MB; template perkiraan ±280 MB [estimated, diukur di G1]. Folder per akun tumbuh lagi ±200–500 MB setelah riwayat terunduh.

**7A.3 Alur "Tambah akun"** (satu alur sekaligus, kunci di server):
1. Pengguna mengisi nama akun (slug `[a-z0-9-]{3,32}`, jadi id akun dan nama folder).
2. Server cek: nama belum dipakai, folder belum ada, ruang disk bebas ≥ 2 GB, template ada → salin template ke `<root>\<id>` (`shutil.copytree`, status di UI).
3. Server menjalankan **probe** di proses terpisah (pola worker; paket MT5 tidak thread-safe): probe menyalakan terminal sendiri (`subprocess` `terminal64.exe /portable`, karena `initialize` sebelum login gagal, lihat Hasil G1) → terminal muncul di **layar PC**. UI: "Login di terminal yang terbuka di PC: File → Login to Trade Account, centang Save password." Dari HP tampil pesan yang sama (login tidak bisa dari HP).
4. Probe mencoba `initialize(path, portable=True, timeout=<pendek>)` berulang sampai berhasil atau 15 menit habis (G1: sebelum login selalu `-10005 IPC timeout`; sesudah login langsung sukses). Lama timeout per percobaan diukur di T7A-2 [estimated 5 dtk]. Setelah sukses: baca `login`, `server`, `company`, `name`, `trade_mode` dari `account_info()`. Proses terminal yang dinyalakan probe dicatat PID-nya supaya bisa ditutup saat batal (`mt5.shutdown()` tidak menutup terminal; G1).
5. Server menolak bila login+server sudah terdaftar (1 akun = 1 terminal). Akun real **tidak** ditolak (D2); ditandai REAL dan trading-nya tetap tertutup sampai kunci 7A.7.
6. UI menampilkan identitas untuk dikonfirmasi ("Akun 12345678 @ Exness-MT5Trial7, DEMO, Simpan?"; akun real tampil merah "REAL"). Simpan → baris `accounts` baru (`created_by=app`) → probe shutdown → `Supervisor.add_account(spec)` menyalakan worker normal, yang menjalankan cek identitas biasa (aturan proyek dipenuhi oleh worker normal, bukan oleh probe).
7. Batal / waktu habis / ditolak → probe shutdown, terminal ditutup, folder yang baru disalin dihapus permanen (D3, pengaman path 7A.5.5).
Password tidak pernah lewat aplikasi: aplikasi hanya membaca `account_info` setelah pengguna login sendiri.

**7A.4 Supervisor dinamis.** `Supervisor.add_account(spec)` / `remove_account(id)` saat jalan: memperbarui `accounts`, `subs`, `st["specs"]`, `MetricsLogger.terminal_paths`, cache simbol, dan memancarkan event `accounts_changed` lewat WS supaya semua tab (PC + HP) memuat ulang daftar akun.

**7A.5 Alur "Hapus akun"** (D3, D4):
1. Server menolak bila hanya tersisa satu akun aktif (dicek dalam satu transaksi dengan penghapusan; UI juga mematikan tombolnya). Tes wajib.
2. Server menolak bila ada posisi atau pending order terbuka di akun itu (snapshot terakhir) atau ada perintah `SENDING`/`UNKNOWN`, atau bot `RUNNING`/`PAUSED*` di akun itu (D4).
3. Konfirmasi di UI dengan mengetik id akun.
4. Urutan: bot akun itu (status STOPPED) dihapus, alert akun itu `cancelled`, watchlist + peta simbol dihapus; riwayat `commands`/`bot_events` **disimpan** (audit) dengan `accounts.deleted_at` terisi; worker dihentikan; terminal ditutup (cari proses `terminal64.exe` dengan path itu, `CloseMainWindow` lalu kill setelah 5 dtk — pola launcher); folder **dihapus permanen** (`shutil.rmtree`, D3). Bila terminal tidak mau tertutup, folder tidak dihapus dan UI memberi tahu.
5. Pengaman path: hanya folder yang berada di dalam `<root>` (setelah `resolve()`), berisi `terminal64.exe`, bukan `_template`, dan tidak dipakai akun aktif lain. Bila folder di luar `<root>` (akun lama dari `accounts.json` di lokasi lain) → akun tetap dihapus dari aplikasi, folder **tidak disentuh**, UI menyebut path-nya.
6. Backup DB dibuat otomatis sebelum hapus (`backup.now`).

**7A.6 Akun real saat ditambahkan (D2).** Probe tidak menolak akun real; akun ditandai REAL dari `trade_mode` (bukan diketik). Sampai kunci 7A.7 lengkap, `trade_block_reason` tetap menolak order (perilaku sekarang). Worker normal tetap `IDENTITY_MISMATCH` bila kemudian login akun lain di terminal itu.

**7A.7 Trading real dengan kunci tiga lapis (D8 = B, dibangun di T7A-5).**
1. **Kunci server:** env `TRADEDESK_ALLOW_REAL=1` disetel **pengguna sendiri** (mis. di `run-tailscale.ps1`/variabel Windows). Skrip pasang, launcher, dan sesi AI tidak pernah menyetelnya. Tanpa env ini semua order real ditolak apa pun saklarnya.
2. **Kunci akun:** saklar "Izinkan trading real" per akun di UI: ketik id akun + password aplikasi (re-auth). Disimpan `accounts.allow_real_at` terikat ke `login+server`; identitas berubah → saklar mati. Mematikan saklar tidak butuh password.
3. **Kunci bot:** bot di akun real butuh saklar "Izinkan bot di real" per bot (ketik id bot) **di atas** kunci 1–2. Rem Tahap 6 4.2 berubah: non-demo ditolak kecuali tiga kunci lengkap; rem lain (SL wajib, lot maks, risiko %, rugi harian, posisi maks, kill switch) tetap berlaku. Bot real tidak pernah lanjut otomatis setelah restart (D2 Tahap 6 hanya untuk demo): menjadi `PAUSED` + Web Push.
4. **Di UI:** banner merah "REAL" di panel order, cockpit, dan tab Bot; order real selalu lewat dialog konfirmasi (tanpa satu-klik); `trade_mode` `contest` diperlakukan sama dengan real.
5. **Log audit:** setiap penyalaan/pematian kunci dan setiap order real dicatat (`account_events`), ikut backup.
6. **Pengujian:** hanya fake_mt5 (semua kombinasi kunci) + akun demo. Sesi AI tidak pernah menjalankan server pengguna dengan env itu. Order real pertama dilakukan pengguna sendiri setelah `/review` dan `/cso` lulus.
7. **Aturan proyek:** CLAUDE.md "Aturan kerja" diperbarui di T7-Z: larangan order real berlaku untuk sesi AI dan pengujian; pengguna boleh membuka trading real lewat 7A.7.

### 7B — Indikator MT5

**7B.1 Rumus sendiri, bukan bawaan KLineChart.** KLineChart punya MA/EMA/BOLL/RSI/MACD/SAR/CCI/AO/OBV/WR/TRIX dll., tetapi beberapa rumusnya berbeda dari MT5 (mis. MACD KLineChart memakai DIF/DEA + histogram konvensi Tiongkok; MT5 MACD = histogram main + signal SMA). Modul baru `frontend/src/indicators/mt5/`: fungsi murni `(bars, inputs) → buffers`, satu file per kelompok, didaftarkan ke KLineChart lewat `registerIndicator` dengan nama `MT5_<NAMA>` (tidak bentrok dengan bawaan).

**7B.2 Daftar (38, menurut menu Insert → Indicators MT5):**
- Trend (13): Adaptive Moving Average, ADX, ADX Wilder, Bollinger Bands, DEMA, Envelopes, Fractal Adaptive MA, Ichimoku Kinko Hyo, Moving Average (Simple/Exponential/Smoothed/Linear Weighted), Parabolic SAR, Standard Deviation, TEMA, VIDYA.
- Oscillator (15): ATR, Bears Power, Bulls Power, Chaikin Oscillator, CCI, DeMarker, Force Index, MACD, Momentum, OsMA, RSI, RVI, Stochastic, TRIX, Williams' %R.
- Volume (4): Accumulation/Distribution, Money Flow Index, On Balance Volume, Volumes.
- Bill Williams (6): Accelerator Oscillator, Alligator, Awesome Oscillator, Fractals, Gator Oscillator, Market Facilitation Index.

**7B.3 Skema input seperti MT5.** Tiap indikator punya skema: input bertipe (`int`, `float`, `enum` metode MA, `enum` applied price Close/Open/High/Low/Median/Typical/Weighted, `enum` volume Tick/Real, `bool`), nilai bawaan sama dengan MT5, `shift` (geser bar, termasuk ke masa depan untuk Ichimoku/Alligator), level (RSI 30/70 dst.), warna/tebal/gaya per buffer. Dialog dibuat dari skema (satu komponen, bukan 38 form). Volume "Real" = `real_volume`; untuk forex Exness nilainya 0, jadi `/api/candles` perlu menambah kolom `rv` (kini hanya `v` = tick volume, protocol.py:145-154) — atau opsi Real disembunyikan bila semua 0.

**7B.4 Banyak instance.** Preferensi indikator berubah dari `{name, params[]}` menjadi `{id, type, inputs, style}`; migrasi preferensi lama (store.ts:82-84): MA "5,10,30,60" → 4 instance MT5 MA, VOL → Volumes, EMA → MA Exponential, BOLL → Bollinger, RSI "6,12,24" → 3 RSI, MACD → MT5 MACD (bentuk berubah, dicatat di UI sekali). Batas 20 instance aktif per chart (kinerja HP).

**7B.5 Verifikasi (D7).** Tes Vitest membandingkan buffer dengan CSV emas dari G2 setelah masa pemanasan; toleransi `|Δ| ≤ 1e-6 × max(1, |nilai|)` [estimated, disesuaikan di G2]. Tanpa CSV emas rumus hanya diuji terhadap dokumentasi, yang tidak menjamin sama dengan MT5.

### 7C — Indikator kustom Pine Script

**Fakta yang perlu diketahui pengguna.** Pine Script adalah bahasa milik TradingView, tidak punya spesifikasi terbuka dan berubah tiap versi. Mendukung semua Pine tidak realistis: perilaku bar realtime (repaint), `request.security` lintas simbol/TF, objek gambar, dan detail `na` hanya bisa didekati. Skrip "protected/invite-only" di TradingView tidak punya source, jadi tidak bisa dipakai. Skrip open-source di TradingView umumnya berlisensi MPL-2.0 (aturan TradingView), aman untuk pemakaian pribadi.

**Cakupan subset yang diusulkan (versi 1):**
- Didukung: `//@version=5` dan `6`; `indicator()` (judul, `overlay`, `precision`); `input.int/float/bool/string(options)/source/color`; variabel, `var`, `:=`, if/else, ternary, `for`, `while`, `switch`, fungsi buatan pengguna; operator riwayat `x[n]`; `na`, `nz`, `fixnan`; seri bawaan `open high low close volume hl2 hlc3 ohlc4 time bar_index`; `math.*`; `ta.*` inti (sma, ema, rma, wma, vwma, hma, rsi, macd, stoch, atr, tr, bb, cci, mfi, obv, highest, lowest, highestbars, lowestbars, crossover, crossunder, cross, change, mom, roc, stdev, variance, cum, valuewhen, barssince, pivothigh, pivotlow, linreg, sar, supertrend, dmi); output `plot` (line, histogram, circles, columns, step), `hline`, `fill` (antar plot/hline), `bgcolor`, `plotshape`/`plotchar` (penanda sederhana), `color.*`.
- **Tidak didukung (ditolak dengan pesan + nomor baris):** `strategy()` dan `strategy.*`; `request.security/financial/...` (lintas simbol/TF); objek gambar `line.new`, `label.new`, `box.new`, `table.*`, `polyline`; `array/matrix/map`; tipe buatan (`type`), `method`, `import` pustaka; `varip`; `alert()`/`alertcondition` (alert server tetap terpisah); `plotcandle`/`plotbar`; `barstate.isrealtime` (dievaluasi seolah bar historis).
- Pilihan D5 menentukan apakah sebagian "tidak didukung" ikut didukung (lihat tabel).

**Perbandingan mesin (D5):**
| | A. PineTS (LuxAlgo) | B. Interpreter subset buatan sendiri | C. Tunda Pine |
|---|---|---|---|
| Lisensi | **AGPL-3.0** (atau lisensi komersial LuxAlgo). Untuk pemakaian pribadi tidak masalah; bila TradeDesk kelak dibagikan/dijual sebagai layanan, seluruh source wajib dibuka atau beli lisensi | milik proyek | — |
| Cakupan | luas: v5/v6 native (v6 masih "experimental"), 60+ fungsi TA, `request.security`, array/map, sebagian objek gambar | hanya subset di atas | — |
| Risiko | pustaka pihak ketiga yang menerjemahkan Pine ke JS lalu menjalankannya (eval) di browser; versi baru bisa mengubah perilaku | waktu bangun lebih lama; setiap fungsi ditulis + dites sendiri | fitur 3 tidak ada |
| Usaha (CC) | ±1–2 hari termasuk sandbox + pemetaan output | ±4–6 hari | 0 |
Alternatif lain yang dicek: `@opus-aether-ai/pine-transpiler` (MIT) menghasilkan kode untuk TradingView Charting Library berbayar, tidak bisa dipakai dengan KLineChart; `pynescript` (LGPL-3.0, Python) hanya parser ke AST tanpa eksekusi; PyneCore (Apache-2.0) butuh compiler cloud berbayar PyneSys — melanggar "tanpa layanan cloud" secara semangat dan tidak offline.

**7C.1 Sandbox (berlaku untuk A dan B).** Skrip tempelan dijalankan di `<iframe sandbox="allow-scripts">` (origin kosong: tanpa cookie sesi, tanpa akses `/api/*`), data bar dikirim lewat `postMessage`, hasil berupa array seri + deskripsi plot. Batas waktu 3 dtk per hitung ulang penuh dan batas memori kasar (jumlah bar × plot). Alasan: pada opsi A, source diterjemahkan ke JS dan dijalankan; tanpa sandbox, skrip jahat yang ditempel bisa memanggil `/api/commands` dengan cookie pengguna.

**7C.2 Penyimpanan.** Tabel `custom_indicators(id, name, source, engine, engine_version, created_at, updated_at)` di backend (ikut backup), source hanya disimpan, **tidak pernah** dijalankan di server. Instance di chart memakai `type = "pine:<id>"` dalam skema preferensi 7B.4, input Pine dipetakan ke dialog skema yang sama.

**7C.3 Kinerja.** Hitung ulang penuh saat data berubah besar; bar baru: hitung inkremental bila mesin mendukung, kalau tidak hitung ulang 1000 bar terakhir (diukur di G3, target ≤ 50 ms di PC, ≤ 200 ms di HP [estimated]).

## Urutan gelombang (D6)
Usulan: **7A akun → 7B indikator MT5 → 7C Pine**. Alasan: 7A menyentuh supervisor/registry/launcher (risiko operasional, perlu uji nyata di PC); 7B membangun skema input + banyak instance yang dipakai ulang 7C; 7C paling tidak pasti (gerbang G3) dan bergantung pada skema 7B.

## Struktur file
```
backend/
  make-terminal-template.ps1      (baru: buat _template tanpa accounts.dat/Bases/logs, -DryRun)
  launch-desktop.ps1              (query accounts: abaikan deleted_at)
  tradedesk/
    registry.py                   (kolom deleted_at/created_by/label, impor accounts.json sekali, delete aman)
    terminals.py                  (baru: salin template, cek disk/path, tutup proses terminal, hapus folder aman)
    probe.py                      (baru: proses probe login: initialize + polling account_info)
    supervisor.py                 (add_account/remove_account)
    api.py                        (/api/accounts POST, /api/accounts/{id}/probe, DELETE /api/accounts/{id}, /api/custom-indicators*)
    custom_indicators.py          (baru: store source Pine)
  tests/ test_account_admin.py, test_terminals.py, test_probe.py, test_registry_migration.py, test_custom_indicators.py
tools/mql5/TDExportIndicators.mq5 (baru: ekspor buffer emas, baca-saja)
frontend/src/
  accounts/ AddAccountDialog.tsx, DeleteAccountDialog.tsx (+ tes)
  indicators/mt5/*.ts, schema.ts, register.ts (+ tes emas)
  indicators/IndicatorDialog.tsx (ganti components/IndicatorDialog.tsx; dari skema)
  pine/ sandbox.html, host.ts, PineDialog.tsx (+ tes)
  store.ts (skema preferensi indikator baru + migrasi)
```

## Risiko
- Menyalin `accounts.dat` ikut tersalin = kredensial akun lama berpindah ke folder baru dan terminal baru login ke akun lama. Dicegah template bersih (D1 = A) + cek "login sudah terdaftar" (7A.3.5).
- Hot-add worker saat server jalan: bug di `add_account` bisa mengganggu worker lain. Tes dengan `fake_mt5` + uji nyata G1/T7A-4.
- Hapus permanen folder terminal tidak bisa dibatalkan (D3): pengaman path 7A.5.5 dan tes jalur berbahaya wajib; DB tetap di-backup sebelum hapus.
- Trading real (D8): bug di jalur kunci atau bot memakai uang sungguhan. Mitigasi: kunci tiga lapis, default tertutup, tes semua kombinasi, `/review` + `/cso`, order real pertama oleh pengguna.
- Rumus MT5 tanpa ekspor emas bisa beda halus (pemanasan EMA, SMMA bibit). Mitigasi G2.
- Pine: perilaku tidak sama dengan TradingView di kasus tepi; pengguna bisa mengira indikator identik. UI menulis "Pine (subset), hasil bisa berbeda dari TradingView".

---

# Eng Review — Tahap 7 (/plan-eng-review, 2026-10-27)

Target: docs/designs/tahap-7-plan.md (rencana di atas). Reviewer: Opus (sesi koordinator Tahap 7).

## Scope record
- feature answers: permintaan pengguna 2026-10-27 (tiga fitur: kelola akun, indikator MT5, Pine kustom) diteruskan sesi koordinator; jawaban D1–D8 pengguna 2026-10-27 (ledger).
- structure: Original arrangement (7A → 7B → 7C, tiga gelombang). Rencana menyentuh ±25 file dan 6 komponen baru (terminals, probe, supervisor dinamis, modul indikator MT5, dialog skema, sandbox Pine). Susunan lebih kecil yang tetap memenuhi tiga permintaan tidak ditemukan: ketiga gelombang berbeda modul dan bisa dihentikan di batas gelombang. Pertanyaan struktur dilebur ke D6 (urutan gelombang); pengguna dapat menunda gelombang mana pun di sana.
- accepted scope: 7A (template bersih, hapus permanen, tolak hapus bila aktif, akun real boleh + kunci tiga lapis termasuk bot) → 7B (38 indikator, ekspor emas MT5) → 7C (PineTS di sandbox); pending remedies: none.

## Scope Challenge findings
- **S1** [P1] (confidence: 9/10) api.py:180-183 `file_specs = load_accounts_file(settings.accounts_file)` … `specs = registry.list(only={s.id for s in file_specs})`: akun hanya berjalan bila ada di `accounts.json`. Akun dari UI tidak akan pernah dinyalakan dan akun yang dihapus hidup lagi saat restart. Disposisi: 7A.1 (DB otoritatif, impor sekali, `deleted_at`). Implementasi wajib dari permintaan pengguna, tanpa pertanyaan.
- **S2** [P1] (confidence: 9/10) launch-desktop.ps1:47 `out = [r[0] for r in c.execute("SELECT terminal_path FROM accounts")]`: setelah `deleted_at` ada, launcher masih membaca baris akun terhapus dan bisa menutup terminal di path itu bila pengguna memasang ulang terminal manual di sana. Disposisi: query `WHERE deleted_at IS NULL` + tes `-DryRun` (7A.1).
- **S3** [P2] (confidence: 8/10) nama tugas: docs/tasks/t7-launcher-desktop.md sudah memakai "T7". Koreksi tanpa pertanyaan: tugas tahap ini `T7A-*`, `T7B-*`, `T7C-*`.
- **S4** [P2] (confidence: 8/10) protocol.py:145-154 `Bar` hanya punya `v`; input MT5 "Volume: Real" (Volumes, OBV, MFI, A/D, Force, BW MFI) butuh `real_volume`. Disposisi: 7B.3 menambah kolom `rv` ke `/api/candles`; tes worker.
- **S5** [P2] (confidence: 7/10) foundation:38 RAM terminal ±150–400 MB [estimated di foundation]. Tiap akun baru menambah satu terminal; tidak ada batas jumlah akun. Disposisi: batas lunak 6 akun aktif (peringatan di dialog tambah, bukan blokir) [estimated]; RAM diukur di G1.
- **S6** [P3] (confidence: 6/10, medium confidence) TODOS "pemetaan simbol lintas-broker belum teruji": tambah akun memudahkan menambah broker kedua, jadi T7A-4 bisa sekaligus menutup TODO itu bila pengguna memakai broker non-Exness. Tidak diwajibkan.
- Search check: WebSearch (Aside tidak dicek). Pine: PineTS AGPL-3.0 (LuxAlgo, v5/v6 native, v6 "experimental"), `@opus-aether-ai/pine-transpiler` MIT tetapi keluaran untuk TradingView Charting Library berbayar, `pynescript` LGPL-3.0 hanya parser, PyneCore Apache-2.0 tetapi compiler cloud berbayar. [Layer 2] untuk PineTS (baru, perlu dicek di G3). Supervisor dinamis dan `shutil.copytree`: [Layer 1] pengetahuan bawaan.

REALITY: premise-table finding 8 klaim; 7 terverifikasi (S1 api.py:180-183, S2 launch-desktop.ps1:47, S4 protocol.py:145-154, trade_block_reason supervisor.py:278-292, cek identitas worker.py:128-145, ukuran folder terminal `du -sh /d/MT5/*` 484M/527M, INDICATORS store.ts:14-21); unverified=1 (MT5 `initialize` sukses dengan `account_info()` None sebelum login pada terminal hasil salinan: hanya dites dengan fake di test_worker.py:48, tidak pernah uji nyata → G1) docs/designs/tahap-7-plan.md:24
REALITY: already-done pass git log registry.py terakhir e734968 (Tahap 2); tidak ada route tambah/hapus akun, tidak ada modul indikator MT5 atau Pine di repo backend/tradedesk/registry.py:1
REALITY: surface-check finding route baru (`POST /api/accounts`, `DELETE /api/accounts/{id}`, `/api/custom-indicators`) belum ada dan ditandai baru; `terminal64.exe /portable` adalah sakelar resmi MT5; KLineChart `registerIndicator` ada di klinecharts v10 (frontend/package.json) frontend/package.json:14
REALITY: binding-decisions pass keputusan aktif Tahap 2/6 (bot lewat submit_command, blokir non-demo) tidak diubah; rencana tidak membuka jalur `TRADEDESK_ALLOW_REAL` backend/tradedesk/supervisor.py:290
REALITY: numbers finding ukuran folder [measured: du -sh 2026-10-27]; template ±280 MB, toleransi 1e-6, batas 6 akun, 20 instance indikator, 3 dtk sandbox, 15 menit tunggu login semuanya [estimated] docs/designs/tahap-7-plan.md:56
REALITY: deferred-asks pass tiga permintaan pengguna semuanya ada; yang sengaja tidak dicakup (strategy Pine, alert indikator baru, objek gambar Pine) tercatat di NOT in scope docs/designs/tahap-7-plan.md:14
REALITY: pr-count pass tidak ada .gstack/ship-policy.json; proyek commit langsung ke main per tugas docs/designs/tahap-7-plan.md:1

## Section 1 — Architecture review
```
Tambah akun
 UI (PC/HP) ─POST /api/accounts {id}─► api ──► terminals.copy_template(<root>\_template → <root>\<id>)   [cek disk ≥2 GB, id unik]
                                         └──► probe proses (spawn) ─ initialize(path, portable=True) ─► terminal muncul di layar PC
 UI polling GET /api/accounts/pending ◄── probe: account_info() tiap 2 dtk (≤15 mnt) ─► {login, server, company, trade_mode}
   │  ditolak bila login+server sudah ada / trade_mode≠demo (D2)
   └─ "Simpan" ─POST /api/accounts/pending/confirm─► registry.insert(created_by=app) ─► probe shutdown
                                                     ─► Supervisor.add_account(spec) ─► worker normal (cek identitas) ─► HEALTHY
                                                     ─► WS {type: accounts_changed}
   └─ "Batal"/habis waktu ─► probe shutdown ─► terminals.close(path) ─► hapus folder (D3)

Hapus akun
 UI ─DELETE /api/accounts/{id} (ketik id)─► cek: akun aktif ≥ 2 · tanpa posisi/order/SENDING/UNKNOWN · bot tidak aktif (D4)
   ─► backup.now ─► bot STOPPED dihapus · alert cancelled · watchlist/peta simbol/gambar/sesi replay dihapus · accounts.deleted_at
   ─► Supervisor.remove_account ─► worker stop ─► terminals.close(path) ─► hapus folder permanen (hanya di dalam <root>) ─► WS accounts_changed

State alur tambah: COPYING ─► WAITING_LOGIN ─► IDENTIFIED ─Simpan─► ADDED
                     │             │              └─Batal─► CANCELLED
                     └─gagal─► FAILED    └─15 mnt─► TIMED_OUT          (REJECTED_DUPLICATE / REJECTED_REAL dari IDENTIFIED)

Indikator (7B/7C), semua di browser
 /api/candles (o,h,l,c,v,rv) ─► LiveChart ─► registerIndicator MT5_* (fungsi murni) ─► KLineChart pane
                                        └─► pine host ─postMessage─► iframe sandbox (PineTS / interpreter) ─► seri + deskripsi plot
```
- **A1** [P1] (confidence: 9/10) S1 di atas. Disposisi: 7A.1, tanpa pertanyaan.
- **A2** [P1] (confidence: 8/10) worker.py:128-145 cek identitas butuh `spec.login/server` yang sudah diketahui; akun baru belum punya. Disposisi: probe terpisah yang hanya membaca, lalu worker normal dengan cek identitas biasa setelah disimpan (7A.3). Probe tidak boleh mengirim order (tidak punya `CommandStore`), tes.
- **A3** [P1] (confidence: 8/10) supervisor.py:176-196 `Supervisor.__init__` membangun `accounts`/`subs` sekali. Hot-add/remove menyentuh `accounts`, `subs`, `_symbols_cache`, `_last_health`, `MetricsLogger.terminal_paths`, `st["specs"]`, `AlertChecker` (alerts.py:390 sudah menangani akun hilang), `BotRunner`. Disposisi: 7A.4 + tes bahwa worker lain tidak di-restart saat add/remove.
- **A4** [P1] (confidence: 8/10) keamanan path saat menghapus folder permanen (D3 = hapus permanen, jadi P0 bila salah): Disposisi: 7A.5.5 (hanya di dalam `<root>` setelah `resolve()`, ada `terminal64.exe`, bukan `_template`, tidak dipakai akun lain). Tes jalur `..`, symlink/junction, huruf besar-kecil (Windows).
- **A5** [P1] (confidence: 9/10) Pine dijalankan sebagai JS di halaman yang memegang cookie sesi; CSRF token bisa dibaca skrip di origin yang sama. Disposisi: 7C.1 iframe `sandbox="allow-scripts"` tanpa `allow-same-origin`, berlaku untuk A dan B di D5. Tes: skrip yang mencoba `fetch('/api/me')` gagal.
- **A6** [P2] (confidence: 7/10) alur tambah akun dari HP: terminal muncul di layar PC. Disposisi: UI menulisnya jelas; tidak ada remote desktop di tahap ini.
- **A7** [P2] (confidence: 8/10) id akun dipakai ulang setelah dihapus akan menempelkan gambar/setelan/perintah lama (drawings.py:28-30 `account_id`, api.py:477 `trade:{account_id}`) ke akun baru. Disposisi: baris akun terhapus tetap ada (soft delete) sehingga PK menolak id yang sama; UI: "nama pernah dipakai". Tanpa pertanyaan.
- **A8** [P0] (confidence: 9/10) supervisor.py:290 `if mode != "demo": return ...` adalah satu-satunya pagar order real hari ini; D8 = B membukanya untuk manual dan bot. Disposisi: 7A.7 kunci tiga lapis, default tertutup, tes semua kombinasi kunci × jalur (HTTP, cockpit, bot, resolve), `/review` + `/cso` sebelum diterima.
- **A9** [P1] (confidence: 8/10) bots.py rem 4.2 (Tahap 6) dan D2 Tahap 6 "lanjut sendiri setelah restart" dibuat untuk demo. Disposisi: bot real tidak pernah lanjut otomatis (7A.7.3).
- Keputusan pengguna: D1 A, D2 jawaban bebas (akun real boleh), D3 B, D4 A, D5 A, D6 A, D7 A, D8 B (lihat ledger).

## Decision ledger

### R1: Sumber salinan terminal
Finding: A2/S1, P1, 8/10, rencana 7A.2, Opus
Plan baseline: usulan template bersih (7A.2)
Runtime evidence: folder terminal 484–527 MB [measured]; `Config\accounts.dat` berisi login tersimpan terminal
Comparison grid:
| Pilihan | Sekarang | A | B | C |
|---|---|---|---|---|
| Sumber | manual (pengguna pasang) | `_template` bersih dari terminal yang ada (tanpa accounts.dat/Bases/logs) | salin penuh folder akun lain | pengguna pasang terminal sendiri, aplikasi mendaftarkan foldernya |
| Disk per akun awal | — | ±280 MB [estimated] | ±500 MB | tergantung installer |
| Risiko salah akun | — | rendah | terminal baru login ke akun lama | rendah |
Question D1: Sumber terminal baru diambil dari mana? Rekomendasi A: tidak ikut menyalin login akun lama dan lebih kecil.
Header: Terminal
Options:
A) Template bersih (Recommended)
B) Salin penuh akun lain
C) Saya pasang sendiri
State: approved
Actual answer: A "Template bersih" (pengguna, 2026-10-27)
Accepted scope: 7A.2 seperti tertulis: make-terminal-template.ps1 membuat _template tanpa accounts.dat/Bases/logs; tes + G1.
History: —

### R2: Akun real saat ditambahkan
Finding: 7A.6, P1, 9/10, Opus
Plan baseline: aturan proyek: order ke akun real selalu ditolak (supervisor.py:290)
Comparison grid:
| Pilihan | A | B |
|---|---|---|
| Akun real di alur tambah | ditolak, folder ke sampah | diterima dengan label "REAL, hanya chart"; order tetap ditolak server |
Question D2: Bila yang login di terminal baru ternyata akun real? Rekomendasi A: proyek ini demo-only.
Header: Akun real
Options:
A) Tolak akun real (Recommended)
B) Boleh, hanya chart
State: approved
Actual answer: jawaban bebas pengguna (2026-10-27): "Bisa untuk akun real karena kedepannya saya akan memakai akun real dan saya ingin bisa mengakses semua nya sama seperti demo akun ini" (bukan A/B)
Accepted scope: alur tambah akun TIDAK menolak akun real; akun real terdaftar dengan label REAL. Batas trading real diputuskan di R8/D8.
History: opsi awal A "Tolak akun real" (rekomendasi) / B "Boleh, hanya chart"; jawaban pengguna melampaui B sehingga R8 dibuka.

### R3: File terminal saat akun dihapus
Finding: 7A.5, P1, 8/10, Opus
Comparison grid:
| Pilihan | A | B | C |
|---|---|---|---|
| Folder terminal | dipindah ke `_trash`, tombol "Kosongkan sampah" terpisah + konfirmasi | dihapus permanen setelah konfirmasi | dibiarkan, pengguna hapus sendiri |
| Bisa dibatalkan | ya | tidak | ya |
| accounts.dat tertinggal | sampai sampah dikosongkan | tidak | ya |
Question D3: Apa yang terjadi pada folder terminal saat akun dihapus? Rekomendasi A: bisa dibatalkan.
Header: File hapus
Options:
A) Pindah ke sampah (Recommended)
B) Hapus permanen
C) Biarkan folder
State: approved
Actual answer: B "Hapus permanen" (pengguna, 2026-10-27; bukan rekomendasi)
Accepted scope: 7A.5.4: setelah konfirmasi ketik id, terminal ditutup lalu folder dihapus permanen (shutil.rmtree) dengan pengaman path 7A.5.5 tetap wajib; backup DB sebelum hapus; folder setengah jadi saat batal/gagal tambah juga dihapus. Tidak ada _trash dan tidak ada tombol Kosongkan sampah.
History: —

### R4: Syarat menghapus akun
Finding: 7A.5.2, P1, 8/10, Opus
Plan baseline: minimal satu akun tersisa (permintaan pengguna, wajib di semua opsi)
Comparison grid:
| Pilihan | A | B |
|---|---|---|
| Posisi/pending order terbuka | tolak | peringatan, boleh lanjut (posisi tetap di broker, tidak terpantau aplikasi) |
| Perintah SENDING/UNKNOWN | tolak | tolak |
| Bot RUNNING/PAUSED di akun itu | tolak sampai bot dihentikan | bot dihentikan + dihapus otomatis |
Question D4: Boleh hapus akun yang masih punya posisi atau bot aktif? Rekomendasi A: posisi tidak hilang dari pantauan.
Header: Syarat
Options:
A) Tolak bila masih aktif (Recommended)
B) Peringatan saja
State: approved
Actual answer: A "Tolak bila masih aktif" (pengguna, 2026-10-27)
Accepted scope: 7A.5.2 seperti tertulis: tolak bila posisi/pending order terbuka, perintah SENDING/UNKNOWN, atau bot RUNNING/PAUSED*; akun terakhir selalu ditolak; tes tabel.
History: —

### R5: Mesin Pine
Finding: 7C, P1, 7/10, Opus; lisensi dicek WebSearch 2026-10-27
Comparison grid: lihat tabel "Perbandingan mesin (D5)" di 7C.
Question D5: Mesin untuk indikator Pine? Rekomendasi A: cakupan paling luas, aman untuk pemakaian pribadi, dicek dulu di G3.
Header: Pine
Options:
A) PineTS, AGPL (Recommended)
B) Buat sendiri, subset
C) Tunda Pine
State: approved
Actual answer: A "PineTS, AGPL" (pengguna, 2026-10-27)
Accepted scope: 7C dengan PineTS (versi dikunci) di iframe sandbox 7C.1; G3 ≥10 skrip sebelum T7C-1; bila G3 gagal, kembali ke pengguna (B sebagai cadangan, tidak otomatis). Catatan lisensi AGPL ditulis di README/docs.
History: —

### R6: Urutan gelombang
Finding: rencana "Urutan gelombang", P2, Opus
Question D6: Urutan pengerjaan? Rekomendasi A: akun paling berisiko operasional, skema indikator MT5 dipakai ulang Pine.
Header: Urutan
Options:
A) Akun, MT5, Pine (Recommended)
B) MT5, Pine, akun
C) Akun, Pine, MT5
State: approved
Actual answer: A "Akun, MT5, Pine" (pengguna, 2026-10-27)
Accepted scope: urutan 7A → 7B → 7C seperti tugas di bawah.
History: —

### R7: Verifikasi rumus indikator MT5
Finding: 7B.5, P1, 8/10, Opus
Comparison grid:
| Pilihan | A | B |
|---|---|---|
| Acuan | CSV emas dari skrip MQL5 baca-saja di terminal demo (G2) | rumus dokumentasi MQL5 saja |
| Menjamin sama dengan MT5 | ya, dalam toleransi | tidak |
Question D7: Cara memastikan nilai indikator sama dengan MT5? Rekomendasi A.
Header: Verifikasi
Options:
A) Ekspor dari MT5 (Recommended)
B) Dokumentasi saja
State: approved
Actual answer: A "Ekspor dari MT5" (pengguna, 2026-10-27)
Accepted scope: G2: tools/mql5/TDExportIndicators.mq5 baca-saja + CSV emas; tes Vitest emas wajib untuk 38 indikator.
History: —

### R8: Trading di akun real (dibuka dari jawaban D2)
Finding: 7A.6, P0 (uang sungguhan), 9/10, Opus
Plan baseline: CLAUDE.md "Akun real diblokir di server sampai `TRADEDESK_ALLOW_REAL=1` **dan** flag per akun"; kode: supervisor.py:290 menolak semua non-demo tanpa jalur buka; keputusan Tahap 6 rem 4.2: bot non-demo selalu `BLOCKED_REAL`, tanpa jalur ALLOW_REAL.
Runtime evidence: `grep ALLOW_REAL backend/tradedesk` kosong (Tahap 6 S2), jadi kunci ganda belum pernah dibangun.
Comparison grid:
| Pilihan | Sekarang | A | B | C |
|---|---|---|---|---|
| Order manual di real | selalu ditolak | boleh setelah kunci ganda | boleh setelah kunci ganda | ditolak |
| Bot di real | selalu ditolak (Tahap 6) | ditolak | boleh setelah kunci ketiga per bot | ditolak |
| Kunci | — | env + saklar akun | env + saklar akun + saklar bot | — |
Question D8: Seberapa jauh akun real boleh dipakai? Rekomendasi A: order manual real dengan kunci ganda, bot tetap demo.
Header: Trading real
Options:
A) Manual real, bot demo (Recommended)
B) Real sama seperti demo
C) Chart dulu, trading nanti
State: approved
Actual answer: B "Real sama seperti demo" (pengguna, 2026-10-27; bukan rekomendasi; membalik keputusan Tahap 6 bot demo-only)
Accepted scope: 7A.7 (kunci tiga lapis: env `TRADEDESK_ALLOW_REAL=1` yang disetel pengguna + saklar akun dengan konfirmasi password aplikasi + saklar per bot), dibangun di T7A-5 dengan `/review` dan `/cso` wajib; sesi AI tidak pernah menyetel env itu di server pengguna dan hanya menguji dengan fake_mt5/akun demo; aktivasi real pertama oleh pengguna.
History: —

## Section 2 — Code quality review
- **Q1** [P1] (confidence: 8/10) registry.py:88-95 `upsert` dipakai juga untuk impor file; dengan DB otoritatif, impor ulang tidak boleh menghidupkan baris `deleted_at`. Disposisi: `import_accounts_file_once()` terpisah + tes migrasi DB lama (tanpa kolom baru) dan DB baru.
- **Q2** [P1] (confidence: 8/10) penutupan terminal sudah ada dua kali dalam bentuk lain (launch-desktop.ps1:166-176 PowerShell, metrics.py:33-42 pencocokan path psutil). Disposisi: `terminals.find_processes(path)` di Python memakai pola metrics.py; launcher tetap PowerShell (runtime berbeda, tidak disatukan). Penghematan kecil; tidak ada ekstraksi lintas bahasa.
- **Q3** [P2] (confidence: 7/10) `copytree` 280 MB memblokir event loop. Disposisi: dijalankan di thread (`asyncio.to_thread`) dengan status di alur; tes salin gagal di tengah → folder setengah jadi dihapus.
- **Q4** [P2] (confidence: 7/10) store.ts:73-84 membuang indikator yang namanya tidak dikenal. Migrasi ke skema `{id, type, inputs, style}` harus mempertahankan preferensi lama (7B.4) dan tidak menghapus instance `pine:<id>` yang source-nya belum termuat. Tes migrasi.
- **Q5** [P2] (confidence: 7/10) components/IndicatorDialog.tsx parameter teks dipisah koma; diganti dialog dari skema (satu komponen). Tes per tipe input (int/float/enum/bool/color/level).
- **Q6** [P2] (confidence: 6/10, medium confidence) Ichimoku dan Alligator digambar dengan shift ke masa depan; KLineChart v10 perlu ruang kanan. Dicek di T7B-1 sebelum menulis sisa indikator.

## Section 3 — Test review
Kerangka: pytest (`backend/tests`, `fake_mt5.py`), Vitest (`frontend`) — CLAUDE.md "Testing".
```
CODE PATHS                                                 USER FLOWS
[+] registry (7A.1)                                        [+] Tambah akun (PC)
  ├─ [GAP] impor accounts.json sekali, tidak menghidupkan     ├─ [GAP][→E2E] salin → login di terminal → konfirmasi → HEALTHY (T7A-4)
  │        akun terhapus (CRITICAL regresi start server)      ├─ [GAP] id dipakai / pernah dipakai / format salah
  ├─ [GAP] DB lama tanpa kolom baru → migrasi                 ├─ [GAP] disk < 2 GB, template hilang
  └─ [GAP] list() mengabaikan deleted_at                      ├─ [GAP] login+server sudah terdaftar → ditolak
[+] terminals.py                                              ├─ [GAP] akun real (D2)
  ├─ [GAP] copy_template + gagal di tengah                    ├─ [GAP] batal / 15 menit habis → terminal ditutup, folder dihapus
  ├─ [GAP] path aman: .., junction, luar root, _template      └─ [GAP] dua tab menekan Tambah bersamaan → 409
  └─ [GAP] close: CloseMainWindow → kill 5 dtk             [+] Tambah akun dari HP — [GAP] pesan "login di layar PC"
[+] probe.py                                               [+] Hapus akun
  ├─ [GAP] account_info None → menunggu, lalu terisi          ├─ [GAP] akun terakhir → ditolak (CRITICAL, permintaan pengguna)
  ├─ [GAP] initialize gagal → FAILED                          ├─ [GAP] posisi / order / SENDING / bot aktif (D4)
  └─ [GAP] probe tidak punya jalur order                      ├─ [GAP] folder di luar root → akun dihapus, folder tidak disentuh
[+] Supervisor.add/remove_account                             ├─ [GAP][→E2E] hapus akun demo ke-3, terminal tertutup, launcher OK
  ├─ [GAP] worker lain tidak restart                          └─ [GAP] backup dibuat sebelum hapus
  └─ [GAP] subs/metrics/alerts/bots ikut diperbarui         [+] Order ke akun baru
[+] trade_block_reason — [★★★ TESTED] non-demo ditolak        └─ [GAP] akun baru demo → order lewat jalur lama (regresi)
[+] kunci real 7A.7 (CRITICAL)                              [+] Trading real (pengguna)
  ├─ [GAP] tabel 2×2×2 env/akun/bot × manual/cockpit/bot      ├─ [GAP] saklar akun: ketik id + password aplikasi
  ├─ [GAP] identitas berubah → saklar akun mati               ├─ [GAP] banner REAL + dialog konfirmasi wajib
  ├─ [GAP] contest = real                                     └─ [GAP][→E2E] order real pertama oleh pengguna
  └─ [GAP] bot real setelah restart → PAUSED
[+] launch-desktop.ps1 — [GAP] -DryRun abaikan deleted_at
[+] indicators/mt5/* (38)                                  [+] Indikator MT5
  ├─ [GAP] emas CSV per indikator × 2 simbol × 2 TF (D7)      ├─ [GAP] dua MA berbeda periode di satu chart
  ├─ [GAP] data kurang dari periode → kosong, bukan NaN aneh  ├─ [GAP] ubah input → chart diperbarui
  └─ [GAP] volume Real = 0 → opsi disembunyikan               └─ [GAP] preferensi lama termigrasi (MA 4 periode → 4 instance)
[+] store.ts migrasi preferensi — [GAP]                    [+] Pine
[+] pine host/sandbox                                         ├─ [GAP] tempel skrip valid → plot tampil
  ├─ [GAP] fetch('/api/me') dari skrip gagal (CRITICAL)       ├─ [GAP] fitur tidak didukung → pesan + baris
  ├─ [GAP] skrip loop tak berujung → batas 3 dtk              ├─ [GAP] input Pine → dialog skema
  └─ [GAP] ≥10 skrip G3 vs nilai TradingView [→E2E]           └─ [GAP] source tersimpan + ikut backup
COVERAGE: 1/52 jalur teruji | GAPS: 51 (5 E2E manual/pengguna)
```
Tes wajib (masuk tugas):
- test_registry_migration.py — CRITICAL regresi start server. Value: protects=akun dari file tetap jalan setelah migrasi, akun terhapus tidak hidup lagi; fails_when=impor diulang tiap start; why_new=belum ada; seam=none; no_claim=MT5 nyata (fake_mt5).
- test_account_admin.py — tabel: akun terakhir, posisi/order/SENDING/bot, id ganda/pernah dipakai, akun real, login ganda, dua permintaan bersamaan. Value: protects=minimal satu akun + syarat hapus; fails_when=cek count di luar transaksi; why_new=fitur baru; seam=none; no_claim=penutupan proses Windows nyata.
- test_terminals.py — salin, gagal di tengah, path aman (tmp_path), hapus permanen. Value: protects=tidak pernah menghapus folder di luar root; fails_when=resolve/junction tidak dicek; why_new=baru; seam=none; no_claim=proses terminal64 nyata.
- test_real_keys.py — CRITICAL. Value: protects=order real hanya lolos dengan semua kunci; fails_when=satu kunci dilewati di salah satu jalur (HTTP/cockpit/bot/resolve); why_new=jalur real belum pernah ada; seam=none; no_claim=broker real (fake_mt5).
- test_probe.py — FakeMT5: None lalu terisi, initialize gagal, tanpa CommandStore.
- test_supervisor.py (tambah baris) — add/remove tanpa restart worker lain.
- Vitest: AddAccountDialog/DeleteAccountDialog, IndicatorDialog skema, migrasi store, indikator MT5 vs CSV emas, sandbox Pine (jsdom: pesan postMessage; uji isolasi origin di browser nyata T7C-2).
- Uji nyata: T7A-4 (akun demo ke-3 tambah/hapus + launcher), G2 (emas), G3/T7C-2 (skrip pengguna).
Tests made obsolete: tes `IndicatorDialog` lama (bila ada) diganti; tidak ada tes backend yang usang.

## Section 4 — Performance review
- **P1** [P2] (confidence: 7/10) 38 indikator × 5000 bar dihitung ulang tiap tick membebani HP. Disposisi: hitung ulang penuh hanya saat data dimuat/diubah; tick memperbarui bar terakhir saja (pola `calc` KLineChart dengan cache buffer); batas 20 instance.
- **P2** [P2] (confidence: 6/10, medium confidence) Pine di iframe: salin data lewat `postMessage` tiap tick mahal. Disposisi: kirim bar terakhir saja setelah muatan awal; ukur di G3.
- **P3** [P3] (confidence: 7/10) tiap akun tambahan ±150–400 MB RAM + polling tick; batas lunak 6 akun (S5).
- **P4** [P3] (confidence: 6/10) salin 280 MB di HDD/SSD: ±3–30 dtk [estimated]; status di UI.

## Outside Voice
Dinonaktifkan (`codex_reviews` = disabled oleh pengguna). Tidak ada reviewer pengganti.

## Final planning decisions
TODOS.md: tidak ada TODO baru sekarang. Setelah disetujui: catat "alert/bot memakai indikator MT5/Pine" dan "objek gambar Pine (line/label/box)" sebagai kandidat TODO bila pengguna memintanya.

## Approval readiness
PASS — R1 (D1 = A), R2 (D2 = jawaban bebas: akun real boleh), R3 (D3 = B), R4 (D4 = A), R5 (D5 = A), R6 (D6 = A), R7 (D7 = A), R8 (D8 = B); koreksi tanpa pertanyaan: S1–S6, A1–A7, Q1–Q6, P1–P4.

Catatan proses: D1–D4 lalu D8 + D5–D7 dikirim dalam dua panggilan AskUserQuestion (pola Tahap 6). D8 dibuka karena jawaban D2 melampaui kedua opsi.

## NOT in scope
- `strategy()` Pine (backtest/order): bertentangan dengan jalur order tunggal (submit_command) dan blokir demo.
- Alert server dan bot memakai indikator MT5/Pine: alert tetap RSI/SMA/EMA (indicators.py:12); tahap berikutnya bila diminta.
- Objek gambar Pine, `request.security`, array/map (bila D5 = B).
- Login broker dari aplikasi atau HP: aturan proyek (password tidak lewat aplikasi).
- Installer broker otomatis.
- Uji order real oleh sesi AI: tidak pernah; hanya pengguna setelah `/review` + `/cso`.

## What already exists
- `Registry.accounts` + `load_accounts_file` → jadi DB otoritatif + impor sekali.
- `WorkerCore.start` cek identitas + NEEDS_LOGIN → pola probe.
- `trade_block_reason` → lapis blok akun real, tidak diubah.
- `metrics.terminal_usage` (psutil per path) → cari proses terminal saat hapus.
- `backup.now` → backup sebelum hapus akun.
- `launch-desktop.ps1` → otomatis mengikuti akun baru lewat tabel `accounts`.
- KLineChart `registerIndicator`/`createIndicator` + `applyIndicators` (LiveChart.tsx:24-31).

## Failure modes
| Jalur | Kegagalan nyata | Tes / penanganan | Terlihat? |
|---|---|---|---|
| Tambah | template ikut membawa login lama | template tanpa accounts.dat (D1) + cek login ganda | ya |
| Tambah | pengguna tidak login 15 mnt | TIMED_OUT, terminal ditutup | ya |
| Tambah | login akun real | D2 | ya |
| Tambah | disk penuh saat salin | cek 2 GB + gagal di tengah → folder dihapus | ya |
| Tambah | add_account mengganggu worker lain | tes supervisor | ya, badge |
| Hapus | akun terakhir | ditolak di server | ya |
| Hapus | posisi terbuka | D4 | ya |
| Hapus | terminal tidak mau tutup | kill setelah 5 dtk; bila gagal, folder tidak dipindah, pesan | ya |
| Hapus | path di luar root | folder tidak disentuh | ya |
| Restart | akun terhapus hidup lagi | 7A.1 + tes migrasi | ya |
| MT5 | rumus beda dari MT5 | CSV emas (D7) | ya, tes |
| Pine | skrip jahat | sandbox iframe | ya, tes |
| Pine | skrip lambat | batas 3 dtk | ya, pesan |

Critical gaps: 0 setelah tes wajib di atas masuk tugas.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| 7A akun | backend/tradedesk (registry, terminals, probe, supervisor, api), backend/*.ps1, frontend/src/accounts | G1 |
| 7B indikator MT5 | frontend/src/indicators, store.ts, LiveChart.tsx, backend protocol/worker (`rv`) | G2 untuk lulus |
| 7C Pine | frontend/src/pine, backend custom_indicators + api | 7B (skema), G3 |

Sequential implementation (aturan proyek: satu penulis kode; 7B dan 7C sama-sama menyentuh store.ts/LiveChart.tsx; 7A dan 7C menyentuh api.py).

## Implementation Tasks
Asumsi effort: fitur ~30x, tes ~50x (human ÷ CC). Urutan mengikuti D6 (bawaan A).

- [x] **T7A-0 (P1, human: ~1 jam / CC: ~20 menit)** — G1 spike terminal: `make-terminal-template.ps1 -DryRun` lalu nyata, salin, pengguna login di folder baru, catat a–d + RAM
- [x] **T7A-1 (P1, CC: ~30 menit)** — registry DB otoritatif + migrasi + launcher `deleted_at` + tes (S1, S2, Q1, A7)
- [x] **T7A-2 (P1, CC: ~45 menit)** — terminals.py + probe.py (luncurkan terminal + initialize berulang, hasil G1) + worker `-10005` saat terminal hidup → NEEDS_LOGIN + tes (A2, A4, Q2, Q3, G1)
- [x] **T7A-3 (P1, CC: ~1 jam)** — Supervisor add/remove, route akun, dialog Tambah/Hapus, WS `accounts_changed`; `/review` Opus wajib (kode akun) (A3, A6, D2–D4)
- [x] **T7A-5 (P0, CC: ~1,5 jam)** — kunci tiga lapis trading real 7A.7, ubah rem bot 4.2, banner/konfirmasi UI, log audit, test_real_keys.py; `/review` + `/cso` Opus wajib (A8, A9, D8)
- [x] **T7A-4 (P1, human: ~30 menit)** — uji nyata: pengguna membuat akun demo ke-3 di broker, tambah dari UI, order demo kecil, hapus, cek terminal tertutup + launcher + akun terakhir ditolak
- [x] **T7B-0 (P1, CC: ~30 menit + pengguna ~15 menit)** — G2: `tools/mql5/TDExportIndicators.mq5` + CSV emas
- [x] **T7B-1 (P1, CC: ~1,5 jam)** — skema input, dialog, banyak instance, migrasi preferensi, `rv` di candles, 10 indikator pertama (MA, EMA via MA, BB, RSI, MACD, Stochastic, ATR, Volumes, Ichimoku, Alligator) + tes emas (Q4–Q6, P1)
- [x] **T7B-2 (P1, CC: ~2 jam)** — 28 indikator sisa + tes emas
- [x] **T7C-0 (P1, CC: ~45 menit + pengguna)** — G3 spike mesin Pine (D5), ≥10 skrip
- [x] **T7C-1 (P1, CC: ~1,5–5 hari tergantung D5)** — sandbox, store source, dialog Pine, pemetaan output; tes sandbox CRITICAL (A5, P2)
- [x] **T7C-2 (P1, human: ~30 menit)** — uji nyata skrip pengguna di PC + HP
- [x] **T7-Z (P2, CC: ~15 menit)** — CLAUDE.md status + aturan akun real (7A.7.7), foundation tabel tahapan baris 7, catat keputusan bot real (membalik Tahap 6), TODOS

Urutan: T7A-0 → T7A-1 → T7A-2 → T7A-3 → T7A-5 → T7A-4 (uji demo; trading real oleh pengguna setelahnya) → T7B-0 → T7B-1 → T7B-2 → T7C-0 → T7C-1 → T7C-2 → T7-Z.

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is, diperluas oleh D2/D8 (trading real); S1–S6
- Reality rows: 7/7 applicable rows emitted, 1 unverified premise (G1)
- Architecture Review: 9 issues found
- Code Quality Review: 6 issues found
- Test Review: diagram produced, 51 gaps identified
- Performance Review: 4 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 0 items proposed
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0
- Lake Score: 6/8 (D2 dan D8 memilih di luar rekomendasi; D3 memilih opsi tanpa rekomendasi, diberi pengaman path wajib)
- Outside voice: codex, disabled
- Parallelization: 3 langkah, 0 parallel / 3 sequential

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (`codex-plan-review`, otomatis setelah eng review) | Independent 2nd opinion | 8 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 8 | ISSUES OPEN (PLAN) | 33 issues (25 temuan + 8 keputusan), 0 critical gaps; semua keputusan dijawab, 51 celah tes masuk tugas |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (`codex_reviews` dimatikan pengguna); tidak ada reviewer pengganti.
- **VERDICT:** belum ada review yang CLEAR; eng review required (issues_open = temuan dipetakan ke T7A-0..T7-Z, bukan keputusan terbuka). Implementasi menunggu persetujuan pengguna. Wajib: `/review` Opus untuk T7A-3 dan T7A-5, `/cso` untuk T7A-5 (trading real). Saran: `/plan-design-review` untuk dialog akun, dialog indikator, dan dialog Pine sebelum T7A-3/T7B-1.

NO UNRESOLVED DECISIONS
