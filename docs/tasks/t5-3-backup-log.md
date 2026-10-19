# Tugas: T5-3 Backup database terjadwal + rotasi log metrik (Tahap 5, gelombang 5A)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Database TradeDesk punya salinan harian yang aman (konsisten walau WAL aktif), 14 salinan terakhir disimpan, dan bisa dipulihkan dengan satu perintah saat server mati. CSV metrik tidak tumbuh tanpa batas. Dasar: docs/designs/tahap-5-plan.md §5A.4–5A.5, Section 4 P3, dan baris Failure modes "Backup".

## Fakta kode saat ini (dicek Opus)
- Satu file DB (`Settings.db_path`, bawaan `backend/data/tradedesk.db`) dibuka oleh beberapa store, semua `PRAGMA journal_mode=WAL` (registry.py:68-72, drawings.py:115-119, orders.py:318-321, juga alerts/replay_store/push).
- Startup/shutdown lewat `lifespan` di api.py:155; tugas latar dibuat dengan `asyncio.create_task` (contoh `_quote_loop`, api.py:177).
- Metrik: `metrics.py` menulis `metrics/<account_id>.csv` terus ditambah (satu file per akun, tanpa batas).
- Log server hanya ke stdout (uvicorn); **tidak ada file log** untuk dirotasi, jadi jangan membuat sistem log baru.

## Lingkup
- Boleh diubah: `backend/tradedesk/backup.py` (baru), `backend/tradedesk/config.py` (env baru), `backend/tradedesk/api.py` (hanya lifespan: jadwal backup + rotasi), `backend/tradedesk/metrics.py` (rotasi bulanan), tes `backend/tests/test_backup.py` (baru) dan `test_metrics*.py`, `.gitignore` (folder backup), CLAUDE.md (satu paragraf "Backup & pemulihan" di bagian Menjalankan aplikasi), bagian "Laporan" file ini.
- TIDAK boleh disentuh: kode order/akun selain membaca path, frontend, DB/password pengguna (`backend/data/tradedesk.db` asli tidak boleh dibaca, disalin, atau dipulihkan dalam uji), server pengguna di 8000, `tailscale serve`.

## Langkah
1. **Config:** `TRADEDESK_BACKUP_DIR` (bawaan `<folder db>/backups`), `TRADEDESK_BACKUP_KEEP` (bawaan 14, minimal 1), `TRADEDESK_METRICS_KEEP_MONTHS` (bawaan 3).
2. **`backup.py`:**
   - `make_backup(db_path, backup_dir, now) -> Path`: koneksi baru read-only ke DB, `src.backup(dst)` dari `sqlite3` ke file sementara `tradedesk-YYYYMMDD-HHMMSS.db.tmp`, lalu `PRAGMA integrity_check` pada salinan harus `ok`, baru rename atomik ke `.db`. Gagal → hapus `.tmp`, lempar error. Waktu nama file dalam UTC.
   - `prune(backup_dir, keep)`: hapus `tradedesk-*.db` terlama di luar `keep` terbaru; jangan menyentuh file lain di folder itu.
   - `latest_age_s(backup_dir, now)`.
   - **Jadwal di lifespan:** saat start, bila backup terbaru > 24 jam (atau tidak ada) → backup; lalu tiap 24 jam. Jalankan di thread (`asyncio.to_thread`) agar loop event tidak tertahan (P3). Error ditulis ke log `tradedesk.backup` dan disimpan sebagai status terakhir (`last_ok_at`, `last_error`) yang bisa dibaca lewat `GET /api/backup/status` (wajib sesi, tanpa CSRF karena GET). Tidak ada UI di tugas ini.
   - **CLI:** `python -m tradedesk.backup now` (buat backup sekarang + prune), `python -m tradedesk.backup list`, `python -m tradedesk.backup restore <file>`:
     - restore **menolak** bila server tampak hidup: cek port `TRADEDESK_PORT` di `TRADEDESK_HOST` bisa dikoneksi **atau** file `-wal` DB punya kunci (cukup cek koneksi port + pesan jelas);
     - sebelum menimpa: integrity_check file sumber, lalu salin DB sekarang (+ `-wal`/`-shm` bila ada) ke `pre-restore-YYYYMMDD-HHMMSS/` di folder backup;
     - pemulihan: salin file backup ke path DB, hapus `-wal`/`-shm` lama; cetak ringkasan.
