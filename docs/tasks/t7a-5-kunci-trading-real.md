# Tugas: T7A-5 — Trading di akun real dengan kunci tiga lapis

Status: SELESAI (review diterima)
Perancang: Opus · Pelaksana: Sonnet
Wajib setelah selesai: `/review` Opus (kode order/akun) dan `/cso`.

## Tujuan
Membuka trading manual **dan** bot di akun real (keputusan pengguna D2 + D8 = "Real sama seperti demo", 2026-10-27) hanya bila tiga kunci terpenuhi, dengan default **tertutup**:
1. **Kunci server:** env `TRADEDESK_ALLOW_REAL=1`, disetel pengguna sendiri.
2. **Kunci akun:** saklar "Izinkan trading real" per akun, dinyalakan dengan mengetik id akun + password aplikasi, terikat ke `login+server` akun saat dinyalakan.
3. **Kunci bot:** saklar "Izinkan bot di real" per bot (ketik id bot), di atas kunci 1–2.

Acuan: docs/designs/tahap-7-plan.md 7A.7 (butir 1–7), ledger R2 dan R8, temuan A8 dan A9, Tahap 6 rem 4.2 dan D2 (docs/designs/tahap-6-plan.md).

**Aturan pengujian (mutlak):** semua tes memakai `fake_mt5`/supervisor palsu. Sesi AI **tidak pernah** menjalankan server dengan `TRADEDESK_ALLOW_REAL=1`, tidak pernah menyalakan kunci akun di DB pengguna, dan tidak pernah mengirim order ke akun real. Order real pertama dilakukan pengguna sendiri setelah `/review` + `/cso` lulus.

## Keputusan (Opus)

### Satu sumber keputusan
Semua jalur order sudah lewat `submit_command` → `Supervisor.trade_block_reason` (supervisor.py:313-327; dipakai juga di api.py:618 cockpit preview, :743 open-risk, :797). Kunci 1–2 diterapkan **hanya** di `trade_block_reason`; jangan membuat pemeriksaan kedua yang bisa menyimpang.
- `trade_mode` `demo` → seperti sekarang.
- `trade_mode` `real` atau `contest` → `None` (boleh) hanya bila: `settings.allow_real` True **dan** kunci akun aktif **dan** `login/server` yang tersimpan di kunci sama dengan `spec.login/spec.server` akun saat ini. Selain itu pesan yang menyebut kunci mana yang kurang: "Trading real belum diizinkan di server (TRADEDESK_ALLOW_REAL)", "Trading real belum dinyalakan untuk akun ini", "Identitas akun berubah sejak trading real dinyalakan; nyalakan ulang".
- `trade_mode` lain/None → tetap ditolak.
Supervisor menerima fungsi `real_allowed(account_id) -> str | None` (disuntik dari api.py) supaya tidak bergantung langsung pada registry/env; tes menyuntik palsu.

### Penyimpanan
- `Settings.allow_real: bool` dari `TRADEDESK_ALLOW_REAL == "1"` (persis "1").
- Kolom `accounts.real_enabled_at INTEGER`, `real_login INTEGER`, `real_server TEXT` (migrasi idempoten pola T7A-1). Matikan = ketiganya NULL.
- Kolom `bots.allow_real INTEGER NOT NULL DEFAULT 0` (migrasi idempoten di `BotStore`).
- Tabel `account_events(id INTEGER PK, account_id, t INTEGER ms, kind TEXT, detail TEXT JSON)`: `real_enabled`, `real_disabled`, `real_order` (setiap `submit_command` yang lolos untuk akun non-demo: client_id, kind, symbol, volume), `bot_real_enabled`, `bot_real_disabled`. Ikut backup otomatis (file DB sama).

### Route
- `POST /api/accounts/{id}/real-trading` `{enable: true, confirm_id, password}`: `confirm_id == id`; password diverifikasi lewat `Auth` dengan **penghitung gagal yang sama dengan login** (5 gagal/5 menit → 429); akun harus `trade_mode` real/contest menurut heartbeat; boleh dinyalakan walau env belum diset (UI menulis bahwa server masih terkunci). Simpan login/server dari `spec`. Catat `real_enabled`.
- `POST /api/accounts/{id}/real-trading` `{enable: false}`: tanpa password. Catat `real_disabled`.
- `GET /api/accounts` menambah `real_trading: {server_allowed, account_enabled, identity_ok}` per akun.
- `PUT /api/bots/{id}/allow-real` `{enable, confirm_id}`: `confirm_id == bot id`; menyalakan hanya bila akun bot non-demo dan kunci 1–2 lengkap. Catat event.
- Semua tulis butuh CSRF + sesi (pola yang ada).

