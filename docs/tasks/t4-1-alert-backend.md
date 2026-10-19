# Tugas: Tahap 4 T1 — alert di backend

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Alert harga dicek di server dari tick worker dan tetap jalan saat browser tertutup. Alert terpicu tepat sekali, tidak hilang karena chart ditutup, dan tidak pernah diam tanpa tanda saat akun putus. Acuan: docs/designs/tahap-4-plan.md §3, temuan S1, R2 (D3), T1 di "Implementation Tasks".

## Lingkup
- File yang boleh diubah: `backend/tradedesk/{worker,supervisor,alerts,api}.py` (alerts.py baru), `backend/tests/{test_worker,test_alerts,test_quotes}.py` (test_alerts.py baru).
- File yang TIDAK boleh disentuh: frontend, `orders.py`, `drawings.py`, `run-tailscale.ps1`. Web Push (T2) **belum** dikerjakan: sediakan titik sambung `notify(kind, payload)` yang bisa disuntik (bawaan: tidak melakukan apa-apa), T2 yang mengisinya.

## Langkah
1. **S1, worker tick-only.** `worker.py` Subscribe/Unsubscribe (±baris 127-141): catat langganan tick-saja (`tf=None`) di `self.tick_only: set[str]`. Unsubscribe dengan `tf=None` melepas dari `tick_only`. `tick_symbols` dibuang hanya bila tidak ada `bar_subs` untuk simbol itu **dan** simbol tidak di `tick_only`. Tes regresi di test_worker: (a) bar sub + tick-only, lalu Unsubscribe bar → simbol tetap di-poll; (b) tanpa tick-only → tetap dilepas seperti sekarang.
2. **alerts.py** (pola store SQLite WAL seperti `drawings.py`): tabel `alerts` persis seperti rencana §3 (id, account_id, symbol, cond 'cross'|'up'|'down', price, ref_side ±1, message, status 'active'|'fired'|'cancelled', version, created_at, updated_at, fired_at, fired_price; INDEX (account_id, status)). Batas: 200 alert aktif per akun, pesan ≤ 200 karakter.
3. **Pemeriksa** (`AlertChecker` di alerts.py, berjalan di proses utama, tanpa panggilan MT5): `on_tick(account_id, symbol, bid)`. Sisi sekarang = +1 bila bid > price, −1 bila bid < price (bid == price dianggap sudah menyentuh, ke sisi seberang ref_side). Terpicu bila sisi ≠ ref_side dan sesuai cond (`up`: ref_side −1 → +1; `down`: +1 → −1; `cross`: keduanya). Ubah status active→fired dengan CAS (`WHERE status='active' AND version=?`) agar dua tick cepat hanya menghasilkan satu event. Cache alert aktif di memori per (akun, simbol), dimuat ulang saat CRUD.
4. **Langganan tick milik server:** `sync_subscriptions()` saat start dan setiap CRUD: `sup.subscribe(akun, simbol, None)` untuk tiap (akun, simbol) dengan alert aktif, `unsubscribe` bila tidak ada lagi. Jangan dobel-subscribe (simpan set yang sudah dilanggan).
5. **API** di api.py (wajib `require_session`; yang mengubah wajib `require_csrf`):
   - `GET /api/alerts?account_id` → daftar + field `monitored` (bool, D3).
   - `POST /api/alerts` {id (uuid dari browser), account_id, symbol, cond, price, message} → server hitung ref_side dari bid terakhir yang diterima pemeriksa; belum ada tick → 503 "Menunggu harga". Id sama dikirim ulang → kembalikan yang ada (idempoten).
   - `PUT /api/alerts/{id}` {version, price?, cond?, message?, reactivate?} → versi lama 409; ref_side dihitung ulang dari bid terakhir; reactivate membuat status active lagi.
   - `DELETE /api/alerts/{id}?account_id`.
   - Validasi 422: cond tak dikenal, price ≤ 0 / bukan angka, pesan terlalu panjang, batas 200.
