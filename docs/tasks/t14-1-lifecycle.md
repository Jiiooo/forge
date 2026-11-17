# Tugas: T14-1 Aplikasi desktop: siklus hidup server (launcher -Headless + Job Object)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-14-plan.md](../designs/tahap-14-plan.md): D1=B (pakai ulang launcher), D2=A (tutup MT5 rapi lalu job), D3, D4, D5, D7, D8, D12, §5a, §6. Spike: [t14-0-spike.md](t14-0-spike.md).

## Tujuan
Sebuah aplikasi Tauri sungguhan di `desktop/` yang:
- menjalankan `backend/launch-desktop.ps1 -Headless` di dalam Job Object;
- memuat UI TradeDesk setelah server siap;
- saat jendela ditutup, menghentikan server dan menutup terminal MT5 dengan rapi;
- tidak meninggalkan proses yatim bila aplikasi crash.

Di luar tugas ini (dikerjakan di T14-2):
- splash/halaman galat yang cantik (cukup halaman lokal sederhana yang menampilkan baris status terakhir);
- `PermissionRequested`, single-instance, window-state, ikon final, dan devtools mati di rilis.

## Lingkup
- Boleh dibuat/diubah:
  - `desktop/**` (proyek Tauri baru; boleh menyalin dari `spikes/t14-0-tauri/`);
  - `backend/launch-desktop.ps1`;
  - `.gitignore`;
  - file tugas ini.
- TIDAK boleh disentuh:
  - `backend/tradedesk/**`, `frontend/src/**`;
  - DB, password, dan server port 8000 milik pengguna;
  - `spikes/` (biarkan apa adanya).

## Aturan keamanan (wajib)
- Uji hanya dengan `-Port 8782` dan env `TRADEDESK_DB`/`TRADEDESK_ACCOUNTS`/`TRADEDESK_BACKUP_DIR`/`TRADEDESK_LOG_DIR`/`TRADEDESK_METRICS` ke folder scratch, dengan password uji sendiri. Akun uji: hanya akun **demo**. Port ≠ 8000 berarti launcher selalu mode PC; ini sudah ada.
- Tidak ada order. Jangan menyetel `TRADEDESK_ALLOW_REAL`. Aplikasi meneruskan env apa adanya; hanya `TRADEDESK_PORT` yang disetel launcher, seperti sekarang.
- Yang boleh dimatikan hanya proses yang dinyalakan uji ini. Terminal demo yang dinyalakan server uji boleh ditutup oleh launcher (memang tugasnya), dengan syarat path-nya ada di registry DB uji.

## Langkah

### 1. Pastikan dulu (sebelum menulis kode)
Jalankan server uji, lalu cek `ParentProcessId` dari `terminal64.exe` yang dinyalakan worker (`Get-CimInstance Win32_Process`). Pertanyaannya: apakah terminal MT5 adalah keturunan pohon server?

Bila ya, `taskkill /T /F` di `launch-desktop.ps1` (blok `finally`, sekitar baris 204–207) **sudah** mematikan MT5 secara paksa sejak dulu, dan penutupan rapi di bawahnya tidak pernah mengenai terminal itu. Catat hasilnya di Laporan.

### 2. `launch-desktop.ps1 -Headless`
- Tanpa browser, tanpa splash WinForms, tanpa MessageBox.
- Status ke stdout, satu baris per kejadian:
  - `STATUS starting <mode>`
  - `STATUS ready <url>`
  - `STATUS error <pesan satu baris>` (lalu keluar dengan kode ≠ 0)
  - `STATUS stopping`
  - `STATUS stopped`
- Mode "sudah-jalan" mencetak `STATUS ready <url>` dan `STATUS borrowed`. Saat stop, launcher tidak mematikan apa pun.
- Pengganti "tunggu jendela browser": loop watchdog yang sama (`WaitForExit(300000)` diganti tunggu sinyal stop dengan timeout 300 dtk). Sinyal stop: file `data/desktop-stop-<port>` muncul, **atau** stdin ditutup.
- **Urutan stop baru (D2=A), hanya untuk server milik launcher**:
  1. Matikan proses python server/worker **tanpa** menyentuh `terminal64.exe` (kill per PID untuk proses non-terminal di pohon itu, dari daun ke akar, atau cara lain yang setara). Alasan: bila MT5 ditutup selagi worker hidup, worker akan menyalakannya lagi lewat `mt5.initialize`.
  2. Tutup terminal terdaftar dengan rapi (`CloseMainWindow`, `Kill` setelah 5 dtk), memakai fungsi yang sudah ada.
  3. Bersihkan sisa pohon (bila ada).
