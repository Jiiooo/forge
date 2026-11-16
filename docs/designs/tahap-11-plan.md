# Tahap 11: Kalkulator ukuran posisi + Replay trade dari jurnal

Status: **Direview (`/plan-eng-review` 2026-11-16), keputusan D1-D4 dan P1-P4 dijawab pengguna. Menunggu persetujuan mulai membangun.**
Perancang: Opus (koordinator) · Pelaksana: Sonnet per file tugas `docs/tasks/t14*.md`.
Tanggal: 2026-11-16.

## 1. Tujuan

1. **Kalkulator ukuran posisi berbasis risiko.** Pengguna mengisi risiko (% atau jumlah uang), lalu menarik garis SL di chart atau mengetik harga SL. Lot terhitung otomatis dari info simbol MT5 di akun itu sendiri. Kalkulator hanya mengisi kolom lot di panel order yang sudah ada. **Tidak ada jalur order baru.** Order tetap lewat `validateDraft` → dialog konfirmasi → `POST /api/commands` → validasi server → kunci real tiga lapis (7A.7).
2. **Replay trade dari jurnal.** Tombol "Replay trade ini" di detail trade Jurnal membuka replay Tahap 4 di akun dan simbol trade itu, mulai beberapa bar sebelum entry, dengan penanda entry, exit, SL, dan TP.

Kalkulator hanya menghitung. Aplikasi tidak menyarankan besar risiko, arah, atau kapan masuk.

## 2. Yang sudah ada (jangan dibangun ulang)

| Bagian | Lokasi | Catatan |
|---|---|---|
| `POST /api/calc` | `backend/tradedesk/api.py` (`calc`) | Terima `volume` **atau** `risk_pct` (dari **balance**). |
| `Worker.calc_risk` | `backend/tradedesk/worker.py:356` | Pakai `order_calc_profit(1 lot, entry→SL)`. Fungsi ini sudah memperhitungkan tick value, tick size, kontrak, dan konversi mata uang akun. Lot dibulatkan **ke bawah** ke `volume_step`, dibatasi `volume_max`. Bila < `volume_min` → `note`, lot 0. |
| Panel order | `frontend/src/trading/OrderPanel.tsx` | Kolom "Risiko %" + tombol "Lot dari %" (manual), tampilan risiko $ & margin (debounce 400 ms). Sisi diturunkan dari posisi SL terhadap harga tengah. |
| Cockpit | `api.py` `cockpit_row` | Sudah menerima risiko `pct` atau `usd` (dikonversi ke % balance). |
| Garis posisi bisa digeser | `frontend/src/chart/tradeLines.ts` | Untuk posisi/order **nyata** (Tahap 2). Tidak dipakai untuk draf. |
| Replay | `frontend/src/replay/useReplay.ts`, `controller.ts` | `startAt(ts)`, `jumpTo(ts)`; satu replay untuk chart aktif; panel order terkunci saat replay. |
| Garis replay | `frontend/src/replay/ReplayLines.tsx` | Overlay `tdReplayLine` (garis horizontal + label), terkunci. |
| Jurnal | `backend/tradedesk/journal.py`, `frontend/src/journal/TradeDetail.tsx` | `journal_trades` punya `initial_sl` + `sl_source`, **tidak punya TP**. `open_ms`/`close_ms` UTC ms. Tombol "Buka di chart" (`openChart.ts`). |

Jadi bagian 1 adalah **perluasan** kalkulator yang ada, bukan fitur baru dari nol.

## 3. Keputusan

### Kalkulator (Track A)