6. **Event WS:** `alert_fired {id, account_id, symbol, price, message, fired_at}` dan `alerts_changed {account_id}`. Tambahkan ke `TRADE_EVENTS` dengan kunci latest-wins: alert_fired per `id`, alerts_changed per `account_id` (pola `drawings_changed`, api.py ±baris 40 dan 82-90). Resync yang sudah ada tetap berlaku.
7. **D3 "tidak dipantau":** pemeriksa melacak state akun dari event `account`/health supervisor (lihat bagaimana `on_sup_event` menerima state). Akun ber-alert aktif yang tidak HEALTHY → `monitored=false` di GET dan event `alerts_changed`. Bila tidak HEALTHY > 60 dtk (jam disuntik, `now`) → panggil `notify("unmonitored", {...})` sekali; saat kembali HEALTHY setelah itu → `notify("monitored", {...})` sekali. Saat alert terpicu → `notify("fired", {...})`. Notify tidak boleh melempar ke pemeriksa (tangkap dan log).
8. Tes `test_alerts.py` (fake_mt5/pola test_drawings + test_quotes): CRUD, sesi + CSRF, 409 versi, 503 tanpa tick, idempoten POST, batas & 422, ref_side, cross/up/down, sisi sama tidak terpicu, celah harga (alert dibuat, "restart" = checker baru dari DB yang sama, tick pertama di seberang memicu), sekali terpicu, sync langganan (subscribe/unsubscribe dipanggil benar), D3 dengan jam palsu (sebelum 60 dtk tidak notify, sesudahnya sekali, pulih sekali), alert_fired latest-wins di test_quotes.

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus (dari folder backend)
- [ ] Tes frontend: `npm test` tetap lulus (tidak ada perubahan frontend)
- [ ] Semua butir Langkah 1–8 punya tes
- [ ] Commit dengan pesan jelas ("Tahap 4 T1: ...")

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada (mis. state akun tidak tersedia di proses utama seperti diasumsikan di Langkah 7)
- Butuh keputusan pengguna atau menyentuh order/akun di luar lingkup
- Jangan menjalankan server terhadap database pengguna; uji nyata bukan bagian tugas ini

## Laporan (diisi pelaksana)
Selesai. Backend 263 tes lulus, frontend 134 tes lulus (tidak ada perubahan frontend). Semua Langkah 1-8 punya tes.

Yang dibuat:
- worker.py: `tick_only` (S1) + 2 tes regresi di test_worker.
- alerts.py baru: `AlertStore` (tabel persis §3, CAS `fire`, batas 200 aktif, pesan <= 200) dan `AlertChecker` (on_tick, cache per (akun, simbol), `sync_subscriptions`, D3 lewat `on_health` + `check_monitoring`, `notify` bisa disuntik dan exception-nya ditangkap).
- api.py: `create_app(..., notify=...)`; checker ada di `app.state.alerts`; tick/health dari `on_sup_event` diteruskan ke checker; `_quote_loop` memanggil `check_monitoring()` tiap 250 ms; route GET/POST/PUT/DELETE `/api/alerts`; `alert_fired` (latest-wins per id) dan `alerts_changed` (per akun) masuk `TRADE_EVENTS`.

Keputusan kecil yang perlu dilihat reviewer:
- GET `/api/alerts` mengembalikan `{alerts: [...], monitored: bool}`; POST/PUT mengembalikan `{alert, created?}`. Event `alerts_changed` membawa `monitored` juga.
- PUT yang hanya mengubah pesan **tidak** menghitung ulang ref_side (dan tidak butuh tick); ref_side dihitung ulang bila price/cond/reactivate berubah. Menyimpang tipis dari "selalu dihitung ulang" agar edit pesan tidak menelan lintasan yang belum terdeteksi.
- DELETE menghapus baris sungguhan (status 'cancelled' belum dipakai).
- Bid == level saat membuat alert -> ref_side +1.
- POST tanpa tick -> 503 saja; server tidak otomatis berlangganan simbol itu (bergantung pada chart browser yang sudah berlangganan quote). Bila ingin otomatis, itu tambahan kecil.
- `check_monitoring` mulai menghitung 60 dtk dari saat pertama akun ber-alert terlihat tidak HEALTHY (termasuk saat server baru start, state awal STARTING).
- Satu pemeriksa saja di proses utama; kunci RLock karena route sync jalan di threadpool.

## Review (diisi perancang)
Diterima (Opus, 2026-10-19). `pytest -q` dijalankan ulang: 263 lulus. Diff fac4f97 dibaca: S1 di worker benar (tick_only dilepas hanya lewat Unsubscribe tf=None), `fire` memakai CAS status+versi sehingga satu event per alert, notify ditangkap. Keputusan kecil pelaksana diterima: PUT pesan saja tidak menghitung ulang ref_side; DELETE menghapus baris; POST tanpa tick → 503 (browser membuat alert dari chart yang sudah berlangganan). Catatan untuk T5 (UI): alert `up` yang dibuat saat harga sudah di atas level tidak akan pernah terpicu; dialog sebaiknya memperingatkan. Uji nyata menunggu T6.