### Bot (rem 4.2 dan restart)
- Rem 2 (`bots.py` `_brake` ±baris 406): `demo` → lanjut; non-demo → lanjut **hanya** bila `bot.allow_real` True **dan** `sup.trade_block_reason(acc_id) is None`; selain itu tetap `block_real` + `Rejected("not_demo")` seperti sekarang. Rem lain (kill switch, SL wajib, lot maks, risiko %, rugi harian, posisi maks) tidak berubah dan tetap berlaku untuk real.
- `BLOCKED_REAL`: bot yang sudah BLOCKED_REAL boleh kembali ke `STOPPED` lewat tombol baru "Buka blokir" hanya bila ketiga kunci lengkap (tes); selain itu tetap hanya bisa dihapus.
- Restart server (D2 Tahap 6, `_try_resume`/`_resume_brake`): bot di akun non-demo yang tadinya RUNNING **tidak pernah** lanjut otomatis → `PAUSED` + Web Push "Bot <id> di akun REAL dijeda setelah restart; tekan Mulai bila ingin lanjut". Bot demo tidak berubah.
- Mematikan kunci akun atau env saat bot real RUNNING → intent berikutnya ditolak lewat rem 2 (bot jadi BLOCKED_REAL). Tes.

### UI
- Tab Akun: per akun real/contest tampil status tiga kunci dan tombol "Izinkan trading real" → dialog: peringatan merah "Order sungguhan memakai uang Anda", ketik id akun, password aplikasi. Tombol "Matikan trading real" langsung (tanpa password).
- Banner merah **REAL** di panel order, cockpit (baris akun real), dan tab Bot ketika akun yang dipilih real.
- `App.tsx`/`OrderPanel`: `canTrade` tidak lagi `tradeMode === 'demo'`, tetapi `ready && (tradeMode === 'demo' || akun.real_trading semua true)`. Untuk akun real, **setiap** order lewat dialog konfirmasi (abaikan setelan satu-klik bila ada) dan dialog menulis "AKUN REAL".
- Tab Bot: saklar "Izinkan bot di real" per bot (ketik id bot), hanya tampil untuk bot di akun non-demo; badge REAL.
- Layar 375 px tetap terbaca.

### Tambahan 2026-10-28: lapis worker
`WorkerCore._account_block` (worker.py) menolak SETIAP order non-demo sebelum `order_send`, lepas dari `trade_block_reason`; tanpa perubahan di sana kunci 1–3 tidak berguna. Keputusan Opus (disetujui pengguna di sesi ini): lapis worker tetap memeriksa sendiri, tidak hanya percaya flag dari supervisor.
1. Cek identitas terminal dan pembacaan `trade_mode` dari `account_info()` tetap. `demo` tidak berubah. `real`/`contest` diizinkan HANYA bila (i) `os.environ.get("TRADEDESK_ALLOW_REAL") == "1"` di proses worker (diwarisi dari server saat spawn) DAN (ii) baris `accounts` akun itu di DB punya `real_enabled_at` terisi dan `real_login`/`real_server` sama dengan `ai.login`/`ai.server` terminal saat itu. Selain itu ditolak dengan pesan yang menyebut kunci yang kurang. Mode lain/unknown tetap ditolak.
2. Pembacaan DB lewat koneksi `CommandStore` worker: metode baru `CommandStore.real_key(account_id) -> (real_enabled_at, real_login, real_server)`; tabel/kolom/baris tidak ada → terkunci. Worker tanpa store tetap tidak bisa order.
3. Tidak ada flag baru di `ExecuteCommand`. Selain `_account_block` dan `real_key`, worker tidak diubah.
4. Tes: `test_real_keys.py` (matriks worker env × kunci DB × login terminal).

## Lingkup
- Boleh diubah: `config.py` (`allow_real`), `registry.py` (kolom real + `account_events`), `supervisor.py` (`trade_block_reason` + injeksi `real_allowed`), `api.py` (route di atas, wiring, catat `real_order` di `submit_command`), `auth.py` (verifikasi password ulang dengan penghitung gagal, tanpa mengubah login), `bots.py` (rem 2, BLOCKED_REAL buka blokir, resume real → PAUSED, kolom `allow_real`), frontend (`api.ts`, `App.tsx`, `OrderPanel.tsx`, cockpit, `bots/*`, `accounts/*`, `StatusPanel.tsx`, CSS), tes baru `test_real_keys.py` + baris baru di tes yang ada, Vitest, file tugas ini.
- TIDAK boleh disentuh: worker (cek identitas tetap), logika `orders.py` selain yang perlu dicatat, launcher/autostart/`run-tailscale.ps1` (env **tidak** ditambahkan ke skrip mana pun), DB/password pengguna, `accounts.json`, folder `D:\MT5\*`, server port 8000.

