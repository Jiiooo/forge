# Rencana Tahap 2 — Trading manual

Status: REVIEWED (/plan-eng-review 2026-10-17, laporan di akhir file)
Dasar: docs/designs/tradedesk-foundation.md (desain APPROVED, "Pengaman wajib" 3, 4, 6, 7; tabel tahapan otoritatif), catatan reviewer R3-3..R3-7 dan R3-13 (TODOS.md), hasil Tahap 1b (commit 3662855, e32be8a), mockup/index.html (panel order, tab Posisi/Order/Riwayat/Jurnal).

## Tujuan
Order manual bisa dikirim ke akun **demo** dari PC dan HP dengan aman, dan statusnya selalu jujur, termasuk saat worker atau terminal mati di tengah pengiriman:
- panel order dengan pemilih akun: Market, Limit, Stop; lot; SL/TP; SELL/BUY;
- daftar posisi, pending order, riwayat, dan jurnal perintah dengan P/L realtime;
- tutup posisi (sebagian/semua), ubah SL/TP, ubah/batalkan pending order;
- garis entry/SL/TP di chart yang bisa digeser dengan konfirmasi;
- siklus hidup perintah + rekonsiliasi sesuai desain;
- akun selain demo diblokir di server.

**Belum termasuk:** alat Long/Short di chart (Tahap 3, spike alat), membuka akun real (`TRADEDESK_ALLOW_REAL` + flag per akun + konfirmasi password; dibahas setelah Tahap 2 lulus di demo), kirim satu ide ke banyak akun dan risk cockpit (Tahap 5), alert (Tahap 4).

## Hasil Tahap 1b yang dipakai ulang
- Worker per akun, supervisor dengan state machine dan restart, `request()` dengan req_id/future, Registry SQLite, login + sesi, WS dengan cek Origin, coalescing quote.
- Frontend: Topbar (pemilih akun, badge DEMO/REAL), LiveChart (KLineChart v10), Watchlist, StatusPanel (dipindah ke tab "Akun" di panel bawah), MobileNav.

## Keputusan yang diusulkan

### 1. Tabel `commands` dan siapa yang menulis
Satu tabel untuk semua perintah yang mengubah akun:

```
commands(
  client_id TEXT PRIMARY KEY,          -- 8 karakter acak [a-z0-9], dibuat browser (idempotensi)
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- open | close | modify_sltp | modify_pending | cancel_pending
  request TEXT NOT NULL,               -- JSON: symbol, side, type, volume, price, sl, tp, ticket, deviation
  status TEXT NOT NULL,                -- QUEUED | SENDING | FILLED | PLACED | DONE | REJECTED | NOT_EXECUTED | UNKNOWN
  created_at INTEGER NOT NULL,         -- UTC ms
  expires_at INTEGER NOT NULL,         -- created_at + 10 dtk; QUEUED lewat batas ini tidak pernah dikirim
  send_started_at INTEGER,             -- ditulis worker SEBELUM order_send
  finished_at INTEGER,
  retcode INTEGER, retcode_text TEXT, last_error TEXT,
  order_ticket INTEGER, deal_ticket INTEGER, position_ticket INTEGER,
  filled_volume REAL,                  -- partial fill (R3-7)
  candidates TEXT,                     -- JSON tiket kandidat dari rekonsiliasi langkah 3
  resolved_by TEXT                     -- 'worker' | 'reconcile' | 'user'
)
```

- `DONE` dipakai untuk perintah yang tidak membuat order baru (modify_sltp, modify_pending, cancel_pending). `FILLED`/`PLACED` untuk open dan close.
- **Worker menulis langsung ke SQLite** (koneksi sendiri, WAL + `busy_timeout` 5000 ms), hanya ke tabel `commands`, dan hanya lewat transisi bersyarat:
  - `UPDATE commands SET status='SENDING', send_started_at=? WHERE client_id=? AND status='QUEUED' AND expires_at>?`
  - Bila `rowcount = 0`, perintah sudah kedaluwarsa atau sudah ditandai NOT_EXECUTED oleh supervisor, sehingga **tidak dikirim**.
- Supervisor memakai transisi bersyarat yang sama dari sisi lain (`QUEUED → NOT_EXECUTED`). Perebutan antara keduanya diselesaikan oleh SQLite: hanya satu yang menang.
- Alternatif yang ditolak: worker meminta izin ke supervisor lewat antrian lalu menunggu ack. Cara ini menambah satu putaran antrian (~20–50 ms), dan jalur kegagalannya lebih banyak.

### 2. Siklus hidup (desain "Pengaman wajib" 4, lengkap dengan R3-3..R3-7)
- **Comment wajib (R3-3):** setiap `order_send` mengisi `comment = "td:" + client_id` (11 karakter; batas MT5 31 karakter). Broker boleh memotong atau mengganti comment, dan karena itu ada langkah rekonsiliasi 3.
- `order_send` mengembalikan hasil:
  - `DONE` (10009): `FILLED` (market/close) atau `PLACED` (pending), atau `DONE` untuk perintah modify/cancel;
  - `DONE_PARTIAL` (10010): `FILLED` dengan `filled_volume < volume` dan tanda "sebagian" di UI (R3-7);
  - `PLACED` (10008): `PLACED`;
  - retcode penolakan yang jelas (mis. 10004 requote, 10006 rejected, 10013 invalid request, 10014 invalid volume, 10015 invalid price, 10016 invalid stops, 10018 market closed, 10019 no money, 10027 autotrading disabled): `REJECTED`, plus teks alasan dalam Bahasa Indonesia;
  - retcode ambigu (10011 error, 10012 timeout, 10031 no connection) sama dengan `None`/exception di bawah.
- **Hasil ambigu** (`None`, exception, retcode ambigu): status tetap `SENDING`, lalu worker langsung menjalankan rekonsiliasi pada 1, 3, 10, dan 30 dtk. Bila tetap tidak cocok, status menjadi `UNKNOWN`.
- **Restart worker (R3-4):** sebelum worker baru diberi perintah, supervisor:
  1. menandai semua `QUEUED` milik akun itu menjadi `NOT_EXECUTED` (resolved_by = 'reconcile'); UI menampilkannya sebagai "Tidak terkirim";
  2. meminta worker baru merekonsiliasi semua `SENDING` milik akun itu.
  Perintah tidak pernah dikirim ulang otomatis.
- **Kedaluwarsa:** perintah `QUEUED` yang lewat `expires_at` (10 dtk) ditandai `NOT_EXECUTED` oleh supervisor. Worker yang sibuk tidak akan mengirim order basi.

### 3. Rekonsiliasi (desain + R3-6, R3-7)
Untuk setiap perintah `SENDING`, berurutan:
1. Tiket dari hasil `order_send` bila sempat tersimpan.
2. `comment == "td:<client_id>"` di `positions_get`, `orders_get`, `history_orders_get`, dan `history_deals_get`, rentang `send_started_at − 5 menit` sampai sekarang.
3. Cadangan (hanya usulan): simbol + arah sama, volume terisi ≤ volume diminta (R3-7), waktu dalam ±2 menit dari `send_started_at` dengan field waktu per jenis objek (R3-6):
   - deal: `time_msc`;
   - posisi: `time_msc` (waktu buka);
   - pending order: `time_setup_msc`.

   Kandidat yang sudah tertaut ke perintah TradeDesk lain, atau yang comment-nya menunjukkan asal lain, dikeluarkan.

Hasil:
- tepat satu cocok lewat langkah 1/2 → status final (resolved_by = 'reconcile');
- selain itu → `UNKNOWN`, `candidates` diisi.
- Untuk `modify_sltp`/`modify_pending`/`cancel_pending`, rekonsiliasi cukup membaca keadaan sekarang. Bila SL/TP/harga sudah sama dengan permintaan atau order sudah hilang, status menjadi `DONE`; bila belum, `UNKNOWN`.

**Tombol pengguna (R3-5)** pada perintah `UNKNOWN`:
- "Sudah tereksekusi": pengguna memilih satu tiket dari `candidates` (atau mengetik tiket), lalu status menjadi `FILLED`/`PLACED`/`DONE` dengan resolved_by = 'user'.
- "Tidak tereksekusi": status menjadi `NOT_EXECUTED` dengan resolved_by = 'user'.
- Keputusan tercatat di jurnal. Kirim ulang dinonaktifkan selama ada `SENDING`/`UNKNOWN` untuk simbol + akun yang sama.

### 4. Blokir akun selain demo (desain "Pengaman wajib" 3)
- Dua lapis:
  - supervisor menolak (HTTP 403) bila `trade_mode` terakhir dari heartbeat bukan `demo` atau belum diketahui;
  - worker memeriksa ulang `account_info().trade_mode` tepat sebelum `order_send` dan menolak tanpa memanggilnya.
- `contest` juga diblokir.
- Tahap 2 **tidak** membangun jalur pembukaan akun real. `TRADEDESK_ALLOW_REAL` belum dibaca sama sekali.
- Badge REAL merah besar di topbar dan panel order sudah ada dari 1b; panel order akun non-demo menampilkan "Order diblokir untuk akun ini".

### 5. Data akun, posisi, dan order (worker → browser)
- Worker membaca `account_info`, `positions_get`, dan `orders_get` setiap 500 ms, lalu mengirim snapshot hanya bila berubah:
  - event `Account`: balance, equity, margin, free margin, margin level, currency, leverage;
  - event `Positions`: daftar penuh;
  - event `Orders`: daftar penuh.
