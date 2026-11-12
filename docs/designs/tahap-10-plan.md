# Tahap 10 — Multi-chart, layout tersimpan, jurnal & statistik

Status: DISETUJUI pengguna 2026-11-12. Jawaban: Q1 "Per simbol"; Q2+Q3 "1 tahun + ikut backup"; Q4 "Setuju" (Asia 00–08, London 07–16, NY 12–21 UTC, tumpang tindih dihitung di keduanya). E10-1..8 dan G10-1..9 ikut disetujui.
Tanggal: 2026-11-12 · Koordinator: Opus · Pelaksana: Sonnet

## Penomoran
Tabel tahapan di `CLAUDE.md` berhenti di Tahap 9, jadi ini **Tahap 10**. Nama tugas `T10-x`, `T11`, dan `T12x` sudah dipakai untuk menu klik kanan, Bulk Operations, dan tipe chart. Supaya tidak bentrok, tugas tahap ini memakai awalan **T13**:
- **T13C-x**: layout tersimpan (fitur C)
- **T13A-x**: multi-chart (fitur A)
- **T13B-x**: jurnal & statistik (fitur B)

File tugas: `docs/tasks/t13*.md`.

## Permintaan pengguna (dipilih dari daftar saran)
- **A. Multi-chart**: 1/2/3/4 chart dalam satu layar. Tiap chart punya simbol, TF, akun, dan tipe chart sendiri. Sinkronisasi opsional untuk crosshair, simbol, interval, waktu, dan gambar. Chart aktif ditandai dan panel order mengikutinya. Di HP 1 chart dengan tab.
- **B. Jurnal & statistik**: riwayat deal MT5 per akun di DB, statistik (win rate, PF, rata-rata R, expectancy, drawdown, kurva equity, per simbol/jam/hari/sesi), filter, catatan, tag, lampiran snapshot, ekspor CSV. Hanya baca.
- **C. Layout tersimpan**: layout bernama (tata letak, simbol/TF/tipe, indikator, pengaturan chart, ukuran panel). Bisa simpan, simpan sebagai, ganti nama, hapus, jadikan default, dan autosave. Disimpan di server, dengan migrasi dari prefs.

## Batas keras
- **Tidak ada jalur order baru.** Jurnal hanya membaca `history_deals_get` dan `history_orders_get`. Multi-chart hanya mengganti chart mana yang dipakai panel order; validasi order di server tidak berubah.
- Uji memakai `TRADEDESK_DB=<file lain>` dan password uji sendiri. Uji nyata hanya di akun demo, **tanpa membuka atau menutup posisi**. Jurnal cukup membaca riwayat yang sudah ada. Pelajaran insiden Bulk: skrip uji tidak boleh memanggil endpoint order.
- Satu chart (layout 1×1) harus tampil dan bekerja persis seperti sekarang. Semua tes yang ada tetap lulus dan tidak dilemahkan.
- `npm test`, `npm run build`, dan `pytest -q` lulus di setiap tugas.

## Kondisi kode sekarang (2026-11-12)
| Bagian | Fakta | Dampak |
|---|---|---|
| Prefs | `store.ts` `UiPrefs` disimpan bebas-bentuk di `PUT /api/settings/ui` (debounce 500 ms). Satu `perAccount{symbol,tf}`, satu `chartType`, satu `indicators[]`, `chartSettings`, `layout` (ukuran panel) | Semua state chart bersifat global, satu chart. Ini sumber migrasi C |
| Chart | `App.tsx` (412 baris) merender satu `LiveChart` (520 baris). Panel order, alat gambar, replay, dan menu klik kanan memakai state global itu | A perlu memecah state per "slot chart" |
| Gambar | Tabel `drawings` per `(account_id, symbol_key)` dengan versi dan event WS `drawings_changed` | Gambar sudah otomatis sama antar-chart dengan akun+simbol sama. Layout **tidak perlu** menyalin gambar |
| WS | `api.ts` memakai map `subs` per `(akun, simbol, tf)` dan subscribe/unsubscribe berbasis referensi | 4 chart dengan kunci sama tetap 1 langganan. Kunci berbeda menambah polling di worker |
| Riwayat | `GET /api/history` (maks 90 hari, langsung ke worker) | B memakai jalur worker yang sama, ditambah penyimpanan di DB |
| Snapshot | `chart/snapshot.ts` menghasilkan Blob PNG di klien (unduh, salin, tab) | B menambah "lampirkan ke trade" (unggah ke server) |