- **Pakai urutan baru yang sama juga untuk mode non-Headless.** Ini perbaikan, bukan perubahan perilaku yang diinginkan berbeda. Catat di Laporan.
- `-KeepTerminals` tetap ada untuk mode non-Headless. Di mode Headless parameter itu diabaikan (D2).
- `-DryRun -Headless` mencetak keputusan tanpa menjalankan apa pun.
- Mutex tetap ada. Instance kedua dalam mode Headless mencetak `STATUS error launcher lain sudah berjalan` lalu keluar.

### 3. Aplikasi Tauri `desktop/`
Tauri v2, identifier `id.tradedesk.desktop`, productName `TradeDesk`.

**Saat start:**
- Baca `%APPDATA%\TradeDesk\desktop.json` (`backend_dir`, `port`, default 8000). Bila belum ada, coba `backend_dir` relatif dari exe (`../../backend` dan `../backend`, cari yang berisi `launch-desktop.ps1`). Bila tetap tidak ketemu, tampilkan galat di halaman lokal. Dialog pemilih folder ada di T14-2.
- Buat Job Object dengan `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (crate `windows` atau `win32job`). Spawn `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <backend>\launch-desktop.ps1 -Headless -Port <port>` dengan `CREATE_NO_WINDOW`, stdout di-pipe, lalu masukkan ke job. Spawn dalam keadaan suspended lalu assign, atau assign segera setelah spawn; jelaskan pilihanmu.
- Jendela utama awalnya memuat halaman lokal sederhana (`desktop/ui/index.html`) yang menampilkan status. Ingat D3: halaman lokal ini boleh menerima event, dan halaman remote tidak mendapat capability apa pun. Saat `STATUS ready <url>` datang, navigasikan jendela ke `<url>`. Saat `STATUS error`, tampilkan pesannya plus 20 baris terakhir log (`data/launcher-server-<port>.log`).

**Saat jendela ditutup** (`CloseRequested`, cegah dulu):
1. Tulis file sinyal stop.
2. Tunggu proses launcher keluar, maksimal 30 dtk.
3. Tutup handle job; bila launcher belum keluar, job membunuhnya.
4. Keluar dari aplikasi.

**Saat crash atau kill paksa aplikasi:** handle job tertutup oleh OS, jadi semua proses di job mati.

**Tes:**
- Rust `cargo test` untuk parser baris `STATUS` dan resolusi `backend_dir`/`desktop.json`.
- Untuk skrip PowerShell: tes skrip `-Headless -DryRun` (mode sudah-jalan, server mati, instance kedua), dijalankan dengan `powershell`, dan hasilnya dicatat.

### 4. Uji manual dengan server uji port 8782 (`desktop.json` uji di folder scratch; boleh variabel env `TRADEDESK_DESKTOP_CONFIG` untuk menunjuk file config, khusus uji)
Untuk setiap skenario, catat daftar proses sebelum dan sesudah (`python`, `powershell`, `terminal64`):
- a. Buka aplikasi → UI tampil → tutup jendela. Server mati, terminal demo ditutup dengan `CloseMainWindow` (catat apakah sampai `Kill`), dan tidak ada proses tersisa.
- b. Buka aplikasi → `taskkill /F` pada exe TradeDesk. Launcher, server, worker, dan terminal di job ikut mati.
- c. Server uji sudah jalan sebelumnya → buka aplikasi (`borrowed`) → tutup. Server **tidak** mati.
- d. Launcher lama tanpa `-Headless` pada port 8782: buka lalu tutup jendela Edge. Perilaku sama, dengan urutan stop baru.
- e. Port bentrok atau password uji belum diset → aplikasi menampilkan `STATUS error` yang jelas.

### 5. Commit dan push
Commit (`desktop/`, `backend/launch-desktop.ps1`, `.gitignore` untuk `desktop/src-tauri/target/`, file tugas) lalu `git push origin main`.

## Kriteria selesai
- [ ] Hasil langkah 1 (parent terminal) tercatat
- [ ] `cargo test` lulus; tes `-Headless -DryRun` lulus
- [ ] Uji manual a–e lulus dengan bukti daftar proses
- [ ] `backend/.venv/Scripts/python -m pytest -q` tetap lulus (tidak ada perubahan backend Python, sekadar memastikan)
- [ ] Tidak ada perubahan di `backend/tradedesk/` atau `frontend/src/`
- [ ] Commit + push

## Berhenti dan lapor bila
- Terminal MT5 ternyata bukan keturunan server dan kamu ragu urutan stop yang benar.
- Job Object membuat `tailscale serve` atau proses lain di luar pohon server ikut terbunuh, atau sebaliknya.
- Butuh admin/UAC, atau perlu menyentuh `backend/tradedesk/`.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
