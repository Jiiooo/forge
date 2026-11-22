# Tugas: T16-1 Ganti nama internal TradeDesk → Forge

Status: SELESAI, menunggu review Opus (2026-11-22)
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
- [x] pytest, Vitest, `tsc -b`, `cargo test` lulus
- [x] `grep -rIi tradedesk` (tanpa node_modules/target/dist/.venv/bundle/.git/docs sejarah) hanya menyisakan daftar di Tujuan; lampirkan daftar sisa di Laporan
- [x] Uji migrasi nyata di APPDATA palsu berisi salinan struktur lama (DB uji) → server jalan dari `Forge`, data sama, folder lama utuh
- [x] Uji nyata port 8782 akun demo: chart jalan, 1 order demo 0,01 lalu tutup, jurnal mencatat
- [x] Commit + `git push origin main`

## Berhenti dan lapor bila
Migrasi berisiko menimpa/menghapus data, perubahan memengaruhi rekonsiliasi order, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)
Dikerjakan 2026-11-22 (Sonnet). Tidak menyentuh DB/data/instalasi pengguna, `D:\MT5` (hanya DIBACA: terminal demo disalin ke scratch), port 8000.

**Hasil**: pytest 1147 lulus (termasuk `test_real_keys.py` utuh; tes baru `test_migrate.py` 7 butir: env FORGE/TRADEDESK, kosong, hanya lama, keduanya ada (tidak menimpa), salinan rusak → fallback data lama tanpa sisa, mode repo, kunci real FORGE_ALLOW_REAL/lama/FORGE menang), Vitest 805 lulus (+2 `legacyStorage`), `tsc -b` bersih, `cargo test` 21 lulus (+1 migrasi desktop.json/WebView2).

**Yang diubah**
- `backend/tradedesk` → `backend/forge` (git mv), import, `pyproject` (paket `forge`), skrip PS, `build-bundle.ps1`, Rust `-m forge.datacopy`; egg-info lama dihapus, `pip install -e .` ulang.
- `forge.config.env(name)`: `FORGE_<n>` lalu fallback `TRADEDESK_<n>`; semua pembacaan env (config, worker kunci real, tes-crash) lewat helper. Skrip PS menyetel `FORGE_*`. `TRADEDESK_MAGIC` (konstanta magic order) dan comment `td:` TIDAK diubah.
- `forge/migrate.py` (baru): `prepare(settings)` dipanggil di `api.main()` sebelum DB dibuka dan `python -m forge.migrate` dipanggil launcher sebelum membaca DB/terminal. Menyalin (sqlite backup + integrity_check + rename atomik lewat `datacopy`) `tradedesk.db`→`forge.db`; mode bundel juga `accounts.json`, `metrics/`, `backups/`, `vapid.pem` dari `%APPDATA%\TradeDesk\data`; tulis `.migrated-from-tradedesk`; folder lama utuh; folder terminal tidak dipindah (`terminals.dir` di DB tetap). Gagal → log + `Settings` memakai DB/akun/metrik lama (tidak ada jalan buntu). Rust: `desktop.json` disalin ke `%APPDATA%\Forge`, folder WebView2 `id.tradedesk.desktop\EBWebView` disalin (tanpa folder Cache) ke `id.forge.desktop`, tawaran "salin dari repo" dilewati bila data TradeDesk di APPDATA ada. Identifier `id.forge.desktop`, crate `forge-desktop`.
- Cookie `forge_session`, header `X-Forge` (backend+frontend+skrip), localStorage `forge.*` (`legacyStorage.ts` menyalin `td.*` sekali di `main.tsx`), cache SW `forge-shell-v1` (cache `td-shell-*` dihapus saat activate), task Scheduler `Forge` (installer menghapus `TradeDesk*`; restart/watchdog mengenali nama lama), mutex `Local\ForgeLauncher-<port>`, `backend/forge.ico`, DB bawaan `forge.db`, backup `forge-*.db` (backup `tradedesk-*.db` lama tetap dikenali & diurutkan menurut cap waktu).
- Jurnal: sumber SL/TP baru `forge`; `tradedesk` lama dibaca sebagai `forge` (`_sltp_rows_locked`; UI `SLTP_SOURCE` memetakan keduanya).
- Ikon lama: `frontend/public/icons.svg` (sisa template Vite, tidak dipakai) dihapus; `◆` di `mockup/` diganti ikon Forge; `forge.ico` dibuat dari ikon Forge saat `install-desktop-shortcut.ps1` dijalankan (file `forge.ico` hasil rename masih ikon lama sampai skrip itu dijalankan ulang; build bundel menyalinnya).
- Dokumen: CLAUDE.md, panduan-pengguna (bagian pindah data + login ulang), instalasi-laptop-baru, autostart, vps-checklist, THIRD_PARTY_NOTICES, TODOS. Dokumen sejarah tidak diubah.

