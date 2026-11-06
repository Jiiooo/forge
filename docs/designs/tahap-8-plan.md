# Rencana Tahap 8: Alert dan bot memakai indikator MT5

Status: **SELESAI di PC (2026-11-06)**. APPROVED 2026-10-29 (D1–D10). Selesai: T8A-0, T8A-1, T8B-0(+a), T8B-1(+a), T8B-2 (sebagian, Data Window MT5 belum), T8C-0, T8C-1, T8-Z. **T8C-2 ditunda**: uji bot oleh pengguna (TODOS).

Catatan pemilihan: pengguna tidak memilih isi Tahap 8 (pertanyaan 2026-10-28, jawaban "tanpa preferensi"). Opus memilih kandidat ini karena paling dekat dengan hasil Tahap 7, risikonya rendah (bot diuji di demo), dan tidak butuh VPS atau akun broker baru. Kandidat lain (backtest, VPS, broker kedua) tetap di daftar "Belum termasuk".

## Tujuan
1. **8A Indikator di server.** Port Python untuk ke-38 indikator MT5 di `backend/tradedesk/mt5ind/` (F0: nama `indicators/` bentrok dengan `indicators.py`), terbukti sama dengan CSV emas G2 yang sama dengan frontend, dalam toleransi yang sama. Ini syarat agar alert dan bot di server melihat angka yang sama dengan chart.
2. **8B Alert indikator lengkap.** Alert server bisa memakai buffer mana pun dari 38 indikator, dengan input seperti di dialog MT5. Kondisinya: buffer melewati nilai, buffer melewati buffer lain (mis. MACD main × signal, MA cepat × MA lambat), dan perubahan warna buffer (mis. AO berubah hijau). Alert dibuat dari instance indikator di chart ("Alert dari indikator ini"). Alert RSI/SMA/EMA lama dibiarkan apa adanya (R7).
3. **8C Bot aturan indikator.** Strategi bot baru `indicator_rules`: masuk bila 1–2 kondisi indikator terpenuhi (AND), keluar lewat SL/TP (ATR atau poin), sinyal berlawanan, atau keduanya. Semua rem Tahap 6 dan kunci real Tahap 7 tetap berlaku. Diuji hanya di demo.

**Selesai bila:**
- 8A: 38 indikator Python lulus CSV emas (6 file + file Gator) dengan toleransi dan pengecualian yang sama dengan frontend.
- 8B: alert silang MACD dan alert nilai RSI berbunyi di akun demo saat bar tutup, dengan nilai yang sama dengan tooltip chart; alert lama tetap jalan.
- 8C: bot `indicator_rules` membuka dan menutup posisi demo sesuai aturan dalam uji nyata minimal 1 hari pasar, dan tidak pernah melewati rem.

**Belum termasuk:** Pine di alert/bot (lihat D2), backtest, VPS, broker kedua, builder aturan lebih dari 2 kondisi atau logika OR, alert intrabar (tetap hanya saat bar tutup).

## Gerbang
| Gerbang | Isi | Memblokir |
|---|---|---|
| **G1: paritas Python** | Port 38 indikator lulus emas (pytest membaca `.csv.gz` dari `frontend/src/indicators/mt5/__golden__/`) | 8B, 8C |
| **G2: kinerja server** | 50 alert indikator aktif + 5 bot di 2 akun × 3 TF dihitung saat bar tutup dalam ≤ 200 ms total di PC [estimated], tanpa mengganggu loop event (dijalankan di thread pool) | 8B selesai |

### Hasil G2 (T8B-0, 2026-10-30)
Median 132–139 ms per gelombang bar tutup (50 alert MT5 + 5 bot, 2 akun × 3 TF, data sintetis), lag loop maks ±16 ms [measured]; maks sesekali 208/230 ms. **Diterima pengguna** dengan kriteria median ≤ 200 ms + lag loop ≤ 50 ms. Lihat docs/tasks/t8b-0-alert-mt5-server.md.

## Desain

### 8A: Indikator di server
**8A.1 Satu sumber skema.** Skema input dan buffer (`specs.ts`) diekspor ke `shared/mt5_specs.json` lewat skrip `npm run export-specs` yang di-commit. Backend membaca JSON ini untuk validasi input alert/bot. Tes frontend memastikan JSON sama dengan `SPECS` (tidak ada drift). Rumus tidak dibagi; ditulis ulang di Python.

**8A.2 Port.** `backend/tradedesk/mt5ind/` berisi `common.py` (applied price, SMA/EMA/SMMA/LWMA), lalu `trend.py`, `oscillator.py`, `volume.py`, `billwilliams.py`. Fungsi murni `compute(type, bars, inputs) -> dict[buffer, list[float|None]]`, Python murni tanpa numpy (tidak ada dependensi baru) kecuali G2 gagal. Semantik mengikuti temuan T7B (ATR = SMA TR, warna "sama → sebelumnya", shift Gator Teeth = 5, FrAMA N1/N2/N3, SAR klem, dll.).

**8A.3 Tes emas Python.** `backend/tests/test_indicators_golden.py` membaca file emas yang sama. Toleransi global 1e-9, dengan pengecualian per indikator yang sama dengan `golden.test.ts` (CCI, StdDev, Chaikin, AD/OBV bentuk). Modul lama `indicators.py` (rsi/sma/ema) tetap ada untuk kompatibilitas, dan tesnya membuktikan hasilnya sama dengan port baru.