- Profit posisi berubah setiap tick, jadi WS menggabungkan snapshot `positions`/`account` maksimal 2 kali per detik per akun per klien (pola sama dengan coalescing quote).
- `GET /api/history` memanggil `history_deals_get` lewat `request()` (bawaan: hari ini; maksimal 90 hari).
- Semua waktu dalam UTC ms, memakai offset server yang sudah ada.

### 6. Perhitungan di panel order
- `GET /api/symbol-info`: `digits`, `point`, `trade_contract_size`, `trade_tick_value`, `trade_tick_size`, `volume_min/max/step`, `trade_stops_level`, `trade_freeze_level`, `filling_mode`, `trade_mode`. Nilai ini selalu dibaca langsung dari akun yang bersangkutan (aturan desain), dengan cache 60 dtk.
- Validasi di browser dan diulang di server:
  - lot dibulatkan ke `volume_step`, dalam rentang min/max;
  - SL/TP di sisi yang benar dan berjarak ≥ `stops_level`;
  - harga Limit/Stop di sisi yang benar terhadap harga sekarang.
- Panel menampilkan risiko $ dan % saldo untuk SL yang diisi, dihitung dengan `order_calc_profit` di worker (lebih tepat daripada tick_value untuk simbol silang). Ada juga mode "lot dari % risiko".
- Filling mode dipilih dari `filling_mode` simbol (FOK → IOC → RETURN). Slippage (`deviation`) bawaan 10 point dan bisa diatur.
- **Batas lot per akun** (pengaturan; bawaan 1,00 lot per order) dicek di server.

### 7. Konfirmasi dan pengaman UI
- Dialog konfirmasi sebelum setiap order baru dan sebelum tutup posisi. Isinya akun (+ badge DEMO), simbol, arah, lot, harga, SL/TP, dan risiko $.
- Opsi "one-click trading" hanya untuk akun demo, bawaan mati, disimpan per akun.
- Tombol kirim terkunci sampai respons diterima (tanpa kirim ganda). Bila POST ulang karena jaringan, `client_id` yang sama dipakai, sehingga server mengembalikan perintah yang sudah ada (idempotensi).
- **CSRF:** semua route yang mengubah akun mewajibkan header `X-TradeDesk: 1` dan `Content-Type: application/json`, selain cookie SameSite=Strict yang sudah ada.

### 8. Garis di chart dan geser-untuk-ubah (desain "Pengaman wajib" 7 + R3-13)
- Overlay KLineChart kustom (`registerOverlay`) berupa garis harga dengan label "BUY 0.10 @ 2345.10 / P/L", untuk:
  - posisi: entry (abu-abu, **tidak bisa digeser**, R3-13), SL (merah), TP (hijau);
  - pending order: entry (bisa digeser), SL, TP.
- Garis hanya bisa digeser setelah dipilih (PC: klik; HP: tekan lama 500 ms).
- Setelah dilepas, muncul chip konfirmasi berisi harga baru dan P/L di level itu, dengan tombol ✓ / ✕. Tanpa ✓ dalam 10 dtk, garis kembali.
- Satu konfirmasi menghasilkan satu perintah `modify_sltp`/`modify_pending`. Bila ditolak, garis kembali dan alasannya ditampilkan.
- Garis SL/TP baru juga bisa ditambah dari menu posisi ("Tambah SL", "Tambah TP"); garisnya muncul di harga ± 1 × ATR, lalu dikonfirmasi dengan cara yang sama.

### 9. Panel bawah dan HP
- Tab:
  - **Posisi:** simbol, arah, lot, harga buka, harga sekarang, SL, TP, swap, P/L, serta tombol ✕ tutup dan tutup sebagian (dialog lot);
  - **Order:** pending order, dengan tombol ubah dan batal;
  - **Riwayat:** deal dalam rentang tanggal;
  - **Jurnal:** semua perintah TradeDesk dengan status. `UNKNOWN` tampil di atas dengan teks desain dan tombol konfirmasi;
  - **Akun:** StatusPanel dari 1b.
- Baris ringkasan akun: balance, equity, margin, free margin, dan P/L mengambang.
- HP: panel order menjadi lembar bawah (tombol SELL/BUY di bawah chart). Tab bawah di HP: Chart, Watchlist, Trade (posisi/order), Akun.

## API baru (semua di bawah /api, wajib sesi; yang mengubah akun juga wajib header `X-TradeDesk: 1`)
| Metode | Path | Fungsi |
|---|---|---|
| GET | /api/symbol-info?account_id&symbol | spesifikasi trading simbol |
| POST | /api/calc | risiko $ / lot dari % risiko (`order_calc_profit`, `order_calc_margin`) |
| POST | /api/commands | buat perintah (open, close, modify_sltp, modify_pending, cancel_pending); body membawa `client_id` |
| GET | /api/commands?account_id&limit | jurnal perintah |
| POST | /api/commands/{client_id}/resolve | tombol pengguna untuk UNKNOWN: `{executed: bool, ticket?}` |
| GET | /api/positions?account_id, /api/orders?account_id | snapshot terakhir (juga lewat WS) |
| GET | /api/history?account_id&from&to | riwayat deal |
| GET/PUT | /api/trade-settings/{account_id} | batas lot, deviation, one-click (demo saja) |
| WS | /api/ws | + `account`, `positions`, `orders`, `command` |

## Struktur file
```
backend/tradedesk/
  commands.py    (baru: tabel commands, transisi bersyarat, validasi request, mapping retcode → status/teks)
  trading.py     (baru, dipakai worker: build request order_send, filling mode, rekonsiliasi)
  protocol.py    (+ ExecuteCommand, Reconcile, AccountSnapshot, Positions, Orders, CommandUpdate, CalcRequest, GetHistory)
  mt5gw.py       (+ order_send, order_check, order_calc_profit/margin, positions_get, orders_get,
                    history_orders_get, history_deals_get, symbol_info)
  worker.py      (+ eksekusi perintah, snapshot akun 500 ms, koneksi SQLite untuk commands)
  supervisor.py  (+ blokir non-demo, NOT_EXECUTED saat restart/kedaluwarsa, Reconcile setelah start)
  api.py         (+ route trading, header CSRF, event WS baru)
  registry.py    (WAL, + trade_settings)
backend/tests/
  fake_mt5.py (+ simulasi order_send: hasil, None, exception, timeout, partial, comment terpotong; posisi/order/riwayat)
  test_commands.py, test_trading_worker.py, test_reconcile.py, test_trade_api.py, test_real_block.py
frontend/src/
  trading/{OrderPanel,ConfirmDialog,PositionsTab,OrdersTab,HistoryTab,JournalTab,AccountSummary}.tsx
  chart/tradeLines.ts (overlay + drag + chip konfirmasi)
  api.ts (+ trading), store.ts (+ trade settings)
```

## Tes yang direncanakan
- `test_commands.py`:
  - transisi bersyarat QUEUED→SENDING vs QUEUED→NOT_EXECUTED (hanya satu menang);
  - kedaluwarsa;
  - idempotensi `client_id`;
  - mapping retcode.
- `test_trading_worker.py`:
  - comment `td:<id>` selalu terisi;
  - DONE / PARTIAL / PLACED / REJECTED;
  - `None` / exception / timeout → tetap SENDING lalu rekonsiliasi;
  - filling mode dipilih dari simbol;
  - worker menolak `trade_mode` non-demo tanpa memanggil `order_send`.
- `test_reconcile.py`:
  - langkah 1, 2, dan 3 (usulan saja);
  - kandidat yang sudah tertaut dikeluarkan;
  - comment terpotong;
  - partial;
  - field waktu per jenis objek;
  - modify/cancel lewat keadaan sekarang;
  - lebih dari satu kandidat → UNKNOWN.
- `test_supervisor.py` (+):
  - restart menandai QUEUED → NOT_EXECUTED lalu mengirim Reconcile;
  - tidak pernah kirim ulang.
- `test_trade_api.py`:
  - 401 tanpa sesi;
  - 403 tanpa header CSRF;
  - 403 akun non-demo / trade_mode belum diketahui;
  - validasi lot/SL/TP;
  - batas lot;
  - resolve hanya untuk UNKNOWN.
- Frontend (Vitest):
  - OrderPanel: pembulatan lot, sisi SL/TP, lot dari % risiko, tombol terkunci saat kirim;
  - ConfirmDialog;
  - PositionsTab: tutup sebagian;
  - JournalTab: tombol UNKNOWN;
  - chip konfirmasi garis: ✓ mengirim satu modify, ✕/10 dtk mengembalikan garis, entry posisi tidak bisa digeser.
- **Uji nyata di akun demo** (skrip `scripts/tahap2_check.py` + manual di browser PC dan HP):
  - market BUY/SELL 0.01;
  - ubah SL/TP lewat geser;
  - tutup sebagian lalu semua;
  - pasang Limit/Stop, geser entry, batalkan;
  - market tutup → REJECTED dengan alasan;
  - matikan proses worker setelah status SENDING (hook uji `TRADEDESK_TEST_CRASH_AFTER_SENDING=1`, hanya aktif di akun demo) → rekonsiliasi menemukan order lewat comment;
  - cek apakah Exness mempertahankan comment `td:`.

