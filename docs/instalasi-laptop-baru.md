# Instalasi Forge di Laptop Windows Baru

Tutorial ini memasang Forge dari nol di laptop Windows 10/11 (64-bit). Ikuti berurutan. Setelah selesai, cara memakai aplikasi ada di [panduan-pengguna.md](panduan-pengguna.md).

Semua perintah diketik di **PowerShell** (Start → ketik "PowerShell"). Baris yang diawali `cd` berpindah folder; jalankan persis seperti tertulis.

> **Aturan penting**
> - Password broker **tidak pernah** dimasukkan ke Forge atau file mana pun. Login broker selalu di terminal MT5.
> - Pakai akun **demo** dulu untuk mencoba.
> - Forge hanya berjalan di Windows (paket resmi `MetaTrader5` hanya tersedia untuk Windows 64-bit).

## Daftar isi
1. [Prasyarat](#1-prasyarat)
2. [Ambil kode (clone)](#2-ambil-kode-clone)
3. [Backend Python](#3-backend-python)
4. [Frontend](#4-frontend)
5. [Siapkan terminal MT5 portable](#5-siapkan-terminal-mt5-portable)
6. [Set password aplikasi](#6-set-password-aplikasi)
7. [Jalankan pertama kali dan pasang ikon Desktop](#7-jalankan-pertama-kali-dan-pasang-ikon-desktop)
8. [Opsional: akses dari HP lewat Tailscale](#8-opsional-akses-dari-hp-lewat-tailscale)
9. [Opsional: autostart saat Windows menyala](#9-opsional-autostart-saat-windows-menyala)
10. [Memindahkan data dari laptop lama](#10-memindahkan-data-dari-laptop-lama)
11. [Memperbarui aplikasi](#11-memperbarui-aplikasi)
12. [Daftar periksa "berhasil terpasang"](#12-daftar-periksa-berhasil-terpasang)
13. [Opsional: aplikasi desktop (installer)](#13-opsional-aplikasi-desktop-installer)

---

## 1. Prasyarat

Pasang program berikut (unduh dari situs resminya, pakai pilihan bawaan saat instalasi kecuali disebut lain):

| Program | Versi yang dipakai di PC utama | Catatan |
|---|---|---|
| **Git for Windows** | 2.45 | https://git-scm.com/download/win |
| **Python** | 3.14 (64-bit) | https://www.python.org/downloads/ — centang **"Add python.exe to PATH"**. Minimal 3.12 menurut `pyproject.toml`, tapi aplikasi diuji di 3.14 |
| **Node.js** | 24 (npm 11) | https://nodejs.org — versi LTS terbaru |
| **Microsoft Edge** atau **Google Chrome** | – | Edge sudah ada di Windows. Ikon Desktop membuka Edge, atau Chrome bila Edge tidak ada |
| **Terminal MetaTrader 5** | – | Dari broker Anda (misalnya situs Exness) |

Periksa setelah memasang (tutup lalu buka ulang PowerShell dulu):
```
git --version
py -3.14 --version
node --version
npm --version
```
Keempatnya harus mencetak nomor versi. Bila `py -3.14` gagal tetapi `python --version` mencetak 3.14, pakai `python` di langkah 3.

Siapkan juga ruang disk kosong minimal **5 GB** (tiap terminal MT5 butuh ruang, dan "Tambah akun" mensyaratkan 2 GB bebas).

---

## 2. Ambil kode (clone)

Contoh di bawah memasang ke `D:\Project Program\trading-app`. Folder lain boleh; sesuaikan semua perintah.
```
mkdir "D:\Project Program"
cd "D:\Project Program"
git clone https://github.com/Jiiooo/tradedesk.git trading-app
cd trading-app
```
Repo bersifat pribadi bila tidak dibuka publik: Git akan meminta login GitHub di jendela browser. Login dengan akun GitHub pemilik repo.

---

## 3. Backend Python

```
cd "D:\Project Program\trading-app\backend"
py -3.14 -m venv .venv
.venv\Scripts\python -m pip install --upgrade pip
.venv\Scripts\python -m pip install -e ".[dev]"
```
- Folder `.venv` wajib bernama persis `.venv` di dalam `backend`, karena ikon Desktop dan skrip mencarinya di sana.
- `-e ".[dev]"` memasang paket aplikasi (fastapi, uvicorn, psutil, argon2-cffi, pywebpush, tzdata, MetaTrader5) plus alat tes (pytest).

Periksa:
```
.venv\Scripts\python -c "import MetaTrader5, fastapi; print('OK', MetaTrader5.__version__)"
```
Harus mencetak `OK` dan nomor versi.

Opsional, jalankan tes (tidak butuh MT5, sekitar satu menit):
```
.venv\Scripts\python -m pytest -q
```

---

## 4. Frontend

```
cd "D:\Project Program\trading-app\frontend"
npm ci
npm run build
```
- `npm ci` memasang paket persis sesuai `package-lock.json` (boleh juga `npm install`).
- `npm run build` menghasilkan folder `frontend\dist` yang disajikan backend. Tanpa ini ikon Desktop akan menampilkan "Frontend belum di-build".

Opsional: `npm test` menjalankan tes frontend.

---

## 5. Siapkan terminal MT5 portable

Forge memakai **satu folder terminal MT5 untuk satu akun**, dalam mode portable (data terminal disimpan di folder itu sendiri). Folder bawaan adalah `D:\MT5\<id-akun>`.

### 5a. Terminal untuk akun pertama
1. Pasang terminal MT5 dari broker seperti biasa (misalnya ke `C:\Program Files\...`).
2. Buat folder `D:\MT5\exness-demo-1` (nama id bebas: huruf kecil, angka, tanda hubung; 3–32 karakter).
3. Salin **seluruh isi** folder instalasi MT5 ke `D:\MT5\exness-demo-1`. Pastikan ada `D:\MT5\exness-demo-1\terminal64.exe`.
4. Jalankan terminal dalam mode portable (sekali, untuk login):
   ```
   & "D:\MT5\exness-demo-1\terminal64.exe" /portable
   ```
5. Di terminal: **File → Login to Trade Account**, login akun demo Anda. Boleh centang **Save password** milik terminal agar bisa login ulang otomatis. Forge tidak pernah melihat password ini.
6. Aktifkan tombol **Algo Trading** di toolbar terminal.
7. Disarankan: **Tools → Options → Charts → Max bars in chart** = 100000.
8. Catat **nomor login** dan **nama server** (terlihat di jendela Navigator / judul terminal), lalu tutup terminal.

Tidak punya drive D:? Pakai folder lain (misalnya `C:\MT5`). Untuk fitur "Tambah akun" dari UI, set juga variabel lingkungan pengguna lalu buka ulang PowerShell:
```
setx FORGE_TERMINALS_DIR "C:\MT5"
```
(Belum diuji di laptop tanpa drive D:.)

### 5b. Daftarkan akun pertama di `accounts.json`
File ini tidak ikut repo (lokal per mesin). Salin dari contoh:
```
cd "D:\Project Program\trading-app\backend"
copy accounts.example.json accounts.json
notepad accounts.json
```
Isi satu entri per akun, contoh:
```json
[
  {
    "id": "exness-demo-1",
    "broker": "Exness",
    "login": 12345678,
    "server": "Exness-MT5Trial9",
    "terminal_path": "D:\\MT5\\exness-demo-1\\terminal64.exe"
  }
]
```
- Kunci yang diizinkan hanya `id`, `broker`, `login`, `server`, `terminal_path`. Kunci berbau password (`password`, `pass`, `pwd`, `investor`) ditolak keras oleh server.
- Garis miring terbalik ditulis ganda (`\\`).
- `login` dan `server` harus sama persis dengan yang login di terminal; kalau beda, status akun menjadi "Akun tidak cocok".
- Satu `terminal_path` hanya untuk satu akun.

Akun berikutnya lebih mudah ditambah lewat tombol **Tambah akun** di aplikasi (langkah 5c).

### 5c. Template untuk "Tambah akun" (disarankan)
Fitur **Tambah akun** menyalin folder template bersih `D:\MT5\_template`. Buat dari terminal pertama (skrip hanya membaca sumber dan menolak menimpa folder yang sudah ada). Tutup terminal dulu, lalu:
```
cd "D:\Project Program\trading-app"
powershell -ExecutionPolicy Bypass -File backend\make-terminal-template.ps1 -Source D:\MT5\exness-demo-1 -Dest D:\MT5\_template -DryRun
powershell -ExecutionPolicy Bypass -File backend\make-terminal-template.ps1 -Source D:\MT5\exness-demo-1 -Dest D:\MT5\_template
```
Baris pertama hanya menampilkan rencana; baris kedua membuat template (tanpa data login akun lama).

---

## 6. Set password aplikasi

Password ini untuk masuk ke Forge (bukan password broker). Disimpan sebagai hash argon2 di database lokal.
```
cd "D:\Project Program\trading-app\backend"
.venv\Scripts\python -m forge.auth set-password
```
Ketik password dua kali. Berhasil bila tertulis "Password aplikasi tersimpan (hash argon2)".

Bila Anda akan memindahkan data dari laptop lama (langkah 10), langkah ini boleh dilewati karena password ikut di database yang dipulihkan.

---

## 7. Jalankan pertama kali dan pasang ikon Desktop

### 7a. Uji jalan manual
```
cd "D:\Project Program\trading-app\backend"
.venv\Scripts\python -m forge.api
```
Server menyalakan terminal MT5 tiap akun. Buka http://127.0.0.1:8000 di browser, login dengan password aplikasi. Badge akun harus menjadi **Terhubung** dan chart tampil. Hentikan server dengan **Ctrl+C** di PowerShell.

### 7b. Pasang ikon Desktop
```
cd "D:\Project Program\trading-app"
powershell -ExecutionPolicy Bypass -File backend\install-desktop-shortcut.ps1 -DryRun
powershell -ExecutionPolicy Bypass -File backend\install-desktop-shortcut.ps1
```
Membuat shortcut **Forge** di Desktop dan Start Menu. Ikon itu menyalakan server + terminal MT5 bila belum jalan, membuka jendela aplikasi, dan mematikannya lagi saat jendela ditutup. Detail di [autostart.md bagian 7](autostart.md#7-launcher-desktop-t7).

Ingin melihat keputusan launcher tanpa menjalankan apa pun:
```
powershell -ExecutionPolicy Bypass -File backend\launch-desktop.ps1 -DryRun
```

---

## 8. Opsional: akses dari HP lewat Tailscale

Forge hanya bisa dibuka dari HP lewat HTTPS Tailscale (server tidak pernah dibuka ke Wi-Fi/LAN).

1. Pasang **Tailscale** di laptop (https://tailscale.com/download, ke `C:\Program Files\Tailscale`) dan di HP. Login dengan akun yang sama di keduanya.
2. Di admin console Tailscale (https://login.tailscale.com/admin/dns) aktifkan **MagicDNS** dan **HTTPS Certificates**. Bila diminta saat pertama menjalankan `tailscale serve`, ikuti URL yang dicetak untuk mengaktifkan **Serve**.
3. Uji tanpa menjalankan apa pun:
   ```
   cd "D:\Project Program\trading-app\backend"
   powershell -ExecutionPolicy Bypass -File .\run-tailscale.ps1 -DryRun
   ```
   Harus mencetak `FORGE_PUBLIC_ORIGINS=https://<nama-laptop>.<tailnet>.ts.net`. Bila mencetak "Tailscale belum tersambung", sambungkan Tailscale dulu.
4. Jalankan: tutup aplikasi lalu buka lagi lewat ikon Desktop (otomatis mode Tailscale bila tersambung), atau manual `powershell -ExecutionPolicy Bypass -File .\run-tailscale.ps1`.
5. Di HP buka `https://<nama-laptop>.<tailnet>.ts.net`. Cara pasang PWA dan notifikasi ada di [panduan-pengguna.md bagian 12](panduan-pengguna.md#12-akses-dari-hp-dan-pwa).

Saklar darurat `-AllowHttp` (tanpa HTTPS, notifikasi tidak jalan) hanya untuk keadaan darurat.

---

## 9. Opsional: autostart saat Windows menyala

Untuk laptop yang dibiarkan menyala terus. Butuh PowerShell **Administrator**; task baru jalan setelah Anda login Windows (Autologon tidak dipakai). Langkah lengkap, risiko, dan cara mencabut ada di [autostart.md](autostart.md). Ringkasnya:
```
powershell -ExecutionPolicy Bypass -File backend\install-autostart.ps1 -DryRun
powershell -ExecutionPolicy Bypass -File backend\install-autostart.ps1
```
Catatan:
- Task `Forge` menjalankan mode Tailscale, jadi **Tailscale wajib tersambung** (langkah 8). Tanpa Tailscale task gagal dan mencoba ulang tiap menit.
- Laptop disetel tidak tidur saat dicolok listrik. Cabut dengan `install-autostart.ps1 -Uninstall`.
- Bila autostart dipakai, menutup jendela ikon Desktop tidak mematikan server. Restart server dengan `backend\restart-server.ps1`.

---

## 10. Memindahkan data dari laptop lama

Data (akun, gambar, template, Pine, alert, bot, jurnal, password aplikasi) ada di satu file database `backend\data\forge.db`.

**Di laptop lama** (dari folder `backend`):
```
.venv\Scripts\python -m forge.backup now
```
Tertulis "Backup dibuat: …\backend\data\backups\forge-….db". Salin file itu ke laptop baru (flashdisk/cloud pribadi). Salin juga, bila ada:
- `backend\accounts.json`
- folder `backend\data\journal-files\` (lampiran jurnal; `backup now` juga menyalinnya ke `backups\journal-files`)
- `backend\data\vapid.pem` (kunci notifikasi push; tanpa ini, aktifkan ulang notifikasi di tiap perangkat)

**Di laptop baru** (setelah langkah 1–5, server **mati**):
```
cd "D:\Project Program\trading-app\backend"
.venv\Scripts\python -m forge.backup restore D:\path\ke\forge-xxxx.db
```
Lampiran jurnal ikut dipulihkan dari folder `journal-files` di samping file backup (salin folder itu berdampingan dengan file `.db`). Lalu salin `accounts.json` ke `backend\` dan `vapid.pem` ke `backend\data\`.

Penting:
- Database menyimpan path terminal tiap akun (misalnya `D:\MT5\exness-demo-1\terminal64.exe`). Buat folder terminal di laptop baru dengan **path yang sama**, lalu login akun yang sama di tiap terminal (langkah 5a). Folder terminal MT5 tidak perlu disalin; login ulang di terminal baru lebih bersih.
- Jalankan server di **satu laptop saja** pada satu waktu untuk akun yang sama, terutama bila ada bot.
- Pemindahan antar laptop ini belum pernah diuji nyata; periksa daftar di langkah 12 setelahnya.

---

## 11. Memperbarui aplikasi

Tutup aplikasi (atau matikan server), lalu:
```
cd "D:\Project Program\trading-app"
git pull
cd backend
.venv\Scripts\python -m pip install -e ".[dev]"
cd ..\frontend
npm ci
npm run build
```
Lalu buka lagi lewat ikon Desktop. Bila memakai autostart: `powershell -ExecutionPolicy Bypass -File backend\restart-server.ps1`.

Perintah `pip install -e ".[dev]"` wajib dijalankan setiap update karena Tahap 10 menambah dependensi `tzdata` (zona waktu statistik jurnal di Windows); tanpa itu jurnal gagal menghitung per jam/hari. Database tidak tersentuh oleh `git pull`. Untuk berjaga-jaga, buat backup dulu (`python -m forge.backup now`).

---

## 12. Daftar periksa "berhasil terpasang"

- [ ] `git`, `py -3.14`, `node`, `npm` mencetak versi.
- [ ] `backend\.venv` ada dan `import MetaTrader5, fastapi` mencetak OK.
- [ ] `frontend\dist\index.html` ada.
- [ ] `backend\accounts.json` berisi akun dengan `terminal_path` yang benar; tiap terminal sudah login dan Algo Trading aktif.
- [ ] Password aplikasi diset (atau database dipulihkan).
- [ ] Ikon **Forge** di Desktop membuka aplikasi; login berhasil.
- [ ] Badge semua akun **Terhubung**; chart dan watchlist bergerak.
- [ ] http://127.0.0.1:8000/api/health menjawab `{"ok":true,...}`.
- [ ] Tab **Alert** → **Aktifkan notifikasi** → **Kirim uji** memunculkan notifikasi.
- [ ] (Opsional) `D:\MT5\_template` ada, dan **Tambah akun** berhasil untuk akun demo.
- [ ] (Opsional) HP membuka alamat `https://…ts.net` dan bisa login.
- [ ] (Opsional) `python -m forge.backup list` menampilkan backup otomatis.
- [ ] Menutup jendela aplikasi mematikan server dan terminal MT5 (bila tanpa autostart).

Bila ada yang gagal, lihat [panduan-pengguna.md bagian 14](panduan-pengguna.md#14-pemecahan-masalah) dan log `backend\data\logs\`.

---

## 13. Aplikasi desktop (installer mandiri)

Sejak Tahap 15 installer **mandiri**: membawa Python, backend, dan UI. Di laptop baru cukup (1) `Forge_0.16.0_x64-setup.exe`, (2) terminal MT5, dan (3) data lama bila ada. Repo, Python, venv, dan Node **tidak** diperlukan untuk memakainya.
- **Salin installer dari PC lama:** `desktop\src-tauri\target\release\bundle\nsis\Forge_0.16.0_x64-setup.exe` (±29 MB, tidak masuk git).
- **Build sendiri** (butuh repo + venv backend + Rust MSVC dengan workload C++ Build Tools + Node):
```
cd "D:\Project Program\trading-app\desktop"
npm ci
powershell -ExecutionPolicy Bypass -File build-bundle.ps1
```
  Skrip membangun frontend, mengunduh Python embeddable 3.14.7 (hash dipaku), memasang dependensi ke `desktop\bundle\`, lalu menjalankan `npm run tauri build`.
- **Data lama:** isi `%APPDATA%\Forge\desktop.json` dengan `{"backend_dir": "<folder backend lama>"}` sebelum membuka aplikasi pertama kali; splash menawarkan **Salin data**. Tanpa itu pilih **Mulai kosong**: aplikasi meminta Anda membuat password, lalu memandu memasang/menyiapkan MetaTrader 5 dan menambah akun (panduan-pengguna bagian 17); tidak perlu PowerShell. Sebelum update, tutup aplikasi dulu (installer juga menutupnya otomatis).

Cara pakai dan pemecahan masalah: [panduan-pengguna.md bagian 17](panduan-pengguna.md#17-aplikasi-desktop). Frontend di-update cukup dengan `npm run build` (aplikasi memuat UI dari server); installer hanya perlu dibuild ulang bila kode di `desktop\` berubah.

## 14. Nama Forge (sejak 0.16.0)

Aplikasi ini dulu bernama TradeDesk dan kini **Forge**. Folder program di laptop baru adalah `%LOCALAPPDATA%\Forge` dan data ada di `%APPDATA%\Forge\data` (database `forge.db`). Sejak 0.17.0 data lama di `%APPDATA%\TradeDesk` **disalin otomatis sekali** saat Forge pertama kali dibuka (folder lama tidak dihapus; boleh dibuang sendiri kelak bila sudah yakin). Variabel lingkungan lama `TRADEDESK_*` masih dikenali; `FORGE_*` menang bila keduanya ada. Setelah update, **masuk (login) sekali lagi**. Bila di laptop ada TradeDesk lama, installer Forge mencopotnya sendiri tanpa menyentuh data.

**Makna nama:** besi menjadi kuat karena dipanaskan dan ditempa berulang kali. Proyek ini dan cara trading Anda dibentuk dari kegagalan menjadi alat yang tajam.
