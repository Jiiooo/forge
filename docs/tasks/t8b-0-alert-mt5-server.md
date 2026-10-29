# Tugas: T8B-0: Riwayat bar bersama + alert indikator MT5 di server (backend saja)

Status: SIAP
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
- [ ] `bar_history` dipakai alert dan bot; tes perilaku lama lulus (perubahan tes internal dicatat)
- [ ] Ref alert baru 4 op + validasi + R6; maks 100 per akun
- [ ] Evaluasi di executor, satu compute per (type, inputs), indeks bar tutup, timeout → `eval_error` + notify
- [ ] Loop event tidak tertahan (tes)
- [ ] G2 terukur dan lulus target
- [ ] File terlarang tidak berubah; pytest + npm test lulus; commit + push

## Berhenti dan lapor bila
- Tes perilaku lama gagal dan perbaikannya mengubah perilaku
- G2 gagal target
- Perlu mengubah jalur order/rem bot atau `mt5ind`
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

## Review (diisi perancang)
