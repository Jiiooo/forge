# Tugas: T15-2 Salin data lama otomatis (D3)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-15-plan.md](../designs/tahap-15-plan.md) (D3 = A, R4). Sebelumnya: [t15-1-launcher.md](t15-1-launcher.md) (`config::Mode::Bundle`, `data_dir()`, launcher `-DataDir`).

## Tujuan
Pada mode bundel, saat folder data (`%APPDATA%\TradeDesk\data`) belum berisi `tradedesk.db` dan ada data repo lama, splash menawarkan **"Salin data dari <folder>"** atau **"Mulai kosong"**. Salin = **menyalin, bukan memindah**; repo tetap utuh. Setelah itu server dijalankan seperti biasa.

## Lingkup
- Boleh: modul baru `backend/tradedesk/datacopy.py` + `backend/tests/test_datacopy.py`; `desktop/src-tauri/src/{main.rs,config.rs}` dan `desktop/ui/index.html` (splash) seperlunya; file tugas ini.
- TIDAK: launcher (kecuali benar-benar perlu, jelaskan), installer/build (T15-3), DB/password/server port 8000 dan `%APPDATA%\TradeDesk\data` asli milik pengguna.

## Kerjakan
1. **`datacopy.py`** (CLI `python -m tradedesk.datacopy <src_backend_dir> <dst_data_dir>`, keluaran baris `COPY ok|error <pesan>`):
   - Sumber: `<src>/data/tradedesk.db` (wajib ada), `<src>/data/vapid.pem` (bila ada, dibutuhkan push HP), `<src>/accounts.json` (bila ada), `<src>/metrics/` (bila ada). Folder `backups/` dan `logs/` **tidak** disalin (cukup DB terbaru; sebut di Laporan).
   - Tolak bila `<dst>/tradedesk.db` sudah ada (tidak pernah menimpa).
   - DB disalin lewat `sqlite3` `src.backup(dst)` ke file sementara di `<dst>`, lalu `PRAGMA integrity_check` = `ok`, lalu rename atomik ke `tradedesk.db`. Gagal di titik mana pun → hapus file sementara/sebagian, `COPY error`, kode keluar ≠ 0.
   - File lain disalin setelah DB berhasil; gagal di sini juga membatalkan seluruhnya (hapus DB yang baru disalin) supaya tidak setengah jadi.
   - Aman walau server repo sedang jalan (backup API sqlite konsisten); tidak menulis apa pun ke sumber.
2. **Tes pytest** (`test_datacopy.py`): sukses (isi tabel sama, vapid/accounts/metrics ikut), tujuan sudah ada → ditolak tanpa mengubah apa pun, sumber tanpa DB → error, DB sumber rusak (integrity gagal) → tidak ada `tradedesk.db` di tujuan, sumber tidak pernah berubah (hash sebelum/sesudah).
3. **Rust + splash:** hanya pada `Mode::Bundle`, sebelum menjalankan launcher: bila `data_dir/tradedesk.db` tidak ada dan belum ada penanda `data_dir/.no-import`, cari sumber lama: `backend_dir` di `desktop.json` (pengguna sudah memilihnya di T14) yang berisi `data/tradedesk.db`. Bila ada → splash tampilkan pertanyaan dengan path sumber dan tombol **Salin data** / **Mulai kosong** / (opsional) **Pilih folder lain…**. Salin menjalankan `runtime\python.exe -I -m tradedesk.datacopy` (proses anak dalam Job Object yang sama atau ditunggu sampai selesai), menampilkan galat dengan tombol Coba lagi bila gagal. Mulai kosong menulis `.no-import`. Tidak ada sumber → langsung lanjut tanpa bertanya. IPC baru hanya dari halaman lokal (aturan T14-2: tidak ada IPC untuk origin remote); tambahkan ke capability/daftar command lokal yang sudah ada.
4. **Data kosong:** catat di Laporan bagaimana pengguna menyetel password aplikasi pada data baru di mode bundel (apakah UI punya alur setel password pertama; bila tidak, cukup tulis perintah CLI `runtime\python.exe -I -m tradedesk.auth set-password` dengan `TRADEDESK_DB`, dokumen menyusul di T15-3). Jangan menambah fitur password di UI.
5. **Uji nyata (port 8782, scratch):** buat folder "repo palsu" berisi salinan DB uji (bukan DB pengguna) + vapid uji; jalankan `datacopy` CLI ke DataDir scratch; lalu launcher `-Headless -Port 8782 -DataDir <scratch>` dari `spikes/t15-0-bundle/out/backend` (salin launcher + `datacopy.py` terbaru ke sana) → login dengan password uji berhasil memakai DB hasil salin. Alur splash Rust: uji unit untuk logika keputusan (ada/tidak ada sumber, penanda `.no-import`, tujuan sudah ada); uji exe bundel sungguhan menunggu T15-3. **Tanpa order.**
6. `pytest -q`, `cargo test`, `npm test` lulus.