**Uji migrasi + uji nyata (APPDATA palsu, port 8782, launcher `-Headless -DataDir`)**: `AppData\TradeDesk\data` berisi `tradedesk.db`+`accounts.json`+`metrics` → server start lewat launcher → `AppData\Forge\data` berisi `forge.db`, accounts, metrics, penanda; folder lama utuh. Akun demo (salinan terminal demo di scratch; cek identitas sempat menolak karena saya salah memasukkan login = bukti pengaman jalan) HEALTHY, login memberi cookie `forge_session`, `tahap2_check.py` **15/15 lulus** di BTCUSD (order 2×0,01 dibuka dan ditutup, limit dipasang/diubah/dibatalkan, `td:` dipertahankan broker, 403/409 benar), sinkron jurnal mengenali 49 deal lama + trade baru (`sl_source=commands`). Tutup: launcher keluar, tidak ada `terminal64`, port 8782 bebas. XAUUSD saat uji "harga belum tersedia" (bukan masalah rename; BTCUSD dipakai).

**Sisa kata tradedesk** (`git grep -i`, tanpa docs sejarah): `TRADEDESK_MAGIC` (journal/orders + tes), fallback env `TRADEDESK_*` (config.py, launch-desktop.ps1, main.rs, tes), kode migrasi/baca nama lama (migrate/datacopy/backup/journal alias/config.rs/installer-hooks.nsh/restart-watchdog-install-autostart), `.gitignore` (`tradedesk-*.db`), URL repo (`CLAUDE.md`, docs instalasi) dan `docs/designs/tradedesk-foundation.md` (nama file dokumen sejarah) di CLAUDE/TODOS/mockup, komentar riwayat di CLAUDE.md/panduan/TODOS. Di luar daftar tugas dan sengaja dibiarkan: folder `spikes/` (spike sejarah).

**Catatan untuk reviewer**: (1) versi 0.17.0 belum dibuild/dinaikkan (sesuai tugas). (2) Cargo.lock ikut berubah (nama crate). (3) State window Tauri (`%APPDATA%\id.tradedesk.desktop`, ukuran/posisi jendela) tidak disalin; hanya hilang ingatan posisi jendela sekali. (4) `launch-desktop.ps1` memanggil migrate hanya bila server belum jalan; server sendiri juga memanggilnya, jadi aman. (5) Installer belum diuji ulang di sandbox (tidak diminta; build ulang dilakukan setelah T16-2).

## Review (diisi perancang)

Opus `/review`, 2026-11-22: **LULUS setelah 1 perbaikan.**
- Temuan: migrasi tidak menyalin `journal-files/` (lampiran jurnal), sehingga lampiran lama hilang dari tampilan setelah pindah ke `%APPDATA%\Forge`. Diperbaiki Opus: `journal-files` ditambah ke `_ITEMS`, dan tes `test_only_legacy_is_copied_and_old_kept` memeriksanya.
- Order/akun: `TRADEDESK_MAGIC` dan comment `td:` tidak berubah. Rekonsiliasi dan jurnal mengenali deal lama (bukti `tahap2_check` 15/15 + 49 deal lama). Kunci real: env `FORGE_ALLOW_REAL` dengan fallback lama; perilaku sama, `test_real_keys.py` lulus.
- Migrasi selalu menyalin, tidak menimpa `forge.db` yang ada, `forge.db` baru muncul paling akhir, gagal → memakai data lama. Folder terminal tidak dipindah.
- Diterima: posisi/ukuran jendela terlupa sekali, login ulang sekali.
