# Tahap 12: Lacak perubahan SL/TP selama posisi terbuka

Status: **Direview (`/plan-eng-review` 2026-11-16), keputusan R1-R2 dan P1-P2 dijawab pengguna. Menunggu persetujuan mulai membangun.**
Perancang: Opus (koordinator) · Pelaksana: Sonnet per file tugas `docs/tasks/t15*.md`.
Tanggal: 2026-11-16.

## 1. Tujuan

Jurnal mencatat **setiap perubahan SL dan TP** sebuah posisi selama posisi masih terbuka, dari sumber mana pun: panel TradeDesk, bot, terminal MT5 di PC, aplikasi MT5 di HP, EA, atau trailing stop terminal. Hasilnya terlihat di tiga tempat:

1. **Detail trade Jurnal:** daftar "Riwayat SL/TP" (waktu, SL lama → baru, TP lama → baru, sumber).
2. **Replay trade ini (Tahap 11):** garis SL/TP menjadi **garis bertangga** yang berubah pada waktu perubahan, bukan garis datar dari SL awal saja.
3. **Statistik ringan:** tanda per trade "SL dilebarkan" (SL dipindah menjauhi harga, risiko bertambah) dan "SL ke impas/untung", bisa difilter.

Fitur ini baca-saja terhadap broker. **Tidak ada jalur order baru, tidak ada panggilan order ke MT5.**

## 2. Yang sudah ada (jangan dibangun ulang)

| Bagian | Lokasi | Catatan |
|---|---|---|
| Snapshot posisi | `worker.py` `_position` (sekitar :570) | Tiap poll worker mengirim `Positions` berisi `ticket, sl, tp, price_open, time_ms, magic, comment` bila ada yang berubah. Karena `profit` ikut, event ini datang hampir tiap tick. |
| Jalur event | `api.py` `on_event` (sekitar :192) | Sudah menyimpan `snapshots[("positions", acc)]` dan memakai selisih snapshot untuk memicu sinkron jurnal (T13B-1). Titik pasang yang wajar. |
| Perintah modify | `orders.py` kind `modify_sltp`, tabel `commands` | Perintah TradeDesk/bot tercatat lengkap dengan `client_id`, waktu, sl/tp. Bot dikenali lewat `bot_of(client_id)`. |
| Jurnal | `journal.py` | `journal_trades` kunci `(account_id, position_id, seq)`, `initial_sl/sl_source`, `initial_tp/tp_source`, `open_ms/close_ms`. `delete_for_account` dipanggil saat akun dihapus. |
| Replay trade | `frontend/src/replay/ReplayTradeMarks.tsx`, `replayTrade.ts` | Segmen SL/TP datar dari entry ke exit terakhir. |

Catatan MT5: riwayat broker (`history_orders_get`/`history_deals_get`) **tidak** menyimpan modifikasi SL/TP (TRADE_ACTION_SLTP bukan order/deal). Jadi satu-satunya sumber adalah **pengamatan snapshot oleh server kita**. Akibatnya perubahan saat server mati tidak bisa diketahui waktunya (lihat D4).

## 3. Keputusan (usulan, direview di `/plan-eng-review`)