## Langkah
1. Baca acuan, `trade_block_reason` dan semua pemanggilnya (`grep -rn trade_block_reason backend`), `submit_command` di api.py, `_brake`/`_try_resume`/`_resume_brake`/`block_real` di bots.py, `auth.py`, OrderPanel/cockpit/BotsTab.
2. Tes dulu, `test_real_keys.py` (CRITICAL): tabel `trade_mode` {demo, real, contest, None} × env {0, 1} × kunci akun {mati, nyala, nyala-identitas-beda} → hasil `trade_block_reason` dan hasil `POST /api/commands` (order ditolak/diterima; worker palsu menerima `ExecuteCommand` hanya pada kombinasi yang boleh). Bot: matriks {akun demo, real} × kunci 1–2 × `allow_real` → rem 2; restart dengan bot real RUNNING → PAUSED; matikan kunci saat RUNNING → BLOCKED_REAL; buka blokir hanya dengan tiga kunci. Route: password salah → 401 dan dihitung; 5× → 429; confirm_id salah; akun demo tidak bisa menyalakan kunci; CSRF wajib. `account_events` tercatat untuk tiap kejadian. Env `TRADEDESK_ALLOW_REAL` bernilai `"true"`/`"yes"`/`"0"` → tetap terkunci.
3. Regresi: semua tes lama (`test_trade_api.py`, `test_bot*.py`, `test_submit_command.py`, cockpit) lulus **tanpa diubah**; perilaku demo identik.
4. Implementasi backend, lalu frontend + Vitest (canTrade per kombinasi, dialog izinkan, banner REAL, konfirmasi wajib untuk real, saklar bot).
5. `pytest -q`, `npm test`, `npm run build` lulus. Tidak ada uji nyata dengan akun real; cukup jalankan server uji port 8011 dengan DB uji dan `accounts.json` uji `[]` untuk memeriksa UI terbuka tanpa error (opsional).
6. Isi Laporan, commit file yang kamu ubah.

## Kriteria selesai
- [ ] `test_real_keys.py` mencakup semua matriks di langkah 2 dan lulus; tes lama lulus tanpa diubah
- [ ] Tanpa env, tanpa kunci akun, atau identitas berubah → order real ditolak di semua jalur (HTTP, cockpit, bot)
- [ ] Bot real tidak pernah lanjut otomatis setelah restart
- [ ] Tidak ada skrip/launcher yang menyetel `TRADEDESK_ALLOW_REAL`; tidak ada order ke akun real selama tugas
- [ ] `pytest -q`, `npm test`, `npm run build` lulus; commit dengan pesan jelas

## Berhenti dan lapor bila
- Ada jalur order yang tidak lewat `trade_block_reason`
- Perubahan rem bot memengaruhi perilaku bot demo
- Pengujian tampaknya butuh akun real sungguhan
- Rencana tidak cocok dengan kode yang ada

## Laporan (diisi pelaksana)

Selesai 2026-10-28 (sesi Sonnet). Semua uji memakai fake; tidak ada server dengan `TRADEDESK_ALLOW_REAL=1`, DB/password pengguna tidak disentuh, tidak ada order ke akun real. Tidak ada skrip/launcher yang menyetel env itu (grep bersih).

**Backend**
- `config.py`: `Settings.allow_real` (persis `"1"`).
- `registry.py`: kolom `accounts.real_enabled_at/real_login/real_server` (migrasi idempoten), tabel `account_events`, `real_state/set_real/clear_real/add_account_event/account_events`.
- `auth.py`: `Auth.reauth` memakai penghitung gagal yang sama dengan login (5/5 menit → 429); `login` tidak berubah.
- `supervisor.py`: `real_allowed` disuntik; `trade_block_reason` untuk real/contest None hanya bila `real_allowed` None; pesan `Order diblokir untuk akun REAL: <kunci yang kurang>` (awalan konstanta `KEY_BLOCK_PREFIX`); default tanpa injeksi = terkunci.
- `api.py`: `real_block` (env + kunci akun + identitas), `POST /api/accounts/{id}/real-trading`, `GET /api/accounts/{id}/events`, `real_trading` di `GET /api/accounts`, `real_order` dicatat di `submit_command`, `PUT /api/bots/{id}/allow-real`, `POST /api/bots/{id}/unblock`, `mode` di baris cockpit.
- `bots.py`: kolom `bots.allow_real`; rem 2 lolos untuk non-demo hanya bila `allow_real` dan `trade_block_reason` None (akun sementara tidak siap → ditolak `not_ready` tanpa memblokir bot; kunci kurang → `block_real` + `not_demo`); `create` bot real butuh kunci akun; `start`/restart: bot real yang RUNNING menjadi `PAUSED` + push (tidak pernah `resuming`); `set_allow_real`, `unblock`; `_tick_bot` tidak lagi memblokir bot real yang tiga kuncinya lengkap.
- `worker.py` + `orders.py`: lapis worker (lihat "Tambahan 2026-10-28").

