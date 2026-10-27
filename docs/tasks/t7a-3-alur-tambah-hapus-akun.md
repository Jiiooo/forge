# Tugas: T7A-3 — Alur Tambah/Hapus akun (supervisor dinamis, route, dialog UI)

Status: SIAP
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

## Review (diisi perancang)
