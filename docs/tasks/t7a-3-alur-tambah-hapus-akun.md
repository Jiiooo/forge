# Tugas: T7A-3 — Alur Tambah/Hapus akun (supervisor dinamis, route, dialog UI)

Status: SELESAI (review diterima)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa menambah dan menghapus akun dari aplikasi tanpa restart server:
- **Tambah:** isi nama akun → server menyalin terminal dari template → terminal muncul di layar PC → pengguna login sendiri (Save password) → aplikasi menampilkan identitas (login, server, DEMO/REAL) → Simpan → worker akun baru jalan sampai HEALTHY.
- **Hapus:** ketik nama akun → server memeriksa syarat → backup DB → bersihkan data akun → hentikan worker → tutup terminal → hapus folder terminal **permanen**.
- Akun terakhir tidak pernah bisa dihapus.

Acuan wajib: docs/designs/tahap-7-plan.md 7A.3, 7A.4, 7A.5, 7A.6 dan ledger R1–R4 (D1 template bersih, D2 akun real boleh ditambah, D3 hapus permanen, D4 tolak bila masih aktif); review T7A-1 dan T7A-2 di docs/tasks/ (catatan "untuk T7A-3"). Modul yang dipakai: `registry.py` (`insert_app_account`, `soft_delete`, `active_count`, `list`), `terminals.py` (`validate_new_id`, `copy_template`, `close_terminal`, `delete_terminal_folder`, `find_processes`), `probe.py` (`run_probe`, `ProbeEvent`).

**Trading real tidak dibuka di tugas ini.** Akun real boleh ditambahkan dan ditandai REAL, tetapi `trade_block_reason` (supervisor.py:278-292) tetap menolak semua order non-demo. Kunci tiga lapis = T7A-5.

## Keputusan (Opus)

### 1. Supervisor dinamis (`supervisor.py`)
- `Supervisor.add_account(spec)`: buat `AccountSupervisor` dengan hook `on_started` yang sama seperti `__init__`, isi `subs[spec.id] = {}`, lalu `start()` akun itu saja. Id sudah ada → `ValueError`.
- `Supervisor.remove_account(account_id)`: `stop()` akun itu (Shutdown + kill), hapus dari `accounts`, `subs`, `_symbols_cache`, `_last_health`, dan `pending` yang milik akun itu (future dibatalkan dengan error jelas).
- Worker akun lain **tidak boleh** di-restart atau terganggu (tes).

### 2. Pengelola alur (`backend/tradedesk/account_admin.py`, baru)
Satu alur tambah sekaligus (kunci di objek; permintaan kedua → 409 "Sedang menambah akun <id>"). State alur:
`COPYING → WAITING_LOGIN → IDENTIFIED → ADDED`, akhir lain: `CANCELLED`, `TIMED_OUT`, `FAILED`, `REJECTED_DUPLICATE`.
- `start_add(id, label)`: `validate_new_id`; id tidak boleh ada di tabel `accounts` sama sekali (termasuk terhapus; pakai registry); salin template di thread (`asyncio.to_thread(copy_template, settings.terminals_dir, id)`); lalu jalankan probe sebagai proses spawn (`run_probe`; `spawn` disuntikkan supaya tes memakai probe palsu). Event probe dipompa oleh tugas asyncio tiap 0,5 dtk.
- Saat `IDENTIFIED`: bila `login+server` sudah dipakai akun aktif → `REJECTED_DUPLICATE` dan bersihkan (lihat "Bersihkan alur"). Trade mode real **tidak** ditolak (D2); identitas membawa `trade_mode`.
- `confirm()` (hanya dari `IDENTIFIED`): `registry.insert_app_account(AccountSpec(id, broker=identity.company, login, server, terminal_path), label)` → `sup.add_account` → perbarui `st["specs"]`, `metrics.terminal_paths`, langganan alert (`alerts` sudah tahan akun hilang, alerts.py:390) → broadcast WS `{"type": "accounts_changed"}` → `ADDED`. Terminal yang dinyalakan probe dibiarkan hidup; worker baru menempel ke terminal itu.
- `cancel()` (dari `COPYING`/`WAITING_LOGIN`/`IDENTIFIED`): kirim `"cancel"` ke probe, tunggu probe berhenti (maks 10 dtk, lalu terminate), lalu bersihkan.
- **Bersihkan alur** (CANCELLED/TIMED_OUT/FAILED/REJECTED_DUPLICATE): `close_terminal(path)`, lalu `delete_terminal_folder(terminals_dir, path, active_paths)` dengan `active_paths` = path semua akun aktif. Folder `.partial` yang tersisa dari salin gagal dihapus oleh `copy_template` sendiri. Gagal menutup/menghapus → state tetap akhir, `detail` menyebut sisa folder (bukan diam).
- Alur akhir dibiarkan terbaca lewat GET sampai alur baru dimulai.