## Risiko
- Exness bisa mengganti comment order. Rekonsiliasi langkah 3 menjadi andalan, dan semua hasil langkah 3 butuh konfirmasi pengguna. Ini diuji nyata di awal implementasi.
- `order_send` memblokir loop worker (biasanya < 1 dtk, bisa sampai timeout). Selama itu tick akun tersebut tertunda; akun lain tidak terpengaruh.
- SQLite ditulis dua proses. WAL + transaksi pendek + busy_timeout cukup untuk volume order manual.
- Pemetaan simbol lintas-broker masih belum teruji (kedua akun demo dari Exness). Tahap 2 mengirim order dengan nama simbol broker milik akun itu sendiri, jadi peta tidak dipakai untuk order. Risiko ini dipindah menjadi syarat Tahap 5 (risk cockpit lintas akun). Butuh persetujuan karena desain menyebut "wajib diuji sebelum Tahap 2 dimulai".
- Uji beban 48 jam Tahap 1a masih ditunda atas permintaan pengguna.

---

# Eng Review — Tahap 2 (/plan-eng-review, 2026-10-17)

Target: docs/designs/tahap-2-plan.md. Rencana di atas tidak diubah; keputusan dicatat di bawah.

## Scope record
- feature answers: D1 = B "Tetap di Tahap 2". One-click trading demo tetap dibangun: bawaan mati, hanya akun demo, dan dites tidak bisa aktif di akun non-demo.
- structure: D2 = B "Smaller arrangement".
- accepted scope: fitur sesuai rencana di atas, dengan susunan:
  - backend: tradedesk/orders.py (menggantikan commands.py + trading.py), plus perubahan protocol, mt5gw, worker, supervisor, api, registry;
  - tes: test_orders, test_trading_worker, test_trade_api (termasuk blokir non-demo);
  - frontend: trading/{OrderPanel, ConfirmDialog, TradeTabs}.tsx + chart/tradeLines.ts.
- pending remedies: S1, S4, dan temuan Section 1–4 (diputuskan per pertanyaan).

Scope Challenge result: scope accepted as-is (susunan lebih ringkas, fitur tetap).

## Scope Challenge findings
- **S1** [P1] (confidence: 9/10) docs/designs/tradedesk-foundation.md:164
  - Kutipan: "pemetaan simbol lintas-broker dicatat sebagai **risiko belum teruji** dan wajib diuji sebelum Tahap 2 dimulai."
  - Bagian Risiko di rencana mengusulkan syarat ini dipindah ke Tahap 5, sehingga menyimpang dari keputusan desain yang disetujui.
  - Reviewer: plan-eng-review (Claude).
- **S2** [P2] (confidence: 9/10) rencana §6: "Filling mode dipilih dari `filling_mode` simbol (FOK → IOC → RETURN)".
  - Probe: paket MetaTrader5 5.0.6231 tidak mengekspor `SYMBOL_FILLING_FOK`/`SYMBOL_FILLING_IOC` (`getattr` → None). Yang tersedia: `ORDER_FILLING_FOK=0`, `IOC=1`, `RETURN=2`.
  - Koreksi faktual, perilaku tidak berubah: orders.py mendefinisikan bitmask sendiri (1 = FOK, 2 = IOC, 0 = hanya RETURN), dan RETURN tidak dipakai untuk eksekusi market.
  - Dicatat, tanpa pertanyaan.
- **S3** [P2] (confidence: 5/10) rencana §2: "batas MT5 31 karakter".
  - Angka ini belum terverifikasi; pencarian tidak menemukan sumber resmi.
  - Koreksi: tandai [unverified]. Uji nyata memanggil `order_check` dengan comment `td:<id>`, lalu membaca comment yang tersimpan di posisi/deal. Ini sudah tercakup di uji nyata rencana.
  - Dicatat, tanpa pertanyaan.
- **S4** [P1] (confidence: 8/10) rencana §3: "rentang `send_started_at − 5 menit` sampai sekarang" dan "±2 menit dari `send_started_at`".
  - `send_started_at` disimpan dalam UTC ms, sedangkan `history_orders_get`/`history_deals_get` memakai waktu server broker.
  - Offset bisa belum diketahui, misalnya saat akhir pekan.
  - Prior learning applied: mt5-times-are-server-time (confidence 8/10, from 2026-10-16).
  - Reviewer: plan-eng-review (Claude).

Reality rows:
REALITY: premise-table finding 6 klaim; 4 terverifikasi (fungsi order MT5 ada [probe], retcode 10008–10031 [probe], ORDER_FILLING_* [probe], SYMBOL_FILLING_* tidak ada [probe]); unverified=2 (batas comment 31 karakter, Exness mempertahankan comment) docs/designs/tahap-2-plan.md:44
REALITY: already-done pass tidak ada kode order; git log tradedesk/ hanya 7c9d4b0, 0542c4e, 3662855; tidak ada revert backend/tradedesk/worker.py:109
REALITY: surface-check finding fungsi order MT5 yang disebut rencana ada; SYMBOL_FILLING_* tidak ada (S2) docs/designs/tahap-2-plan.md:82
REALITY: binding-decisions finding desain mewajibkan uji pemetaan lintas-broker sebelum Tahap 2 (S1); keputusan 1b dihormati docs/designs/tradedesk-foundation.md:164
REALITY: numbers finding semua angka rencana [estimated], belum ada yang diukur: kedaluwarsa 10 dtk [estimated] docs/designs/tahap-2-plan.md:34; rekonsiliasi 1/3/10/30 dtk [estimated] docs/designs/tahap-2-plan.md:60; snapshot tiap 500 ms [estimated] docs/designs/tahap-2-plan.md:97; coalescing 2/dtk [estimated] docs/designs/tahap-2-plan.md:101; deviation 10 point [estimated] docs/designs/tahap-2-plan.md:112; batas lot 1,00 [estimated] docs/designs/tahap-2-plan.md:113
REALITY: deferred-asks pass isi Tahap 2 di tabel tahapan tercakup; Long/Short ke Tahap 3; buka akun real setelah Tahap 2 lulus docs/designs/tradedesk-foundation.md:134
REALITY: pr-count pass tidak ada .gstack/ship-policy.json; bawaan 1 PR per gelombang docs/designs/tahap-2-plan.md:1
REALITY: transaction-semantics finding dua proses menulis SQLite: kedua koneksi perlu WAL + timeout; transisi bersyarat satu pernyataan UPDATE aman; Registry sekarang satu koneksi tanpa WAL backend/tradedesk/registry.py:68

Search (WebSearch; Aside tidak tersedia):
- [Layer 1] SQLite WAL:
  - penulis tetap diserialkan satu per satu;
  - timeout diatur per koneksi (bawaan Python 5 dtk);
  - transaksi tulis harus pendek, dan tidak boleh ada transaksi yang menggantung.

  Rencana memakai UPDATE bersyarat satu pernyataan, sesuai praktik ini.
- [Layer 1] `filling_mode` adalah bitmask (1 = FOK, 2 = IOC).

## Decision ledger

### R1: Syarat uji pemetaan simbol lintas-broker sebelum Tahap 2
Finding: S1, P1, confidence 9/10, docs/designs/tradedesk-foundation.md:164, reviewer: plan-eng-review (Claude)
Plan baseline: desain APPROVED berbunyi "wajib diuji sebelum Tahap 2 dimulai"; draf rencana Tahap 2 mengusulkan memindahkannya ke Tahap 5.
Runtime evidence:
- Kedua akun di backend/accounts.json adalah Exness (Exness-MT5Trial7, Exness-MT5Trial6).
- Ada 313 usulan peta tanpa ambigu, tetapi semuanya dalam satu broker.
- Order Tahap 2 memakai nama simbol broker milik akun itu sendiri (rencana §6), tidak lewat peta.
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| R1 kapan uji lintas-broker | wajib sebelum Tahap 2 (desain) | dipindah: wajib sebelum Tahap 5, desain + TODOS diperbarui | tetap: akun demo broker kedua dibuka dan uji lulus sebelum implementasi Tahap 2 |
| Order Tahap 2 memakai peta? | tidak (rencana §6) | tidak | tidak |
| R2 jendela waktu rekonsiliasi | pending | pending | pending |
Question D3:
D3 — Uji pemetaan simbol lintas-broker: sebelum Tahap 2 atau sebelum Tahap 5?
Project/branch/task: main, review rencana docs/designs/tahap-2-plan.md.
ELI10: Desain yang disetujui menyatakan bahwa pemetaan nama simbol antar-broker harus diuji dulu sebelum Tahap 2, karena kedua akun demo dari Exness. Contohnya EURUSDm di Exness vs EURUSD di broker lain. Ternyata Tahap 2 tidak memakai peta itu untuk order: setiap order dikirim dengan nama simbol milik akun itu sendiri. Peta baru penting di Tahap 5 (risk cockpit: satu ide ke banyak akun).
Stakes if we pick wrong:
- Kalau dipindah lalu terlupa, fitur lintas-akun di Tahap 5 bisa salah memetakan simbol.
- Kalau tetap, Tahap 2 tertahan sampai Anda membuka akun demo broker lain.
Recommendation: A because order Tahap 2 tidak memakai peta, jadi risikonya baru muncul di Tahap 5, dan syaratnya tetap tercatat.
Completeness: A=9/10, B=10/10
Pros / cons:
A) Pindah ke sebelum Tahap 5 (recommended)
  ✅ Tahap 2 bisa mulai sekarang dengan dua akun Exness yang sudah berjalan
  ✅ Syarat tetap ada: desain dan TODOS.md diperbarui menjadi "wajib diuji sebelum Tahap 5"
  ❌ Pemetaan lintas-broker lebih lama belum terbukti; masalah peta baru ketahuan menjelang Tahap 5
