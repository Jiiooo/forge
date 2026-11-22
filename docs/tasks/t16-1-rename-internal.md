# Tugas: T16-1 Ganti nama internal TradeDesk → Forge

Status: SIAP (Tahap 16 disetujui pengguna 2026-11-22)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Kerjakan bagian **A** di `docs/designs/tahap-16-plan.md` (baca seluruhnya). Setelah tugas ini, kata "tradedesk/TradeDesk/TRADEDESK" hanya tersisa di: penanda order MT5 (`td:` dan magic), alias sumber SL/TP lama `tradedesk` di jurnal, fallback env `TRADEDESK_*`, kode migrasi yang membaca folder/DB lama, dokumen sejarah (`docs/designs/tahap-*`, `docs/tasks/*` lama), dan URL repo sampai pengguna mengganti nama di GitHub. Versi 0.17.0 belum dibangun di tugas ini (build setelah T16-2).

## Langkah
1. `git mv backend/tradedesk backend/forge`; ganti semua import, `pyproject.toml` (nama paket `forge`), skrip PS (`python -m forge.api`), `desktop/build-bundle.ps1`, launcher, `config.rs`/`main.rs`, tes. Hapus `backend/tradedesk.egg-info` dari pemasangan venv lalu `pip install -e .` ulang.
2. Env: helper tunggal `forge.config.env(name)` membaca `FORGE_<name>` lalu fallback `TRADEDESK_<name>`. Ganti semua pembacaan env. Skrip PS menyetel `FORGE_*`. Tes fallback.
3. Folder data dan DB: default `%APPDATA%\Forge\data\forge.db` (mode bundel) dan `backend/data/forge.db` (mode repo). Migrasi sekali saat start server (sebelum DB dibuka) dan di Rust (`config.rs`, untuk `desktop.json`):
   - bila data baru belum ada dan lama ada → salin dengan `datacopy` (sqlite backup + `integrity_check` + rename atomik), salin juga `accounts.json`, `metrics/`, `backups/`, `desktop.json`; tulis penanda `.migrated-from-tradedesk`; folder lama TIDAK dihapus.
   - folder terminal: jangan pindahkan file terminal; path terminal yang tersimpan tetap dipakai apa adanya (`terminals.dir` di DB tetap menunjuk lokasi lama). Hanya akun baru yang memakai `%APPDATA%\Forge\data\terminals` bila setting belum ada.
   - gagal salin → log, pakai data lama tetap jalan, pesan ramah di splash; tidak ada jalan buntu.
   - tes: kosong, hanya lama, keduanya ada (tidak menimpa), salinan rusak.
4. Identifier Tauri → `id.forge.desktop`; saat pertama start salin folder WebView2 lama (`%LOCALAPPDATA%\id.tradedesk.desktop\EBWebView`) bila yang baru belum ada (gagal = abaikan).
5. Cookie, header CSRF (`X-TradeDesk` → `X-Forge`), kunci localStorage (baca kunci lama sekali lalu tulis ke kunci baru), nama cache SW, judul notifikasi, Task Scheduler (`install-autostart.ps1` hapus task `TradeDesk` lama), mutex.
6. Jurnal: sumber SL/TP baru ditulis `forge`; `tradedesk` lama dibaca sebagai `forge` (filter/statistik/CSV).
7. Ikon lama tersisa: cari `◆`, `icons.svg`, `mockup/`, `.ico` shortcut dari `install-desktop-shortcut.ps1`; ganti dengan ikon Forge (`desktop/icon-src/`).
8. Dokumen pengguna dan `CLAUDE.md`, `DESIGN.md`, `TODOS.md`, `README` (bila ada): nama Forge, path baru, catatan "login sekali lagi setelah update". Dokumen sejarah tahap lama tidak diubah.

## Lingkup larangan
Tidak menyentuh DB pengguna, `%APPDATA%\TradeDesk`, `%APPDATA%\Forge` asli, `D:\MT5`, server port 8000, terminal berjalan, instalasi pengguna. Uji di port 8782 dengan folder uji (`FORGE_DB`, APPDATA palsu untuk uji migrasi). Kunci real tidak diubah perilakunya; tes `test_real_keys.py` wajib lulus.

## Kriteria selesai
- [ ] pytest, Vitest, `tsc -b`, `cargo test` lulus
- [ ] `grep -rIi tradedesk` (tanpa node_modules/target/dist/.venv/bundle/.git/docs sejarah) hanya menyisakan daftar di Tujuan; lampirkan daftar sisa di Laporan
- [ ] Uji migrasi nyata di APPDATA palsu berisi salinan struktur lama (DB uji) → server jalan dari `Forge`, data sama, folder lama utuh
- [ ] Uji nyata port 8782 akun demo: chart jalan, 1 order demo 0,01 lalu tutup, jurnal mencatat
- [ ] Commit + `git push origin main`

## Berhenti dan lapor bila
Migrasi berisiko menimpa/menghapus data, perubahan memengaruhi rekonsiliasi order, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
