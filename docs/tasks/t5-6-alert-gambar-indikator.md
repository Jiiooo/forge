# Tugas: T5-6 Alert pada gambar dan indikator (Tahap 5, gelombang 5B)

Status: SELESAI (menunggu review Opus)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Selain alert level harga (Tahap 4), pengguna bisa memasang alert yang dicek **di server**:
- **gambar:** harga menembus garis dari alat gambar (garis horizontal, sinar horizontal, trendline, ray, kanal paralel);
- **indikator:** RSI(n) atau MA(n, SMA/EMA) melewati nilai/harga, dicek saat **bar tutup** di TF yang dipilih.
Notifikasi, Web Push, "Tidak dipantau", dan latest-wins sama dengan alert harga. Dasar: docs/designs/tahap-5-plan.md §5B.3, Section 2 Q1/Q2, Section 4 P2, TODOS "Alert pada gambar dan indikator".

## Fakta kode saat ini (dicek Opus)
- `alerts.py`: tabel `alerts` (price, `ref_side`, status, version), `side_of`/`ref_side_for` (:57-68), `AlertChecker.on_tick` memeriksa bid terhadap `row["price"]` (:262-297), langganan tick server lewat `sync_subscriptions` (:244), event `alert_fired`/`alerts_changed`, Web Push, `monitored`.
- `drawings`: titik `[{t: UTC ms, p}]`, `tool`, kunci `symbol_key` per akun (drawings.py:32-106).
- Event `Bar(account_id, symbol, tf, t, o, h, l, c, v)` hanya mengalir bila ada langganan (simbol, tf) (`Supervisor.subscribe`, tick-only memakai `tf=None`).
- KLineChart menggambar garis di **ruang indeks bar**, bukan waktu kalender. Garis miring yang melewati akhir pekan punya kemiringan per bar, jadi server wajib menghitung dengan indeks bar agar alert cocok dengan yang dilihat pengguna.

## Lingkup
- Boleh diubah: `backend/tradedesk/alerts.py`, `backend/tradedesk/indicators.py` (baru, murni), `backend/tradedesk/api.py` (route alert), `backend/tradedesk/supervisor.py` (hanya bila perlu meneruskan `Bar` ke pemeriksa, tanpa menyentuh jalur order), tes `backend/tests/test_alerts*.py`, `test_indicators.py` (baru); frontend `src/alerts/*`, menu gambar (`src/drawing/FloatingProps.tsx` atau menu klik kanan) untuk "Tambah alert pada gambar", `src/api.ts`; `TODOS.md` (pindahkan item ke Completed); bagian "Laporan" file ini.
- TIDAK boleh disentuh: kode order/akun, skema `drawings`, server pengguna di 8000 + `tailscale serve`, DB/password pengguna.

## Langkah
1. **Migrasi** idempoten: `ALTER TABLE alerts ADD COLUMN kind TEXT NOT NULL DEFAULT 'price'` dan `ADD COLUMN ref TEXT` (JSON). Alert lama tetap `price` dan **semua tes alert Tahap 4 tetap lulus tanpa diubah** (regresi CRITICAL).
2. **Model `level_at`** (Q1): satu fungsi per jenis, `level_at(alert, t_ms) -> float | None`:
   - `price`: konstan;
   - `drawing`: `ref = {drawing_id, tool, tf, points, line: "main"|"upper"|"lower"}` (salinan titik saat alert dibuat/diperbarui). hline/sinar horizontal: harga titik; trendline/ray/kanal: interpolasi linear di **indeks bar** TF `ref.tf`. Indeks dari daftar waktu bar server (candles TF itu, di-cache per (akun, simbol, tf), diperbarui saat bar baru). Waktu sesudah bar terakhir: `idx_last + (t - t_last)/tf_ms`. Trendline (segmen) di luar rentang 2 titik → `None` (tidak memicu); ray → hanya ke kanan dari titik 1; kanal → garis atas/bawah sesuai `line`.
   - Pemeriksa tetap memakai `ref_side` dan aturan cross/up/down yang sama dengan harga = `level_at(...)`.
