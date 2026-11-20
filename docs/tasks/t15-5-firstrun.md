# Tugas: T15-5 Pertama kali pakai tanpa CLI (password + terminal MT5)

Status: SIAP (disetujui pengguna 2026-11-20)
Perancang: Opus · Pelaksana: Sonnet
Sumber: keluhan pengguna 2026-11-20 ("kenapa ribet set password saat mulai baru", "apakah aplikasi tahu bila belum ada terminal Exness"), TODOS T15-QA B2. Prinsip baru (CLAUDE.md, Aturan kerja): **semua teks UI ramah orang awam, tanpa jalan buntu dan tanpa CLI.**

## Masalah
1. Data baru ("Mulai kosong" / laptop baru) → login menolak (503) dan pengguna harus menjalankan `set-password` di PowerShell.
2. Tambah akun butuh template terminal `D:\MT5\_template` yang dibuat skrip PowerShell repo (`make-terminal-template.ps1`, tidak ada di installer). Tanpa template, dialog gagal dengan pesan teknis "Template terminal tidak bersih: terminal64.exe tidak ada di template" (`terminals.py:56-79`).
3. `terminals_dir` default `D:\MT5` (`config.py:29`); laptop tanpa drive D: langsung gagal.

## Rancangan
### A. Buat password pertama di UI
- `GET /api/auth/state` (publik) → `{has_password, can_setup}`; `can_setup` = belum ada password **dan** permintaan dari loopback langsung (client `127.0.0.1`/`::1`, **tanpa** header proxy apa pun dari `PROXY_HEADERS` `api.py:442`, Origin lokal). Jadi tidak bisa dari HP/Tailscale.
- `POST /api/auth/setup {password}` (CSRF sama dengan login): syarat sama; `Auth.set_password` (aturan panjang sama dengan CLI); atomik: bila sudah ada password → 409 "Password sudah dibuat. Silakan masuk." Lalu langsung login (cookie sesi).
- Layar login: bila `has_password=false` dan `can_setup` → judul "Buat password aplikasi", dua kolom (password + ulangi), penjelasan satu kalimat "Password ini untuk membuka TradeDesk, bukan password akun broker." Bila `can_setup=false` (dari HP) → "Buka TradeDesk di PC terlebih dahulu untuk membuat password."
- Pesan 503 lama diganti teks ramah yang sama.

### B. Siapkan terminal MT5 dari aplikasi
- Backend (Python, bukan PowerShell) `terminals.find_installed()` mencari `terminal64.exe` terinstal di lokasi standar (`%ProgramFiles%\*\terminal64.exe`, `%ProgramFiles(x86)%`, `%LOCALAPPDATA%\Programs\*`), mengembalikan nama + path + broker (dari nama folder, mis. "MetaTrader 5 EXNESS").
- `terminals.make_template(source, root)`: port Python dari `make-terminal-template.ps1` (salin tanpa `Bases`, `logs`, `Tester`, `MQL5\Logs`, `Profiles\Charts`, `Config\accounts.dat`; kosongkan `Login=`/`Server=` di `common.ini`; lewat folder `.partial`; cek `template_problems` setelahnya; sumber hanya dibaca). Tes pytest dengan folder palsu.
- API: `GET /api/terminals/setup` → `{template_ok, root, installed:[...] }`; `POST /api/terminals/setup {source}` (login wajib + CSRF + loopback saja) → buat template.
- Layar "Belum ada akun" (`EmptyAccounts.tsx`) jadi panduan 2 langkah:
  1. "Pasang aplikasi MetaTrader 5 dari broker Anda (mis. Exness)". Bila tidak ditemukan: tautan halaman unduh resmi broker dibuka di browser + tombol **Periksa lagi**.
  2. "Siapkan TradeDesk memakai MetaTrader 5 itu" → pilih dari daftar (biasanya satu) → **Siapkan**.
  3. Lalu tombol **Tambah akun** aktif.
- Dialog Tambah akun: galat template diterjemahkan menjadi teks ramah + tombol yang membawa kembali ke langkah "Siapkan".

### C. Folder terminal aman
- `terminals_dir`: env `TRADEDESK_TERMINALS_DIR` tetap menang; tanpa env: `D:\MT5` bila drive D: ada **dan** folder itu sudah ada (pengguna lama), selain itu `<data_dir>\terminals` (mode bundel: `%APPDATA%\TradeDesk\data\terminals`). Keputusan disimpan di DB (`settings` key) supaya tidak berpindah-pindah. Akun lama tetap memakai path tersimpan masing-masing.

## Keamanan
- Setup password hanya saat belum ada password + loopback langsung; tes untuk: sudah ada password (409), header proxy ada (403), client non-loopback (403), CSRF.
- Setup terminal: login + CSRF + loopback; sumber hanya dibaca; tidak pernah menyalin `accounts.dat`/login; tes `template_problems` bersih.
- Tidak menyentuh kunci real / order.

## Ukuran & performa
Tanpa dependensi baru. Pencarian terminal hanya saat layar kosong dibuka (glob beberapa folder, < 1 dtk).

## Tes
pytest: auth setup (5 kasus), find_installed (folder palsu), make_template (bersih, sumber tidak berubah, gagal → tidak ada folder setengah), terminals_dir (env, D: ada/tidak, tersimpan). Vitest: layar buat password (cocok/tidak cocok/409), layar kosong 3 keadaan (tidak ada MT5 / ada MT5 belum siap / siap). Uji nyata port 8782 data uji: Mulai kosong → buat password di UI → Siapkan terminal dari terminal demo yang terinstal (sumber dibaca saja; template uji di scratch lewat `TRADEDESK_TERMINALS_DIR`) → Tambah akun demo → chart. Tanpa order.