## Urutan
**C1 → A1 → A2 → C2 → A3 → B1 → B2 → B3 → QA/dokumen.**
Alasannya: model data layout (C1) menjadi wadah state per-slot yang dibutuhkan A. Manajer layout bernama (C2) baru berarti setelah multi-chart ada. B berdiri sendiri, jadi bisa dikerjakan terakhir atau paralel dengan A3 bila file tidak bertumpuk (backend B vs frontend A).

## Fitur C — Layout tersimpan

### Model data (D10-1)
```ts
interface ChartSlot {           // satu chart
  id: string                    // 's1'..'s4'
  account?: string; symbol?: string; tf: Tf
  chartType: ChartType
  indicators: IndicatorInstance[]
  chartSettings?: ChartSettings
}
interface LayoutDoc {
  v: 1
  grid: '1' | '2v' | '2h' | '3l' | '3r' | '4'   // lihat A
  slots: ChartSlot[]            // panjang = jumlah sel grid (1..4)
  active: string                // id slot aktif
  sync: { crosshair: boolean; symbol: boolean; tf: boolean; time: boolean }
  panels?: LayoutPrefs          // ukuran panel T9-3
}
```
Tetap di `UiPrefs` global (bukan per layout): `theme`, `drawing` (favorit alat), `chartTypeFavorites`, `chartSettingTemplates`, `candleTimer`, `perAccount` (simbol terakhir per akun dipakai saat slot berganti akun).

**Gambar tidak disalin ke layout.** Gambar tetap per akun+simbol di tabel `drawings`, jadi layout yang membuka EURUSD selalu menampilkan gambar EURUSD terbaru. Ini perilaku TradingView ("gambar disinkronkan per simbol") dan menghindari dua salinan yang bisa berbeda. *Perlu konfirmasi pengguna (Q1).*

### Skema DB (D10-2)
```sql
CREATE TABLE IF NOT EXISTS layouts (
  id TEXT PRIMARY KEY,            -- ID_RE
  name TEXT NOT NULL,             -- 1..60 karakter, unik (COLLATE NOCASE)
  doc TEXT NOT NULL,              -- JSON LayoutDoc, maks 256 KB
  version INTEGER NOT NULL,       -- optimistic lock
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
```
Default dan layout aktif disimpan di `ui_settings` (`defaultLayoutId`, `activeLayoutId`), bukan kolom. Dengan begitu tidak ada dua baris "default".

### API
| Metode | Path | Isi |
|---|---|---|
| GET | `/api/layouts` | daftar `{id,name,updated_at,version}` |
| GET | `/api/layouts/{id}` | layout lengkap |
| POST | `/api/layouts` (CSRF) | buat `{name, doc}`; 409 bila nama dipakai |
| PUT | `/api/layouts/{id}` (CSRF) | `{name?, doc?, version}`; 409 `{current}` bila versi beda |
| DELETE | `/api/layouts/{id}` (CSRF) | layout terakhir tidak boleh dihapus (422) |
Event WS `layouts_changed {id, version}`: perangkat lain memuat ulang daftar. Bila layout aktif berubah di perangkat lain dan perangkat ini tidak sedang mengubahnya, muat versi baru. Bila sedang mengubah, tampilkan banner "Layout diubah di perangkat lain: Muat ulang / Timpa".
Batas: maksimum 50 layout. Validasi server hanya untuk bentuk kasar dan ukuran. Normalisasi isi dilakukan klien (`normalizeLayout`, sama gaya `normalizeIndicators`).

### Autosave (D10-3)
Setiap perubahan slot/grid/sync/panel ditulis ke layout aktif dengan debounce 1,5 dtk lewat `PUT ... version`. Sukses → simpan versi baru. 409 → banner konflik, tidak menimpa diam-diam. Autosave bisa dimatikan per layout. Bila mati, muncul titik "belum disimpan" di nama layout dan tombol Simpan. Flag `autosave` disimpan di `LayoutDoc`.

### Migrasi (D10-4)
Saat pertama dimuat, bila `GET /api/layouts` kosong, klien membuat layout "Utama" dari prefs lama: 1 slot berisi `account`, `perAccount[account]`, `chartType`, `indicators`, `chartSettings`, serta `panels = layout`. Hasilnya di-POST, lalu dijadikan default + aktif. Field lama di prefs **tidak dihapus** selama Tahap 10 agar rollback aman. Pembersihan menjadi TODO. Migrasi idempoten: bila dua perangkat bersamaan, server menolak nama duplikat (409) dan klien memuat ulang daftar.