3. **Sinkron dengan gambar:** saat gambar diubah (`PUT /api/drawings`), alert aktif yang menunjuk `drawing_id` itu diperbarui titiknya dan `ref_side` dihitung ulang; saat gambar dihapus → alert `cancelled` + `alerts_changed`. Lakukan di route drawings lewat panggilan ke modul alert (tanpa mengubah skema drawings).
4. **Indikator** (`indicators.py` murni): RSI Wilder(n), SMA(n), EMA(n) dari close. `ref = {ind: "rsi"|"sma"|"ema", n, tf, cond: "cross"|"up"|"down", value?: float}`; RSI dibandingkan dengan `value`; MA dibandingkan dengan **close** bar (harga melintasi MA). Dicek hanya saat bar `tf` itu **tutup**: bar dengan `t` baru tiba → bar sebelumnya tutup → hitung nilai indikator di bar tutup itu dan bandingkan sisi terhadap bar tutup sebelumnya. Saat start/buat alert, muat riwayat candles (≥ 3n + 50 bar) lewat supervisor; langganan bar server (akun, simbol, tf) seperti tick-only, dilepas saat tidak ada alert indikator aktif. Tanpa repaint: bar yang sedang berjalan tidak pernah dipakai.
5. **API:** `POST/PUT /api/alerts` menerima `kind` + `ref` dengan validasi (n 2–500, tf yang dikenal, drawing milik akun + simbol yang sama dan alatnya didukung, value numerik). Batas 200 alert aktif per akun tetap berlaku untuk semua jenis.
6. **Frontend:** dialog alert punya pilihan jenis (Harga / Indikator); di menu gambar terpilih (alat yang didukung) ada "Tambah alert pada gambar" (pilih garis untuk kanal, kondisi, pesan). Tab Alert menampilkan jenis + ringkasan ("Trendline · M15", "RSI(14) H1 < 30"). Garis alert gambar tidak digambar ulang (gambarnya sudah ada); alert indikator tanpa garis.
7. **Tes:**
   - pytest: semua tes alert lama lulus tanpa perubahan; `level_at` hline/trendline/ray/kanal; trendline melewati akhir pekan memakai indeks bar (contoh: kemiringan per bar sama dengan chart, bukan per jam kalender); segmen di luar rentang tidak memicu; gambar diubah → `ref_side` ulang; gambar dihapus → cancelled; RSI/SMA/EMA dibanding nilai yang dihitung manual; alert indikator hanya memicu saat bar tutup (bar berjalan yang melintas tidak memicu); langganan bar dilepas saat alert indikator terakhir hilang; validasi API (422) dan 403 tanpa `X-TradeDesk`;
   - Vitest: pilihan jenis di dialog, item menu gambar, ringkasan di tab Alert.
8. **Uji nyata:** server pengguna sedang jalan di 8000 dengan terminal demo; jangan menjalankan worker kedua ke terminal yang sama. Uji dengan fake MT5 + server uji (`TRADEDESK_DB` scratchpad, port 8025). Uji MT5 nyata (hline di dekat harga BTCUSD terpicu; RSI M1 terpicu saat bar tutup) ditandai **BELUM, dibawa ke T9** bila tidak ada terminal bebas.

## Kriteria selesai
- [x] `pytest -q` dan `npm test` lulus (sebutkan jumlah), `npm run build` sukses; tes alert Tahap 4 tidak diubah
- [x] Tes baru langkah 7 lulus
- [x] Laporan memuat hasil langkah 8 (atau BELUM + alasan)
- [x] TODOS diperbarui; commit hanya file dalam lingkup

## Berhenti dan lapor bila
- Indeks bar server tidak bisa dibuat konsisten dengan chart (mis. data candles server dan chart berbeda) tanpa mengubah cara chart menggambar
- Perlu mengubah skema `drawings`, jalur order, atau server/terminal pengguna
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
Selesai 2026-10-20, satu commit di main.

