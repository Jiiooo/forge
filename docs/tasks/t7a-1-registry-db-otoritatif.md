# Tugas: T7A-1 — Akun dari DB (bukan hanya accounts.json) + soft delete

Status: SELESAI (review diterima)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Menyiapkan fondasi "Tambah/Hapus akun" Tahap 7 tanpa mengubah perilaku yang terlihat pengguna hari ini:
tabel `accounts` di DB menjadi sumber daftar akun yang dijalankan server, akun bisa ditandai terhapus (soft delete) dan **tidak pernah hidup lagi** saat restart, dan `accounts.json` tetap bekerja seperti sekarang untuk akun yang berasal dari file.

Acuan: docs/designs/tahap-7-plan.md 7A.1, temuan S1, S2, Q1, A7 (Eng Review).
Masalah yang diperbaiki (S1): `backend/tradedesk/api.py:180-183` hanya menjalankan akun yang id-nya ada di `accounts.json`:
```python
file_specs = load_accounts_file(settings.accounts_file)
for spec in file_specs:
    registry.upsert(spec)
specs = registry.list(only={s.id for s in file_specs})
```

## Keputusan (Opus) — aturan impor, ikuti persis
Kolom baru di `accounts` (migrasi idempoten lewat `PRAGMA table_info`, DB lama tanpa kolom harus tetap terbuka):
- `created_by TEXT NOT NULL DEFAULT 'file'` (`file` | `app`)
- `label TEXT` (boleh NULL; nama tampilan, belum dipakai UI)
- `deleted_at INTEGER` (NULL = aktif; detik epoch)

Saat start server, untuk setiap baris di `accounts.json`:
1. id belum ada di DB → insert, `created_by='file'`.
2. id ada, `created_by='file'`, `deleted_at IS NULL` → update broker/login/server/terminal_path dari file (perilaku sekarang, offset tetap).
3. id ada dan `deleted_at` terisi → **jangan disentuh** (log warning "akun <id> sudah dihapus dari aplikasi; baris di accounts.json diabaikan").
4. id ada dengan `created_by='app'` → jangan disentuh (log warning bila isi file berbeda).

Akun yang dijalankan (`specs`):
- semua baris aktif `created_by='app'`, ditambah
- baris aktif `created_by='file'` **yang id-nya masih ada di accounts.json** (akun file yang dihapus dari file tetap tidak dijalankan, seperti sekarang; barisnya tidak dihapus).

Cek "satu terminal_path = satu akun" berlaku untuk gabungan semua akun aktif (DB + file), bukan hanya file. Bentrok → server gagal start dengan pesan yang jelas (sama seperti `load_accounts_file` sekarang).

Id akun yang pernah dihapus **tidak boleh dipakai lagi** (A7): baris terhapus tetap ada; `insert` untuk id itu ditolak.

## Lingkup
- Boleh diubah/dibuat:
  - `backend/tradedesk/registry.py` (kolom + migrasi, `sync_accounts_file(...)` atau nama setara yang menjalankan aturan di atas, `list()` mengabaikan `deleted_at`, `insert_app_account(spec, label)`, `soft_delete(id)`, `active_count()`)
  - `backend/tradedesk/api.py` hanya blok lifespan di sekitar baris 178-184 (ganti cara memilih `specs`)
  - `backend/launch-desktop.ps1` hanya query `Get-TerminalPaths` (baris ±47): pakai `WHERE deleted_at IS NULL`; bila kolom belum ada (DB lama) jatuh ke query tanpa filter
  - tes baru `backend/tests/test_registry_migration.py`; boleh menambah baris ke `backend/tests/test_registry_metrics.py`
  - file tugas ini (Laporan)
- TIDAK boleh disentuh: route API baru (itu T7A-3), supervisor, worker, kode order/bot/alert, frontend, `accounts.json` dan DB milik pengguna, folder `D:\MT5\*`, server yang sedang jalan.
- `soft_delete` di tugas ini hanya menandai baris; pembersihan data lain (bot, alert, gambar, folder terminal) dikerjakan T7A-3.

## Langkah
1. Baca `registry.py`, lifespan `api.py:176-215`, `launch-desktop.ps1:36-60`, dan tes yang memakai `load_accounts_file` (`grep -rn load_accounts_file backend/tests`).
2. Tulis tes dulu di `test_registry_migration.py` (pola `tmp_path`, tanpa MT5):
   - DB lama (buat tabel `accounts` dengan skema lama persis seperti registry.py:47-50 sekarang, isi 2 baris) → buka `Registry` → kolom baru ada, baris lama `created_by='file'`, `deleted_at` NULL, offset tetap;
   - empat aturan impor di atas, satu kasus per aturan;
   - akun `app` di DB dan tidak di file → ikut dijalankan; akun `file` yang hilang dari file → tidak dijalankan, baris tetap;
   - `soft_delete` lalu start ulang dengan file yang masih memuat id itu → tidak dijalankan, tidak hidup lagi (CRITICAL, regresi S1);
   - `insert_app_account` dengan id yang pernah dihapus → ditolak; dengan terminal_path yang sudah dipakai akun aktif → ditolak;
   - `active_count()` mengabaikan baris terhapus.