### 3. Hapus akun (di `account_admin.py`)
`delete_account(id, confirm_id, force_unverified=False)` — urutan tetap, berhenti di pemeriksaan pertama yang gagal (HTTP 409 dengan pesan Bahasa Indonesia):
1. `confirm_id == id` (dari dialog ketik nama), akun ada dan aktif.
2. `registry.active_count() >= 2` — akun terakhir **selalu** ditolak, tanpa pengecualian (permintaan pengguna). Pemeriksaan ini dan `soft_delete` berada di bawah kunci yang sama dengan alur tambah.
3. Tidak ada perintah `SENDING`/`UNKNOWN` untuk akun itu (`CommandStore`).
4. Bot akun itu hanya boleh `STOPPED` atau `BLOCKED_REAL`; status lain (RUNNING, PAUSED*, HALTED_*) → tolak "Hentikan bot <id> dulu" (D4).
5. Posisi/pending order: bila akun HEALTHY/DEGRADED dan snapshot posisi + order (dict `snapshots` di api.py) ada → tolak bila tidak kosong. Bila akun tidak tersambung (NEEDS_LOGIN, IDENTITY_MISMATCH, FAILED, RESTARTING) sehingga posisi tidak bisa dibaca → tolak dengan pesan "Posisi tidak bisa diperiksa karena akun tidak tersambung", **kecuali** `force_unverified=True` (dialog menampilkan kotak centang kedua "Saya sudah memastikan tidak ada posisi/order terbuka di akun ini").
6. Backup DB (`backup.make_backup(settings.db_path, settings.backup_path, now)`); gagal → batal, tidak ada yang berubah.
Lalu: hapus bot akun itu (`bots.delete`), batalkan alert aktif akun itu, hapus watchlist, peta simbol, gambar, sesi replay, dan setting `trade:<id>` milik akun itu (tambahkan metode `delete_for_account` kecil di store yang perlu); riwayat `commands`/`bot_events` **disimpan**. `registry.soft_delete(id)` → `sup.remove_account(id)` → perbarui `st["specs"]`/metrics → `close_terminal(path)` → `delete_terminal_folder(terminals_dir, path, active_paths_sisa)`. `UnsafeDeleteError` (mis. akun lama dari `accounts.json` di luar `terminals_dir`) atau error hapus (file terkunci) → akun **tetap** terhapus, respons membawa `folder_deleted: false` + alasan + path. Broadcast `accounts_changed`.
Respons: `{"ok": true, "folder_deleted": bool, "folder_detail": str, "from_file": bool}`; `from_file=true` bila `created_by='file'` (UI menyarankan menghapus barisnya dari `accounts.json`, walau baris itu sudah diabaikan sejak T7A-1).

### 4. Route (`api.py`, semua butuh sesi; tulis butuh CSRF)
- `POST /api/accounts/pending` `{id, label?}` → 202 + status alur; 409 bila alur lain berjalan; 422 id tidak valid/pernah dipakai.
- `GET /api/accounts/pending` → status alur terakhir atau `null`: `{id, state, attempts, detail, identity?}`; identity hanya `login, server, company, name, trade_mode, currency`.
- `POST /api/accounts/pending/confirm`, `POST /api/accounts/pending/cancel`.
- `DELETE /api/accounts/{id}` body `{confirm_id, force_unverified?}`.
- `GET /api/accounts` menambah `trade_mode` (dari heartbeat, boleh null) dan `deletable` (false bila akun terakhir) per akun.

### 5. UI (`frontend/src/accounts/`, dipasang di `StatusPanel` tab Akun)
- Tombol **"Tambah akun"** → `AddAccountDialog`: isian nama (validasi pola yang sama), label opsional; setelah mulai, poll `GET /api/accounts/pending` tiap 1 dtk dan tampilkan per state:
  - COPYING: "Menyalin terminal…"
  - WAITING_LOGIN: "Terminal MT5 baru terbuka **di layar PC**. Login lewat File → Login to Trade Account (atau buka akun demo baru), centang **Save password**. Menunggu… (percobaan N)". Catatan: login tidak bisa dari HP.
  - IDENTIFIED: login, server, perusahaan, badge **DEMO** atau **REAL** (merah, dengan teks "Trading di akun real masih terkunci; dibuka di langkah terpisah"), tombol **Simpan** dan **Batal**.
  - akhir lain: pesan + `detail`, tombol Tutup.
  - Tombol Batal selalu ada sebelum ADDED.