### UI (D10-5)
Topbar zona kiri: tombol nama layout ▾ → menu: daftar layout (★ default, centang aktif), lalu Simpan (Ctrl+S), Simpan sebagai…, Ganti nama…, Jadikan default, Autosave ✓, Hapus…. Hapus memakai `ConfirmDialog` yang sudah ada. Di HP menu ini menjadi bottom sheet.

### Tugas C
- **T13C-1 Model + backend + migrasi.** `LayoutStore` (`backend/tradedesk/layouts.py`) + endpoint + event WS + `pytest`. Frontend: `layout/layoutDoc.ts` (tipe, `normalizeLayout`, `migrateFromPrefs`), `useLayout()` yang menggantikan pembacaan chart dari `UiPrefs`, dan autosave. Masih 1 slot. UI tidak berubah, tetapi state sudah berasal dari layout.
- **T13C-2 Manajer layout.** Menu topbar dan dialog, konflik 409, banner perangkat lain, tes.

## Fitur A — Multi-chart

### Grid (D10-6)
Enam tata letak: `1`, `2v` (kiri|kanan), `2h` (atas/bawah), `3l` (1 besar kiri + 2 kanan), `3r`, `4` (2×2). Pemilih grid berupa ikon di topbar. Pemisah antar-sel memakai `Splitter` T9-3, dengan rasio disimpan di `LayoutDoc.panels.grid`. Mengurangi jumlah sel menyimpan slot terbuang di `LayoutDoc.parked` (maks 3) supaya bisa kembali saat grid diperbesar lagi.

### Komponen
- `ChartPane` membungkus `LiveChart` + header kecil per chart (simbol, TF, tipe, akun) + batas aktif.
- Header topbar yang sekarang (simbol/TF/tipe/indikator) **mengendalikan chart aktif**. Klik chart mana pun menjadikannya aktif. Batas aktif 2 px `--accent`. Chart lain memakai batas `--border`.
- Panel order, watchlist (klik simbol), tab posisi, alat gambar, replay, snapshot, dan menu klik kanan bekerja pada chart aktif.
- Alat gambar: alat yang sedang digambar hanya di chart aktif. Bila chart aktif berganti di tengah gambar, gambar dibatalkan.

### Sinkronisasi (D10-7)
| Sinkron | Perilaku |
|---|---|
| Crosshair | Hover di satu chart → crosshair waktu yang sama di chart lain (`executeAction`/`setCrosshair` KLineChart v10, dibatasi rAF) |
| Simbol | Ganti simbol chart aktif → semua chart mengikuti (akun masing-masing, lewat peta simbol) |
| Interval | Ganti TF → semua chart |
| Waktu | Scroll/zoom chart aktif → chart lain `scrollToTimestamp` ke bar kanan yang sama (rAF, tanpa loop: hanya sumber yang memancarkan) |
| Gambar | Otomatis untuk chart dengan akun+simbol sama (tabel `drawings`). Tidak ada sakelar terpisah |
Sakelar sinkronisasi ada di menu grid dan disimpan di `LayoutDoc.sync`.

### Performa (D10-8)
- **Langganan WS** sudah terdeduplikasi per kunci. Batas keras tetap 4 chart. Worker polling tick per simbol, jadi 4 simbol berbeda di 1 akun = 4 simbol dipolling. Ini sama dengan watchlist yang sudah memolling banyak simbol, jadi diterima. Diukur di T13A-3 (latensi tick, CPU worker sebelum/sesudah).
- **Candles**: tiap chart memuat 1000 bar seperti sekarang. Chart non-aktif tidak memuat ulang saat tersembunyi.
- **KLineChart 4 instance**: render dibatasi lewat rAF bawaan. Indikator berat dan Pine (iframe sandbox per instance) hanya dihitung ulang saat bar tutup di chart non-aktif. Target: 4 chart, masing-masing 1000 bar + 3 indikator, frame < 16 ms saat tick di PC, dan tidak macet di HP (HP hanya 1 chart).
- **Volume profile** dan **replay** hanya di chart aktif. Replay mematikan sinkron waktu selama berjalan.
- **Timer candle** per chart, dengan satu interval global 1 dtk untuk semua.

### HP (D10-9)
Lebar < 768 px: hanya slot aktif yang dirender. Strip tab di atas chart berisi `EURUSD M15 · XAUUSD H1 …`, ketuk untuk ganti, dan swipe horizontal di strip (bukan di chart, supaya tidak bentrok dengan pan chart). Layout dan grid tetap sama dengan PC. HP tidak mengubah `grid`, hanya `active`.