- **D1. Satu sumber hitungan: worker `calc_risk` (`order_calc_profit`).** Tidak menghitung `tick_value × ticks` di frontend. Alasan: `order_calc_profit` sudah benar untuk CFD, indeks, emas, kripto, dan pasangan silang (konversi ke mata uang akun dilakukan terminal). Rumus tick value di klien rawan salah untuk simbol dengan `trade_calc_mode` berbeda. Info simbol (`volume_min/step/max`, `digits`, mata uang akun) ditampilkan sebagai konteks dan untuk pembulatan sisi klien.
- **D2. Mode risiko: `%` atau jumlah uang.** `CalcRisk` mendapat `risk_money: float | None` (dalam **mata uang akun**, bukan selalu USD; label UI memakai `currency` dari akun). Tepat satu dari `volume | risk_pct | risk_money`. Validasi server: semua angka `math.isfinite` dan > 0 (R2, juga untuk field lama), `risk_money` setara ≤ 100% basis.
- **D3. Basis persen: balance atau equity** (`basis: "balance" | "equity"`, default `balance` agar perilaku lama tidak berubah). Basis yang dipakai ikut dikembalikan di respons dan ditampilkan ("1% dari equity 10.234,55 USD"). **[P1 dijawab: bisa dipilih, default balance.]**
- **D4. Pembulatan selalu ke bawah**, tidak pernah dinaikkan ke `volume_min`. Lot hasil dibatasi `min(volume_max, settings.max_lot)` **di `api.calc`** (R3): worker mengembalikan `loss_per_lot`, API memotong dengan `floor_step` yang sama seperti cockpit lalu menghitung ulang risiko. Bila dipotong oleh batas, UI menulis alasannya ("dibatasi Lot maks 0,50"). Respons memuat `risk_money` dan `risk_pct` **aktual** setelah pembulatan, jadi pengguna melihat risiko sesungguhnya, bukan target.
- **D5. Sisi dan harga entry.** Sisi = arah SL terhadap harga entry (SL di bawah → BUY). Market: harga entry = **ask untuk BUY, bid untuk SELL** (bukan harga tengah seperti sekarang), sehingga spread ikut dihitung. Pending: harga entry = isian harga. Sisi hasil hitung harus sama dengan tombol yang ditekan; bila pengguna menekan SELL padahal SL di bawah entry, `validateDraft` sudah menolak (SL di sisi salah).
- **D6. Mode "Lot otomatis" (sakelar di panel, disimpan per perangkat).** Saat aktif, lot dihitung ulang (debounce 400 ms) ketika SL, risiko, mode risiko, tipe, atau harga pending berubah, **bukan** setiap tick. Saat aktif, kolom lot hanya-baca dengan label "dari risiko"; mengetik lot manual mematikan sakelar. Saat mati, perilaku lama (tombol "Lot dari risiko"). **[P4 dijawab: mati secara default.]**
- **D7. Konfirmasi memakai angka segar.** Saat dialog konfirmasi dibuka, panel memanggil `/api/calc` sekali lagi dengan harga sisi saat itu dan lot draf (mode `volume`), lalu menampilkan risiko aktual. Lot **tidak** diubah diam-diam setelah dialog terbuka. Bila hitungan gagal → dialog tetap boleh dibuka dengan "Risiko: tidak bisa dihitung" (sama seperti sekarang).
- **D8. Garis draf di chart (entry pending, SL, TP).** Overlay baru `tdDraftLine` (grup `td-draft`), terpisah dari `tradeLines` posisi nyata dan dari garis replay. Muncul hanya untuk chart **aktif**, mode live (bukan replay), saat panel order punya SL/TP/harga pending terisi **atau** pengguna menekan tombol "Tarik SL di chart" (garis SL muncul 0,5% dari harga entry di bawahnya; sederhana dan deterministik, pengguna lalu menggesernya). Menggeser garis **hanya** mengubah isian panel (dibulatkan ke `digits`); tidak pernah mengirim apa pun. Label garis SL menampilkan "SL · −12,40 USD · 0,23 lot". Warna draf beda (garis putus-putus, abu-abu kebiruan) agar tidak tertukar dengan posisi nyata.
- **D9. Tanpa endpoint order baru, tanpa perubahan `orders.py`, `submit`, kunci real.** Perubahan backend Track A terbatas pada `CalcRisk`, `Worker.calc_risk`, `api.calc`, dan tes. Tetap wajib `/review` Opus karena menyentuh angka lot.

### Replay trade (Track B)