- Tombol **"Hapus"** per baris akun → `DeleteAccountDialog`: peringatan "Folder terminal akan dihapus permanen", isian ketik nama akun (tombol aktif hanya bila sama), kotak centang `force_unverified` hanya muncul bila server menolak karena akun tidak tersambung. Tombol Hapus nonaktif bila `deletable=false` dengan tooltip "Minimal satu akun harus tersisa". Tampilkan `folder_detail` bila `folder_deleted=false`.
- `App.tsx`: saat WS `accounts_changed`, muat ulang daftar akun; bila akun terpilih hilang, pindah ke akun pertama.
- Gaya mengikuti `Modal.tsx` dan CSS yang ada; layar 375 px tetap terbaca.

## Lingkup
- Boleh diubah/dibuat: `supervisor.py` (add/remove saja), `account_admin.py` (baru), `api.py` (route di atas + wiring lifespan + `GET /api/accounts`), metode `delete_for_account` kecil di `alerts.py`/`drawings.py`/`replay_store.py`/`registry.py` (watchlist, symbol_map, setting), `metrics.py` (bila perlu metode set path), tes backend baru/baris baru, `frontend/src/accounts/*` (baru), `frontend/src/api.ts`, `frontend/src/components/StatusPanel.tsx`, `frontend/src/App.tsx`, CSS, tes Vitest, file tugas ini.
- TIDAK boleh disentuh: `trade_block_reason` dan jalur order (`orders.py`, `submit_command`), rem bot, `worker.py`, `probe.py`/`terminals.py` (kecuali bug nyata; laporkan dulu), launcher/autostart, DB pengguna, `accounts.json`, folder `D:\MT5\exness-demo-1/2`, `_template`, `t7a0-spike`, server pengguna di port 8000.

## Langkah
1. Baca acuan di atas, `supervisor.py`, lifespan dan route akun di `api.py`, `bots.py` (state + `delete`), `alerts.py` (cancel), `orders.CommandStore`, `backup.py`, `StatusPanel.tsx`, `App.tsx`, `api.ts`, `Modal.tsx`.
2. Tes backend dulu:
   - `test_supervisor.py` (baris baru): add_account menyalakan worker baru saja; remove_account menghentikan hanya akun itu; future `pending` akun itu dibatalkan.
   - `test_account_admin.py` (probe palsu + terminals palsu disuntik, `tmp_path`): alur penuh sampai ADDED (registry + supervisor + WS event); id tidak valid / pernah dipakai / alur kedua → error; REJECTED_DUPLICATE membersihkan; cancel di tiap state membersihkan; TIMED_OUT/FAILED membersihkan; akun real IDENTIFIED lalu ADDED tetap diblokir `trade_block_reason`; tabel hapus: akun terakhir (CRITICAL), confirm_id salah, SENDING/UNKNOWN, tiap status bot, posisi/order ada, akun tidak tersambung tanpa/dengan `force_unverified`, backup gagal → tidak berubah apa pun; hapus sukses membersihkan data akun dan menyimpan `commands`; folder di luar root → akun terhapus, `folder_deleted=false`; restart (buat ulang app dengan DB yang sama) → akun app jalan, akun terhapus tidak.
   - Route (`TestClient`, pola tes api yang ada): CSRF wajib, 409/422 sesuai.