**Frontend**: `trading/realKeys.ts` (`tradeUnlocked`), `RealTradingDialog`, `StatusPanel` (status kunci + tombol), `App.tsx`/`OrderPanel`/`PositionOrder` (`canTrade` lewat kunci, banner REAL, dialog "AKUN REAL" selalu, one-click tetap demo saja), cockpit (badge REAL + banner di konfirmasi), `BotsTab` (banner, saklar bot ketik id, Buka blokir, badge REAL), CSS `.real-banner`.

**Tes**: `backend/tests/test_real_keys.py` (71 tes: env "1"/"true"/"yes"/"0", `trade_block_reason` mode × kunci, HTTP mode × env × kunci akun {mati, nyala, identitas beda}, route (401/429/422/403/CSRF/404), `account_events`, rem 2 bot, restart → PAUSED, matikan kunci → BLOCKED_REAL, buka blokir, saklar bot, worker env × DB × login terminal). Hasil: `pytest -q` 691 lulus (620 lama tanpa diubah), `npm test` 291 lulus, `npm run build` lulus.

**Catatan untuk reviewer**
- Kunci 2 tidak otomatis mematikan `bots.allow_real`; bot real yang kuncinya akun mati terblokir lewat rem 2 dan butuh "Buka blokir" setelah kunci dinyalakan lagi.
- Cockpit memakai `trade_block_reason` yang sama; pesan cockpit tetap "akun REAL diblokir" bila terkunci.
- Dua lapis (supervisor + worker) sengaja berdiri sendiri: env harus ada di server DAN di proses worker (diwarisi saat spawn); mengubah env butuh restart server.
- Uji nyata dengan akun real sengaja tidak dilakukan; order real pertama oleh pengguna setelah `/review` + `/cso`.

## Review (diisi perancang)
Diterima (Opus, 2026-10-28). Diperiksa: diff be592c0 (supervisor `trade_block_reason` + `real_allowed`, worker `_account_block` + `CommandStore.real_key`, route real-trading/allow-real/unblock, `auth.reauth`, rem bot 2, resume real → PAUSED, frontend gate `tradeUnlocked`, banner REAL, satu-klik hanya demo). Opus menjalankan ulang `pytest -q` (691 passed), `npm test` (291 passed), `npm run build` (OK).
- Kode order/akun: skill `/review` tidak bisa dipakai di `main` (berhenti di Step 1, sama seperti Tahap 6), jadi review manual atas commit. Lolos: keputusan order real hanya di `trade_block_reason`; worker memeriksa sendiri env "1" + kunci DB terikat login/server terminal saat itu (keputusan "Tambahan 2026-10-28"); semua jalur kirim order di frontend (OrderPanel, PositionOrder, cockpit, LiveChart modify, TradeTabs) tetap lewat `/api/commands` → `trade_block_reason` → worker; satu-klik hanya untuk demo; env tidak ditambahkan ke skrip mana pun (`grep TRADEDESK_ALLOW_REAL backend/*.ps1` kosong). Matriks tes lengkap (`test_real_keys.py`: env × mode × kunci, HTTP, cockpit, bot rem 2, restart, buka blokir, worker 2×4×3).
- `/cso`: run `1793148114593-4e5bf317656df045` (`--code --paths backend/tradedesk`, daily, 10 menit): status **partial**, 0 supported findings. Diperiksa lewat helper: semua route baru di bawah `require_session` + `require_csrf` (api.py:385, :416, :462-:488, :1210, :1217). Rekam cakupan OWASP/STRIDE di helper tidak diisi, jadi tercatat `not_assessed`; jangan dibaca sebagai audit penuh. Saran: jalankan `/cso --code` penuh sebelum order real pertama.
- Catatan kecil: penghitung gagal `reauth` per IP; di balik `tailscale serve` semua permintaan tampak 127.0.0.1, jadi 5 password salah mengunci login dan reauth 5 menit (sama dengan perilaku login yang sudah ada).
- Belum teruji nyata (sengaja): order ke akun real. Order real pertama hanya oleh pengguna.