## Lingkup file (perkiraan 9)
`auth.py`, `api.py`, `terminals.py`, `config.py`, `frontend/src/Login*.tsx`, `frontend/src/accounts/EmptyAccounts.tsx`, `AddAccountDialog.tsx`, tes backend/frontend, panduan §17 + instalasi-laptop-baru §13, lalu build ulang installer 0.15.1.

## Review Opus (ringkas, 2026-11-20)
- Risiko utama: endpoint setup password menjadi celah bila server terbuka ke jaringan. Mitigasi: hanya bila belum ada password + loopback langsung tanpa header proxy (Tailscale serve menambahkan header proxy, jadi tertolak). Wajib `/review` Opus setelah implementasi (menyentuh auth/akun).
- `make-terminal-template.ps1` tetap ada untuk repo; versi Python menjadi sumber utama (hindari dua cara: skrip PS diubah jadi pembungkus tipis atau ditandai usang di dokumen).
- Folder terminal: tidak memindahkan akun lama.
- Keputusan pengguna yang dibutuhkan: tidak ada selain persetujuan rencana.

## Laporan (diisi pelaksana)
**Dikerjakan (A, B, C, keamanan, tes):**
- A: `GET /api/auth/state`, `POST /api/auth/setup` (CSRF dependensi jalan lebih dulu, `Auth.first_setup` atomik dengan kunci + 409). `direct_local`: client loopback, tanpa header proxy `PROXY_HEADERS`, Origin (bila ada) lokal dan bukan https. Pesan 503 login diganti ramah. `Login.tsx`: layar "Buat password aplikasi" (dua kolom, cek cocok dan minimal 8), dari HP "Buka TradeDesk di PC terlebih dahulu...", 409 pindah ke layar masuk.
- B: `terminals.find_installed`, `make_template` (port Python: tanpa `Bases`/`logs`/`Tester`/`MQL5\Logs`/`Profiles\Charts`/`accounts.dat`, `Login=`/`Server=` dikosongkan UTF-16 BOM, lewat `.partial`, `template_problems` setelahnya, cek disk, sumber hanya dibaca). `GET/POST /api/terminals/setup` (login + CSRF + loopback; `source` harus salah satu hasil `find_installed`, bukan path bebas). `TerminalSetup.tsx` dipakai `EmptyAccounts` (langkah 1/2, tombol Periksa lagi, tautan unduh, Tambah akun nonaktif sampai siap) dan `AddAccountDialog` (galat template → teks ramah + langkah Siapkan). Skrip PS `make-terminal-template.ps1` tidak diubah (untuk repo).
- C: `Settings.terminals_dir` kini `None` bila env tidak ada; server memilih saat start lewat `terminals.resolve_dir` (tersimpan > `D:\MT5` bila ada > `<folder data>\terminals`) dan menyimpannya di DB (key `terminals.dir`).
- Versi 0.15.1 (`tauri.conf.json`, `Cargo.toml`), panduan §17 dan instalasi §13 diperbarui.

**Bukti:**
- pytest penuh: 1139 lulus (`tests/test_firstrun.py` 19 tes: setup normal, 409, 6 header proxy, non-loopback, Origin asing, CSRF/validasi, find_installed, make_template bersih + sumber tidak berubah + gagal tanpa setengah folder + penolakan, resolve_dir, env menang, API setup terminal). Vitest 803 lulus, `tsc -b` bersih.
- Uji nyata port 8782 (DB, accounts, metrik, terminals di scratch; MT5 terpasang `C:\Program Files\MetaTrader 5 EXNESS` hanya dibaca): layar buat password di UI → langsung masuk (sesi bertahan setelah muat ulang) → layar kosong menemukan MT5 → **Siapkan** → template 255 MB bersih (`template_problems` = [], tanpa `accounts.dat`) → Tambah akun "uji-baru" sampai terminal salinan terbuka dan dialog menunggu login → Batal: terminal ditutup, folder dihapus, tersisa `_template` saja, tak ada `terminal64.exe` berjalan. Login akun demo di dialog tidak dilakukan (butuh kredensial; tidak ada order). Server 8782 dimatikan; port 8000, DB asli, `%APPDATA%`, `D:\MT5` tidak disentuh.
- Perbaikan tampilan saat uji: kolom `.splash-col` agar langkah tersusun ke bawah.

**Catatan untuk review:** `Settings.terminals_dir` jadi `Path | None` (tes/skrip yang mengakses langsung sudah disesuaikan: `t7a2_check.py`). `lifespan` memakai `nonlocal settings` untuk mengganti salinan Settings yang sudah terisi folder terminal.

## Review (diisi perancang)

Opus `/review`, 2026-11-20: **LULUS.** Keamanan setup password: hanya bila belum ada password (kunci + cek atomik, 409 bila sudah ada), hanya klien loopback langsung tanpa header proxy apa pun (`tailscale serve` → 403; mode `-AllowHttp` klien 100.x → 403), Origin asing → 403, CSRF wajib; tes untuk tiap jalur ada (`test_firstrun.py`). Setup terminal: login + CSRF + loopback, sumber hanya dari hasil `find_installed` (bukan path bebas dari klien), template diperiksa `template_problems`, gagal tidak meninggalkan `.partial`. `terminals_dir` dipilih sekali lalu disimpan; `D:\MT5` lama tetap dipakai bila ada, jadi akun pengguna tidak berpindah. Tidak ada perubahan pada kunci real/order. Teks UI ramah. Installer 0.15.1 belum dipasang-uji (pengguna yang mencoba).