3. Implementasi backend sampai lulus; `pytest -q` lulus, tes lama tidak diubah.
4. Frontend + Vitest: dialog tambah (render tiap state, tombol Simpan/Batal memanggil API), dialog hapus (tombol aktif hanya saat nama cocok, `deletable=false`, kotak force muncul setelah penolakan), App memuat ulang pada `accounts_changed`. `npm test` dan `npm run build` lulus.
5. **Uji nyata terbatas** di server uji: port 8011, `TRADEDESK_DB` uji baru, `TRADEDESK_ACCOUNTS` uji berisi `[]` (tanpa akun; **jangan** memasukkan akun pengguna, supaya server uji tidak menempel ke terminal `exness-demo-1/2` yang sedang dipakai server 8000), password uji sendiri, `TRADEDESK_TERMINALS_DIR=D:\MT5`. Jangan pernah memakai DB/password pengguna. Langkah lewat API (atau UI bila server uji menampilkannya): tambah akun id `t7a3-check` → folder tersalin, terminal muncul, state WAITING_LOGIN dengan percobaan bertambah → Batal → terminal tertutup dan folder `D:\MT5	7a3-check` hilang. Server 8000 tetap `healthy:2` sebelum/sesudah. "Hapus akun terakhir" dan hapus sungguhan cukup dibuktikan lewat tes; uji tambah sampai login + hapus akun nyata adalah T7A-4 bersama pengguna, jangan dikerjakan di sini.
6. Isi Laporan, commit file yang kamu ubah.

## Kriteria selesai
- [ ] Semua tes langkah 2 dan 4 ada dan lulus; `pytest -q`, `npm test`, `npm run build` lulus; tes lama tidak diubah
- [ ] Akun terakhir tidak bisa dihapus (tes)
- [ ] Uji nyata tambah → WAITING_LOGIN → Batal membersihkan terminal dan folder; server 8000 tidak terganggu
- [ ] Tidak ada perubahan di jalur order, `trade_block_reason`, rem bot, worker, launcher
- [ ] Commit dengan pesan jelas

## Berhenti dan lapor bila
- Hapus/tutup akan menyentuh folder atau terminal milik pengguna (`exness-demo-1/2`, `_template`, `t7a0-spike`)
- Supervisor tidak bisa menambah/melepas akun tanpa mengganggu worker lain
- Uji nyata butuh mematikan atau me-restart server 8000
- Rencana tidak cocok dengan kode yang ada

## Laporan (diisi pelaksana)
Selesai (Sonnet, 2026-10-27). Semua kriteria tercapai; tidak ada kondisi "Berhenti dan lapor".

**Hasil tes:** `pytest -q` 615 lulus (tes lama tidak diubah; baru: `test_account_admin.py` 33 tes + 3 tes di `test_supervisor.py`), `npm test` 273 lulus (baru: `src/accounts/accounts.test.tsx`), `npm run build` lulus.

**Yang dibuat/diubah**
- `supervisor.py`: `add_account`, `remove_account` (+ `pending_owner` supaya future `pending` milik akun yang dilepas diselesaikan dengan `Reply(ok=False, "Akun X dihapus")`, bukan di-cancel). Dua perubahan kecil pendukung: `unsubscribe` kini diam bila akun sudah tidak ada (klien WS lama melepas langganan setelah akun dihapus), dan iterasi `accounts` di `pump`/`sweep_expired` memakai `list(...)`. `trade_block_reason`, `submit`, worker tidak disentuh.
- `account_admin.py` (baru): alur tambah (COPYING→WAITING_LOGIN→IDENTIFIED→ADDED; CANCELLED/TIMED_OUT/FAILED/REJECTED_DUPLICATE), kunci satu alur, cleanup (close_terminal + delete_terminal_folder, sisa dilaporkan di `detail`), hapus akun dengan urutan pemeriksaan 1–6 sesuai keputusan, `ProbeProcess` (spawn nyata), `TerminalOps` (disuntikkan di tes).
- `api.py`: `create_app(..., probe_spawn, terminal_ops)`; route `/api/accounts/pending` (GET/POST), `/pending/confirm`, `/pending/cancel`, `DELETE /api/accounts/{id}`; `GET /api/accounts` + `trade_mode` + `deletable`; event WS `accounts_changed` (langsung dikirim, tidak ditunda); alur tambah yang masih jalan dibatalkan + dibersihkan saat server berhenti.
- Store: `Registry.delete_account_data/created_by/exists`, `DrawingStore.delete_for_account`, `ReplayStore.delete_for_account`, `AlertStore.cancel_for_account`. `commands`/`bot_events` tetap.
- Frontend: `src/accounts/AddAccountDialog.tsx`, `DeleteAccountDialog.tsx`; `StatusPanel` (props opsional `onAdd`/`onDelete`), `App.tsx` (muat ulang saat `accounts_changed`; akun terpilih hilang → otomatis akun pertama lewat turunan `accountId` yang sudah ada), `api.ts` (`ApiError.extra` untuk detail terstruktur `needs_force`, fungsi akun, `live.onAccountsChanged`), CSS.