### Tugas A
- **T13A-1 State per-slot.** Pecah state chart di `App.tsx` ke `slots[active]`. Semua konsumen (panel order, gambar, replay, snapshot, klik kanan, alert garis) membaca slot aktif. Masih 1 chart, refaktor murni, dan seluruh tes lama lulus.
- **T13A-2 Grid + ChartPane + chart aktif.** 6 grid, splitter, header per chart, batas aktif, panel order mengikuti, tab HP.
- **T13A-3 Sinkronisasi + performa.** 4 sakelar sync, throttle, pengukuran beban (catat angka di file tugas).

## Fitur B — Jurnal & statistik

### Data (D10-10)
```sql
CREATE TABLE IF NOT EXISTS journal_deals (
  account_id TEXT NOT NULL, ticket INTEGER NOT NULL,
  position_id INTEGER, order_ticket INTEGER, time_ms INTEGER NOT NULL,
  type INTEGER, entry INTEGER,          -- DEAL_ENTRY_IN/OUT/INOUT/OUT_BY
  symbol TEXT, volume REAL, price REAL,
  profit REAL, commission REAL, swap REAL, fee REAL,
  magic INTEGER, comment TEXT, raw TEXT, -- raw JSON untuk kolom yang belum dipakai
  PRIMARY KEY (account_id, ticket)
);
CREATE TABLE IF NOT EXISTS journal_trades (   -- turunan, dibangun ulang dari deals per posisi
  account_id TEXT NOT NULL, position_id INTEGER NOT NULL,
  symbol TEXT, side TEXT, open_ms INTEGER, close_ms INTEGER,
  volume REAL, open_price REAL, close_price REAL,
  initial_sl REAL, net REAL, r_multiple REAL, -- R null bila SL awal tidak diketahui
  source TEXT,                                -- manual | bot:<id> | lain (dari magic)
  status TEXT,                                -- open | closed
  PRIMARY KEY (account_id, position_id)
);
CREATE TABLE IF NOT EXISTS journal_notes (
  account_id TEXT NOT NULL, position_id INTEGER NOT NULL,
  note TEXT, tags TEXT,                 -- tags JSON array, maks 10 × 24 char
  version INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, position_id)
);
CREATE TABLE IF NOT EXISTS journal_files (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, position_id INTEGER NOT NULL,
  mime TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_sync (account_id TEXT PRIMARY KEY, last_ms INTEGER, last_run_ms INTEGER, error TEXT);
```
- **Sinkron**: tugas latar di supervisor per akun HEALTHY tiap 5 menit dan saat event posisi tertutup. Ambil `history_deals_get` dari `last_ms − 1 hari` (tumpang tindih, upsert idempoten per ticket) sampai sekarang, dalam potongan ≤ 90 hari. Sinkron pertama mundur sampai 1 tahun (dapat diatur). Lewat worker yang sama dengan `/history`, jadi tidak ada panggilan MT5 di luar worker.
- **Trade** dibangun ulang per `position_id` yang tersentuh: open = deal IN pertama, close = deal OUT terakhir, net = Σ(profit+commission+swap+fee). **SL awal** diambil dari `history_orders_get` order pembuka (field `sl`). Bila 0 atau tidak ada → R = null, dan trade tetap dihitung untuk statistik selain R. Partial close dan OUT_BY ditangani di level posisi.
- **Lampiran**: file disimpan di `<folder db>/journal-files/<id>.png|jpg`, hanya PNG/JPEG (cek magic bytes), maks 2 MB, maks 5 per trade, dan disajikan lewat endpoint berautentikasi (`Content-Type` tetap, `nosniff`). Ikut dihapus saat akun dihapus. Ikut backup: **perlu keputusan (Q3)** apakah folder lampiran masuk backup harian. Usul: ya, salin folder ke backup.
- Akun dihapus → semua baris `journal_*` akun itu dihapus (`account_admin.py`, sama dengan drawings).

