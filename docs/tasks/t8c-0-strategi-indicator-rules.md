# Tugas: T8C-0: Strategi bot `indicator_rules` + niat tutup + pratinjau (backend)

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet. **Menyentuh jalur order bot → Opus wajib `/review` sebelum diterima.**

## Tujuan
Bot bisa memakai strategi baru `indicator_rules`. Bot masuk posisi bila 1–2 kondisi indikator MT5 terpenuhi bersamaan (AND), dengan SL/TP dari ATR atau jarak harga. Bot bisa keluar saat sinyal berlawanan, lewat niat "tutup" baru. Pengguna bisa melihat pratinjau sinyal 20 bar terakhir tanpa ada order. Semua rem Tahap 6 dan kunci real Tahap 7 tetap berlaku. UI menyusul di T8C-1.

Acuan:
- docs/designs/tahap-8-plan.md: 8C, R2 (D4: maks 2 kondisi AND), R5 (2000 bar), F5 (`POST /api/bots/preview`)
- Laporan + Review di docs/tasks/t8b-0-alert-mt5-server.md (cara membaca indeks `n-1`, `bar_history`, jendela 2000)
- Kode: `backend/tradedesk/strategies/__init__.py` (`Intent`, `Context`, `Strategy`, `register`, `make`), `strategies/sma_cross.py` (pola + ATR), `bots.py` (`_evaluate` :563, `handle_intent`, `close_positions` :903, `_open_sides` :553, rem), `api.py` (route bot :1222), `mt5ind/`
- Tahap 6/7: rem dan kunci real (docs/designs/tahap-6-plan.md, tahap-7-plan.md 7A.7)

## Lingkup
- Boleh diubah/dibuat:
  - `strategies/indicator_rules.py` (baru)
  - `strategies/__init__.py` (field `Intent.action`, pendaftaran)
  - `bots.py` (jalur `action="close"` + pratinjau)
  - `api.py` (route pratinjau)
  - tes `backend/tests/test_strategy_indicator_rules.py`, `test_bots_close_intent.py`, `test_bots_preview.py`
- TIDAK boleh disentuh: rem yang ada (urutan, nilai, perilaku), kunci real (`trade_block_reason`, `allow_real`, `_account_block` worker), `orders.py`, `worker.py`, `supervisor.py`, `mt5ind/`, `alerts.py`, frontend.
- **Kontrak regresi:** `test_bots.py`, `test_bot_limits.py`, dan tes kunci real T7A-5 lulus **tanpa diubah**.

## Desain (ditetapkan)
1. **Kondisi** (fungsi murni di `indicator_rules.py`), dievaluasi pada hasil `mt5ind.compute` di indeks `n-1` (bar tutup terakhir) dan `n-2`:
   - **kejadian:**
     - `cross_value` (buffer melewati nilai);
     - `cross_buffer` (buffer memotong buffer lain di indikator sama, atau indikator lain);
     - `color_change` (berubah ke warna k);
     - `direction_change` (berbalik).
     Semua dengan `dir: up | down`.
   - **keadaan:**
     - `above_value` / `below_value`;
     - `above_buffer` / `below_buffer`;
     - `color_is` (warna saat ini = k).
   - Bentuk satu kondisi: `{type, inputs, buffer, op, dir?, value?, other?, color?}`, divalidasi seperti `validate_ref_mt5` (spec, input dinormalisasi, buffer ada, AD/OBV tanpa nilai absolut maupun indikator lain). Pakai ulang fungsi validasi skema `mt5ind` (`spec_of`, `normalize_inputs`) dan aturan AD/OBV dari konstanta yang sama di `alerts.py` (impor, jangan salin).
   - Semantik kejadian = **berubah di bar n-1 dibanding n-2**, persis seperti alert: up untuk cross berarti `prev ≤ level < now`, dan seterusnya.
   - Nilai `None` → kondisi salah.
2. **Parameter strategi:**
   ```
   {entry_buy?: [cond] (1–2), entry_sell?: [cond] (1–2),
    sl: {kind: "atr", period, mult} | {kind: "price", dist},
    tp?: {kind: "atr", period, mult} | {kind: "price", dist} | null,
    exit_on_opposite: bool}
   ```
   Minimal salah satu `entry_*` wajib ada; lebih dari 2 kondisi per sisi → `StrategyError`. Tiap `(type, inputs)` unik dihitung sekali per bar.
3. **`on_bar`:**
   - hitung kondisi beli dan jual (AND);
   - bila bot punya posisi sisi X, `exit_on_opposite`, dan sinyal sisi lawan benar → kembalikan `[Intent(action="close", side=X)]` saja, tanpa membuka posisi lawan di bar yang sama;
   - bila tidak ada posisi dan tepat satu sisi benar → `Intent(action="open", side, sl, tp)`;
   - bila kedua sisi benar → tidak ada intent (konflik), dicatat sebagai event bot "sinyal bertentangan";
   - satu sisi per bot (seperti `sma_cross`);
   - `min_bars` = 300 (pemanasan; bot punya 2000).