**Catatan keputusan**
- Respons penolakan "akun tidak tersambung" membawa `detail: {message, needs_force: true}`; UI memakai itu untuk memunculkan kotak centang.
- Pemeriksaan posisi: bila akun HEALTHY/DEGRADED tetapi snapshot posisi/order belum ada, lolos (mengikuti teks keputusan "bila snapshot ada").
- Tiap pemeriksaan hapus yang gagal -> 409 (akun tak dikenal -> 404, backup gagal -> 503).
- POST confirm/cancel wajib body JSON (aturan CSRF yang ada); frontend mengirim `{}`.

**Uji nyata terbatas (server uji port 8011, DB/akun uji `[]`, `TRADEDESK_TERMINALS_DIR=D:\MT5`)**: tambah `t7a3-check` -> COPYING, 1 dtk kemudian WAITING_LOGIN, `attempts` naik 1..4 (±7 dtk/percobaan) -> terminal `D:\MT5	7a3-check	erminal64.exe` terlihat di proses -> Batal -> `CANCELLED`, proses terminal itu hilang, folder `D:\MT5	7a3-check` hilang, tidak ada `.partial`. Terminal `exness-demo-1/2` tetap hidup; server 8000 `healthy:2` sebelum dan sesudah. Server uji sudah dimatikan. Tambah sampai login + hapus akun nyata = T7A-4 (tidak dikerjakan).

**Sisa/saran untuk review**: IDENTIFIED tidak punya batas waktu (menunggu Simpan/Batal tanpa batas, terminal tetap hidup); dialog belum diuji visual di 375 px (hanya CSS responsif sederhana, tidak ada pratinjau browser).


**Perbaikan review Opus (commit terpisah):** (1) `_check_positions`: akun HEALTHY/DEGRADED yang snapshot `positions` atau `orders`-nya belum ada kini ditolak 409 `needs_force=True` ("Data posisi akun belum terbaca..."), lolos dengan `force_unverified`; snapshot ada tetapi kosong lolos (tes: tanpa snapshot, kosong, hanya positions). Fixture tes kini memicu poll worker sampai snapshot ada, seperti worker nyata (<500 ms). (2) IDENTIFIED punya batas `IDENTIFIED_TIMEOUT_S` = 30 menit (bisa disuntik lewat `identified_timeout_s`); lewat batas -> `TIMED_OUT` + pembersihan biasa, dikalahkan oleh `confirm()` yang sedang berjalan (kunci yang sama). (3) `GET /api/accounts` menambah `terminal_dir`; `DeleteAccountDialog` menampilkan "Folder yang dihapus: <path>" (tes Vitest). Hasil: pytest 620 lulus (satu tes lama `delete_success` yang flaky karena race snapshot diperbaiki urutannya), `npm test` 274, build lulus.

## Review (diisi perancang)
Diterima (Opus, 2026-10-27) setelah satu putaran perbaikan. Diperiksa: d163dde + fc97242 (`account_admin.py`, `supervisor.py` add/remove, route `api.py`, store `delete_for_account`, dialog), laporan uji nyata; Opus menjalankan ulang `pytest -q` (620 passed) dan `npm test` (274 passed). Skill `/review` berhenti di Step 1 karena proyek commit langsung ke `main` (sama seperti Tahap 6), jadi review kode akun T7A-1..T7A-3 dilakukan manual atas commit.
- Diterima: urutan pemeriksaan hapus 1–6 sesuai keputusan, akun terakhir ditolak di bawah kunci yang sama dengan alur tambah, backup sebelum perubahan, `commands`/`bot_events` disimpan, folder dihapus lewat `delete_terminal_folder` dan kegagalan dilaporkan (`folder_deleted=false`), supervisor menambah/melepas akun tanpa menyentuh worker lain, `trade_block_reason` tidak berubah.
- Perbaikan putaran 1 (fc97242): [P1] snapshot posisi/order yang belum ada kini butuh konfirmasi (`needs_force`), sebelumnya lolos tanpa diperiksa; [P2] batas 30 menit di IDENTIFIED; [P2] dialog hapus menampilkan folder yang akan dihapus permanen.
- Catatan kecil (bukan blocker): bot dihapus lewat `bots.store.delete` langsung (aman karena hanya STOPPED/BLOCKED_REAL dan posisi sudah diperiksa); `confirm()` yang gagal menyalakan worker membakar id (baris soft-deleted).
- Belum teruji nyata: tambah sampai login + Simpan, hapus akun sungguhan, tampilan dialog di 375 px → T7A-4 bersama pengguna.