### Statistik (D10-11)
Dihitung di server (`backend/tradedesk/journal_stats.py`, fungsi murni + tes), atas trade **closed** yang lolos filter:
- jumlah, win rate (net > 0), profit factor (Σmenang / |Σkalah|, ∞ → "—"), rata-rata menang/kalah, rata-rata R & expectancy R (hanya trade dengan R), expectancy uang (net rata-rata), dan net total.
- **Kurva equity** = kumulatif net per trade tertutup (berbasis realisasi, bukan equity mengambang) + **max drawdown** (uang & % dari puncak kumulatif + saldo awal bila diketahui dari deal `DEAL_TYPE_BALANCE`).
- Kelompok: per simbol, per jam buka (zona waktu **lokal pengguna**, dikirim klien sebagai `tz`), per hari dalam minggu, dan per sesi (Asia 00–08 UTC, London 07–16, New York 12–21; tumpang tindih dihitung di keduanya; definisi ditampilkan di UI).
- Filter: akun (satu/banyak/semua), periode (7 hari, 30 hari, bulan ini, tahun ini, kustom), simbol, sumber (manual/bot), dan tag.
- Mata uang campuran antar-akun: bila akun berbeda mata uang, statistik uang per mata uang. Agregat lintas mata uang tidak dijumlahkan (ditampilkan terpisah).

### API
| Metode | Path |
|---|---|
| GET | `/api/journal/trades?accounts=&from=&to=&symbol=&source=&tag=&cursor=` (halaman 200) |
| GET | `/api/journal/stats?…filter sama…&tz=` |
| GET | `/api/journal/export.csv?…filter…` (trade, satu baris per posisi, `;`-aman, escape formula `=+-@`) |
| PUT | `/api/journal/notes/{account}/{position}` (CSRF, versi) |
| POST/GET/DELETE | `/api/journal/files…` (CSRF untuk tulis) |
| POST | `/api/journal/sync/{account}` (CSRF, sinkron manual; dibatasi 1×/30 dtk) |
| GET | `/api/journal/sync` (status per akun) |
Semua endpoint hanya membaca MT5. Tidak ada impor dari `orders.py` jalur kirim.

### UI (D10-12)
Halaman/tab baru **Jurnal** (menu ⚙ atau tombol topbar; di HP lewat `MobileNav`):
- Baris filter di atas.
- Kartu ringkasan: Net, Win rate, PF, Avg R, Expectancy, Max DD.
- Kurva equity (KLineChart garis atau SVG ringan, cukup SVG).
- Tab kelompok: Simbol / Jam / Hari / Sesi (tabel + batang).
- Tabel trade (virtual scroll). Klik baris → panel detail berisi catatan, tag (chip + saran dari tag yang ada), lampiran (thumbnail), dan tombol "Buka di chart" (set slot aktif ke simbol+akun dan scroll ke waktu buka).
- Menu Snapshot di chart mendapat item **"Lampirkan ke trade…"**: pilih dari trade terbuka/terakhir simbol itu.
- Ekspor CSV mengikuti filter.

### Tugas B
- **T13B-1 Backend sinkron + trade builder.** Tabel, sinkron latar, builder posisi, fake MT5 deals/orders (partial close, OUT_BY, tanpa SL, swap, komisi), dan `pytest`.
- **T13B-2 Statistik + API + CSV + catatan/lampiran.** `journal_stats.py` + tes angka tetap, endpoint, validasi file, dan hapus akun.
- **T13B-3 UI Jurnal + lampiran dari snapshot.** Halaman, filter, kartu, kurva, kelompok, tabel, detail, HP.
- **T13-QA** QA PC + HP (viewport), uji nyata baca-saja di akun demo (sinkron deal yang sudah ada, bandingkan net per posisi dengan tab Riwayat MT5), pembaruan `docs/panduan-pengguna.md` + PDF, dan TODOS.

## Risiko
| Risiko | Mitigasi |
|---|---|
| Refaktor state per-slot merusak panel order (salah akun/simbol) | T13A-1 refaktor murni dengan tes eksplisit "order memakai akun+simbol slot aktif"; `/review` + `/careful` wajib (kode order tersentuh di sisi pemilih) |
| Order terkirim ke akun chart lain karena pengguna salah sangka chart aktif | Panel order menampilkan akun+simbol slot aktif dengan jelas; ganti chart aktif menutup dialog konfirmasi order yang terbuka |
| 4 chart + Pine memberatkan HP/PC | HP 1 chart; Pine non-aktif hanya hitung saat bar tutup; ukur di T13A-3 |
| Konflik autosave dua perangkat | Versi optimistis + banner, tidak pernah menimpa diam-diam |
| Migrasi gagal → pengguna kehilangan chart | Prefs lama tidak dihapus; migrasi idempoten; tes migrasi dari snapshot prefs nyata (tanpa data pribadi) |
| R salah karena SL awal tidak tersedia/diubah | R hanya dari SL order pembuka; null bila tidak ada; UI menjelaskan "R hanya untuk trade dengan SL awal" |
| Riwayat panjang membebani worker | Potongan ≤ 90 hari, sinkron pertama 1 tahun, jalan saat idle, tidak memblokir perintah order (antrean worker yang sama: prioritas rendah) |
| Lampiran berbahaya | Hanya PNG/JPEG magic bytes, ukuran dibatasi, nama file dari server, `nosniff`, tanpa SVG |
| CSV injection | Escape sel berawalan `= + - @` |