4. **`Intent.action`:** `"open"` (bawaan, perilaku lama tidak berubah) atau `"close"`.
   - `handle_intent` untuk `close` menutup posisi bot sisi itu lewat jalur yang sama dengan `close_positions` (submit kind `close`). Tidak dibuat jalur order baru; refactor kecil supaya keduanya memanggil satu fungsi internal.
   - Close diizinkan walau rem buka posisi aktif (mis. posisi maks, rugi harian HALT), karena menutup mengurangi risiko. Close tetap tunduk pada kunci real: di akun real tanpa tiga kunci, close juga ditolak, sama seperti `close_positions` sekarang (cek dan pertahankan perilakunya; catat di Laporan).
   - Kill switch: ikuti perilaku `close_positions` yang ada.
   - Event bot `close_intent` dicatat.
5. **Pratinjau** `POST /api/bots/preview` (CSRF):
   - body `{account_id, symbol, tf, strategy, params}` → validasi via `make`, lalu `bar_history.ensure` key;
   - untuk 20 bar tutup terakhir i, jalankan `on_bar(ctx kosong, bars[:i])` di executor dengan batas waktu, lalu kembalikan `[{t, intents:[{action, side, sl, tp}]}]` + `warmup_ok`;
   - **tidak pernah** memanggil `submit`/`handle_intent` atau menulis `commands`/`bots`;
   - data kurang → 422; akun tidak sehat → 503.
6. Strategi tetap murni (tanpa I/O). `sma_cross` tidak diubah.

## Langkah
1. Baca acuan. Tulis di Laporan perilaku `close_positions` saat ini terhadap kill switch, HALT, dan akun real, sebelum mengubah apa pun.
2. Kondisi + strategi + `test_strategy_indicator_rules.py`, lalu commit + push. Tes yang dibutuhkan:
   - tiap op kejadian/keadaan, dengan dir up/down;
   - AND 2 kondisi;
   - buy/sell/both;
   - konflik;
   - `exit_on_opposite` → close saja;
   - satu sisi per bot;
   - SL/TP atr/price;
   - validasi (0 atau >2 kondisi, AD/OBV, buffer salah);
   - satu `compute` per (type, inputs);
   - indeks `n-1` dengan indikator ber-shift.
3. `Intent.action` + jalur close di `bots.py` + `test_bots_close_intent.py`, lalu commit + push. Tes yang dibutuhkan:
   - close mengirim submit kind close untuk posisi bot;
   - close saat HALT/posisi maks tetap jalan;
   - close di akun real tanpa kunci ditolak;
   - open lama tidak berubah;
   - tes lama lulus tanpa diubah.
4. Pratinjau + `test_bots_preview.py`, lalu commit + push. Tes yang dibutuhkan:
   - 20 entri;
   - tabel `commands` dan `bots` tidak berubah (hitung baris sebelum/sesudah);
   - 422/503;
   - CSRF.
5. `backend/.venv/Scripts/python -m pytest -q`, `npm test`, dan `npm run build` lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] `indicator_rules` dengan kondisi kejadian + keadaan, 1–2 AND per sisi, SL/TP atr/price, `exit_on_opposite`
- [ ] `Intent(action="close")` lewat jalur close yang sama; rem buka tidak menghalangi close; kunci real tetap berlaku
- [ ] Pratinjau tanpa efek samping (dibuktikan tes)
- [ ] Tes bot/rem/kunci real lama lulus tanpa diubah
- [ ] pytest, npm test, dan build lulus; commit + push

## Berhenti dan lapor bila
- Close butuh jalur order baru atau mengubah rem/kunci real
- Tes lama gagal
- `close_positions` ternyata tidak tunduk pada kunci real (lapor dulu, jangan diubah)
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
Selesai. Commit: strategi `indicator_rules` + `Intent.action`; jalur close; pratinjau. pytest 963 lulus, `npm test` lulus, `npm run build` lulus. Tes lama (`test_bots.py`, `test_bot_limits.py`, `test_real_keys.py`) tidak diubah dan lulus. Tanpa MT5 nyata, tanpa order nyata.

**Perilaku `close_positions` sebelum diubah (Langkah 1):**
- Kill switch: tidak terpengaruh (kode tidak memeriksanya; ada tes `test_close_positions_tidak_terpengaruh_kill...`).
- HALT / state bot / rem buka: tidak diperiksa; menutup semua posisi milik bot apa pun state-nya.
- Akun real: `close_positions` sendiri tidak memeriksa kunci real, tetapi memanggil `self.submit` = `submit_command` bersama (`api.py` ~:857-868), yang menjalankan `sup.trade_block_reason(acc_id)` untuk SEMUA kind → 403 di akun real tanpa tiga kunci. Jadi close tunduk pada kunci real di lapisan submit (bukan stop-kondisi). Close intent memakai jalur yang sama, perilaku sama.