## Kriteria selesai
- [ ] Langkah 1–6, bukti di Laporan
- [ ] DB pengguna dan `%APPDATA%\TradeDesk\data` asli tidak tersentuh (sebut cara memastikannya)
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Perlu mengubah launcher atau capability IPC di luar yang dijelaskan.
- Ada proses/terminal milik pengguna yang menghalangi.

## Laporan (diisi pelaksana)
- **`backend/tradedesk/datacopy.py`** + CLI `python -m tradedesk.datacopy <src_backend_dir> <dst_data_dir>` (`COPY ok ...` / `COPY error ...`, kode 1 bila gagal). DB lewat `sqlite3.backup` ke `.tradedesk.db.copying`, `integrity_check`, lalu rename atomik; vapid.pem, accounts.json, metrics/ disalin sebelum rename, gagal di mana pun = semua dibatalkan. `backups/` dan `logs/` tidak disalin. Tidak pernah menimpa (tujuan punya `tradedesk.db` = ditolak). Sumber dibuka `immutable=1` bila tak ada file `-wal` (supaya sqlite tidak membuat `-wal/-shm` di sumber); bila `-wal` ada (server repo jalan) `mode=ro`.
- **Tes:** `tests/test_datacopy.py` 9 tes (sukses + isi tabel, opsional hilang, tujuan ada, sumber tanpa DB, DB rusak, integrity gagal, gagal belakangan rollback, sumber WAL hidup, baris CLI, hash sumber tak berubah). `pytest -q` 1120 lulus; `cargo test` 19 lulus (+`import_decision_cases`); `npm test` lulus.
- **Rust/splash:** `config::import_decision` (Proceed/Offer; penanda `.no-import`), `main.rs`: pada `Mode::Bundle` sebelum launcher, bila Offer splash menampilkan path sumber + tombol **Salin data** / **Mulai kosong** (opsi "Pilih folder lain" tidak dibuat, opsional). `import_data` menjalankan `runtime\python.exe -I -m tradedesk.datacopy` di Job Object, ditunggu; sukses = `start()`, gagal = galat + tombol Salin data lagi. `skip_import` menulis `.no-import` lalu `start()`. IPC: dua perintah baru ditambah ke `build.rs` dan capability lokal `default.json` (tanpa `remote`); launcher tidak diubah. Sumber tawaran = `backend_dir` di desktop.json saja.
- **Password pada data kosong:** UI tidak punya alur setel password pertama. Perintah: `$env:TRADEDESK_DB="%APPDATA%\TradeDesk\data\tradedesk.db"; <resource>\runtime\python.exe -I -m tradedesk.auth set-password` (dari folder `resources\backend`). Dokumen menyusul di T15-3.
untime\python.exe -I -m tradedesk.auth set-password` (dari folder `resourcesackend`). Dokumen menyusul di T15-3.
- **Uji nyata (scratch, port 8782):** repo palsu dengan DB uji (password uji dibuat lewat `tradedesk.auth`), vapid/accounts/metrics uji. CLI via `runtime\python.exe -I` ke DataDir scratch: `COPY ok tradedesk.db, vapid.pem, accounts.json, metrics`; hash DB sumber sama sebelum/sesudah, tak ada `-wal/-shm` baru di sumber; panggilan kedua `COPY error tujuan sudah berisi ...` kode 1. Launcher `-Headless -Port 8782 -DataDir <scratch>` dari `spikes/t15-0-bundle/out/backend` (launcher + `tradedesk/*.py` terbaru disalin ke sana, folder ter-ignore git): server naik, login password uji 200, password salah 401, stop file lalu `stopped`, port 8782 mati. Akun `[]`, tidak ada terminal MT5, tanpa order, `TRADEDESK_ALLOW_REAL` tidak disetel. Alur splash Rust hanya teruji unit (`import_decision`) dan kompilasi; exe bundel nyata di T15-3.
- **Data pengguna tak tersentuh:** semua path uji di folder scratch sesi; `backend/data/tradedesk.db` asli tidak dibuka; listing `%APPDATA%\TradeDesk` sebelum/sesudah identik (hanya dibaca).

## Review (diisi perancang)

Opus, 2026-11-20: **LULUS.** Diff di dalam Lingkup (datacopy + tes, Rust/splash, capability lokal untuk 2 command baru tanpa `remote`). `datacopy.py` benar: tidak menimpa, DB terakhir di-rename sehingga gagal di mana pun tidak meninggalkan data setengah jadi, sumber dibuka baca-saja (`immutable` hanya bila tanpa `-wal`). 9 tes mencakup rollback dan hash sumber. Catatan kecil: satu baris Laporan terduplikasi rusak (escape `\r`), tidak berdampak. Dibawa ke T15-3: dokumen setel password data baru, uji alur splash di exe bundel nyata.