- **D1. Sumber data: selisih snapshot posisi di supervisor/API**, bukan polling baru di worker. Pelacak `SltpTracker` di `backend/tradedesk/sltp.py` menerima tiap event `positions`, membandingkan `sl/tp` per `ticket` dengan nilai terakhir di memori, dan hanya menulis ke DB bila ada perubahan. Biaya per event = satu dict lookup per posisi; tulis DB hanya saat SL/TP benar-benar berubah.
- **D2. Tabel baru `journal_sltp`** (di DB jurnal yang sama, ikut backup): `id, account_id, position_id, time_ms, sl, tp, prev_sl, prev_tp, source, client_id, exact`. `position_id` = **`identifier` posisi** (R2: worker `_position` menambah field `identifier` = `p.identifier`, fallback ke `ticket`), sama dengan `position_id` di deal jurnal. Indeks `(account_id, position_id, time_ms)`. Nilai `0` dari MT5 disimpan sebagai `NULL` (tanpa SL/TP).
- **D3. Baris pertama = baseline.** Saat posisi pertama kali terlihat, simpan baris `source="awal"` dengan SL/TP saat itu. `exact=1` hanya bila posisi terlihat ≤ 10 dtk setelah `time_ms` buka; selain itu `exact=0`. **[R1] Baseline hanya mengisi `initial_sl/tp` bila `exact=1`** (urutan: commands > history order > baseline exact > null). Baseline tidak pasti tetap tampil di riwayat dengan tanda, tetapi tidak dipakai untuk R.
- **D4. Server mati / restart.** Saat start, nilai terakhir dimuat dari baris terakhir per posisi terbuka. Bila snapshot pertama berbeda, simpan baris dengan `exact=0` dan `source="terdeteksi saat start"`; waktu = waktu deteksi. UI menandai "waktu tidak pasti (server mati)". Posisi yang dibuka dan ditutup selama server mati tidak punya riwayat (hanya SL/TP awal dari commands/history seperti sekarang).
- **D5. Atribusi sumber.** Perubahan dicocokkan ke perintah `modify_sltp` di tabel `commands` untuk ticket yang sama, status sukses, dalam jendela 10 dtk sebelum pengamatan, dengan sl/tp sama (toleransi setengah `point`): `source="tradedesk"` atau `"bot"` (+ `client_id`). Selain itu `source="luar"` (terminal, HP MT5, EA, trailing stop terminal; MT5 tidak memberi tahu yang mana).
- **D6. Trailing stop / perubahan beruntun.** Semua perubahan disimpan, tetapi dibatasi **maks 500 baris per posisi**; setelahnya hanya baris terakhir yang ditimpa (`exact` tetap) dan detail trade menulis "riwayat dipadatkan". Alasan: trailing stop terminal bisa mengubah SL ratusan kali per hari.
- **D7. Pemetaan ke trade.** Detail trade mengambil baris `position_id` yang sama dengan `open_ms <= time_ms <= close_ms` (untuk netting/INOUT dengan `seq` berbeda). Endpoint baca-saja `GET /api/journal/trades/{acc}/{pos}/sltp?seq=` (pola `_journal_trade`, 404 bila trade tidak ada).
- **D8. Tanda disiplin (dihitung, bukan disimpan).** Saat membangun trade: `sl_widened` = ada perubahan SL yang menjauh dari `open_price` dibanding SL sebelumnya (BUY: SL turun; SELL: SL naik) atau SL dihapus; `sl_to_be` = SL pernah ≥ open (BUY) / ≤ open (SELL). Dua filter baru di Jurnal + jumlahnya di statistik. Aplikasi hanya menunjukkan fakta, tidak memberi saran.
- **D9. R-multiple tetap memakai SL awal** (definisi standar). Tidak berubah.
- **D10. Replay trade:** `ReplayTradeMarks` menggambar SL/TP sebagai segmen per rentang waktu antar perubahan; perubahan setelah `cursorTime` disembunyikan (konsisten dengan P2 Tahap 11: tidak membocorkan masa depan).
- **D11. Pending order** (SL/TP di order tertunda sebelum terisi) **di luar lingkup**; SL/TP saat terisi menjadi baseline posisi.

## 4. Risiko

| Risiko | Dampak | Penangkal |
|---|---|---|
| Event `positions` sangat sering | CPU/IO naik | Bandingkan di memori, tulis hanya saat berubah; tes beban 1000 event tanpa perubahan = 0 tulis. |
| Snapshot sementara kosong/gagal (worker DEGRADED) | Posisi dianggap hilang lalu muncul lagi → baseline ganda | Hanya proses snapshot dari worker HEALTHY; posisi yang muncul lagi dengan nilai sama tidak menulis baris. |
| Atribusi salah (dua modify berdekatan) | Sumber keliru | Cocokkan nilai sl/tp, bukan hanya waktu; sisanya "luar". |
| Akun dihapus | Data yatim | `delete_for_account` ikut menghapus `journal_sltp`. |
| Netting (satu position_id banyak seq) | Riwayat tertukar antar trade | Saring dengan rentang `open_ms..close_ms` (D7), tes khusus. |

## 5. Rencana tes

- pytest `sltp.py`: baseline, perubahan SL saja/TP saja/keduanya, 0 → NULL, tanpa perubahan = tanpa tulis, restart dengan nilai beda (`exact=0`), snapshot dari worker tidak sehat diabaikan, batas 500 baris, atribusi tradedesk/bot/luar dengan toleransi point.
- pytest jurnal: `sl_widened`/`sl_to_be` BUY dan SELL, SL dihapus, netting rentang waktu, endpoint 404, hapus akun, baseline mengisi `initial_sl` bila sumber lain kosong.
- Vitest: daftar riwayat di TradeDetail (termasuk tanda waktu tidak pasti), filter baru, segmen bertangga di replay + perubahan masa depan tersembunyi.
- Uji nyata akun **demo**: buka 0,01 lot, ubah SL dari panel TradeDesk, dari terminal MT5 PC, dan dari aplikasi MT5 HP; matikan server, ubah SL, nyalakan lagi; tutup posisi; cek riwayat, sumber, tanda, replay.

## 6. Pecahan tugas (file `docs/tasks/`)

| File | Isi | Bergantung |
|---|---|---|
| `t15a-1-sltp-tracker.md` | `sltp.py`, tabel + migrasi, field `identifier` di worker (R2), pasang di `on_event`, atribusi, restart, batas, tes | — |
| `t15a-2-jurnal-sltp.md` | baseline ke `initial_sl/tp`, `sl_widened/sl_to_be`, filter, endpoint, hapus akun, tes | A1 |
| `t15b-1-ui-riwayat.md` | Riwayat di TradeDetail, filter + statistik, tipe `api.ts`, tes | A2 |
| `t15b-2-replay-bertangga.md` | Segmen SL/TP bertangga di `ReplayTradeMarks`, tes | A2 |
| `t15-qa.md` | Uji DB uji + demo nyata, panduan pengguna + PDF, CLAUDE.md, TODOS | semua |