### 8B: Alert indikator
**8B.1 Bentuk ref baru.** `{type: "MT5_MACD", inputs: {...}, tf, buffer: "MAIN", op: "cross_value"|"cross_buffer"|"color_change", value?, other?: {buffer} | {type, inputs, buffer}, color?}`. Arah memakai `cond` yang ada (cross/up/down). Validasi: tipe ada di skema, input dinormalisasi seperti frontend, buffer ada, dan `other` boleh indikator lain (mis. MA 9 × MA 21).

**8B.2 Riwayat bar bersama (R8).** Modul baru `bar_history.py` memegang OHLCV + tick volume per `(akun, simbol, tf)` untuk alert dan bot (menggantikan cache close di `alerts.py:62-99` dan cache bot `bots.py:640-660`), termasuk perilaku T5-10 dan muat ulang saat celah. Jendela hitung 2000 bar (R5); memori diukur di G2.

**8B.3 Evaluasi.** Hanya saat bar tutup, di executor dengan batas waktu 5 dtk; lewat batas → "tidak dipantau" (R4). Hitung pada 2000 bar terakhir (R5), lalu bandingkan bar tutup terakhir dengan sebelumnya. `cross_value` untuk AD/OBV ditolak (R6). Hasil per (akun, simbol, tf, type, inputs) di-cache supaya beberapa alert pada indikator yang sama dihitung sekali.

**8B.4 Alert lama (R7).** Alert `{ind: rsi|sma|ema, n, tf, value?}` tidak dimigrasi: tetap memakai `indicators.py` dan jalurnya sekarang; tes lama tidak diubah dan menjadi kontrak regresi. UI hanya membuat bentuk baru; tab Alert menandai alert lama.

**8B.5 UI.** Menu instance di dialog indikator dan legend chart mendapat "Buat alert". Dialog alert memilih buffer, operasi, dan nilai/buffer lain, dengan input sudah terisi dari instance. Tab Alert menampilkan deskripsi yang bisa dibaca ("MACD(12,26,9) main memotong signal ke atas, H1").

### 8C: Bot aturan indikator
**8C.1 Strategi `indicator_rules`.** Parameter: `entry: [cond1, cond2?]` (format kondisi sama dengan 8B.1, tanpa notifikasi), `side: buy|sell|both`, `exit: {sl: {atr|points}, tp: {atr|points|none}, on_opposite: bool}`. `min_bars` dari pemanasan indikator terbesar. Strategi tetap murni (`on_bar(ctx, bars) -> Intent`), memakai port 8A.

**8C.2 Rem tidak berubah.** Semua rem Tahap 6 berlaku (SL wajib, lot maks, risiko %, rugi harian, posisi maks, kill switch, pause setelah restart untuk real). Bot real tetap butuh kunci tiga lapis Tahap 7. Tidak ada jalur baru ke order.

**8C.3 UI.** Form bot di tab Bot: pilih strategi `indicator_rules`, susun 1–2 kondisi dengan komponen kondisi 8B, lalu pratinjau "sinyal terakhir 20 bar" lewat `POST /api/bots/preview` (CSRF, baca-saja, tidak pernah menulis `commands`; F5) sebelum bot disimpan. Bot memakai 2000 bar (R5).

## Keputusan yang perlu pengguna (diajukan di eng review)
- **D1 Cakupan:** 8A + 8B + 8C bertahap (rekomendasi; bisa berhenti di batas gelombang) / hanya 8A + 8B (alert), bot ditunda.
- **D2 Pine di alert/bot:** dikecualikan (rekomendasi). 7C.2 menetapkan source Pine tidak pernah dijalankan di server, dan menjalankan JS tempelan di server melanggar itu. Alternatif "alert Pine hanya saat aplikasi terbuka di browser" tidak andal untuk bot.
- **D3 Kerumitan aturan bot:** maks 2 kondisi AND + keluar SL/TP/sinyal berlawanan (rekomendasi) / builder bebas (OR, >2 kondisi, filter waktu).
- **D4 Skema bersama:** JSON hasil ekspor dari `specs.ts` dengan tes anti-drift (rekomendasi) / skema ditulis dua kali.

## Urutan (usulan)
T8A-0 (ekspor skema + kerangka Python + 10 indikator batch 1 + emas) → T8A-1 (28 sisa + Gator) → T8B-0 (riwayat OHLCV + ref baru + evaluasi + migrasi, backend) → T8B-1 (UI alert) → T8B-2 (uji nyata alert demo) → T8C-0 (strategi + pratinjau, backend) → T8C-1 (UI bot) → T8C-2 (uji nyata bot demo 1 hari) → T8-Z.

## Risiko
- Selisih Python vs TS di indikator berbibit panjang (AMA, VIDYA, SAR). Mitigasi: emas yang sama, dan toleransi per indikator yang sama.
- Kinerja Python murni untuk banyak alert. Mitigasi: cache per indikator, hanya saat bar tutup, thread pool, G2; numpy hanya bila G2 gagal (keputusan pengguna).
- Migrasi alert lama mengubah arti SMA/EMA. Mitigasi: tes bar-per-bar terhadap alert lama.
- Bot baru memicu order lebih sering. Mitigasi: rem tetap sama; uji 1 hari di demo; pratinjau sinyal sebelum simpan.

---