- **D10. TP awal disimpan di jurnal.** Kolom baru `journal_trades.initial_tp REAL` + `tp_source TEXT` (migrasi `ALTER TABLE ... ADD COLUMN` idempoten). Sumber sama seperti SL (E10-2): `commands.request.tp` > `history_orders_get` order pembuka > null. Backfill trade lama **hanya dari `commands` lokal** (R4); sumber history hanya untuk trade yang disinkron setelah migrasi; sisanya "TP: tidak diketahui". SL/TP yang **diubah** selama posisi terbuka tidak dilacak (di luar lingkup; dicatat di TODOS).
- **D11. Penanda exit dari deal.** Endpoint baca-saja `GET /api/journal/trades/{account_id}/{position_id}/deals?seq=` mengembalikan deal pembuka dan penutup (waktu, harga, volume, sisi, profit) untuk trade itu. Partial close → beberapa penanda exit.
- **D12. Tombol "Replay trade ini"** di `TradeDetail` (di samping "Buka di chart"). Alur di `App`: (1) set akun + simbol slot aktif lewat `openInChartPrefs` (pakai peta simbol yang sama dengan "Buka di chart"), (2) set TF, (3) keluar dari halaman Jurnal ke chart, (4) `replay.startAt(open_ms − N bar)`, (5) pasang penanda. Bila replay sudah aktif di chart itu → tanya dulu (replay lama ditutup, posisi simulasi lama di-flat seperti `jumpTo`).
- **D13. TF otomatis dari durasi trade**: < 2 jam → M1, < 12 jam → M5, < 3 hari → M15, < 2 minggu → H1, selain itu H4. Mulai **100 bar** sebelum entry. Pengguna bisa ganti TF setelahnya (perilaku replay yang ada). **[P3: pengguna tanpa preferensi → default otomatis dari durasi.]**
- **D14. Penanda = overlay terkunci `tdReplayTrade`** (grup `td-replay-trade`): panah entry (▲ BUY / ▼ SELL) di bar entry, tanda exit (×) di tiap deal penutup, garis SL dan TP horizontal **dari waktu entry sampai exit terakhir** (bukan selebar chart). Penanda diberi koordinat waktu+harga, jadi otomatis tersembunyi di bar "masa depan"? → **Tidak**: penanda exit disembunyikan sampai kursor replay melewati waktu exit, agar replay tetap jujur (tidak membocorkan hasil). Entry, SL, TP terlihat sejak awal. **[P2 dijawab: exit muncul setelah kursor lewat.]**
- **D15. Batas data.** Bila bar di `open_ms` tidak tersedia (terlalu lama untuk riwayat terminal), replay tetap mulai dari bar paling awal yang ada dan menampilkan pesan "Riwayat bar M1 hanya sampai …; coba TF lebih besar". Tidak ada unduhan data dari sumber lain.
- **D16. Akun yang sudah dihapus** (trade jurnal tetap ada): tombol nonaktif dengan alasan "akun tidak aktif". Akun DEGRADED/terputus: bar riwayat tidak bisa dimuat → pesan yang sama dengan replay biasa.
- **D17. Multi-chart:** replay trade selalu memakai slot aktif (aturan Tahap 10). HP: 1 chart, sama.

## 4. Arsitektur singkat

```
Panel order ──isi SL/risiko──► /api/calc (risk_pct | risk_money, basis) ──► worker.calc_risk (order_calc_profit)
   ▲   │                                                                        └─► {volume, risk_money, risk_pct, basis_value, capped_by, note}
   │   └── garis draf tdDraftLine (geser = ubah isian, tidak mengirim)
   └── tombol BUY/SELL ─► jalur lama (validateDraft → konfirmasi → /api/commands → kunci real)

Jurnal TradeDetail ─"Replay trade ini"─► App: prefs slot aktif + TF ─► useReplay.startAt(open_ms − 100 bar)
                                             └─► GET /journal/trades/../deals + initial_sl/initial_tp ─► overlay tdReplayTrade
```

## 5. Risiko dan mitigasi

