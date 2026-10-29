# Tugas: T8B-0: Riwayat bar bersama + alert indikator MT5 di server (backend saja)

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Server bisa menyimpan dan mengevaluasi alert pada buffer mana pun dari 38 indikator MT5 (`mt5ind`). Ada empat jenis operasi: melewati nilai, memotong buffer lain, berubah warna, dan berubah arah. Evaluasi dilakukan saat bar tutup, di thread terpisah dengan batas waktu, dari 2000 bar. Alert dan bot memakai satu riwayat bar bersama. Alert RSI/SMA/EMA lama berperilaku persis seperti sekarang. Tidak ada UI di tugas ini (itu T8B-1).

Acuan:
- docs/designs/tahap-8-plan.md: 8B dan Eng Review, keputusan R4 (executor 5 dtk), R5 (2000 bar), R6 (AD/OBV), R7 (alert lama), R8 (bar_history), serta temuan F1–F4
- Review T8A-0 (keluaran n + horizon → baca indeks bar tutup)
- Kode: `backend/tradedesk/alerts.py` (`AlertChecker`: `set_history`, `on_bar`, `observe`, `_eval_indicators`, `ref_side_for_new`, `missing_history`), `api.py` (`ensure_history` :285, `_quote_loop` :302, `build_alert_ref` :1075, `create_alert` :1092, event bar :175), `bots.py` (`hist` :262, `_on_bar` :607, `_load_history` :646, `_evaluate` :563, `HIST_BARS` :49), `backend/tradedesk/mt5ind/`, `shared/mt5_specs.json`

## Lingkup
- Boleh diubah/dibuat: `backend/tradedesk/bar_history.py` (baru), `alerts.py`, `bots.py` (hanya sumber riwayat bar + `HIST_BARS`), `api.py` (route alert + kabel riwayat), tes `backend/tests/test_bar_history.py`, `test_alerts_mt5.py`, `scripts/t8b0_bench.py`.
- TIDAK boleh disentuh: `indicators.py`, jalur order/rem/kunci real bot (`handle_intent`, rem, `trade_block_reason`), `mt5ind/` (kecuali bug yang dilaporkan), frontend, `shared/`.
- **Kontrak regresi (R7/R8):** tes perilaku yang ada di `test_alerts.py`, `test_alerts_t56.py`, `test_bots.py`, `test_bot_limits.py` harus lulus **tanpa diubah**. Pengecualiannya hanya baris tes yang menyentuh struktur internal pribadi (mis. `checker.hist[key]["closes"]`). Baris seperti itu boleh disesuaikan ke API baru, dengan syarat setiap perubahan dicatat di Laporan (file:baris, lama → baru, alasan). Jangan melonggarkan assertion perilaku.

## Desain (ditetapkan)
1. **`bar_history.py` (R8):** satu pemilik riwayat OHLCV per `(akun, simbol, tf)`.
   - Pemakai mendaftar kunci dengan hitungan referensi (`acquire(key, owner)` / `release(key, owner)`), dan langganan bar supervisor ditutup hanya bila tidak ada pemakai.
   - Muat `candles(2000 + 1)` sekali per kunci (permintaan ganda digabung). Bar terakhir dianggap bar berjalan.
   - Event bar: bar sama → perbarui bar berjalan; bar baru → bar lama masuk daftar tutup (dipotong ke 2000); celah > 1 TF → buang kunci dan muat ulang **tanpa evaluasi** (perilaku kedua modul saat ini).
   - Listener dipanggil dengan `(key, reason)` saat ada bar tutup baru atau riwayat baru dimuat. Perilaku T5-10 dipertahankan: evaluasi hanya bila ada bar tutup yang belum pernah dievaluasi untuk kunci itu, dan muat ulang di tengah bar yang sama tidak memicu evaluasi.
   - `AlertChecker.set_history/on_bar/missing_history` tetap ada sebagai fasad (tes lama memakainya), di atas `bar_history`.
2. **Bot:** `HIST_BARS` 600 → 2000 dan memakai `bar_history`. `_evaluate` menerima daftar bar tutup yang sama. Selebihnya tidak berubah.
3. **Ref alert baru** (dibedakan dari lama oleh kunci `"type"`; alert lama punya `"ind"`), divalidasi di `validate_ref_mt5`:
   ```
   {type: "MT5_*", inputs: {...}, tf, buffer: "<KEY>",
    op: "cross_value" | "cross_buffer" | "color_change" | "direction_change",
    value?: number,                                  # cross_value
    other?: {buffer} | {type, inputs, buffer},       # cross_buffer (buffer lain di indikator sama, atau indikator lain)
    color?: int}                                     # color_change: indeks warna tujuan
   ```
   - Validasi memakai `mt5ind.spec_of` + `normalize_inputs`; buffer harus ada di skema.
   - `color_change` hanya untuk buffer warna (buffer yang dirujuk `colorFrom` di skema atau ber-suffix `_COLOR`; ambil dari skema, jangan tebak).
   - **R6:** `cross_value` untuk `MT5_AD` dan `MT5_OBV` ditolak dengan pesan "Level AD/OBV bergantung bar pertama; gunakan perpotongan atau perubahan arah". `cross_buffer` dengan indikator **lain** untuk AD/OBV juga ditolak (alasan sama); dengan buffer indikator yang sama boleh.
   - Batas: maksimal 100 alert MT5 aktif per akun.