# Eng Review — Tahap 8 (/plan-eng-review, 2026-10-28)

Target: `docs/designs/tahap-8-plan.md` (rencana di atas; ditulis Opus di sesi ini). Reviewer: Opus (native). Outside voice: dinonaktifkan pengguna (`codex_reviews` disabled).

## Scope record
feature answers: D1 = A "Ikut, bertahap" (pengguna, 2026-10-28); structure: D2 = A "Original arrangement" (pengguna, 2026-10-28); accepted scope: 8A + 8B + 8C bertahap seperti rencana, boleh berhenti di batas gelombang; pending remedies: F1, F2, F3, F4, F6, F7 dan keputusan rencana D3–D5 (lihat ledger).

Scope Challenge: scope accepted as-is.

## Temuan Scope Challenge + bukti
- **F0** [CRITICAL] (confidence: 9/10) rencana 8A.2 `backend/tradedesk/indicators/` vs file yang ada `backend/tradedesk/indicators.py` yang diimpor `alerts.py:20` (`from . import indicators`). Paket dan modul bernama sama di folder yang sama: paket menang, `indicators.compute` lama hilang. **Koreksi fakta (tanpa pertanyaan, perilaku sama):** paket baru bernama `backend/tradedesk/mt5ind/`.
- **F1** [CRITICAL] (confidence: 9/10) `api.py:175` `alerts.on_bar(evt)` dipanggil sinkron di loop event; `alerts.py:521` `fired = self._eval_indicators(key)` di bawah `self.lock`. Hitung 38 indikator Python di sana menahan tick/WS. Rencana G2 menyebut thread pool tetapi kode alert belum punya jalur itu (bot sudah: `bots.py:580` `run_in_executor(self.pool, strat.on_bar, ...)` + `wait_for`).
- **F2** [CRITICAL] (confidence: 8/10) Panjang riwayat berbeda: alert `HIST_LIMIT = 5000` (`alerts.py:32`, RSI/EMA dihitung dari seluruh riwayat `alerts.py:537`), bot `HIST_BARS = 600` (`bots.py:49`), chart memakai bar yang dimuat (default 1000). Indikator rekursif berbibit (AMA, VIDYA, ADXW, SMMA) memberi nilai berbeda bila titik awal berbeda; uji emas T7B memakai pemanasan 1000 bar.
- **F3** [CRITICAL] (confidence: 8/10) AD dan OBV: level bergantung bar pertama (`golden.test.ts` `OFFSET_INVARIANT = new Set(['AD', 'OBV'])`). Alert "OBV melewati nilai X" tidak bermakna dan berbeda antara chart dan server.
- **F4** [INFORMATIONAL] (confidence: 7/10) Dua cache bar terpisah untuk kunci (akun, simbol, tf) yang sama: `alerts.py:62-99` (`set_history`/`on_bar`, hanya close) dan `bots.py:640-660` (`_load_history`, OHLCV, `hist[key] = {"bars": bars[:-1], "cur": bars[-1]}`). 8B.2 akan menulis versi OHLCV kedua.
- **F5** [INFORMATIONAL] (confidence: 8/10) surface-check: route pratinjau 8C.3 tidak dinamai. **Koreksi:** `POST /api/bots/preview` (CSRF, baca-saja, tidak pernah menulis `commands`); tes membuktikan tabel `commands` tidak berubah.
- **F6** [INFORMATIONAL] (confidence: 7/10) normalisasi input TS (`specs.ts:46-50` `normalizeInputs` → `coerceInput`) akan ditulis ulang di Python: daftar aturan disalin tangan (red flag 8). Terkait D5.
- **F7** [CRITICAL] (confidence: 8/10) regresi: 8B.4 memigrasi alert RSI/SMA/EMA lama; arti lama "MA dibandingkan dengan close" (`alerts.py:542` `return h["closes"][-1], v`) dan bibit dari seluruh riwayat. Migrasi bisa membuat alert lama berbunyi di bar lain atau tidak berbunyi.