B) Tetap sebelum Tahap 2
  ✅ Mengikuti desain persis; pemetaan terbukti sejak awal dengan dua broker nyata
  ✅ Sekaligus menguji worker dengan terminal broker lain, bukan hanya Exness
  ❌ Anda harus membuka akun demo broker MT5 kedua dan memasang terminal portable ketiga dulu (human: ~1 jam / CC: ~15 menit untuk uji)
Net: memulai Tahap 2 sekarang, dengan uji lintas-broker yang tertunda tetapi tetap tercatat.
Header: Uji broker
Options:
A) Pindah ke sebelum Tahap 5 (recommended)
Syarat uji pemetaan lintas-broker dipindah menjadi "wajib sebelum Tahap 5". Dokumen desain (baris 164) dan TODOS.md diperbarui. Tahap 2 mulai dengan dua akun Exness; order tetap memakai nama simbol broker akun itu sendiri.
B) Tetap sebelum Tahap 2
Implementasi Tahap 2 menunggu sampai Anda membuka akun demo broker MT5 kedua dan uji pemetaan lintas-broker lulus. Desain tidak berubah.

State: approved
Actual answer: A) Pindah ke sebelum Tahap 5 (recommended), jawaban D3, 2026-10-17
Accepted scope: Syarat uji pemetaan lintas-broker menjadi "wajib sebelum Tahap 5". Kalimat di docs/designs/tradedesk-foundation.md:164 dan TODOS.md diperbarui. Tahap 2 mulai dengan dua akun Exness; order memakai nama simbol broker akun itu sendiri.
History: none

### R2: Jendela waktu rekonsiliasi dan offset server
Finding: S4, P1, confidence 8/10, docs/designs/tahap-2-plan.md §3 ("rentang `send_started_at − 5 menit` sampai sekarang", "±2 menit dari `send_started_at`"), reviewer: plan-eng-review (Claude)
Plan baseline: rencana tidak menyebut konversi waktu. Rentang dihitung dari `send_started_at` (UTC ms).
Runtime evidence: worker.py sudah punya `to_utc_ms` dan `offset_known`; nilai offset terakhir disimpan di registry (`accounts.offset_s`). `history_*_get` menerima waktu server (prior learning mt5-times-are-server-time). Saat start tanpa offset tersimpan dan pasar tutup, `offset_known` = false.
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Konversi rentang history ke waktu server | tidak disebut | ya, pakai offset_s | ya, pakai offset_s |
| Waktu kandidat dibandingkan dalam UTC | tidak disebut | ya | ya |
| Offset belum diketahui | tidak disebut | order boleh; rentang pencarian diperlebar ±14 jam; langkah 3 (cocok waktu) dilewati → hasil non-comment jadi UNKNOWN | order baru ditolak (409 "offset server belum terdeteksi") sampai offset diketahui |
| R1 uji lintas-broker | approved D3 | sebelum Tahap 5 | sebelum Tahap 5 |
Question D4:
D4 — Bagaimana rekonsiliasi menangani jam server broker?
Project/branch/task: main, review rencana docs/designs/tahap-2-plan.md.
ELI10: Saat status order belum pasti, aplikasi mencari order itu di riwayat MT5 dalam rentang beberapa menit di sekitar waktu kirim. TradeDesk menyimpan waktu dalam UTC, sedangkan riwayat MT5 memakai jam server broker. Kalau tidak dikonversi, pencarian bisa meleset beberapa jam dan order yang benar-benar terkirim tidak ditemukan. Ada juga kasus offset jam server belum diketahui, misalnya baru start saat pasar tutup.
Stakes if we pick wrong: order yang sudah tereksekusi bisa tampil "belum pasti" atau tidak cocok, dan pengguna tergoda mengirim ulang sehingga posisinya dobel.
Recommendation: A because konversi menutup bug utamanya, dan perluasan rentang menjaga order tetap bisa dikirim tanpa pernah menebak waktu.
Completeness: A=10/10, B=9/10
Pros / cons:
A) Konversi + perlebar bila belum tahu (recommended)
  ✅ Rentang pencarian selalu memakai jam server yang benar, jadi pencocokan lewat comment tetap menemukan order
  ✅ Order tetap bisa dikirim walau offset belum terdeteksi; kecocokan berbasis waktu dimatikan dan diserahkan ke konfirmasi pengguna
  ❌ Ada satu cabang tambahan (offset tidak diketahui) yang perlu tes sendiri di test_orders
B) Konversi + tolak order bila belum tahu
  ✅ Rekonsiliasi selalu punya offset yang pasti, jadi kodenya lebih sederhana
  ✅ Tidak ada pencarian rentang lebar yang bisa menemukan kandidat dari jam lain
  ❌ Order ditolak dengan pesan "offset server belum terdeteksi" sampai tick segar pertama datang, biasanya beberapa detik setelah pasar buka
Net: A menjaga order tetap jalan dengan biaya satu cabang tes; B lebih sederhana tetapi kadang menolak order di awal sesi.
Header: Jam server
Options:
A) Konversi + perlebar bila belum tahu (recommended)
Rentang history_*_get dikonversi dari UTC ke waktu server dengan offset_s, dan waktu kandidat dibandingkan dalam UTC. Bila offset belum diketahui, order tetap boleh; rentang pencarian diperlebar ±14 jam; langkah 3 (cocok waktu) dilewati sehingga hasil non-comment menjadi UNKNOWN. Tes di test_orders untuk kedua cabang.
B) Konversi + tolak order bila belum tahu
Rentang history_*_get dikonversi dengan offset_s, dan waktu kandidat dibandingkan dalam UTC. Perintah baru ditolak (409 "offset server belum terdeteksi") selama offset_known false. Tes di test_orders dan test_trade_api.

State: approved
Actual answer: A) Konversi + perlebar bila belum tahu (recommended), jawaban D4, 2026-10-17
Accepted scope:
- Rentang `history_*_get` dikonversi dari UTC ke waktu server dengan offset_s.
- Waktu kandidat dibandingkan dalam UTC.
- Bila offset belum diketahui:
  - order tetap boleh;
  - rentang pencarian diperlebar ±14 jam;
  - langkah 3 dilewati, sehingga hasil yang tidak cocok lewat comment menjadi UNKNOWN.
- Tes di test_orders untuk kedua cabang.
History: none

## Section 1 — Architecture review

Alur perintah order (rencana + keputusan D3/D4):
```
Browser (client_id)            Supervisor (FastAPI)                     Worker (1 per akun)                 MT5 terminal
POST /api/commands ─────────► validasi sesi + X-TradeDesk + trade_mode=demo
                               INSERT commands QUEUED (expires +10 dtk)
                               cmd_q.put(ExecuteCommand) ─────────────► CAS QUEUED→SENDING (SQLite, WAL)
                                                                         ├─ rowcount 0 → stop (basi / NOT_EXECUTED)
                                                                         ├─ cek ulang account_info().trade_mode
                                                                         └─ order_send(comment td:<id>) ──────► broker
                                                                            ├─ retcode jelas → FILLED/PLACED/DONE/REJECTED
                                                                            └─ None / exception / 10011/10012/10031
                                                                                → tetap SENDING → Reconcile 1/3/10/30 dtk
                               ◄──── CommandUpdate / Positions / Orders / Account (snapshot 500 ms bila berubah)
◄── WS command/positions/orders/account (digabung ≤ 2/dtk)
Restart worker: supervisor CAS QUEUED→NOT_EXECUTED, lalu Reconcile semua SENDING (jam server via offset_s, D4)
```

Temuan:
- A1 [P1] (confidence: 9/10) backend/tradedesk/supervisor.py:23 `HEARTBEAT_TIMEOUT_S = 5` dan :80 `now - self.last_hb > HEARTBEAT_TIMEOUT_S` → `schedule_restart`. Worker mengirim heartbeat dari loop yang sama yang menjalankan perintah (worker.py `run_worker`: `core.handle(cmd_q.get_nowait())` lalu `evt_q.put(core.heartbeat())`). `order_send` tidak punya parameter timeout dan bisa memblokir lebih dari 5 dtk; rencana §2 juga mengulang rekonsiliasi sampai 30 dtk. Akibatnya supervisor bisa membunuh worker **di tengah** `order_send`, sehingga order yang sebenarnya sukses menjadi UNKNOWN. Reviewer: plan-eng-review (Claude).
- A2 [P2] (confidence: 7/10) rencana §1 "Bila POST ulang karena jaringan, `client_id` yang sama dipakai, sehingga server mengembalikan perintah yang sudah ada". Rencana tidak menyebut kasus `client_id` sama dengan isi berbeda (mis. tab lain atau bug UI). Bila server diam-diam mengembalikan perintah lama, pengguna mengira order baru terkirim. Reviewer: plan-eng-review (Claude).