## Rencana tes
- **Backend pytest**: `LayoutStore` (CRUD, nama unik, versi 409, batas ukuran/jumlah, layout terakhir tidak bisa dihapus); jurnal (upsert idempoten tumpang tindih, potongan 90 hari, builder posisi untuk partial/OUT_BY/INOUT/tanpa SL/multi-deal komisi, statistik angka tetap untuk kasus kecil yang dihitung tangan, drawdown, sesi tumpang tindih, zona waktu, mata uang campuran, CSV escape, validasi file, hapus akun membersihkan semua); tidak ada endpoint jurnal yang memanggil jalur order (tes impor/monkeypatch).
- **Frontend Vitest**: `normalizeLayout`/`migrateFromPrefs` (prefs lama → 1 slot identik), autosave debounce + 409, chart aktif → panel order memakai slot aktif, grid 1..4 render jumlah pane benar, sinkron tidak loop, tab HP hanya render 1 chart, UI jurnal (filter → query, kartu, detail catatan simpan dengan versi).
- **QA browser**: PC 1/2/3/4 chart, sync tiap sakelar, layout simpan/ganti/hapus/default, dua tab browser untuk konflik, HP viewport tab chart & jurnal; screenshot di `docs/tasks/t13*-shots`.
- **Uji nyata (demo, baca-saja)**: sinkron jurnal akun demo, cocokkan jumlah deal dan net per posisi dengan riwayat terminal; ukur beban 4 chart (latensi tick, CPU).

## Pertanyaan untuk pengguna
- **Q1** Gambar tetap per simbol (sama di semua layout), bukan disalin per layout. Setuju?
- **Q2** Sinkron jurnal pertama mundur 1 tahun. Cukup?
- **Q3** Lampiran snapshot ikut backup harian?
- **Q4** Sesi Asia/London/NY memakai jam UTC di atas. Setuju, atau mau pakai definisi lain?

## Laporan review

### /plan-eng-review (2026-11-12, sesi anak, mode ringkas)
Target: dokumen ini. Rekomendasi diterapkan langsung ke rencana sebagai keputusan **E10-x**. Semuanya masih menunggu persetujuan pengguna bersama rencana. Kompleksitas: sekitar 25 file berubah/baru dan 4 kelas baru (`LayoutStore`, `JournalStore`, `JournalSync`, `ChartPane`). Pembagian menjadi 9 tugas berurutan dianggap sudah cukup kecil. Tidak ada fitur dipotong. Hasil: **scope accepted as-is**.