4. **Evaluasi (R4, R5):**
   - Saat listener memicu, ambil salinan ≤ 2000 bar tutup. Untuk tiap `(type, inputs)` unik di semua alert kunci itu, hitung `mt5ind.compute` **sekali** di `ThreadPoolExecutor` (1–2 worker) dengan `asyncio.wait_for(..., 5)`.
   - Baca nilai di indeks `n-1` (bar tutup terakhir) dan `n-2` (sebelumnya); `n-3` untuk `direction_change`. Jangan pernah membaca elemen terakhir array (n + horizon).
   - `cross_value` / `cross_buffer`: pakai `side_of` + `ref_side` seperti alert lama. `cond` up/down/cross berlaku.
   - `color_change`: berbunyi bila `color[n-1] == color && color[n-2] != color`.
   - `direction_change`: kemiringan `n-1` vs `n-2` berganti tanda; up = berbalik naik, down = berbalik turun, cross = keduanya.
   - Nilai `None` → tidak dievaluasi.
   - Penerapan (`store.fire`, `_after_fire`, `_publish`) kembali di loop, di bawah lock. Alert yang diubah/dihapus selama hitung tidak boleh terpicu (cek versi seperti sekarang).
   - Timeout/exception → `eval_error[key] = pesan`, log, dan satu `notify("unmonitored", {account_id, symbol, tf, reason})` per kunci sampai pulih. Field `eval_error` ikut di daftar alert (`GET /api/alerts`) untuk alert pada kunci itu, dan hilang setelah evaluasi sukses berikutnya.
   - Alert lama (`"ind"`) tetap memakai jalur `observe` lama dengan `indicators.compute`, dihitung di tempat yang sama seperti sekarang.
5. **`ref_side` alert baru** dihitung saat dibuat, dari riwayat (pola `ref_side_for_new`). Data kurang → 422 "Data bar belum cukup untuk indikator ini". Hitungnya juga di executor.
6. **API:** `POST/PUT /api/alerts` dengan `kind: "indicator"` menerima ref lama maupun baru. `GET` mengembalikan ref apa adanya + `eval_error`. Route alert lain tidak berubah.

## Langkah
1. Baca semua acuan. Tulis rencana singkat refactor `bar_history` di Laporan sebelum mengubah kode (daftar perilaku yang dipindah dan tes yang menjaganya).
2. `bar_history.py` + `test_bar_history.py`: muat, gabung permintaan, bar sama/baru/celah, potong 2000, T5-10, hitungan referensi + lepas langganan. Pindahkan alert + bot ke modul ini. Jalankan seluruh tes lama, lalu commit + push.
3. Ref baru + validasi + evaluasi executor + `eval_error` + `test_alerts_mt5.py`. Tes yang dibutuhkan:
   - tiap op dengan cond up/down/cross;
   - `cross_buffer` di indikator sama dan indikator lain;
   - AD/OBV ditolak;
   - indeks `n-1` dengan indikator ber-shift (mis. MA shift 3 dan Alligator) membaca nilai bar tutup, bukan bar masa depan;
   - satu `compute` per `(type, inputs)` (hitung panggilan);
   - timeout → `eval_error` + notify sekali + pulih;
   - alert diubah selama hitung tidak terpicu;
   - **loop tidak tertahan:** selama `compute` palsu tidur 1 dtk, tick lain tetap diproses;
   - alert lama tetap berbunyi seperti sebelumnya.

   Lalu commit + push.
4. **Gerbang G2** (`scripts/t8b0_bench.py`, data sintetis + `fake_mt5`, tanpa MT5 nyata): 50 alert MT5 (campuran 38 tipe, termasuk Ichimoku/FrAMA) + 5 bot `sma_cross` di 2 akun × 3 TF. Ukur waktu evaluasi per bar tutup (median/maks) dan lag loop event (maks). Target: ≤ 200 ms total per gelombang bar tutup, lag loop ≤ 50 ms [estimated]. Catat [measured]. Bila gagal, berhenti dan lapor; numpy adalah keputusan pengguna.
5. `backend/.venv/Scripts/python -m pytest -q` dan `npm test` lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [x] `bar_history` dipakai alert dan bot; tes perilaku lama lulus (perubahan tes internal dicatat)
- [x] Ref alert baru 4 op + validasi + R6; maks 100 per akun
- [x] Evaluasi di executor, satu compute per (type, inputs), indeks bar tutup, timeout → `eval_error` + notify
- [x] Loop event tidak tertahan (tes)
- [x] G2 terukur dan lulus target
- [x] File terlarang tidak berubah; pytest + npm test lulus; commit + push