### R3: Heartbeat selama order_send dan rekonsiliasi
Finding: A1, P1, confidence 9/10, backend/tradedesk/supervisor.py:23,80, reviewer: plan-eng-review (Claude)
Plan baseline: rencana §2 "rekonsiliasi pada 1, 3, 10, dan 30 dtk"; tidak menyebut heartbeat. Batas heartbeat 5 dtk dari keputusan Tahap 1a.
Runtime evidence: supervisor.py:80 me-restart worker bila heartbeat > 5 dtk; heartbeat dikirim dari loop yang sama yang memanggil perintah (worker.py run_worker).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Batas heartbeat normal | 5 dtk | 5 dtk | 30 dtk untuk semua keadaan |
| Saat order_send berjalan | tidak diatur (5 dtk) | worker kirim heartbeat `busy_until` sebelum order_send; supervisor menunggu sampai 30 dtk | 30 dtk |
| Ulangan rekonsiliasi | tidak diatur | dijadwalkan di loop worker (tanpa sleep), heartbeat tetap jalan | dijadwalkan di loop worker (tanpa sleep) |
| R2 jam server | approved D4 | tetap | tetap |
Question D5:
D5 — Cegah supervisor membunuh worker saat order sedang dikirim?
Project/branch/task: main, review rencana docs/designs/tahap-2-plan.md.
ELI10: Supervisor menganggap worker macet bila 5 detik tidak ada kabar (heartbeat), lalu me-restart-nya. Masalahnya, saat order dikirim, worker menunggu jawaban broker dan tidak bisa mengirim heartbeat. Kalau broker lambat lebih dari 5 detik, supervisor bisa mematikan worker tepat ketika order sedang berjalan. Order yang sebenarnya sukses jadi berstatus "belum pasti".
Stakes if we pick wrong: order sukses tampil UNKNOWN dan terminal di-restart di tengah transaksi, justru saat pasar ramai.
Recommendation: A because deteksi crash tetap cepat (5 dtk) di waktu biasa, dan hanya diperpanjang tepat saat order dikirim.
Completeness: A=10/10, B=7/10
Pros / cons:
A) Tenggang 30 dtk saat kirim (recommended)
  ✅ Worker memberi tahu "sedang kirim order sampai jam X" sebelum order_send, jadi supervisor tidak me-restart di tengah transaksi
  ✅ Crash di luar pengiriman order tetap terdeteksi dalam 5 detik seperti sekarang
  ❌ Satu field heartbeat baru dan satu cabang di supervisor.tick yang perlu tes (human: ~2 jam / CC: ~10 menit)
B) Naikkan batas jadi 30 dtk
  ✅ Perubahan satu angka, paling sederhana
  ✅ Menutup kasus order_send lambat
  ❌ Worker yang benar-benar macet baru terdeteksi setelah 30 detik, sehingga chart dan harga beku lebih lama di semua keadaan
Net: A sedikit lebih banyak kode, tetapi deteksi crash tetap cepat; B sederhana, tetapi semua kegagalan jadi lambat terdeteksi.
Header: Heartbeat
Options:
A) Tenggang 30 dtk saat kirim (recommended)
Sebelum order_send, worker mengirim heartbeat dengan `busy_until` = sekarang + 30 dtk; selama itu supervisor tidak me-restart karena heartbeat. Batas normal tetap 5 dtk. Ulangan rekonsiliasi dijadwalkan di loop worker tanpa sleep. Tes: test_supervisor (busy_until dihormati, lewat 30 dtk tetap restart), test_trading_worker (heartbeat busy dikirim sebelum order_send).
B) Naikkan batas jadi 30 dtk
HEARTBEAT_TIMEOUT_S menjadi 30 dtk untuk semua keadaan. Ulangan rekonsiliasi dijadwalkan di loop worker tanpa sleep. Tes test_supervisor diperbarui ke 30 dtk.

State: approved
Actual answer: A) Tenggang 30 dtk saat kirim (recommended), jawaban D5, 2026-10-17
Accepted scope:
- Sebelum `order_send`, worker mengirim heartbeat dengan `busy_until` = sekarang + 30 dtk. Selama itu supervisor tidak me-restart karena heartbeat.
- Batas heartbeat normal tetap 5 dtk.
- Ulangan rekonsiliasi dijadwalkan di loop worker tanpa sleep.
- Tes:
  - test_supervisor: `busy_until` dihormati; lewat 30 dtk worker tetap di-restart;
  - test_trading_worker: heartbeat busy dikirim sebelum `order_send`.
History: none

### R4: client_id sama dengan isi berbeda
Finding: A2, P2, confidence 7/10, docs/designs/tahap-2-plan.md §7 ("server mengembalikan perintah yang sudah ada (idempotensi)"), reviewer: plan-eng-review (Claude)
Plan baseline: POST ulang dengan `client_id` sama mengembalikan perintah yang ada; isi berbeda tidak diatur.
Runtime evidence: unknown (kode belum ada); `client_id` dibuat browser (rencana §1).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| client_id sama, isi sama | kembalikan perintah lama | kembalikan perintah lama | kembalikan perintah lama |
| client_id sama, isi berbeda | tidak diatur (diam-diam kembalikan perintah lama) | 409 "client_id sudah dipakai untuk order lain", tidak ada yang dikirim | tetap diam-diam kembalikan perintah lama |
| R3 heartbeat | approved D5 | tetap | tetap |
Question D6:
D6 — Tolak client_id yang dipakai ulang untuk order berbeda?
Project/branch/task: main, review rencana docs/designs/tahap-2-plan.md.
ELI10: Setiap order punya kode unik (client_id) yang dibuat browser. Bila koneksi putus dan browser mengirim ulang, server mengenali kode itu dan tidak mengirim order dua kali. Namun rencana belum mengatur kasus kode yang sama dipakai untuk order yang isinya berbeda, misalnya karena bug UI atau dua tab. Bila server diam-diam mengembalikan order lama, Anda mengira order baru sudah terkirim padahal tidak.
Stakes if we pick wrong: Anda mengira posisi baru terbuka (mis. SELL) padahal yang tercatat adalah order lama (BUY).
Recommendation: A because menolak dengan pesan jelas lebih aman daripada diam-diam menampilkan hasil order lain.
Completeness: A=10/10, B=6/10
Pros / cons:
A) Tolak dengan 409 (recommended)
  ✅ Isi permintaan dibandingkan dengan yang tersimpan; beda sedikit pun ditolak dengan pesan jelas dan tidak ada order yang dikirim
  ✅ Bug UI yang memakai ulang client_id langsung ketahuan saat uji, bukan diam-diam salah
  ❌ Satu perbandingan isi dan satu tes tambahan di test_trade_api (human: ~1 jam / CC: ~5 menit)
B) Biarkan seperti rencana
  ✅ Tidak ada kode tambahan
  ✅ Kirim ulang karena jaringan tetap aman
  ❌ Order kedua dengan kode yang sama hilang diam-diam dan UI menampilkan hasil order pertama
Net: satu cek kecil di server, untuk mencegah order yang hilang tanpa terlihat.
Header: Idempotensi
Options:
A) Tolak dengan 409 (recommended)
POST /api/commands dengan client_id yang sudah ada: bila isi request sama, kembalikan perintah lama; bila berbeda, 409 "client_id sudah dipakai untuk order lain" dan tidak ada yang dikirim. Tes di test_trade_api untuk kedua kasus.
B) Biarkan seperti rencana
client_id yang sudah ada selalu mengembalikan perintah lama tanpa membandingkan isi. Tes hanya untuk kirim ulang dengan isi sama.

State: approved
Actual answer: A) Tolak dengan 409 (recommended), jawaban D6, 2026-10-17
Accepted scope: POST /api/commands dengan client_id yang sudah ada:
- isi request sama → kembalikan perintah lama;
- isi berbeda → 409 "client_id sudah dipakai untuk order lain", dan tidak ada yang dikirim.

Tes di test_trade_api untuk kedua kasus.
History: none

Section 1 dispositions: A1 accepted (D5 = A); A2 accepted (D6 = A).

## Section 2 — Code quality review

Temuan:
- Q1 [P1] (confidence: 9/10) backend/tradedesk/api.py:48-52:
  ```
  def push(self, evt: dict) -> None:
      if self.queue.full():  # klien lambat: buang event tertua, jangan tahan supervisor
          with contextlib.suppress(asyncio.QueueEmpty):
              self.queue.get_nowait()
  ```
  - Antrian per klien membuang event tertua saat penuh. Untuk tick dan bar hal ini aman.
  - Untuk event Tahap 2 (`command`, `positions`, `orders`, `account`) tidak aman. Bila HP lambat atau sinyal lemah, event status UNKNOWN atau FILLED bisa hilang, dan tab Jurnal/Posisi menampilkan keadaan lama tanpa tanda.
  - Reuse: pola `pending_quotes` (api.py:61-70, latest-wins per kunci) sudah ada dan cocok untuk snapshot posisi/order/akun.
  - Reviewer: plan-eng-review (Claude).
- Q2 [P3] (confidence: 8/10) backend/tradedesk/protocol.py `AccountSpec` tidak punya path database, padahal worker perlu membuka SQLite sendiri (rencana §1). Implementasi: tambahkan `db_path` ke argumen `run_worker` (bukan ke AccountSpec, yang juga dipakai registry). Detail implementasi yang mengikuti keputusan rencana §1; tanpa pertanyaan.
- Q3 [P3] (confidence: 7/10) rencana §"Struktur file" menyebut `order_check` di mt5gw, tetapi tidak ada bagian rencana yang memakainya. Koreksi: hapus dari daftar, kecuali dipakai uji nyata S3 (skrip tahap2_check memanggilnya langsung). Tanpa pertanyaan.