| # | Risiko | Mitigasi |
|---|---|---|
| R1 | Lot salah karena konversi mata uang (akun non-USD, simbol silang). | D1: hanya `order_calc_profit` dari terminal. Tes fake_mt5 dengan profit/lot tidak bulat + akun EUR. Uji nyata: XAUUSD, EURJPY, indeks di akun demo; bandingkan dengan hasil kalkulator terminal MT5 (dicatat di laporan QA). |
| R2 | Lot terhitung lebih besar dari risiko target. | D4: selalu floor; tes properti: `risk_money_aktual ≤ target + 0,01` untuk banyak kombinasi step/min/max. |
| R3 | Pengguna mengira kalkulator mengirim order / lot otomatis berubah tanpa disadari. | D6–D8: lot otomatis tampil jelas, berubah hanya oleh isian (bukan tick), konfirmasi memakai angka segar dan tidak mengubah lot. Garis draf tidak pernah mengirim. |
| R4 | Garis draf tertukar dengan garis posisi nyata (yang menggeser = modifikasi order nyata). | Overlay & grup terpisah, gaya beda, label "DRAF". Tes: geser garis draf tidak memanggil `sendCommand`. |
| R5 | Order_calc_profit gagal saat pasar tutup / simbol tidak ter-subscribe. | Pesan jelas, lot tidak diubah. Mode otomatis menampilkan "tidak bisa dihitung". |
| R6 | Replay membocorkan hasil (exit terlihat sebelum waktunya). | D14: exit disembunyikan sampai kursor melewati waktu exit. |
| R7 | Waktu penanda bergeser (jam broker vs UTC). | Jurnal dan bar sama-sama UTC ms; penanda dipasang ke `timestamp` bar yang memuat `open_ms` (floor ke TF). Tes unit floor. |
| R8 | TP lama tidak bisa diisi untuk trade lama di luar riwayat commands/history. | Tampilkan "TP: tidak diketahui"; tidak menebak. |
| R9 | Replay trade saat replay lain berjalan menghapus posisi simulasi. | D12: konfirmasi dulu. |

## 6. Rencana tes

Backend (pytest, fake_mt5):
- `calc_risk` mode `risk_money`, `risk_pct` basis balance/equity, floor ke step, batas `volume_max`, < `volume_min` → note, SL = entry → error, respons memuat `basis_value` dan `capped_by`.
- `api.calc`: validasi tepat-satu (`volume|risk_pct|risk_money`), angka negatif/bool/NaN ditolak, `basis` tak dikenal → 422, akun tak dikenal → 404.
- Properti: 500 kombinasi acak (seed tetap) → risiko aktual ≤ target.
- Jurnal: migrasi `initial_tp` idempoten pada DB lama; sumber TP commands > history > null; endpoint deals baca-saja, 404 untuk trade tak ada, hanya akun terdaftar.

Frontend (Vitest):
- OrderPanel: mode %/uang, sakelar otomatis (debounce, tidak berubah per tick), mengetik lot mematikan otomatis, market memakai ask/bid per sisi, alasan pemotongan tampil, konfirmasi memanggil calc ulang tanpa mengubah lot.
- Garis draf: muncul hanya di slot aktif & live, geser → isian berubah (dibulatkan digits), tidak pernah `sendCommand`, hilang saat replay.
- Replay trade: pilih TF dari durasi (tabel D13), start = floor(open_ms) − 100 bar, penanda exit tersembunyi sebelum kursor lewat, akun tak aktif → tombol nonaktif, replay aktif → konfirmasi.

Uji nyata (akun demo, oleh sesi QA; tanpa order real):
- Bandingkan lot kalkulator dengan perhitungan manual dari `symbol_info` di 3 simbol; buka 1 order demo kecil dari lot otomatis, cek risiko di SL.
- Replay 2 trade nyata dari jurnal demo (1 dengan partial close bila ada).
- HP 375 px: garis draf bisa digeser dengan sentuhan; tombol replay terlihat.

## 7. Pecahan tugas

Dua jalur independen (A dan B tidak menyentuh file yang sama kecuali `App.tsx` di A3/B2, jadi B2 setelah A3 atau digabung urut).