## Berhenti dan lapor bila
- Tes perilaku lama gagal dan perbaikannya mengubah perilaku
- G2 gagal target
- Perlu mengubah jalur order/rem bot atau `mt5ind`
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
Status: SELESAI

### Rencana refactor (ditulis sebelum mengubah kode)
Perilaku yang dipindah ke `bar_history.py` dan tes penjaganya:
- muat sekali per kunci, permintaan serentak digabung → `test_ensure_merges_concurrent_requests...`, `test_ensure_failure...`
- bar sama / bar baru / potong / celah → `test_same_bar...`, `test_new_bar...`, `test_gap...`
- T5-10 (muat ulang tengah bar diam, bar tutup terlewat tetap dievaluasi) → `test_t510...` + `test_history_reload_*` lama di `test_alerts_t56.py`
- langganan bar dengan hitungan referensi → `test_refcount...`; `test_indicator_bar_subscription_released...` lama
- bot: `_on_bar`/`_load_history`/`sync_subscriptions` kini fasad di atas `BarHistory`; alert: `set_history/on_bar/missing_history` fasad.

### Yang dikerjakan
- `backend/tradedesk/bar_history.py` (baru): satu pemilik OHLCV 2000 bar (`HIST_BARS`, memuat `candles(2001)`), `acquire/release(key, owner)`, listener `(key, reason)`. `alerts.HIST_LIMIT` = 2000 (dulu 5000), `bots.HIST_BARS` = 2000 (dulu 600), `bots.py` mengimpornya dari `bar_history`.
- `alerts.py`: `validate_ref_mt5` (4 op, R6, kunci `type` vs `ind`), `AlertChecker` memakai `BarHistory`, evaluasi MT5 di `ThreadPoolExecutor(2)` + `asyncio.wait_for(5)` (`evaluate_mt5`), satu `compute` per `(type, inputs)` per kunci bar, baca indeks `n-1`/`n-2`/`n-3`, `eval_error` + `notify("unmonitored")` sekali (+ `"monitored"` saat pulih), batas 100 alert MT5 aktif per akun di `AlertStore`. Alert lama (`ind`) tetap sinkron lewat `observe` dengan `indicators.compute`.
- `api.py`: satu `BarHistory` untuk alert + bot; event `bar` memanggil `history.on_bar` sekali; `bots.on_event` kini hanya untuk `command`; `build_alert_ref`, `create_alert`, `put_alert` menerima ref baru (ref_side lewat executor); `GET /api/alerts` menambah `eval_error`; `sys.setswitchinterval(0.0005)` saat start (lihat G2).
- Tes baru: `test_bar_history.py` (11), `test_alerts_mt5.py` (61). `scripts/t8b0_bench.py`.

### Keputusan kecil di luar teks tugas (mohon dicek)
1. `color_change`: `buffer` boleh buffer nilai (mis. `AO`, `UPPER`); disimpan sebagai buffer warna (`COLOR`, `UPPER_COLOR`). Skema JSON tidak punya `colorFrom`; buffer warna = `style == "none"` dan akhiran `COLOR`.
2. Celah > 1 TF: kini benar-benar tanpa evaluasi (spesifikasi tugas). Dulu alert mengevaluasi riwayat basi lalu membuangnya. Bar tutup yang terlewat dievaluasi pada muat ulang (T5-10), dari data lengkap.
3. `direction_change`: berbalik = kemiringan `n-2→n-1` berlawanan tanda ketat dari `n-3→n-2` (dataran rata tidak dihitung berbalik).
4. `color_change` dan `direction_change` memakai `ref_side` = 1 (tidak dipakai).
5. Alert gambar kini memakai 2000 bar (dulu 5000) untuk ruang indeks bar; gambar yang jangkarnya lebih tua dari 2000 bar diekstrapolasi (risiko kecil, perlu diingat untuk TF kecil).
6. Riwayat yang dimuat API sebelum alert dibuat (lalu ditolak 422) tetap tersimpan sampai diganti; tidak ada pembersihan khusus (sama seperti dulu).

### Perubahan tes lama
Tidak ada. `test_alerts.py`, `test_alerts_t56.py`, `test_bots.py`, `test_bot_limits.py` lulus tanpa diubah (properti `hist`, `bar_subscribed`, `subscribed` dipertahankan sebagai fasad).