### R5: Event status trading tidak boleh hilang diam-diam
Finding: Q1, P1, confidence 9/10, backend/tradedesk/api.py:48-52, reviewer: plan-eng-review (Claude)
Plan baseline: rencana §5 "WS menggabungkan snapshot positions/account maksimal 2 kali per detik per akun per klien (pola sama dengan coalescing quote)". Event `command` tidak diatur, dan perilaku saat antrian penuh tidak disebut.
Runtime evidence: Client.push membuang event tertua bila antrian penuh (api.py:49-51); `pending_quotes` menyimpan hanya nilai terakhir per kunci (api.py:61, 64-70).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| positions/orders/account per klien | belum ada | latest-wins per (jenis, akun), flush ≤ 2/dtk (perluas pola pending_quotes) | latest-wins per (jenis, akun), flush ≤ 2/dtk |
| command per klien | belum ada | latest-wins per client_id, flush bersama snapshot | lewat antrian biasa |
| Antrian penuh | buang event tertua tanpa tanda | buang + tandai klien; kirim `resync` setelah ada ruang; frontend memanggil ulang GET commands/positions/orders | buang event tertua tanpa tanda |
| R4 idempotensi | approved D6 | tetap | tetap |
Question D7:
D7 — Jamin status order tidak hilang di koneksi HP yang lambat?
Project/branch/task: main, review rencana docs/designs/tahap-2-plan.md.
ELI10: Server menyimpan pesan untuk tiap browser dalam antrian kecil. Bila browser lambat (misalnya HP dengan sinyal lemah), pesan paling lama dibuang agar server tidak ikut macet. Untuk harga hal ini tidak masalah, karena harga berikutnya segera datang. Untuk status order lain cerita: pesan "order tereksekusi" atau "status belum pasti" bisa hilang, dan layar terus menampilkan status lama.
Stakes if we pick wrong: di HP, order tampil "mengirim…" terus atau posisi tidak muncul, padahal sudah terbuka; Anda bisa mengirim order lagi.
Recommendation: A because status order adalah data yang harus benar, dan polanya sudah ada di kode (pending_quotes).
Completeness: A=10/10, B=6/10
Pros / cons:
A) Latest-wins + resync (recommended)
  ✅ Status order dan snapshot posisi disimpan sebagai "nilai terakhir" per kunci, sehingga tidak bisa tergeser antrian
  ✅ Bila ada pesan yang terbuang, browser diberi tahu dan memuat ulang data dari REST, sehingga layar kembali benar
  ❌ Event `resync` + pemanggilan ulang di frontend + tes di test_quotes dan Vitest (human: ~3 jam / CC: ~15 menit)
B) Antrian biasa seperti sekarang
  ✅ Tidak ada kode tambahan di WS
  ✅ Di PC dengan jaringan rumah, antrian hampir tidak pernah penuh
  ❌ Di HP, status order bisa hilang tanpa tanda sampai halaman dimuat ulang
Net: satu mekanisme resync kecil, untuk memastikan layar order selalu bisa kembali ke keadaan benar.
Header: Event WS
Options:
A) Latest-wins + resync (recommended)
- Snapshot positions/orders/account disimpan latest-wins per (jenis, akun), dan event command per client_id, dengan memperluas pola pending_quotes. Flush ≤ 2/dtk.
- Bila antrian klien penuh, event tetap dibuang, tetapi klien ditandai dan menerima `resync` begitu ada ruang. Frontend lalu memanggil ulang GET /api/commands, /api/positions, /api/orders.
- Tes: test_quotes (latest-wins, resync setelah overflow) dan Vitest (resync memuat ulang).
B) Antrian biasa seperti sekarang
Event trading lewat antrian biasa; saat penuh, event tertua dibuang tanpa tanda. Snapshot positions/account tetap digabung ≤ 2/dtk sesuai rencana §5.

State: approved
Actual answer: A) Latest-wins + resync (recommended), jawaban D7, 2026-10-17
Accepted scope:
- Snapshot positions/orders/account disimpan latest-wins per (jenis, akun), dan event command latest-wins per client_id, dengan memperluas pola pending_quotes. Flush ≤ 2/dtk.
- Bila antrian klien penuh, event tetap dibuang, tetapi klien ditandai dan menerima `resync` begitu ada ruang. Frontend lalu memanggil ulang GET /api/commands, /api/positions, /api/orders.
- Tes:
  - test_quotes: latest-wins, resync setelah overflow;
  - Vitest: resync memuat ulang.
History: none

Section 2 dispositions: Q1 accepted (D7 = A); Q2 dicatat sebagai detail implementasi (db_path lewat argumen run_worker); Q3 koreksi (order_check hanya di skrip uji nyata).

## Section 3 — Test review

Framework (CLAUDE.md "Testing"):
- backend: pytest dengan `tests/fake_mt5.py`, tanpa MT5;
- frontend: Vitest + Testing Library;
- uji nyata: skrip di `backend/scripts/`.

```
CODE PATHS (rencana + D1–D7)                                  USER FLOWS
[+] tradedesk/orders.py                                       [+] Kirim order (PC/HP)
  ├── validate_request()                                        ├── [GAP] Market BUY 0.01 → konfirmasi → FILLED → posisi muncul [→E2E uji nyata]
  │   ├── [GAP] lot dibulatkan ke step, di luar min/max          ├── [GAP] Klik ganda SELL → satu perintah (tombol terkunci + client_id)
  │   ├── [GAP] SL/TP di sisi salah / < stops_level              ├── [GAP] Jaringan putus lalu POST ulang → perintah sama (D6 isi sama)
  │   ├── [GAP] harga Limit/Stop di sisi salah                    ├── [GAP] client_id sama, isi beda → 409 (D6)
  │   └── [GAP] batas lot per akun                                └── [GAP] One-click demo: tanpa dialog; non-demo: opsi ditolak server (D1)
  ├── cas_queued_to_sending() / cas_queued_to_not_executed()   [+] Ubah/tutup
  │   ├── [GAP] hanya satu pemenang (dua koneksi SQLite)          ├── [GAP] Tutup sebagian 0.01 dari 0.03 → sisa 0.02
  │   └── [GAP] expires_at lewat → tidak dikirim                  ├── [GAP] Geser SL → chip ✓ → satu modify_sltp → DONE
  ├── map_retcode()                                              ├── [GAP] Geser → ✕ / 10 dtk → garis kembali, tanpa request
  │   ├── [GAP] 10009/10010/10008 → FILLED/PLACED/DONE + partial  ├── [GAP] Entry posisi tidak bisa digeser (R3-13)
  │   ├── [GAP] penolakan jelas → REJECTED + teks Indonesia       └── [GAP] Broker menolak modify → garis kembali + alasan
  │   └── [GAP] 10011/10012/10031 → tetap SENDING                [+] Status belum pasti
  ├── build_request() + filling (S2 bitmask)                     ├── [GAP] UNKNOWN → "Sudah tereksekusi" + pilih tiket → FILLED (user)
  │   ├── [GAP] comment td:<id> selalu ada                        ├── [GAP] UNKNOWN → "Tidak tereksekusi" → NOT_EXECUTED (user)
  │   └── [GAP] FOK/IOC/RETURN sesuai bitmask + exemode           └── [GAP] Kirim ulang nonaktif selama SENDING/UNKNOWN
  └── reconcile()                                               [+] Koneksi HP lambat (D7)
      ├── [GAP] langkah 1 tiket, langkah 2 comment                 └── [GAP] Overflow → resync → layar memuat ulang
      ├── [GAP] langkah 3 hanya usulan; kandidat tertaut keluar
      ├── [GAP] partial: volume ≤ diminta; field waktu per jenis (R3-6)
      ├── [GAP] konversi jam server; offset tidak diketahui → ±14 jam, tanpa langkah 3 (D4)
      └── [GAP] modify/cancel lewat keadaan sekarang
[+] worker.py
  ├── [GAP] trade_mode non-demo → tolak tanpa order_send
  ├── [GAP] heartbeat busy_until sebelum order_send (D5)
  ├── [GAP] None / exception → tetap SENDING, rekonsiliasi terjadwal tanpa sleep
  └── [GAP] snapshot akun/posisi/order dikirim hanya bila berubah
[+] supervisor.py
  ├── [★★★ TESTED] heartbeat > 5 dtk → restart — tests/test_supervisor.py:90 (regresi, tetap)
  ├── [GAP] busy_until dihormati; lewat 30 dtk tetap restart (D5)
  ├── [GAP] restart: QUEUED → NOT_EXECUTED lalu Reconcile; tidak pernah kirim ulang
  └── [GAP] 403 bila trade_mode bukan demo / belum diketahui
[+] api.py
  ├── [★★★ TESTED] quote latest-wins ≤ 4/dtk — tests/test_quotes.py:21,48 (regresi, tetap)
  ├── [GAP] 401 tanpa sesi, 403 tanpa X-TradeDesk, 403 non-demo
  ├── [GAP] latest-wins positions/orders/account/command + resync (D7)
  └── [GAP] resolve hanya untuk UNKNOWN
[+] frontend
  ├── [GAP] OrderPanel: pembulatan lot, sisi SL/TP, lot dari % risiko, tombol terkunci
  ├── [GAP] ConfirmDialog, TradeTabs (tutup sebagian, tombol UNKNOWN), resync memuat ulang
  └── [GAP] tradeLines: chip ✓/✕/10 dtk, entry posisi terkunci, tekan lama 500 ms di HP

COVERAGE: 2/45 jalur sudah dites (regresi yang ada) | GAPS: 43, semuanya sudah direncanakan; 1 uji nyata [→E2E]
QUALITY: ★★★:2
```