**Perubahan:**
- `strategies/indicator_rules.py` (baru): kondisi kejadian (`cross_value`, `cross_buffer`, `color_change`, `direction_change`) dan keadaan (`above/below_value`, `above/below_buffer`, `color_is`) di indeks n-1; validasi memakai `alerts._mt5_spec/_value_buffer/color_buffer_of/ABSOLUTE_*` (diimpor, tidak disalin); 1–2 AND per sisi; SL/TP atr/price; `exit_on_opposite`; satu `compute` per (type, inputs); `min_bars` 300. Tanda `last_conflict` di instans strategi.
- `strategies/__init__.py`: `Intent.action="open"` (bawaan) | `"close"`; pendaftaran.
- `bots.py`: `_close_owned(bot, side)` dipakai `close_positions` dan `handle_intent(action="close")` (event `close_intent`; tanpa rem buka, tanpa saklar mati; kunci real lewat submit). `_evaluate` mencatat event `signal_conflict`. `BotRunner.preview` + `_preview_sync`.
- `api.py`: `POST /api/bots/preview` (CSRF). acquire kunci riwayat dengan pemilik unik, ensure, baca 2000 bar, lepas lagi (tidak menyisakan langganan). 422 data kurang/param salah/tf salah, 404 akun tak dikenal, 503 riwayat gagal.
- Tes baru: `test_strategy_indicator_rules.py` (53), `test_bots_close_intent.py` (7), `test_bots_preview.py` (7).

**Keputusan kecil untuk direview:**
- Open hanya bila bot tidak punya posisi/order sama sekali (`open_sides` kosong), sesuai teks tugas; `sma_cross` masih boleh menambah di sisi sama.
- Pratinjau memakai ctx kosong (tanpa posisi), jadi niat `close` tidak muncul di pratinjau. `warmup_ok` = semua 20 evaluasi punya ≥ `min_bars` bar. Respons juga memuat `conflict` per entri.
- Close tidak memeriksa state bot (sama dengan `close_positions`); `_evaluate` hanya memanggilnya untuk bot RUNNING.
- Tes kunci real untuk close di tingkat bot memakai `submit` palsu yang menolak 403; tes kunci real asli ada di jalur `submit_command` (test_real_keys / test_submit_command).

## Review (diisi perancang)
2026-11-04, Opus: **diterima setelah review manual jalur order** (skill `/review` berhenti di `main`, jadi review dilakukan langsung pada diff 0481748..2b60565, pola yang sama dengan T7A-3/T7A-5).
- File terlarang tidak berubah: `orders.py`, `worker.py`, `supervisor.py`, `mt5ind/`, `alerts.py`, frontend, dan tes bot/rem/kunci real lama. Opus menjalankan ulang: `pytest -q` 963 lulus; suite bot/rem/kunci/close/preview/strategi 227 lulus.
- **Jalur close:** `_close_owned` sekarang satu-satunya jalur penutupan, dipakai `close_positions` dan `handle_intent(action="close")`. Jalur ini memakai `submit` kind `close` yang sama, sehingga kunci real tetap berlaku di `submit_command` (`trade_block_reason` untuk semua kind) dan tidak ada jalur order baru. Close berjalan di dalam lock per bot. Filter `side` cocok dengan field `side` posisi yang juga dipakai `_open_sides`. Rem buka tidak dilewati untuk open, karena cabang close kembali sebelum `_brake`.
- **Strategi:** `eval_condition` hanya membaca indeks `n-1`/`n-2`/`n-3`; konflik → tanpa intent + event `signal_conflict`; `exit_on_opposite` → close saja; SL wajib dan ATR tidak valid → tanpa intent; open hanya bila tanpa posisi/order/in-flight. Kondisi keadaan (`above/below_*`, `color_is`) adalah perincian desain dari Opus agar AND 2 kondisi berguna, masih dalam lingkup R2.
- **Pratinjau:** baca-saja (tes menghitung baris `commands`/`bots`), langganan riwayat sementara dilepas di `finally`, executor dengan batas 10 dtk.
- Catatan / tindak lanjut (P3, tidak memblokir):
  1. `mt5ind.compute` yang melempar exception menjadikan kondisi salah **tanpa event**, sehingga bot diam tanpa tanda. Saran: catat sebagai `strategy_error` agar terlihat. Masuk TODO T8-Z.
  2. Close bisa terkirim dua kali bila posisi masih ada di snapshot pada bar berikutnya. Kemungkinannya kecil (close market selesai dalam ms, bar ≥ 1 menit) dan worker akan menolak tiket yang sudah tertutup.
  3. Pratinjau menjalankan 20 × compute pada ≤ 2000 bar di pool bot. Terburuk ±1 dtk CPU dengan indikator berat; lag loop dijaga `setswitchinterval`.