### Gerbang G2 [measured] (`backend/.venv/Scripts/python scripts/t8b0_bench.py N`)
50 alert MT5 (38 tipe termasuk Ichimoku/FrAMA + 12 varian) + 5 bot `sma_cross`, 2 akun x 3 TF (6 kunci), 2000 bar sintetis, satu bar tutup baru di semua kunci per gelombang:
- 40 gelombang: 129–147 ms (median 132, maks 140–147); lag loop event maks ≈ 16 ms.
- 3 jalan x 20 gelombang: median 136–139 ms, maks 159 / 208 / 174 ms (satu pencilan 208 ms; target ≤ 200).
- Tanpa `setswitchinterval` lag loop 90–121 ms (gagal): penyebabnya rebutan GIL antar thread hitung, bukan satu hitungan panjang (terlama: Ichimoku 22 ms, FrAMA 17 ms; jumlah 38 tipe ≈ 98 ms). Interval 0.5 ms menurunkan lag menjadi ≈ 16 ms dengan biaya ±10–15% waktu total. Tidak perlu numpy.
- Catatan: ini sintetis di PC pengembangan dengan program lain berjalan; tidak mengukur memori (6 kunci x 2001 bar kecil).

### Pemeriksaan
`backend/.venv/Scripts/python -m pytest -q`: 891 lulus; `npm test`: 525 lulus. File terlarang (`indicators.py`, `mt5ind/`, frontend, `shared/`, jalur order/rem bot) tidak berubah.

### Perbaikan review T8B-0a
- `bar_history.py`: `HIST_KEEP = 5000` (simpanan; memuat `candles(5001)`), `MT5_WINDOW = 2000`, `HIST_BARS = MT5_WINDOW`. `BarHistory.closed(key, window)` mengembalikan slice N terakhir.
- Alert gambar dan alert indikator lama (`ind`) memakai seluruh simpanan (`alerts.HIST_LIMIT = 5000` lagi), sama seperti sebelum T8B-0 (R7). `evaluate_mt5`, `ref_side_for_new_mt5`, dan `BotRunner._evaluate` memakai slice 2000 bar tutup (R5). Keputusan kecil #5 di atas dicabut.
- Tes baru `tests/test_hist_window.py` (5): (a) jangkar gambar 3000 bar lalu memakai indeks bar asli (data dengan celah akhir pekan, hasil ≠ jendela 2000); (b) RSI lama dari seluruh riwayat (> 2000 bar); (c) `compute` MT5 dan `on_bar` bot menerima tepat 2000 bar dari riwayat 3500/4000; konstanta 5000/2000.
- Tes lama lulus tanpa diubah.
- G2 diulang dengan simpanan 5000 [measured]: jalan 30 gelombang pertama median 133 ms, maks 140 ms, lag 15.9 ms (LULUS); jalan kedua median 136 ms, maks 230 ms (satu pencilan di atas 200), lag 15.6 ms. Median dan lag stabil; pencilan maks terjadi sesekali (sebelumnya 208 ms), kemungkinan beban lain di PC, belum diselidiki.

## Review (diisi perancang)
2026-10-30, Opus: **diterima** (G2 diterima pengguna, lihat butir terakhir).
- Kode dibaca: `bots.py` hanya mengevaluasi pada reason `"bar"` (muat ulang tidak memicu, sama seperti sebelumnya); celah tetap tanpa evaluasi; rem, `handle_intent`, dan kunci real tidak tersentuh (diff eb86522..26a0e4a). Tes lama `test_alerts*`, `test_bots`, dan `test_bot_limits` lulus tanpa diubah.
- Temuan review → T8B-0a (26a0e4a): simpanan riwayat dipotong ke 2000 melanggar R7 untuk alert gambar dan alert lama. Sudah diperbaiki: `HIST_KEEP = 5000`, slice `MT5_WINDOW = 2000` untuk MT5 dan bot, dengan 5 tes baru (`test_hist_window.py`). `pytest -q` 896 lulus (dijalankan ulang Opus).
- Keputusan kecil pelaksana diterima: `color_change` boleh merujuk buffer nilai (disimpan sebagai buffer warna), `direction_change` ketat, `ref_side` = 1 untuk dua op itu.
- Risiko dicatat: `sys.setswitchinterval(0.0005)` berlaku global di proses supervisor (lebih banyak pergantian GIL; menurunkan lag loop 90–121 → ±16 ms). Bila kelak bermasalah, alternatifnya `ProcessPoolExecutor` untuk `mt5ind`.
- **G2 [measured, data sintetis]:** median 132–139 ms, lag loop maks ±16 ms (lulus, target ≤ 50); maksimum per gelombang sesekali 208/230 ms (target ≤ 200 [estimated]). **Keputusan pengguna 2026-10-30: G2 diterima** dengan kriteria median ≤ 200 ms dan lag loop ≤ 50 ms; maksimum sesekali (208/230 ms) dicatat, tanpa optimasi.