Legend: ★★★ perilaku + edge + error | [GAP] belum ada tes | [→E2E] uji nyata di akun demo

**Kontrak regresi (dibawa dari tes yang ada, tidak berubah):**
- test_supervisor: backoff, FAILED, heartbeat 5 dtk, NEEDS_LOGIN/IDENTITY_MISMATCH.
- test_quotes: latest-wins ≤ 4/dtk dan `held_ms`.
- test_registry_store: settings, sessions, symbol_map, watchlist.

Semua tes ini wajib tetap hijau tanpa perubahan asersi. Perubahan D5 (busy_until) dan D7 (latest-wins trading) hanya **menambah** cabang; tidak ada perilaku lama yang berubah.

**Tes yang ditambahkan ke rencana** (memenuhi test value bar; semua unit kecuali yang ditandai):
- `tests/test_orders.py`: validasi, CAS dua koneksi, kedaluwarsa, mapping retcode, build_request + filling bitmask, rekonsiliasi (langkah 1/2/3, partial, waktu per jenis, D4 dua cabang, modify/cancel).
  - Value: protects=status order selalu jujur dan tidak pernah dikirim dua kali; fails_when=transisi CAS, mapping retcode, atau rentang waktu rekonsiliasi berubah; why_new=belum ada kode order; seam=none; no_claim=perilaku broker nyata (FakeMT5)
- `tests/test_trading_worker.py`: comment td:, non-demo ditolak tanpa order_send, None/exception → SENDING + rekonsiliasi terjadwal, heartbeat busy (D5), snapshot hanya bila berubah.
  - Value: protects=worker tidak pernah mengirim order dari akun non-demo atau tanpa jejak; fails_when=cek trade_mode atau comment hilang; why_new=test_worker hanya menguji data; seam=none; no_claim=MT5 nyata (FakeMT5)
- `tests/test_supervisor.py` (perluas): busy_until, restart menandai QUEUED → NOT_EXECUTED + Reconcile.
  - Value: protects=tidak ada restart di tengah order_send dan tidak ada kirim ulang; fails_when=tick() mengabaikan busy_until atau restart melewatkan NOT_EXECUTED; why_new=tes sekarang hanya 5 dtk; seam=none; no_claim=proses nyata
- `tests/test_trade_api.py`: auth/CSRF/non-demo, validasi, batas lot, idempotensi D6, resolve, one-click non-demo ditolak (D1).
  - Value: protects=batas keamanan endpoint order; fails_when=header, sesi, atau cek demo dilewati; why_new=test_api belum punya route order; seam=none; no_claim=browser nyata
- `tests/test_quotes.py` (perluas): latest-wins trading + resync (D7).
  - Value: protects=status order tidak hilang di klien lambat; fails_when=event trading kembali lewat antrian biasa; why_new=tes sekarang hanya quote; seam=none; no_claim=jaringan HP nyata
- Vitest: `OrderPanel.test.tsx`, `ConfirmDialog.test.tsx`, `TradeTabs.test.tsx`, `tradeLines.test.ts`.
  - Value: protects=UI tidak mengirim order salah dan konfirmasi geser bekerja; fails_when=pembulatan, sisi SL/TP, chip, atau kunci entry rusak; why_new=komponen baru; seam=none; no_claim=render KLineChart nyata (jsdom)
- [→E2E] `scripts/tahap2_check.py` + manual PC/HP di akun demo: alur lengkap di rencana + S3 (comment) + crash setelah SENDING.
  - Value: protects=alur nyata MT5 + Exness; fails_when=broker mengganti comment, filling ditolak, atau rekonsiliasi gagal; why_new=unit memakai FakeMT5; seam=TRADEDESK_TEST_CRASH_AFTER_SENDING (hanya aktif dengan env + akun demo); no_claim=akun real

Catatan seam: hook crash adalah satu-satunya seam produksi yang diperlukan tes. Hook ini sudah ada di lingkup yang diterima (rencana §Tes) dan dijaga dua syarat: variabel lingkungan dan akun demo.

Tests made obsolete: tidak ada.

Section 3 dispositions: tidak ada pilihan baru; tes di atas adalah bukti wajib untuk perilaku yang sudah disetujui (scope record, D1, D4–D7).

## Section 4 — Performance review

- P1 [P2] (confidence: 8/10) rencana §1 tabel `commands` tanpa indeks. Dua jalur sering memindainya:
  - GET /api/commands?account_id&limit;
  - restart supervisor, yang mencari `status IN ('QUEUED','SENDING')` per akun.

  Ukuran: ratusan sampai ribuan baris per bulan [estimated]. Koreksi tanpa ubah perilaku: indeks `(account_id, created_at)` dan `(account_id, status)`.
- P2 [P3] (confidence: 6/10) Medium confidence, verify this is actually an issue. Rencana §5: GET /api/history sampai 90 hari lewat `Reply` di multiprocessing.Queue. Ukuran tidak diketahui (bergantung jumlah deal). Rencana sudah membatasi 90 hari dan bawaan hari ini; tidak ada perubahan.
- P3 (info) Snapshot 500 ms = 3 panggilan IPC MT5 per akun per 500 ms (account_info, positions_get, orders_get), di loop polling 200 ms yang sama. Biaya per panggilan belum diukur [estimated murah]. Uji nyata Tahap 2 mencatat p95 polling (target Tahap 1a < 300 ms) dengan snapshot aktif.

Section 4 dispositions: P1 dicatat sebagai detail implementasi (indeks); P2 tanpa perubahan; P3 diukur di uji nyata.

## Outside Voice
outside_status: disabled (`codex_reviews` dimatikan atas pilihan pengguna). Tidak ada reviewer pengganti.

## Final planning decisions
TODOS.md: 1 item ditambah lewat D3 (uji pemetaan lintas-broker sebelum Tahap 5). Tidak ada TODO baru lain: jalur buka akun real sudah tercatat di desain (setelah Tahap 2 lulus di demo).

Approval readiness: PASS — R1 (D3 = A), R2 (D4 = A), R3 (D5 = A), R4 (D6 = A), R5 (D7 = A); scope record D1 = B, D2 = B.

## NOT in scope
- Alat Long/Short di chart: masuk spike alat gambar Tahap 3.
- Membuka akun real (`TRADEDESK_ALLOW_REAL` + flag per akun + konfirmasi password): dibahas setelah Tahap 2 lulus di demo, sesuai desain.
- Kirim satu ide ke banyak akun + risk cockpit: Tahap 5.
- Uji pemetaan simbol lintas-broker: sebelum Tahap 5 (D3).
- Uji beban 48 jam Tahap 1a: ditunda atas permintaan pengguna.
- Alert harga: Tahap 4.

## What already exists
- Supervisor, state machine, backoff, dan `request()` dengan future (supervisor.py): dipakai ulang untuk perintah dan Reconcile.
- `WorkerCore.handle` / `run_worker` (worker.py:109, :209): diperluas, bukan ditulis ulang.
- `to_utc_ms` dan `offset_known` (worker.py:87): dipakai untuk konversi jam server (D4).
- Pola `pending_quotes` latest-wins (api.py:61-70): diperluas untuk snapshot dan command (D7). Tidak ada helper baru; satu kelas Client yang sama.
- Registry SQLite (registry.py): ditambah WAL, tabel `commands`, dan `trade_settings`.
- Cookie sesi + Origin check + Tailscale-only bind (Tahap 1b): dipakai apa adanya, ditambah header X-TradeDesk.
- Komponen frontend Topbar, LiveChart, StatusPanel, MobileNav: StatusPanel pindah ke tab "Akun" di TradeTabs.

## Failure modes
| Jalur | Kegagalan nyata | Tes / penanganan | Terlihat pengguna? |
|---|---|---|---|
| Kirim order | broker lambat > 5 dtk saat ramai | D5 busy_until + test_supervisor | ya, status "mengirim…" lalu hasil |
| Kirim order | order_send None / exception | SENDING → rekonsiliasi → UNKNOWN + tombol | ya, teks "Status order belum pasti" |
| Worker mati di tengah | proses atau terminal crash | restart → QUEUED NOT_EXECUTED, Reconcile SENDING; uji nyata hook crash | ya, Jurnal "Tidak terkirim" / UNKNOWN |
| Rekonsiliasi | Exness mengganti comment | langkah 3 hanya usulan → UNKNOWN; uji nyata S3 | ya, kandidat tiket ditampilkan |
| Rekonsiliasi | offset belum diketahui | D4 ±14 jam, tanpa langkah 3 | ya, UNKNOWN bila tidak cocok lewat comment |
| SQLite dua proses | database locked | WAL + timeout 5 dtk; CAS satu pernyataan | ya, error 503 bila gagal (tidak dikirim) |
| WS ke HP | antrian penuh | D7 latest-wins + resync | layar memuat ulang otomatis |
| Akun real | terminal login ke akun real | dua lapis cek trade_mode + test_trade_api/test_trading_worker | ya, "Order diblokir untuk akun ini" |
| Geser garis | broker menolak modify | garis kembali + alasan; Vitest tradeLines | ya |