3. **Rotasi metrik:** `metrics.py` menulis ke `metrics/<account_id>-YYYY-MM.csv` (bulan UTC); file lama `<account_id>.csv` dibiarkan (jangan dipindah atau dihapus). Saat start dan tiap pergantian bulan, hapus `*-YYYY-MM.csv` yang lebih tua dari `KEEP_MONTHS` bulan. Header CSV ditulis untuk setiap file baru.
4. **`.gitignore`:** pastikan `backend/data/backups/` (dan `pre-restore-*`) tidak ikut git.
5. **Tes (pytest, DB sementara di `tmp_path`):**
   - backup saat ada penulisan di WAL yang belum di-checkpoint → salinan berisi baris itu dan `integrity_check` ok;
   - prune menyisakan `keep` file terbaru dan tidak menghapus file lain;
   - jadwal: backup terbaru 2 jam lalu → tidak membuat backup saat start; 30 jam lalu → membuat;
   - kegagalan backup (mis. folder tidak bisa ditulis) → `last_error` terisi, `.tmp` tidak tertinggal, server tetap jalan;
   - restore: ditolak saat port terdengar (pakai socket uji yang listen); berhasil saat tidak, membuat `pre-restore-*`, isi DB = isi backup; file sumber rusak → ditolak sebelum menimpa;
   - `GET /api/backup/status` 401 tanpa sesi, 200 dengan sesi;
   - metrik: nama file per bulan, header baru, penghapusan file > KEEP_MONTHS, file lama tanpa bulan tidak disentuh.
6. **Uji nyata kecil:** DB uji di scratchpad (`TRADEDESK_DB`), jalankan `backup now`, `list`, `restore` (server uji mati) dan tempel keluarannya di Laporan. Jangan menjalankan CLI terhadap DB pengguna.

## Kriteria selesai
- [x] Tes backend `backend/.venv/Scripts/python -m pytest -q` lulus (sebutkan jumlah), tes baru langkah 5 termasuk
- [x] Tes frontend `npm test` tetap lulus (tanpa perubahan frontend)
- [x] Keluaran uji nyata langkah 6 di Laporan
- [x] CLAUDE.md: paragraf backup & pemulihan
- [x] Commit hanya file dalam lingkup

## Berhenti dan lapor bila
- Backup online tidak bisa konsisten tanpa mengubah cara store membuka DB
- Perlu menyentuh DB/server pengguna atau kode order/akun
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

- Dibuat: `backup.py` (make_backup/prune/latest_age_s/restore + CLI), env baru di config.py, jadwal + `GET /api/backup/status` di api.py (hanya lifespan + 1 route), rotasi bulanan di metrics.py, `.gitignore`, CLAUDE.md, tes `test_backup.py` (11) + 2 tes metrik baru (tes metrik lama disesuaikan ke nama file bulanan).
- Temuan: salinan `src.backup()` mewarisi mode WAL dan meninggalkan `-wal/-shm`; ditambah `PRAGMA journal_mode=DELETE` pada salinan agar backup berupa satu file (ada tesnya).
- pytest backend: 322 lulus. `npm test`: lulus (tanpa perubahan frontend).
- Uji nyata (DB di scratchpad, port 18653, bukan DB pengguna): `now` ×2 → 2 file `tradedesk-20261019-0750xx.db` (8192 byte); `list` → "2 backup"; tambah baris 'baru' ke DB, `restore <file pertama>` → "Dipulihkan ... Salinan lama: ...\pre-restore-20261019-075031"; isi DB setelah restore = [('asli',)]; folder backups berisi `pre-restore-*` + 2 file `.db`, tanpa sisa .tmp/-wal.
- Catatan: tes "jadwal saat start" diuji lewat `due()` (2 jam → tidak, 30 jam → ya) dan tes status API (backup start berjalan); tidak ada tes terpisah yang memverifikasi loop 24 jam.

## Review (diisi perancang)
**Diterima (Opus, 2026-10-19).** Diff 3115200 sesuai lingkup. Diperiksa ulang: `pytest -q` 322 lulus. `make_backup` memakai koneksi `mode=ro` + `sqlite3.backup` ke `.tmp`, `integrity_check`, lalu `replace` atomik; `run_once` tidak pernah melempar (error ke log + `last_error`), loop di `asyncio.to_thread`; restore menolak saat port hidup, cek sumber, simpan `pre-restore-*`. Catatan: jadwal memakai `sleep` 24 jam dari start; bila PC tidur lama backup bisa tertunda sampai server di-restart (cukup untuk tahap ini, VPS di Tahap 6). Server pengguna yang sedang jalan masih kode lama: backup baru aktif setelah restart. Restore nyata ke DB pengguna belum pernah dilakukan (sengaja); uji pemulihan masuk T9.