| Tugas | Isi | Bergantung |
|---|---|---|
| `t14a-1-calc-backend.md` | `CalcRisk.risk_money` + `basis`, respons `basis_value`/`capped_by`, validasi api, tes | — |
| `t14a-2-panel-risiko.md` | Mode %/uang, basis, sakelar lot otomatis, entry per sisi, konfirmasi segar | A1 |
| `t14a-3-garis-draf.md` | Overlay `tdDraftLine` entry/SL/TP, geser ubah isian, tombol "Tarik SL di chart", HP | A2 |
| `t14b-1-jurnal-tp-deals.md` | `initial_tp`/`tp_source` + migrasi, endpoint deals, tes | — |
| `t14b-2-replay-trade-ui.md` | Tombol, alur App, TF otomatis, overlay `tdReplayTrade`, exit tersembunyi | B1 (dan A3 untuk `App.tsx`) |
| `t14-qa.md` | Uji akhir di DB uji + uji nyata demo, panduan pengguna, PDF, CLAUDE.md, TODOS | semua |

Urutan yang disarankan: A1 ∥ B1 → A2 → A3 → B2 → QA. Satu penulis kode per waktu (aturan dua model), jadi "∥" berarti boleh berurutan cepat, bukan dua sesi menulis bersamaan.

Review Opus: `/review` wajib untuk A1, A2, A3 (angka lot dan panel order).

## 8. Di luar lingkup

- Batas rugi harian / jumlah trade (disiplin) — kandidat Tahap berikutnya.
- Melacak perubahan SL/TP selama posisi terbuka.
- Kalkulator multi-akun baru (cockpit sudah ada; hanya diuntungkan oleh D2 bila nanti dipakai).
- Saran besar risiko apa pun.

## 9. Pertanyaan terbuka untuk pengguna

- **P1.** Persen risiko dihitung dari **balance** (seperti sekarang) atau **equity**, atau bisa dipilih? (Usul: bisa dipilih, default balance.)
- **P2.** Saat replay trade, penanda **exit** disembunyikan sampai replay mencapai waktu exit (agar latihan jujur), atau langsung terlihat semua?
- **P3.** TF replay: otomatis dari durasi trade (tabel D13), atau selalu memakai TF chart saat ini?
- **P4.** Mode "Lot otomatis" aktif secara default, atau mati (tombol manual seperti sekarang)?

## 10. Laporan `/plan-eng-review` (2026-11-16, Opus)

Target: `docs/designs/tahap-11-plan.md`. Outside voice: **disabled** (`codex_reviews=disabled`, keputusan proyek).

### Scope Challenge

- Yang sudah ada: `/api/calc` + `Worker.calc_risk` (`worker.py:356`), pembatas lot cockpit `floor_step(min(lot, vmax, max_lot))` (`api.py:967`), `controller.start` sudah memulai di bar tertua bila tanggal lebih tua dari riwayat (`controller.ts:97-100`) → D15 cukup memakai perilaku ini + pesan.
- Kompleksitas: ±13 file diubah/dibuat (protocol, worker, api, journal, 2-3 tes py, api.ts, OrderPanel, DraftLines baru, ReplayTradeMarks baru, TradeDetail, App, useReplay) dan 2 komponen baru → gerbang kompleksitas terpicu (D1 di bawah).
- REALITY: premise-table pass (6 klaim, semua berkuitansi file:line, unverified=0) `worker.py:356`
- REALITY: already-done pass (tidak ada commit hari ini di file terkait; HEAD 5d164ea) `git log`
- REALITY: surface-check finding `/api/calc` tidak memeriksa `math.isfinite` (lihat F1) `api.py:889-892`
- REALITY: binding-decisions pass (aturan CLAUDE.md: demo-only, tanpa jalur order baru; D9 mematuhinya) `CLAUDE.md`
- REALITY: numbers pass (100 bar, 0,5%, 400 ms, tabel TF = [estimated] parameter desain, bukan ukuran) `tahap-11-plan.md §3`
- REALITY: deferred-asks pass (tidak ada issue tertaut; brief koordinator dipenuhi kedua butirnya) `brief`
- REALITY: pr-count pass (proyek push langsung ke main per commit, tanpa PR) `CLAUDE.md`

### Temuan