3. Implementasi di `registry.py`, lalu pakai di lifespan `api.py`. Pesan error/log dalam Bahasa Indonesia, gaya yang sama dengan `load_accounts_file`.
4. `launch-desktop.ps1`: ubah query, uji dengan `-DryRun -Port 8011` memakai `TRADEDESK_DB` uji (salinan kosong buatan sendiri, **bukan** DB pengguna) yang berisi satu baris terhapus → baris itu tidak muncul di "Path terminal terdaftar". Uji juga DB uji skema lama (tanpa kolom) → tetap jalan. Jangan jalankan launcher tanpa `-DryRun`.
5. `backend/.venv/Scripts/python -m pytest -q` lulus (semua tes lama tidak diubah kecuali menambah baris). Commit.

## Kriteria selesai
- [ ] Tes baru mencakup semua kasus di langkah 2 dan lulus; tes lama lulus tanpa diubah
- [ ] Server dengan `accounts.json` + DB pengguna yang sekarang menjalankan akun yang sama persis seperti sebelumnya (buktikan dengan tes yang meniru isi `backend/accounts.json` dua akun; jangan menjalankan server pengguna)
- [ ] `launch-desktop.ps1 -DryRun` mengabaikan akun terhapus dan tetap jalan di DB skema lama (pakai DB uji)
- [ ] Tidak ada route API baru, tidak ada perubahan supervisor/worker/frontend
- [ ] Commit dengan pesan jelas

## Berhenti dan lapor bila
- Ada pemanggil lain `registry.list()` yang perilakunya berubah karena baris terhapus disembunyikan (cari dulu semua pemanggil) dan perubahannya tidak jelas aman
- Migrasi butuh menyentuh DB pengguna atau backup untuk diuji
- Rencana tidak cocok dengan kode yang ada

## Laporan (diisi pelaksana)
- `registry.py`: kolom `created_by`/`label`/`deleted_at` + migrasi idempoten (`_migrate_accounts`); `list()` hanya akun aktif; `active_count()`; `sync_accounts_file(file_specs)` (empat aturan impor, mengembalikan akun yang dijalankan, cek bentrok `terminal_path` atas gabungan DB+file); `insert_app_account(spec, label)` (tolak id pernah dipakai/sudah ada/path bentrok dengan akun aktif); `soft_delete(id)` (False bila tidak ada/sudah terhapus). `upsert()` lama dibiarkan (dipakai tes lain).
- `api.py` lifespan: `specs = registry.sync_accounts_file(file_specs)` (2 baris diganti).
- `launch-desktop.ps1`: query `WHERE deleted_at IS NULL`, jatuh ke query lama bila kolom belum ada.
- Pemanggil `registry.list`: hanya `api.py` offset_of(only={id}); akun terhapus kini memberi None, aman (akun itu memang tidak berjalan).
- Tes baru `backend/tests/test_registry_migration.py` (11 kasus, termasuk tiruan accounts.json 2 akun dan regresi S1). `pytest -q`: 525 lulus, tes lama tidak diubah.
- Uji `launch-desktop.ps1 -DryRun -Port 8011` dengan DB uji di scratchpad: DB baru berisi 1 baris terhapus → hanya path aktif muncul; DB skema lama → tetap jalan. DB/accounts.json pengguna tidak disentuh.

## Review (diisi perancang)
Diterima (Opus, 2026-10-27). Diperiksa: diff 908e619 (registry.py, api.py lifespan, launch-desktop.ps1), tes baru, `pytest -q` dijalankan ulang oleh Opus: 525 passed. Empat aturan impor, pemilihan akun yang dijalankan, cek bentrok path atas gabungan DB+file, dan larangan id dipakai ulang sesuai keputusan. Satu-satunya pemanggil `registry.list` (api.py:204 `offset_of`) aman.
Catatan untuk tugas berikutnya (bukan penolakan):
- Pencocokan `terminal_path` hanya `.lower()` (pola lama `load_accounts_file`), tanpa normalisasi `/` vs `\` atau `resolve()`. `terminals.py` di T7A-2 wajib memakai path ter-resolve saat membuat `spec.terminal_path`, dan pengaman hapus 7A.5.5 tetap memakai `resolve()`.
- `insert_app_account` belum menolak login+server ganda; itu bagian alur tambah T7A-3 (7A.3.5).
- Kode akun: `/review` Opus wajib dijalankan pada gabungan T7A-1..T7A-3 sebelum T7A-3 dianggap selesai.
