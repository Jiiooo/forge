# Tugas: T15-2 Salin data lama otomatis (D3)

Status: SIAP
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

## Review (diisi perancang)