- F1 [CRITICAL] (confidence: 8/10) `backend/tradedesk/api.py:889-892` — `isinstance(x, (int, float)) ... and x > 0` meloloskan `inf`. `risk_money=inf` → `int(raw / step)` di worker → `OverflowError` → 500; `volume=inf` juga lolos. Mode baru `risk_money` membuka jalur ini.
- F2 [CRITICAL] (confidence: 8/10) `api.py:967` vs `worker.py:376` — D4 menyebut batas `settings.max_lot`, tetapi worker tidak tahu `max_lot`; hanya cockpit yang memotong di lapisan API. Tanpa keputusan, lot otomatis bisa > Lot maks lalu baru ditolak `validateDraft`, dan `risk_money` yang ditampilkan bukan untuk lot yang dipakai.
- F3 [INFORMATIONAL] (confidence: 8/10) `journal.py:264-282`, `journal.py:510` — D10 bilang backfill TP "tanpa memanggil MT5", padahal sumber kedua (`history_orders_get`) butuh MT5. Hanya sumber `commands` yang lokal.
- F4 [INFORMATIONAL] (confidence: 7/10) `useReplay.ts:30-51` — `ReplayApi` tidak mengekspos waktu kursor (`ctl.cursorTime` internal). D14 (sembunyikan exit) butuh `cursorTime` di state replay.
- F5 [INFORMATIONAL] (confidence: 6/10) `tradeLines.ts` — garis draf yang bisa digeser harus tidak aktif saat mode alat gambar aktif dan hanya di chart aktif; perlu tes interaksi (medium confidence).

### Decision ledger

### R1: Susunan file (gerbang kompleksitas)
Question D1 · Original arrangement (2 overlay baru terpisah, 1 endpoint deals baru) vs Smaller arrangement (deal exit dimasukkan ke respons `/journal/trades`, tanpa endpoint baru). Recommendation: Original (respons daftar tetap ringan; endpoint baca-saja kecil).
State: approved · Actual answer: Susunan asli (D1, 2026-11-16) · Accepted scope: Endpoint deals baca-saja + overlay tdDraftLine dan tdReplayTrade terpisah

### R2: Validasi angka hingga (F1)
Question D2 · A) `math.isfinite` untuk semua angka `/api/calc` (termasuk `volume`, `price`, `sl` lama) + tes; B) biarkan. Recommendation: A.
State: approved · Actual answer: Ya, cek semua (D2) · Accepted scope: math.isfinite untuk semua angka /api/calc + tes

### R3: Tempat batas Lot maks (F2)
Question D3 · A) Worker mengembalikan `loss_per_lot`; `api.calc` memotong `min(vol, vmax, max_lot)` dengan `floor_step` yang sama seperti cockpit, menghitung ulang `risk_money/risk_pct`, mengisi `capped_by`; B) potong hanya di UI. Recommendation: A (satu tempat, sama dengan cockpit).
State: approved · Actual answer: Di server (D3) · Accepted scope: worker kembalikan loss_per_lot; api.calc potong min(vol,vmax,max_lot) floor_step, hitung ulang risiko, capped_by

### R4: Backfill TP trade lama (F3)
Question D4 · A) Backfill lokal hanya dari `commands`; sumber history hanya untuk trade yang disinkron setelah ini; sisanya "TP: tidak diketahui"; B) paksa sinkron ulang penuh semua akun. Recommendation: A.
State: approved · Actual answer: Dari data lokal saja (D4) · Accepted scope: backfill TP dari commands; history hanya sinkron baru

(F4 dan F5 adalah kebutuhan implementasi dari D14/D8 yang sudah ada di rencana; dicatat ke tugas, tanpa pertanyaan.)

Scope Challenge: scope accepted as-is (susunan asli, D1).

### Section 1: Arsitektur
- Dua bentuk dibandingkan: (a) kalkulator di frontend dengan `tick_value × ticks` vs (b) satu sumber di worker `order_calc_profit`. Dipilih (b): antarmuka kecil (`/api/calc`), kebijakan konversi mata uang tersembunyi di terminal. Red flag "two ways to do one task" dihindari dengan menjadikan cockpit dan panel sama-sama memakai pembatas di `api.calc` (R3); cockpit tetap memakai `floor_step` yang sama (satu fungsi).
- Garis draf terpisah dari `tradeLines` (posisi nyata) agar menggeser draf tidak pernah menyentuh jalur modifikasi order (R4 risiko).
- Kegagalan nyata per jalur: worker DEGRADED saat calc → 503, panel tampil "tidak bisa dihitung" dan lot tidak diubah; endpoint deals untuk akun terhapus → 404, tombol nonaktif.
- Temuan: F1, F2 (sudah diputuskan R2, R3). Dispositions: F1 accepted (D2), F2 accepted (D3).