## Reality rows
| premise | claim | file:line receipt | verdict |
|---|---|---|---|
| alert menyimpan close saja | 8B.2 | alerts.py:71 | true |
| HIST_LIMIT 5000 | 8B.2 | alerts.py:32 | true |
| bot strategi murni di executor | 8C.1 | bots.py:580 | true |
| file emas bisa dibaca Python | 8A.3 | frontend/src/indicators/mt5/__golden__/*.csv.gz + manifest.json | true |
| evaluasi alert sudah di thread pool | G2 | api.py:175 (sinkron) | false (F1) |
| Python murni ≤ 200 ms untuk 50 alert + 5 bot | G2 | — | unverified |
| indicators.py hanya dipakai alert | 8B.4 | grep: alerts.py:20,537 | true |

REALITY: premise-table finding unverified=1, 1 false (F1) docs/designs/tahap-8-plan.md:24
REALITY: already-done pass git log origin/main --since=2026-10-28 pada alerts/bots/indicators/strategies kosong backend/tradedesk/alerts.py:1
REALITY: surface-check finding route pratinjau tidak dinamai (F5); `npm run export-specs` usulan baru (frontend/package.json:6-12 belum ada) docs/designs/tahap-8-plan.md:49
REALITY: binding-decisions pass 7C.2 "source Pine tidak pernah dijalankan di server" dan kunci tiga lapis Tahap 7 dihormati (D2/8C.2) docs/designs/tahap-7-plan.md:122
REALITY: numbers pass 38 indikator [measured] docs/tasks/t7b-2-indikator-mt5-sisa.md:3; batas G2 dan jendela [estimated] docs/designs/tahap-8-plan.md:24
REALITY: deferred-asks pass tidak ada issue tertaut docs/designs/tahap-8-plan.md:5
REALITY: pr-count pass tanpa ship-policy; proyek commit langsung ke main per tugas (CLAUDE.md "Alur dua model") CLAUDE.md:87

## Decision ledger

### R1: Pine di alert/bot (D3; rencana D2)
Finding: keputusan rencana, Opus
Plan baseline: usulan rencana: Pine dikecualikan
Runtime evidence: 7C.2/`custom_indicators.py` hanya menyimpan source; tidak ada mesin Pine di backend
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Pine di alert/bot | tidak ada | dikecualikan | alert Pine hanya saat app terbuka di browser |
Question D3: Pine di alert dan bot? Rekomendasi A: menjalankan Pine di server melanggar 7C.2; alert yang hanya jalan saat browser terbuka tidak andal.
Header: D3 Pine
Options:
A) Kecualikan Pine (recommended)
B) Alert Pine di browser
State: approved
Actual answer: A "Kecualikan Pine" (pengguna, 2026-10-29)
Accepted scope: alert dan bot hanya memakai 38 indikator MT5; Pine tetap tampilan chart saja
History: —

### R2: Kerumitan aturan bot (D4; rencana D3)
Finding: keputusan rencana, Opus
Plan baseline: usulan: maks 2 kondisi AND + SL/TP/sinyal berlawanan
Runtime evidence: strategi kini hanya `sma_cross` (strategies/sma_cross.py:36)
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| kondisi masuk | SMA cross tetap | 1–2 kondisi AND | builder bebas (OR, >2, filter waktu) |
| keluar | SL/TP ATR | SL/TP ATR/poin + sinyal berlawanan | sama + aturan keluar bebas |
Question D4: Seberapa rumit aturan bot? Rekomendasi A.
Header: D4 Aturan bot
Options:
A) Maks 2 kondisi AND (recommended)
B) Builder bebas
State: approved
Actual answer: A "Maks 2 kondisi AND" (pengguna, 2026-10-29)
Accepted scope: `indicator_rules`: 1–2 kondisi AND, sisi buy/sell/both, keluar SL/TP (ATR/poin) dan/atau sinyal berlawanan; tes per kombinasi
History: —

### R3: Skema bersama TS↔Python (D5; rencana D4; F6)
Finding: F6, INFORMATIONAL, 7/10, specs.ts:46-50, Opus
Plan baseline: usulan: `shared/mt5_specs.json` hasil ekspor + tes anti-drift
Runtime evidence: skema hanya di TS (`specs.ts`); Python belum punya
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| sumber skema | TS saja | JSON hasil ekspor TS, dibaca Python; tes TS gagal bila JSON beda | skema ditulis dua kali |
| aturan normalisasi | TS `coerceInput` | Python meniru; tabel kasus bersama `shared/normalize_cases.json` dites di dua sisi | ditulis dua kali tanpa tabel bersama |
Question D5: Cara menjaga skema dan normalisasi input sama di TS dan Python? Rekomendasi A.
Header: D5 Skema
Options:
A) JSON ekspor + tabel kasus (recommended)
B) Tulis dua kali
State: approved
Actual answer: A "JSON ekspor + tabel kasus" (pengguna, 2026-10-29)
Accepted scope: `npm run export-specs` → `shared/mt5_specs.json` di-commit + tes TS anti-beda; `shared/normalize_cases.json` dites Vitest + pytest
History: —

### R4: Evaluasi alert indikator di luar loop event (D6; F1)
Finding: F1, CRITICAL, 9/10, api.py:175 + alerts.py:521, Opus
Plan baseline: G2 menyebut thread pool; belum ada jalur di alerts.py
Runtime evidence: `alerts.on_bar` sinkron di loop event (api.py:175)
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| tempat hitung | loop event, di bawah lock | executor (pool sama pola bot), batas waktu 5 dtk per bar tutup, hasil diterapkan di loop | tetap di loop, dibatasi jumlah alert |
| bila lewat batas waktu | — | alert kunci itu ditandai "tidak dipantau" (pola D3 Tahap 4) + log | — |
Question D6: Di mana alert indikator dihitung? Rekomendasi A.
Header: D6 Thread
Options:
A) Thread pool + batas waktu (recommended)
B) Tetap di loop, batasi
State: approved
Actual answer: A "Thread pool + batas waktu" (pengguna, 2026-10-29)
Accepted scope: hitung alert indikator di executor, batas 5 dtk per bar tutup, hasil diterapkan di loop; lewat batas → "tidak dipantau" + log; tes timeout + tes loop tidak tertahan
History: —

### R5: Jendela hitung server (D7; F2)
Finding: F2, CRITICAL, 8/10, alerts.py:32 + bots.py:49, Opus
Plan baseline: 8B.3 "1000 bar terakhir" [estimated]; bot memakai 600 bar
Runtime evidence: alert RSI/EMA kini dari seluruh riwayat (≤ 5000), bot 600, chart = bar dimuat (default 1000)
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| jendela alert | ≤ 5000 (semua) | 2000 bar terakhir tetap | 1000 bar terakhir |
| jendela bot | 600 | 2000 (HIST_BARS dinaikkan) | 1000 |
| chart | bar dimuat | tetap; UI menulis "server menghitung dari 2000 bar" di dialog alert | sama |
| tes | — | tes paritas: nilai server = TS pada bar terakhir untuk jendela sama | sama |
Question D7: Panjang riwayat yang dipakai server untuk menghitung indikator? Rekomendasi A: 2000 bar = pemanasan 1000 seperti uji emas + sisa ruang.
Header: D7 Jendela
Options:
A) 2000 bar untuk alert dan bot (recommended)
B) 1000 bar
State: approved
Actual answer: A "2000 bar alert dan bot" (pengguna, 2026-10-29)
Accepted scope: alert dan bot menghitung dari 2000 bar terakhir (bot HIST_BARS 600→2000); dialog alert menulis jendela; tes paritas server = TS pada jendela sama
History: —

### R6: AD/OBV dan nilai absolut (D8; F3)
Finding: F3, CRITICAL, 8/10, golden.test.ts OFFSET_INVARIANT, Opus
Plan baseline: 8B.1 mengizinkan `cross_value` untuk semua buffer
Runtime evidence: AD/OBV beda level per titik awal (T7B-2 Review)
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| AD/OBV `cross_value` | — | ditolak validasi (pesan jelas); `cross_buffer`, `color_change` dan "arah berubah" tetap boleh | diizinkan, dengan peringatan |
Question D8: Alert "melewati nilai" untuk AD dan OBV? Rekomendasi A.
Header: D8 AD/OBV
Options:
A) Tolak nilai absolut (recommended)
B) Izinkan + peringatan
State: approved
Actual answer: A "Tolak nilai absolut" (pengguna, 2026-10-29)
Accepted scope: `cross_value` untuk AD/OBV ditolak validasi dengan pesan; `cross_buffer`, `color_change`, arah tetap boleh; tes validasi
History: —

### R7: Alert RSI/SMA/EMA lama (D9; F7, IRON RULE regresi)
Finding: F7, CRITICAL, 8/10, alerts.py:537-542, Opus
Plan baseline: 8B.4 migrasi ke ref baru
Runtime evidence: alert lama memakai `indicators.compute` atas seluruh riwayat; arti MA = close vs MA
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| alert lama | jalan apa adanya | tetap jalan dengan modul lama tanpa migrasi; UI hanya membuat bentuk baru; tab Alert menandai "lama" | dimigrasi ke bentuk baru |
| kontrak regresi | — | tes yang ada (`test_alerts*` RSI/SMA/EMA) tetap lulus tanpa diubah | tes bar-per-bar: alert lama berbunyi di bar yang sama setelah migrasi |
Question D9: Alert indikator lama: dibiarkan atau dimigrasi? Rekomendasi A: tidak ada perilaku lama yang berubah.
Header: D9 Alert lama
Options:
A) Biarkan, tanpa migrasi (recommended)
B) Migrasi + tes regresi
State: approved
Actual answer: A "Biarkan, tanpa migrasi" (pengguna, 2026-10-29)
Accepted scope: alert RSI/SMA/EMA lama tetap memakai `indicators.py` tanpa diubah; tes alert lama lulus tanpa diubah (kontrak regresi); UI hanya membuat bentuk baru; tab Alert menandai "lama"
History: —

### R8: Cache bar bersama alert + bot (D10; F4)
Finding: F4, INFORMATIONAL, 7/10, alerts.py:62-99 + bots.py:640-660, Opus
Plan baseline: 8B.2 menulis riwayat OHLCV kedua di alerts.py
Runtime evidence: dua cache terpisah untuk kunci yang sama; bot sudah OHLCV
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| pemilik riwayat bar | alerts.py + bots.py masing-masing | satu `bar_history.py` (muat candles, bar tutup, deteksi celah → muat ulang) dipakai keduanya | dua cache, alerts ditambah OHLCV |
| perilaku T5-10 (tidak evaluasi saat muat ulang di tengah bar) | di alerts.py | dipertahankan di modul bersama + tes lama tetap lulus | tetap di alerts.py |
Question D10: Satu cache bar untuk alert dan bot? Rekomendasi A.
Header: D10 Cache bar
Options:
A) Satu modul bersama (recommended)
B) Dua cache terpisah
State: approved
Actual answer: A "Satu modul bersama" (pengguna, 2026-10-29)
Accepted scope: `backend/tradedesk/bar_history.py` dipakai alert dan bot; perilaku T5-10 dan muat-ulang saat celah dipertahankan; tes alert/bot lama lulus + tes modul baru
History: —

Approval readiness: PASS: R1 (D3 A), R2 (D4 A), R3 (D5 A), R4 (D6 A), R5 (D7 A), R6 (D8 A), R7 (D9 A), R8 (D10 A); koreksi fakta tanpa pertanyaan: F0 (nama paket `mt5ind/`), F5 (route `POST /api/bots/preview`). Scope: D1 A, D2 A.

## 1. Architecture review

```
                    ┌──────────── supervisor (bar/tick events) ────────────┐
                    ▼                                                      ▼
            bar_history.py (R8) ── candles(2000, R5) ─► worker      api.py:175 on_bar
            OHLCV per (akun,simbol,tf), bar tutup, celah → muat ulang          │
                    │ bar tutup                                                 │
        ┌───────────┴──────────────┐                                           │
        ▼                          ▼                                           │
 AlertChecker (8B)           BotRunner (8C)                                    │
  executor + 5 dtk (R4)       executor + timeout (bots.py:580)                 │
        │                          │                                           │
        └──► mt5ind.compute(type, bars, inputs) ◄──┘    cache per (key,type,inputs,t_bar)
                 ▲ skema: shared/mt5_specs.json (R3, ekspor dari specs.ts)
                 │ normalisasi: shared/normalize_cases.json dites di dua sisi
        hasil → loop event: store.fire / handle_intent → rem Tahap 6 + kunci real Tahap 7 → submit_command
```

Temuan: F1 (R4), F2 (R5), F3 (R6), F4 (R8) di atas. Tidak ada temuan arsitektur tambahan.

**Design-twice (modul baru `mt5ind/`).** Bentuk 1 (rencana): satu titik masuk `compute(type, bars, inputs) -> dict[buffer, list]`, fungsi per indikator internal. Bentuk 2: setiap indikator diekspor sebagai fungsi publik (`ma(bars, period, method, price)`, `macd(...)`), sehingga pemanggil memilih sendiri. Pilihan: bentuk 1. Antarmukanya satu fungsi yang menyembunyikan 38 rumus, normalisasi input, dan nama buffer, sedangkan bentuk 2 membocorkan tanda tangan 38 fungsi ke alert dan bot.

Red flags:
- (6) **dua cara satu tugas**: `indicators.py` lama dan `mt5ind/` hidup berdampingan. Ini sengaja (R7); `indicators.py` hanya untuk alert lama, dan komentar modul menunjuk ke `mt5ind`.
- (8) **daftar disalin tangan**: rumus TS dan Python. Ini dijaga oleh emas yang sama (8A.3), dan skema oleh R3.
- (5) **kepemilikan ganda**: cache bar. Diselesaikan oleh R8.
- (7) internal yang bisa diimpor: fungsi indikator internal diawali `_`, dan `__init__` hanya mengekspor `compute`, `SPECS`, dan `normalize`.

**Kegagalan nyata per jalur baru:**
- `bar_history` gagal memuat candles (worker restart) → kunci itu tanpa riwayat → alert/bot tidak dievaluasi. Alert memakai tanda "tidak dipantau" (pola Tahap 4) dan bot memakai "data kurang: tanpa intent" (`bots.py:576`). Terlihat.
- `mt5ind.compute` melempar (input aneh lolos validasi) → alert ditandai "tidak dipantau" + log, bot kena `_strategy_failed` (pola yang ada). Terlihat.
- Pratinjau bot lambat → batas waktu yang sama dengan strategi. Tidak ada order.

## 2. Code quality review
- [INFORMATIONAL] (confidence: 7/10) `alerts.py:540-542` alert lama memakai jalur `observe` khusus `ind`; alert baru butuh jalur `observe` kedua. Saran: cabang eksplisit per bentuk ref (`"ind" in ref` = lama, `"type" in ref` = baru) di satu fungsi, sehingga tidak ada dua kelas checker. Masuk ke implementasi T8B-0 tanpa keputusan baru (bagian dari R7 yang disetujui).
- Error handling: setiap jalur baru di atas punya penanganan terlihat; input alert/bot dinormalisasi di server (R3), bukan percaya pada klien.

Dispositions: F0 koreksi; F5 koreksi; F6 → R3 approved; temuan kualitas di atas → bagian dari R7.

## 3. Test review

Kerangka: pytest (backend, `tests/fake_mt5.py`), Vitest (frontend). Lihat CLAUDE.md "Testing".

```
CODE PATHS                                                   USER FLOWS
[+] mt5ind.compute (8A)                                      [+] Buat alert dari instance indikator
  ├── [GAP] 38 indikator × 7 file emas (toleransi T7B)         ├── [GAP] MACD main × signal H1 → berbunyi saat bar tutup [→E2E T8B-2]
  ├── [GAP] input di luar batas → dinormalisasi (R3 tabel)     ├── [GAP] AD/OBV "melewati nilai" → ditolak dengan pesan (R6)
  └── [GAP] indicators.py lama = mt5ind (rsi/sma/ema)          └── [GAP] alert lama tetap tampil + berbunyi (R7)
[+] shared/mt5_specs.json (R3)                               [+] Bot indicator_rules
  └── [GAP] JSON ≠ specs.ts → tes TS gagal                      ├── [GAP] pratinjau 20 bar tanpa menulis commands (F5)
[+] bar_history (R8)                                           ├── [GAP] buka/tutup posisi demo 1 hari [→E2E T8C-2]
  ├── [★★★ TESTED lama] T5-10 muat ulang di tengah bar           └── [GAP] rem Tahap 6 menolak (lot, SL wajib, rugi harian)
  │      test_alerts* (dipindah, tidak diubah)               [+] Error yang terlihat pengguna
  ├── [GAP] celah bar → muat ulang, satu sumber untuk 2 pemakai   ├── [GAP] hitung lewat 5 dtk → "tidak dipantau"
  └── [GAP] jendela 2000 bar (R5)                               └── [GAP] worker mati → alert "tidak dipantau", bot tanpa intent
[+] AlertChecker executor (R4)
  ├── [GAP] loop event tidak tertahan saat hitung berat (tick diproses selama hitung)
  └── [GAP] timeout → tidak dipantau + log
[+] indicator_rules (8C)
  ├── [GAP] 1 kondisi / 2 kondisi AND / sisi buy|sell|both
  ├── [GAP] keluar SL/TP ATR|poin, on_opposite
  └── [GAP] bot real tetap butuh tiga kunci (tes Tahap 7 diperluas dengan strategi baru)

COVERAGE (rencana): 1/20 jalur sudah dites (T5-10 lama) | GAPS: 19 (2 E2E)
```

Tes yang diwajibkan (bagian dari keputusan yang disetujui, tanpa pertanyaan baru):
- `backend/tests/test_mt5ind_golden.py`: 38 indikator × 7 file emas, toleransi dan pengecualian sama dengan `golden.test.ts`. Value: protects=rumus server sama dengan MT5; fails_when=port berbeda dari TS/MT5; why_new=belum ada Python; seam=none; no_claim=broker lain selain Exness.
- `backend/tests/test_mt5ind_legacy.py`: `indicators.rsi/sma/ema` sama dengan `mt5ind` untuk data yang sama (bibit lama dicatat). Value: protects=alert lama dan baru tidak saling bertentangan; fails_when=salah satu diubah; why_new=belum ada; seam=none; no_claim=bar yang sama untuk alert lama (dijaga tes lama).
- Vitest `specs.export.test.ts`: `shared/mt5_specs.json` sama dengan hasil ekspor `SPECS`. Value: protects=skema satu sumber; fails_when=specs.ts berubah tanpa ekspor; why_new=belum ada; seam=none; no_claim=rumus.
- `shared/normalize_cases.json` dijalankan di `normalize.test.ts` dan `test_mt5ind_normalize.py`. Value: protects=bawaan/batas input sama di dua sisi; fails_when=coerceInput beda; why_new=belum ada; seam=none; no_claim=UI.
- `test_bar_history.py` + tes alert/bot lama dipindah tanpa diubah (kontrak regresi R7/R8). Value: protects=bar tutup/celah/T5-10 sama untuk dua pemakai; fails_when=deteksi bar berubah; why_new=modul baru; seam=none; no_claim=MT5 nyata.
- `test_alerts_mt5.py`: cross_value, cross_buffer (buffer sama dan indikator lain), color_change, AD/OBV ditolak, timeout → tidak dipantau, loop tidak tertahan. Value: protects=alert baru berbunyi tepat sekali saat bar tutup; fails_when=perbandingan/ref_side salah; why_new=bentuk baru; seam=none; no_claim=Web Push nyata.
- `test_strategy_indicator_rules.py` + `test_bots_preview.py`: kombinasi D4, rem, kunci real, pratinjau tidak menulis `commands`. Value: protects=bot hanya masuk sesuai aturan + rem; fails_when=AND/sisi/keluar salah; why_new=strategi baru; seam=none; no_claim=eksekusi broker nyata.
- E2E: T8B-2 uji alert di akun demo; T8C-2 bot 1 hari di demo.

Tests made obsolete: tidak ada. Alert lama dan tesnya tetap (R7).

## 4. Performance review
- [INFORMATIONAL] (confidence: 6/10, medium confidence, verify) Python murni untuk indikator berbibit panjang di 2000 bar: setiap bar tutup per (kunci, tipe, input) unik. Skala belum diukur [estimated: ±2000 bar × puluhan operasi per bar per indikator]. Mitigasi yang sudah disetujui: cache per bar tutup, executor (R4), dan gerbang G2. Bila G2 gagal, numpy menjadi keputusan pengguna (sudah tertulis di Risiko); tidak ada keputusan baru sekarang.
- Memori: 2000 bar × 6 nilai × kunci aktif (mis. 2 akun × 6 simbol × 3 TF = 36 kunci) ≈ 432 ribu angka [estimated], kecil.
- Tidak ada query di loop: alert/bot membaca `bar_history` di memori; candles dimuat sekali per kunci dan saat celah.

Dispositions: G2 mengukur, tanpa keputusan baru.

## Outside voice
Dinonaktifkan pengguna (`codex_reviews: disabled`); dicatat `outside_status: disabled`. Tidak ada reviewer pengganti.

## NOT in scope
- Pine di alert/bot (R1).
- Builder aturan OR/>2 kondisi/filter waktu (R2).
- Migrasi alert lama (R7).
- Backtest, VPS, broker kedua: kandidat tahap lain.
- Alert intrabar: tetap hanya saat bar tutup.
- numpy: hanya bila G2 gagal, dan itu keputusan pengguna.

## What already exists
- Rumus + emas: `frontend/src/indicators/mt5/*` dan `__golden__/` dipakai ulang sebagai acuan; rumusnya ditulis ulang di Python (berbeda runtime, tanpa berbagi kode).
- Pola executor + timeout + `_strategy_failed`: `bots.py:576-590`, dipakai ulang untuk alert (R4).
- Cache bar bot (OHLCV): `bots.py:640-660`, diangkat menjadi `bar_history.py` (R8).
- Tanda "tidak dipantau" alert: Tahap 4 D3, dipakai ulang.
- Rem bot dan kunci real: Tahap 6 dan Tahap 7, tidak diubah.

## Failure modes
| Jalur | Kegagalan | Tes/penanganan | Terlihat? |
|---|---|---|---|
| bar_history | worker restart, candles gagal | tanpa riwayat → tidak dipantau / tanpa intent | ya |
| AlertChecker | hitung > 5 dtk | executor timeout → tidak dipantau + log | ya |
| mt5ind | rumus beda dari chart | tes emas Python | n/a (dicegah) |
| skema | specs.ts berubah tanpa ekspor | tes anti-beda | n/a (dicegah) |
| indicator_rules | sinyal salah | tes kombinasi + rem + pratinjau | ya |
| AD/OBV | alert level menyesatkan | validasi menolak | ya |
Critical gaps: 0.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|---|---|---|
| T8A-0/1 port + emas + ekspor skema | backend/tradedesk/mt5ind, shared/, frontend/src/indicators/mt5 (ekspor) | — |
| T8B-0 bar_history + alert baru | backend/tradedesk (alerts, bots, bar_history, api) | T8A |
| T8B-1 UI alert | frontend/src/alerts, components | T8B-0 |
| T8C-0 strategi + pratinjau | backend/tradedesk/strategies, bots, api | T8A, T8B-0 (bar_history) |
| T8C-1 UI bot | frontend/src/bots | T8C-0 |
Sequential implementation (aturan proyek satu penulis kode; T8B-0 dan T8C-0 sama-sama menyentuh bots.py/api.py).

## Implementation Tasks
- [ ] **T8A-0 (P1, human: ~2 hari / CC: ~1,5 jam)**: mt5ind: ekspor skema + kerangka + 9 spec batch 1 + emas Python
  - Surfaced by: F0, R3, 8A
  - Files: backend/tradedesk/mt5ind/*, shared/mt5_specs.json, shared/normalize_cases.json, frontend/package.json (export-specs), backend/tests/test_mt5ind_*.py
  - Verify: `pytest -q`, `npm test`
- [ ] **T8A-1 (P1, human: ~3 hari / CC: ~2 jam)**: mt5ind: 29 indikator sisa + Gator + tes paritas lama
  - Surfaced by: 8A.3
  - Files: backend/tradedesk/mt5ind/*, backend/tests/test_mt5ind_golden.py, test_mt5ind_legacy.py
  - Verify: `pytest -q` (emas 7 file)
- [ ] **T8B-0 (P1, human: ~2 hari / CC: ~1,5 jam)**: bar_history bersama + alert bentuk baru + executor + AD/OBV + G2
  - Surfaced by: F1/R4, F2/R5, F3/R6, F4/R8, R7
  - Files: backend/tradedesk/bar_history.py, alerts.py, bots.py, api.py, tests
  - Verify: `pytest -q` (tes alert/bot lama tidak diubah), angka G2 [measured]
- [ ] **T8B-1 (P1, human: ~1 hari / CC: ~1 jam)**: UI "Buat alert" dari instance + dialog kondisi + label alert lama
  - Surfaced by: 8B.5, R7
  - Files: frontend/src/alerts/*, components/IndicatorDialog.tsx
  - Verify: `npm test`, cek browser
- [ ] **T8B-2 (P1, human: ~30 menit)**: uji nyata alert di akun demo
  - Surfaced by: "Selesai bila" 8B
  - Verify: MACD × signal dan RSI berbunyi saat bar tutup, nilai sama dengan tooltip
- [ ] **T8C-0 (P1, human: ~2 hari / CC: ~1,5 jam)**: strategi indicator_rules + `POST /api/bots/preview`
  - Surfaced by: R2, F5, R5
  - Files: backend/tradedesk/strategies/indicator_rules.py, bots.py, api.py, tests
  - Verify: `pytest -q`; pratinjau tidak menulis commands; tes kunci real
- [ ] **T8C-1 (P1, human: ~1 hari / CC: ~1 jam)**: UI form bot + pratinjau sinyal
  - Files: frontend/src/bots/*
  - Verify: `npm test`, cek browser
- [ ] **T8C-2 (P1, human: 1 hari pasar)**: uji nyata bot di demo
  - Verify: buka/tutup sesuai aturan, tidak melewati rem
- [ ] **T8-Z (P2, CC: ~15 menit)**: CLAUDE.md, tabel tahapan, TODOS
- Wajib: `/review` Opus untuk T8C-0 (jalur order bot).

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge: scope accepted as-is
- Reality rows: 7/7 applicable rows emitted, 1 unverified premise
- Architecture Review: 4 issues found (F1–F4)
- Code Quality Review: 1 issue found
- Test Review: diagram produced, 19 gaps identified
- Performance Review: 1 issue found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 0 items proposed to user (sisa yang ditolak/ditunda tercatat di NOT in scope)
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex, disabled (pengaturan pengguna)
- Parallelization: 1 lane, 0 parallel / 5 sequential
- Lake Score: 7/8 = answers picking a 10/10 option / answers scored for Completeness (D4 A dinilai 8/10)

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (plan review) | Independent 2nd opinion | 1 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | issues_open | 25 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (codex_reviews: disabled), tanpa temuan.
- **VERDICT:** belum ada review yang CLEAR; eng review required (issues_open = temuan dipetakan ke tugas T8A-0..T8-Z dan semua keputusan D1–D10 dijawab, bukan keputusan terbuka). Implementasi menunggu persetujuan pengguna. Saran: `/plan-design-review` untuk dialog alert dan form bot sebelum T8B-1/T8C-1.

NO UNRESOLVED DECISIONS