**Temuan**
1. `[CRITICAL] (confidence: 9/10) backend/tradedesk/supervisor.py:350`: `history()` → `self.request(account_id, lambda rid: GetHistory(...))` lewat worker yang sama dengan perintah order. Worker memproses berurutan, jadi sinkron jurnal 90 hari bisa menunda order manual beberapa detik. → **E10-1**: potongan sinkron **≤ 7 hari per permintaan**, jeda 200 ms antar-potongan, dan sinkron dilewati bila akun punya perintah order `queued/sending` (cek `commands`). Sinkron pertama 1 tahun berjalan bertahap di latar. Tes: perintah order yang datang saat sinkron berjalan tetap dieksekusi sebelum potongan berikutnya.
2. `[INFORMATIONAL] (confidence: 8/10) backend/tradedesk/orders.py:279`: `sl, tp = float(req.get("sl") or 0.0), ...`. Tabel `commands` sudah menyimpan SL yang dikirim aplikasi. → **E10-2**: SL awal diambil dari `commands` (order dari TradeDesk) lebih dulu, lalu `history_orders_get`, lalu null. Sumber SL dicatat di `journal_trades.sl_source`.
3. `[CRITICAL] (confidence: 8/10) rencana D10-1/D10-9`: `active` (dan `activeLayoutId` di `ui_settings`) ikut tersinkron ke server. Ganti tab di HP akan menulis layout, memancing konflik 409 di PC, dan memindahkan chart aktif PC. → **E10-3**: `active` slot dan layout aktif adalah **state per perangkat** (localStorage, dengan cadangan default server). Keduanya bukan bagian `LayoutDoc` yang di-autosave. Autosave hanya untuk perubahan isi (slot, grid, sync, panel).
4. `[INFORMATIONAL] (confidence: 7/10) rencana D10-3`: autosave saat drag splitter atau scroll bisa menulis puluhan kali. → **E10-4**: autosave ditulis hanya saat nilai stabil (debounce 1,5 dtk + bandingkan JSON dengan versi terakhir yang tersimpan). Ukuran panel ditulis saat pointerup. Scroll/zoom chart **tidak** disimpan.
5. `[INFORMATIONAL] (confidence: 5/10, perlu verifikasi) frontend/src (tidak ada pemakaian setCrosshair/executeAction)`: API sinkron crosshair dan scroll KLineChart v10.1 belum pernah dipakai di repo. → **E10-5**: T13A-3 dimulai dengan spike 1 jam (2 instance, sinkron crosshair + scroll). Bila API tidak ada, crosshair sinkron diganti garis vertikal overlay sendiri.
6. `[INFORMATIONAL] (confidence: 7/10) backend/tradedesk/account_admin.py:358`: `self.st["drawings"].delete_for_account(account_id)` adalah pola hapus akun. Jurnal dan lampiran wajib ikut di sana. File di disk dihapus **setelah** commit DB, dan kegagalan hapus file hanya dicatat log.
7. `[INFORMATIONAL] (confidence: 6/10) rencana D10-10`: akun netting (bukan hedging) memakai `position_id` yang sama untuk reversal `DEAL_ENTRY_INOUT`. → builder memecah trade pada deal INOUT (trade lama ditutup, trade baru dibuka dengan sisa volume). Ada kasus tes khusus.
8. `[INFORMATIONAL] (confidence: 7/10) frontend/src/App.tsx (412 baris, satu LiveChart)`: T13A-1 menyentuh pemilih akun di panel order. → wajib `/review` + `/careful`, serta tes "order memakai akun+simbol slot aktif, bukan slot lain". Bila chart aktif berganti, dialog konfirmasi order yang terbuka ditutup (sudah ada di Risiko).

**Arsitektur (alur data jurnal)**
```
supervisor (tiap 5 mnt / posisi tutup) ─► JournalSync.run(acc)
   ├ lewati bila commands queued/sending (E10-1)
   ├ loop potongan 7 hari: sup.history() ─► worker ─► MT5 history_deals/orders
   ├ upsert journal_deals (PK account,ticket)
   └ rebuild journal_trades utk position_id tersentuh (SL: commands → orders → null)
API /api/journal/* ─► JournalStore (baca) ─► journal_stats (fungsi murni)
```
Dua bentuk dipertimbangkan: (a) sinkron di worker dan (b) sinkron di supervisor lewat `request()`. Dipilih (b) karena semua penulisan DB tetap di proses API, sementara worker hanya membaca MT5 (pola yang sama dengan `/history`).

**Tes:** cakupan di "Rencana tes" ditambah tes E10-1 (order tidak tertahan), E10-3 (ganti tab HP tidak menulis server), E10-7 (INOUT), dan E10-2 (urutan sumber SL). Tidak ada tes lama yang menjadi usang.
**Performa:** indeks `journal_trades(account_id, close_ms)` dan `journal_deals(account_id, position_id)`. Statistik dihitung di memori atas hasil filter (estimasi < 50 ribu trade per tahun untuk pengguna pribadi, aman). Endpoint stats dibatasi rentang maksimal 5 tahun.
**Outside voice:** tidak dijalankan (review Codex dimatikan pengguna).

REALITY: premise-table pass (fakta kode di tabel "Kondisi kode", unverified=1: API crosshair KLineChart) store.ts:1
REALITY: already-done pass (belum ada layouts/journal di backend) backend/tradedesk/
REALITY: binding-decisions pass (aturan demo-only dan tanpa order dipertahankan) CLAUDE.md
REALITY: deferred-asks pass (semua butir A/B/C dari permintaan tercakup) docs/designs/tahap-10-plan.md