Review Opus: `/review` untuk A1 (menyentuh jalur event trading di `api.py`).

## 7. Di luar lingkup

- SL/TP pada pending order sebelum terisi (D11).
- Batas rugi harian / disiplin otomatis (kandidat tahap lain).
- Membedakan terminal PC vs HP vs EA untuk sumber "luar" (MT5 tidak menyediakan).
- Mengubah definisi R-multiple.

## 8. Pertanyaan terbuka untuk pengguna

- **P1.** Tanda disiplin D8 ikut dibangun? **[Dijawab: ya, bangun.]**
- **P2.** Batas trailing stop? **[Dijawab: maks 500 baris per posisi.]**

## 9. Laporan `/plan-eng-review` (2026-11-16)

**Scope Challenge:** 1 modul baru (`sltp.py`), sekitar 9 file diubah (worker, api, journal, TradeDetail, JournalPage/filter, ReplayTradeMarks, replayTrade, api.ts, tes). Ada di batas gerbang kompleksitas. Susunan dipertahankan, karena tracker adalah satu-satunya pemilik state baru dan sisanya hanya pembaca. Tidak ada yang sudah dibangun sebelumnya: `git log` tidak menunjukkan pelacakan SL/TP, dan TODOS Tahap 11 mencatatnya sebagai sisa. Riwayat broker MT5 tidak menyimpan modifikasi SLTP, jadi pengamatan snapshot adalah satu-satunya jalur. Hasil: scope diterima apa adanya.

**Arsitektur:** dua bentuk dibandingkan.
- (a) Tracker di proses API, memakai event `positions` yang sudah ada.
- (b) Diff di worker, dengan event baru `SltpChanged`.

Dipilih (a). Alasannya, worker tetap hanya urusan MT5, state ada di satu pemilik, dan tidak ada protokol baru. Satu-satunya biaya adalah penambahan field `identifier`. Tidak ada red flag tersisa setelah R2. Kegagalan nyata yang ditangani: snapshot kosong sementara (D4 + tes), server mati (D4, `exact=0`), dan atribusi bentrok (D5, cocok nilai).

**Temuan:**
- F1 [CRITICAL] (9/10) `journal.py:296` `rebuild_positions`: baseline snapshot sebagai SL awal bisa salah untuk posisi yang dibuka sebelum server menyala, sehingga R salah tanpa tanda. Diputuskan **R1**.
- F2 [INFORMATIONAL] (7/10) `worker.py:572` `_position` mengirim `ticket` tanpa `identifier`, padahal kunci jurnal adalah `position_id` dari deal. Diputuskan **R2**.
- F3 [INFORMATIONAL] (8/10) `api.py:197`: tracker dipasang di jalur event panas (event positions hampir tiap tick). Penangkal sudah ada di D1 (bandingkan di memori, tulis hanya saat berubah). Tes "1000 event tanpa perubahan = 0 tulis" wajib di T15A-1.
- F4 [INFORMATIONAL] (7/10) D8 dan SL yang baru dipasang belakangan (null ke nilai) tidak boleh dihitung "dilebarkan". Hanya nilai ke nilai yang menjauh dari open, atau nilai ke null, yang dihitung. Ditambahkan ke tes T15A-2.

**Tes:** rencana §5 menutup semua cabang tracker (baseline exact/tidak, ubah SL/TP/keduanya, 0 menjadi NULL, restart beda, snapshot kosong, batas 500, atribusi 3 sumber), jurnal (tanda BUY/SELL, F4, netting, 404, hapus akun, R1), dan UI (riwayat, filter, tangga replay, masa depan tersembunyi). Regresi wajib: tes jurnal dan replay trade Tahap 11 tetap lulus, dan R tidak berubah untuk trade yang sudah punya SL dari commands/history.

**Performa:** tulis DB hanya saat SL/TP berubah. Paling banyak 500 baris per posisi. Query per trade memakai indeks `(account_id, position_id, time_ms)`.

**Outside voice:** codex dimatikan oleh konfigurasi proyek.

## Decision ledger

### R1: baseline sebagai SL awal
Finding: F1. State: approved. Actual answer: "Hanya bila dekat open" (2026-11-16). Accepted scope: D3 sesuai teks di atas, dengan tes exact dan tidak exact.

### R2: kunci posisi identifier
Finding: F2. State: approved. Actual answer: "Tambah identifier" (2026-11-16). Accepted scope: field `identifier` di `_position` + fake_mt5 + tes, dan tracker memakai field itu.

### P1 / P2
P1: tanda disiplin dibangun. P2: maks 500 baris per posisi. Keduanya disetujui pengguna 2026-11-16.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (disabled) | Independent 2nd opinion | 0 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | issues_open (semua diputuskan) | 4 issues, 1 critical diputuskan |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled oleh konfigurasi proyek.
- **VERDICT:** ENG review selesai; semua temuan punya keputusan. Siap dibangun setelah pengguna menyetujui.

NO UNRESOLVED DECISIONS