### Section 2: Kualitas kode
- F3 accepted (D4). F4: `useReplay` harus mengekspos `cursorTime` (wajib untuk D14, masuk T14B-2). F5: garis draf nonaktif saat alat gambar aktif (masuk T14A-3).
- Tidak ada ekstraksi kode bersama baru selain memakai ulang `floor_step` (sudah ada di `api.py`).

### Section 3: Tes (diagram cakupan)
```
CODE PATHS                                         USER FLOWS
[+] worker.calc_risk                               [+] Lot dari risiko
  ├── [★★ TESTED] volume / risk_pct (ada)            ├── [GAP] mode uang + basis equity
  ├── [GAP] risk_money, basis equity                 ├── [GAP] sakelar otomatis: tidak berubah per tick
  └── [GAP] loss_per_lot di respons                  └── [GAP] konfirmasi hitung ulang, lot tetap
[+] api.calc                                       [+] Garis draf
  ├── [GAP] inf/NaN/bool ditolak (R2)                ├── [GAP] geser → isian berubah, tanpa sendCommand
  ├── [GAP] potong max_lot + capped_by (R3)          └── [GAP] hilang saat replay / alat gambar aktif
  └── [GAP] properti risiko aktual ≤ target        [+] Replay trade
[+] journal                                          ├── [GAP] TF dari durasi, start = open − 100 bar
  ├── [GAP] migrasi initial_tp idempoten             ├── [GAP] exit tersembunyi sebelum kursor lewat
  ├── [GAP] TP commands > history > null             ├── [GAP] akun terhapus → tombol nonaktif
  └── [GAP] endpoint deals 404 / partial close       └── [GAP] [→E2E] uji nyata demo 2 trade (QA)
COVERAGE rencana: semua GAP di atas menjadi kriteria selesai tugas t14*.
```
Regresi yang dijaga (IRON RULE): mode `volume` dan `risk_pct` lama dengan respons sama + field baru opsional; cockpit tetap lulus tes lamanya.

### Section 4: Performa
- Lot otomatis: 1 panggilan `/api/calc` per perubahan isian (debounce 400 ms), bukan per tick. Endpoint deals memakai indeks `journal_deals_pos`. Tidak ada temuan.

### Implementation Tasks
- [ ] T14A-1 (P1) backend calc: risk_money, basis, isfinite, potong max_lot, loss_per_lot, capped_by — `docs/tasks/t14a-1-calc-backend.md`
- [ ] T14A-2 (P1) panel risiko — `docs/tasks/t14a-2-panel-risiko.md`
- [ ] T14A-3 (P1) garis draf — `docs/tasks/t14a-3-garis-draf.md`
- [ ] T14B-1 (P1) jurnal TP + deals — `docs/tasks/t14b-1-jurnal-tp-deals.md`
- [ ] T14B-2 (P1) replay trade UI — `docs/tasks/t14b-2-replay-trade-ui.md`
- [ ] T14-QA (P1) uji akhir + dokumen — `docs/tasks/t14-qa.md`

Paralelisasi: Sequential implementation (aturan satu penulis kode); urutan A1 → B1 → A2 → A3 → B2 → QA.

Approval readiness: PASS (R1-R4 dijawab D1-D4; P1, P2, P4 dijawab; P3 default otomatis karena tanpa preferensi).

NOT in scope: lihat §8. What already exists: lihat §2. Failure modes: 0 critical gap (semua jalur gagal punya pesan yang terlihat).

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (disabled) | Independent 2nd opinion | 0 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | issues_open (semua diputuskan) | 5 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled oleh konfigurasi proyek.
- **VERDICT:** ENG review selesai; semua temuan punya keputusan dan masuk tugas. Siap dibangun setelah pengguna menyetujui.

NO UNRESOLVED DECISIONS