### /plan-design-review (2026-11-12, sesi anak, mode ringkas, tanpa mockup)
Acuan: `DESIGN.md` (token, `Button`, `Modal`, `Splitter`, ikon lucide). Rating awal **5/10**: rencana menjelaskan data dan alur, tetapi belum mengatur keadaan kosong/muat/galat dan hierarki layar Jurnal. Rekomendasi di bawah ditambahkan sebagai **G10-x** dan menunggu persetujuan pengguna. Rating setelah rekomendasi: **8/10**. Sisa pekerjaan: QA visual saat dibangun.

- **G10-1 Hierarki multi-chart.** Header per chart setinggi 24 px (`--fs-xs`, `--text-muted`) berisi `SIMBOL · TF · tipe` + inisial akun. Chart aktif: batas 2 px `--accent` + header teks `--text`. Chart non-aktif: batas 1 px `--border`. Dengan grid 1, header disembunyikan agar tampilan 1 chart tidak berubah (batas keras).
- **G10-2 Panel order menyebut chart aktif.** Judul panel menjadi `Order · EURUSD · Demo-1`. Bila slot aktif berganti, judul berkedip `--accent` 300 ms. Ini mitigasi visual risiko "order ke chart yang salah".
- **G10-3 Keyboard dan a11y.** `Alt+1..4` memilih chart. `Ctrl+S` menyimpan layout. Pane chart memakai `role="region"` + `aria-label="Chart 2: XAUUSD H1"` dan `aria-current` pada pane aktif. Target sentuh tab HP ≥ 44 px.
- **G10-4 Pemilih grid.** Popover berisi 6 ikon grid (lucide `square`, `columns-2`, `rows-2`, `layout-panel-left`, dan sejenisnya) + 4 sakelar sinkron (checkbox berlabel), bukan menu bertingkat.
- **G10-5 Keadaan Jurnal.** *Kosong*: "Belum ada trade tertutup di periode ini" + tombol "Ubah periode". *Sinkron pertama*: bar progres per akun ("Mengambil riwayat… 3/52 minggu"), sementara statistik yang sudah ada tetap tampil. *Galat sinkron*: banner `--warn` dengan pesan + "Coba lagi". Akun mati: chip abu "terakhir sinkron 12:04". Trade tanpa R: sel "—" dengan tooltip "Tanpa SL awal".
- **G10-6 Hierarki layar Jurnal.** Urutan: (1) filter satu baris, (2) 6 angka ringkasan dalam satu strip angka besar `--fs-lg` tabular, **bukan** kartu bertumpuk, (3) kurva equity selebar penuh 200 px, (4) tab kelompok, (5) tabel trade. Warna net memakai `--up`/`--down`. Mata uang campuran tampil sebagai strip terpisah per mata uang.
- **G10-7 Jurnal di HP.** Filter masuk bottom sheet, strip ringkasan 3×2, kurva 140 px, tabel diganti daftar baris 2 tingkat (simbol+net / waktu+R), dan detail trade sebagai bottom sheet penuh.
- **G10-8 Manajer layout.** Nama layout dipotong 24 karakter dengan ellipsis + `title`. Titik "belum disimpan" 6 px `--warn`. Banner konflik memakai pola banner yang sudah ada (bukan modal) agar chart tidak terhalang.
- **G10-9 Lampiran.** Thumbnail 96×64 dengan `object-fit: cover`, klik untuk membuka penampil ukuran penuh di `Modal`. Unggahan menampilkan progres dan galat ukuran ("Maks 2 MB").

Mockup tidak dibuat (designer gstack tidak dipakai di proyek ini). Acuan visual memakai komponen yang sudah ada dan `mockup/index.html`.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| Eng Review | `/plan-eng-review` | arsitektur & tes | 1 | ISSUES_FOUND (diterapkan sebagai E10-1..8, menunggu persetujuan) | 2 critical, 6 informational |
| Design Review | `/plan-design-review` | UI multi-chart & jurnal | 1 | ISSUES_FOUND (diterapkan sebagai G10-1..9, menunggu persetujuan) | 5/10 → 8/10 |
| Outside Voice | Codex | opini kedua | 0 | disabled | — |

VERDICT: rencana siap disetujui pengguna. Review berjalan dalam mode ringkas di sesi anak, jadi keputusan per temuan diserahkan ke persetujuan pengguna secara keseluruhan.

**UNRESOLVED DECISIONS:**
- Q1 gambar per simbol, bukan per layout
- Q2 sinkron jurnal pertama 1 tahun
- Q3 lampiran ikut backup harian
- Q4 definisi jam sesi Asia/London/NY
- Persetujuan E10-1..8 dan G10-1..9