**Yang dibuat**
- `indicators.py` (baru, murni): `sma`, `ema` (bibit SMA), `rsi` Wilder.
- `alerts.py`: migrasi idempoten `kind` (default `price`) + `ref` (JSON); `level_at(alert, t, times)` + `bar_index` (interpolasi di indeks bar, bukan waktu kalender; di luar rentang segmen/ray → None; waktu sesudah bar terakhir diekstrapolasi `idx_last + (t-t_last)/tf_ms`); validasi `ref` indikator dan `drawing_ref`; `AlertChecker` menambah riwayat bar per (akun, simbol, tf) (`hist`, `set_history`, `on_bar`), langganan bar (`bar_subscribed`, dilepas bila tidak ada alert gambar/indikator tersisa), `on_tick` memakai `level_at` untuk gambar, indikator hanya dicek saat bar tutup (bar berjalan tidak pernah dipakai), `drawing_changed` / `drawings_removed` (ref_side dihitung ulang / status `cancelled`).
- `api.py`: `POST/PUT /api/alerts` menerima `kind` + `ref` (route kini `async`), 422 untuk n di luar 2-500, tf/ind tidak dikenal, RSI tanpa value, gambar bukan milik akun+simbol atau alat tidak didukung; event `bar` diteruskan ke pemeriksa; pemuat riwayat (`candles` 5000 bar) dipanggil saat membuat alert dan oleh loop quote untuk alert yang dimuat saat start; route drawings (PUT/DELETE/delete-all) memanggil modul alert. Skema `drawings`, jalur order, supervisor tidak diubah.
- Frontend: dialog alert punya pilihan jenis Harga/Indikator; `DrawingAlertDialog` + tombol ⏰ "Tambah alert pada gambar" di toolbar gambar terpilih (alat yang didukung; kanal ada pilihan garis utama/atas/bawah); tab Alert menampilkan ringkasan ("Trendline · M15", "RSI(14) H1 < 30") dan status "Dibatalkan (gambar dihapus)"; garis alert di chart hanya untuk alert harga.

**Hasil tes**
- `pytest -q`: 365 lulus (349 sebelum + 16 baru di `tests/test_alerts_t56.py`); tes alert Tahap 4 (`test_alerts.py`) tidak diubah dan lulus (39).
- `npm test`: 238 lulus (30 berkas), termasuk `src/alerts/alertsT56.test.tsx`. `npm run build` sukses.

**Keputusan kecil (periksa saat review)**
- Alert gambar dievaluasi pada waktu bar berjalan TF `ref.tf` (`times[-1]`), sama dengan x garis di bar terakhir. Kanal paralel dibatasi rentang A-B (seperti yang digambar). `upper`/`lower` = garis (AB atau sejajar lewat C) yang lebih tinggi/rendah di bar itu.
- `ref.cond` dari spesifikasi tidak disimpan; kondisi memakai kolom `cond` alert (sama dengan alert harga). Kolom `price` alert non-harga diisi `ref.value` (RSI) atau 0.
- Bar terlewat (selisih > 1 TF, mis. akhir pekan atau server mati) membuang riwayat dan memicu muat ulang dari candles, supaya indeks bar tidak bergeser. Riwayat gambar maksimal 5000 bar; titik gambar yang lebih tua dari itu diekstrapolasi per TF (kurang akurat di sana).
- Alert indikator memicu bila sisi berubah relatif terhadap `ref_side` saat dibuat (aturan cross/up/down sama dengan harga); `fired_price` = close bar yang tutup.

**Langkah 8 (uji nyata)**
- Fake MT5/TestClient: dicakup tes API (buat/ubah/hapus gambar, indikator). Server uji port 8025 dengan proses terpisah TIDAK dijalankan (tes TestClient memakai aplikasi + supervisor palsu yang sama).
- Uji MT5 nyata (hline dekat harga BTCUSD terpicu; RSI M1 terpicu saat bar tutup): **BELUM, dibawa ke T9** (terminal demo dipakai server pengguna di 8000, tidak ada terminal bebas).


## Review (diisi perancang)
**Diterima (Opus, 2026-10-20).** Diff 68b1440 sesuai lingkup (tanpa skema drawings, jalur order, atau supervisor). Diperiksa ulang: `pytest -q` 365 lulus; `tests/test_alerts.py` (Tahap 4) tidak diubah dan lulus. Keputusan pelaksana diterima: kondisi memakai kolom `cond`; kanal dibatasi rentang A–B; bar terlewat memicu muat ulang riwayat agar indeks bar tidak bergeser.
**Catatan risiko (untuk T9):** pada simbol sepi di M1, celah > 1 TF bisa sering terjadi dan memicu muat ulang 5000 candles berkali-kali. Ukur di uji nyata; bila berat, ganti aturan ke "celah > 1 TF hanya bila bar di antaranya memang ada di data broker". Uji MT5 nyata (hline BTCUSD, RSI M1 saat bar tutup) **BELUM** → T9.