Critical gaps: 0 (setiap kegagalan punya tes dan pesan yang terlihat).

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| Backend order (orders.py, protocol, mt5gw, worker, supervisor, registry) | backend/tradedesk, backend/tests | — |
| API + WS (route, CSRF, latest-wins + resync) | backend/tradedesk/api.py, backend/tests | Backend order |
| Frontend trading (OrderPanel, ConfirmDialog, TradeTabs, api.ts) | frontend/src/trading, frontend/src/api.ts | kontrak API (tabel API di rencana) |
| Garis chart (tradeLines) | frontend/src/chart | Frontend trading (api.ts) |
| Uji nyata (tahap2_check.py + PC/HP) | backend/scripts | semua di atas |

- Lane A: Backend order → API + WS (backend/ bersama).
- Lane B: Frontend trading → Garis chart, dengan api.ts mengikuti tabel API di rencana.
- Execution order: Lane A dan Lane B jalan bersamaan. Gabungkan keduanya, lalu jalankan uji nyata.
- Conflict flags: `frontend/src/api.ts` hanya di Lane B. Format event WS (D7) harus dipatok dulu di rencana sebelum Lane B memakainya.

## Implementation Tasks
Disusun dari temuan review ini. Tiap tugas berasal dari temuan tertentu di atas. Jalankan dengan Claude Code; centang saat selesai.
Asumsi effort: fitur ~30x, tes ~50x (human ÷ CC).

- [x] **T1 (P1, human: ~1 hari / CC: ~30 menit)** — backend — Buat orders.py: tabel commands + indeks, CAS, mapping retcode, build_request dengan filling bitmask, rekonsiliasi dengan jam server
  - Surfaced by: Scope Challenge S2, S4 (D4); Section 4 P1; struktur D2
  - Files: backend/tradedesk/orders.py, backend/tradedesk/registry.py, backend/tests/test_orders.py
  - Verify: `backend/.venv/Scripts/python -m pytest -q tests/test_orders.py`
- [x] **T2 (P1, human: ~1 hari / CC: ~30 menit)** — worker/supervisor — Eksekusi perintah di worker, heartbeat busy_until, NOT_EXECUTED + Reconcile saat restart, blokir non-demo dua lapis
  - Surfaced by: Section 1 A1 (D5); rencana §2, §4
  - Files: backend/tradedesk/{worker,supervisor,protocol,mt5gw}.py, backend/tests/{test_trading_worker,test_supervisor}.py
  - Verify: `pytest -q tests/test_trading_worker.py tests/test_supervisor.py`
- [x] **T3 (P1, human: ~1 hari / CC: ~25 menit)** — api — Route trading, CSRF header, idempotensi 409, one-click hanya demo, latest-wins + resync
  - Surfaced by: Section 1 A2 (D6); Section 2 Q1 (D7); D1
  - Files: backend/tradedesk/api.py, backend/tests/{test_trade_api,test_quotes}.py
  - Verify: `pytest -q` (semua hijau, termasuk regresi test_quotes/test_supervisor)
- [x] **T4 (P1, human: ~2 hari / CC: ~45 menit)** — frontend — OrderPanel, ConfirmDialog, TradeTabs (Posisi/Order/Riwayat/Jurnal/Akun), resync, tampilan HP
  - Surfaced by: struktur D2; D1; D7
  - Files: frontend/src/trading/*, frontend/src/api.ts, frontend/src/store.ts, frontend/src/App.tsx
  - Verify: `npm test` di frontend/
- [x] **T5 (P1, human: ~1 hari / CC: ~30 menit)** — chart — Garis entry/SL/TP + geser dengan chip konfirmasi; entry posisi terkunci
  - Surfaced by: rencana §8 (R3-13)
  - Files: frontend/src/chart/tradeLines.ts, frontend/src/components/LiveChart.tsx
  - Verify: `npm test` + cek manual di PC dan HP
- [x] **T6 (P1, human: ~3 jam / CC: ~20 menit)** — uji nyata — tahap2_check.py + uji manual di akun demo, termasuk comment Exness (S3) dan crash setelah SENDING
  - Surfaced by: Scope Challenge S3; Section 4 P3
  - Files: backend/scripts/tahap2_check.py
  - Verify: skrip lulus di 2 akun demo Exness; p95 polling < 300 ms dengan snapshot aktif

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (susunan ringkas D2, one-click tetap D1)
- Reality rows: 8/8 applicable rows emitted, 2 unverified premises
- Architecture Review: 2 issues found
- Code Quality Review: 3 issues found
- Test Review: diagram produced, 43 gaps identified (semuanya masuk rencana tes)
- Performance Review: 2 issues found (+1 info)
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed to user (lewat D3)
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex, disabled (codex_reviews dimatikan)
- Parallelization: 2 lanes, 2 parallel / 1 sequential (uji nyata)
- Lake Score: 4/5 = answers picking a 10/10 option / answers scored for Completeness (D3 A=9/10 dipilih)


## Hasil uji nyata Tahap 2 (T6, 2026-10-17, akun demo Exness, BTCUSD karena akhir pekan)

Skrip `scripts/tahap2_check.py` (lewat API, server lokal):

| Langkah | exness-demo-1 | exness-demo-2 |
|---|---|---|
| Market BUY 0.02 + SL → FILLED, posisi muncul | lulus | lulus |
| Comment `td:<client_id>` dipertahankan Exness (S3) | ya | ya |
| Ubah SL/TP → DONE, nilai terbaca | lulus | lulus |
| Tutup sebagian 0.01, lalu sisa | lulus | lulus |
| BUY LIMIT → PLACED, ubah harga, batal | lulus | lulus |
| Market order XAUUSD (pasar tutup) → REJECTED "Pasar tutup" | lulus | lulus |
| Tanpa header X-TradeDesk → 403; client_id sama isi beda → 409 | lulus | lulus |
| **Total** | **16/16** | **16/16** |

Uji UI di browser (PC 1100×760 dan HP 375×812):

- Panel order:
  - risiko $ dan % muncul setelah SL diisi;
  - dialog konfirmasi berisi badge DEMO;
  - BUY 0.01 BTCUSD → posisi tampil di tab Posisi dan sebagai garis di chart.
- Garis chart:
  - entry posisi terkunci 🔒;
  - TP dipilih, digeser, lalu chip menampilkan harga dan P/L (+10,04 USD);
  - tanpa ✓ selama 10 dtk, garis kembali dan tidak ada perintah terkirim;
  - dengan ✓, satu `modify_sltp` DONE dan TP di MT5 berubah;
  - entry pending order bisa digeser.
- Tutup posisi lewat dialog → FILLED. Jurnal mencatat setiap perintah tepat satu kali.
- HP: chart penuh, lembar "▲ Order", tab Trade/Akun.

Uji crash setelah SENDING (`TRADEDESK_TEST_CRASH_AFTER_SENDING=1`, akun demo):

- worker mati, lalu supervisor me-restart-nya dalam ±3 dtk;
- order tidak pernah dikirim ulang;
- sekitar 30 dtk kemudian status UNKNOWN ("Tidak ditemukan di terminal");
- "Tidak tereksekusi" → NOT_EXECUTED (resolved_by=user);
- tidak ada posisi yang terbuka.

Bug yang ditemukan dan diperbaiki saat uji:

1. **Arah lazy-load KLineChart v10 terbalik (sejak 1b).** Di v10, `forward` = data lebih lama dan `backward` = data lebih baru. Akibatnya riwayat lama tertempel di kanan chart.
2. **Kanvas chart tidak mengecil saat jendela diperkecil.** Penyebabnya `min-width: auto` pada flex.
3. **Ringkasan akun di HP terdorong keluar layar.** Sekarang ringkasan pindah ke baris sendiri.
4. **Garis 1 px sulit dipilih.** Ditambah area klik transparen ±6 px.
5. **Nama aksesibilitas tombol ✕ dialog bentrok dengan tombol "Tutup".** Diganti menjadi "Tutup dialog".
6. **Worker yatim tetap hidup setelah server dimatikan paksa.** Worker itu memegang terminal dan socket yang diwarisi. Sekarang worker berhenti bila proses induknya mati.

Catatan:

- `order_calc_margin` untuk BTCUSD Exness mengembalikan 0 di kalkulator panel, padahal margin posisi nyata 2,03 USD. Ini hanya kosmetik; perlu dicek di simbol lain saat pasar buka.
- Belum diuji:
  - simbol forex/emas saat pasar buka (Senin);
  - akses HP lewat Tailscale (Tailscale PC belum tersambung ke server koordinasi);
  - tekan lama 500 ms di layar sentuh nyata.
- Ditunda: menambah SL/TP lewat garis di ±ATR. Untuk sementara pakai tombol SL/TP di tab Posisi.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (`codex-plan-review`, otomatis setelah eng review) | Independent 2nd opinion | 3 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 3 | ISSUES OPEN (PLAN) | 50 issues, 0 critical gaps (semua temuan sudah diputuskan; 43 adalah celah tes yang masuk rencana tes) |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (`codex_reviews` dimatikan pengguna); tidak ada reviewer pengganti.
- **VERDICT:** belum ada review yang CLEAR. Rencana Tahap 2 siap diimplementasikan sesuai keputusan D1–D7, dengan temuan yang dipetakan ke T1–T6. Eng review required (status issues_open karena temuan dicatat sebagai pekerjaan, bukan karena keputusan terbuka).

NO UNRESOLVED DECISIONS
