# Tugas: T14-1 Aplikasi desktop: siklus hidup server (launcher -Headless + Job Object)

Status: SELESAI (menunggu review)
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

### Langkah 1: apakah `terminal64` keturunan server?
**Ya.** Server uji port 8782 (DB/akun/log di scratch, akun demo `exness-demo-1`) menghasilkan pohon:
`server python (PID 4892) → python venv-launcher (10808) → worker (11400) → terminal64.exe (12780, ppid=11400)`.
Jadi `taskkill /T /F` di blok `finally` lama **sudah** mematikan terminal MT5 secara paksa (bukan CloseMainWindow); penutupan rapi di bawahnya tidak pernah mengenai terminal. Urutan baru (D2=A) memperbaiki ini.
Catatan: sebelum uji ada terminal sisa spike (PID 7284, ppid server mati). Atas izin pengguna saya menutupnya rapi (`CloseMainWindow`, keluar sendiri) supaya worker benar-benar menyalakan terminal baru.

## Review (diisi perancang)

### Hasil kerja
- `backend/launch-desktop.ps1`: parameter `-Headless` (tanpa browser/splash/MessageBox; baris `STATUS starting <mode> | ready <url> | borrowed | error <pesan> | stopping | stopped`); sinyal stop = file `data/desktop-stop-<port>` atau stdin ditutup; mutex kedua → `STATUS error launcher lain sudah berjalan` (kode 1); server dinyalakan `Hidden` di Headless; `-KeepTerminals` diabaikan di Headless. Watchdog 5 menit dipindah ke fungsi `Invoke-Watchdog` (perilaku sama).
- **Urutan stop baru (D2=A) dipakai di semua mode, juga non-Headless** (perbaikan, bukan perubahan perilaku yang diinginkan): (1) snapshot turunan proses server (kecuali `terminal64.exe` dan turunannya), `Stop-Process -Force` dari akar ke daun agar supervisor mati lebih dulu dan tidak menyalakan ulang worker; (2) tutup terminal terdaftar dengan `CloseMainWindow`, `Kill` setelah 5 dtk; (3) sapu ulang PID snapshot. Dulu `taskkill /T /F` membunuh terminal paksa (lihat langkah 1).
- Catatan teknis: `[Console]::In.ReadToEndAsync()` di .NET Framework ternyata sinkron dan memblokir, jadi stdin dibaca lewat `OpenStandardInput().ReadAsync` (EOF = hasil 0).
- `desktop/` (Tauri v2, `id.tradedesk.desktop`, `TradeDesk`): `src/main.rs`, `config.rs` (desktop.json + resolusi backend, juga env `TRADEDESK_DESKTOP_CONFIG` untuk uji), `status.rs` (parser), `job.rs` (Job Object `KILL_ON_JOB_CLOSE`, crate `windows` 0.58), `ui/index.html` (halaman status lokal), capability kosong (tanpa IPC; status dikirim dari Rust lewat `eval`, jadi remote tetap tanpa akses, D3). Pilihan job: spawn lalu langsung `AssignProcessToJobObject` (bukan CREATE_SUSPENDED; `std::process` tidak memberi handle thread untuk resume; PowerShell butuh ratusan ms untuk start sedangkan server baru jalan beberapa detik kemudian, jadi semua keturunan mewarisi job). Resolusi `backend_dir` dari exe: cari `backend/launch-desktop.ps1` di folder exe dan leluhurnya (mencakup `../backend`, `../../backend`, dan `target/debug` saat dev). Saat ditutup: sembunyikan jendela, tulis file stop, tutup stdin, tunggu launcher keluar maks 30 dtk, tutup handle job, keluar.
- Bug yang ditemukan lalu diperbaiki saat uji: (1) navigasi ke `about:blank` saat galat (URL lokal diambil terlalu dini; kini dideteksi lewat host `tauri.localhost` di `on_page_load`); (2) log launcher berupa UTF-16 (Tee-Object PS 5.1), kini didekode.

### Tes otomatis
- `cargo test`: 8 lulus (parser STATUS 3, config/resolusi backend 5).
- `-Headless -DryRun`: server mati (mode pc, daftar terminal, urutan stop), server sudah jalan (mode sudah-jalan, "tidak ada yang dimatikan"): keluaran sesuai. Instance kedua: `STATUS error launcher lain sudah berjalan`, kode 1.
- Launcher Headless langsung (stdin ditutup / file stop): `starting pc → ready → stopping → stopped`, terminal `tertutup rapi`, tanpa proses sisa.
- `backend/.venv/Scripts/python -m pytest -q`: 1111 lulus. Tidak ada perubahan `backend/tradedesk/` atau `frontend/src/`.

### Uji manual a–e (port 8782, DB/akun/log/metrik di scratch, 1 akun demo `exness-demo-1`)
Daftar proses = `ProcessId ppid Nama` (python/powershell/terminal64 terkait uji).
- **a. Buka → UI tampil → tutup jendela (CloseMainWindow): LULUS.** CDP: halaman `http://127.0.0.1:8782/` (title TradeDesk). Berjalan: `tradedesk-desktop 19104 → powershell 21004 → powershell 22940 → python 22100 → python 15556`, `terminal64 13252`. Sesudah 2 dtk: app keluar, port 8782 kosong, tidak ada satu pun proses tersisa. Terminal ditutup tanpa `Kill`: bukti dari log launcher pada uji launcher langsung dan uji d ("tertutup rapi"); log launcher tidak ditampilkan saat dijalankan dari app (stdout dipipa).
- **b. `taskkill /F` pada exe: LULUS.** Berjalan: `app 4388 → ps 10692 → ps 12332 → python 21772 → python 9128`, `terminal64 21104`. Setelah kill: tidak ada proses tersisa (launcher, server, worker, terminal ikut mati lewat Job Object), port kosong.
- **c. Server sudah jalan (borrowed) → buka app → tutup: LULUS.** Sebelum: `python 20248 → python 1784`, `terminal64 19528`. App berjalan dan memuat 127.0.0.1:8782; setelah ditutup: `20248`, `1784`, `19528` **masih hidup** dan port tetap listen. (Server pinjaman itu lalu saya matikan sendiri.)
- **d. Launcher lama tanpa `-Headless`, tutup jendela Edge: LULUS.** Berjalan: `ps 22652 → ps 17124 → python 23216 → python 18832`, `terminal64 12784`, `msedge 15912`. Log: `Jendela aplikasi ditutup. / Mematikan server (PID 17124, 5 proses, tanpa terminal MT5)... / Terminal MT5 PID 12784 tertutup rapi.` Tidak ada proses tersisa.
- **e. Galat: LULUS.** e1 port 8782 dipakai pendengar lain: jendela menampilkan "Galat: Server belum siap setelah 60 dtk. Periksa: ..." plus 20 baris log; e2 server mati saat start (DB rusak): "Galat: Server berhenti sendiri saat dinyalakan..." plus traceback `sqlite3.DatabaseError: file is not a database`; e3 `backend_dir` salah: "backend_dir di desktop.json tidak berisi launch-desktop.ps1: D:\tidak\ada". Di semua kasus tutup jendela → app keluar, tidak ada proses sisa.
  - Temuan: **"password uji belum diset" bukan galat di versi ini**: server tetap start dengan DB tanpa password (halaman login yang menanganinya), jadi skenario itu tidak menghasilkan `STATUS error`. Saya menggantinya dengan e2 (DB rusak). Pesan galat launcher masih menyebut "password aplikasi sudah diset?" sebagai petunjuk umum; bisa dirapikan di T14-2.

### Catatan lain
- Tailscale tidak diuji (port ≠ 8000 selalu mode PC); Job Object tidak menyentuh `tailscale serve` karena itu hanya terjadi di port 8000 dan ia berjalan di luar pohon server.
- Terminal sisa spike (PID 7284) ditutup rapi atas izin pengguna di awal; semua terminal lain yang muncul saat uji dinyalakan oleh server uji ini dan sudah tertutup. Server port 8000, DB, dan password pengguna tidak disentuh. Tidak ada order; `TRADEDESK_ALLOW_REAL` tidak disetel.
- Di luar lingkup (T14-2): splash cantik, PermissionRequested, single-instance, window-state, ikon final, devtools mati di rilis.

### Review Opus (2026-11-18): LULUS
- Lingkup bersih: tidak ada perubahan di `backend/tradedesk/` atau `frontend/src/`; pytest 1111 dan `cargo test` 8 lulus menurut laporan; uji a–e meyakinkan.
- Temuan penting dari langkah 1 dicatat: launcher lama **selama ini** mematikan MT5 secara paksa (`taskkill /T`), dan T14-1 memperbaikinya untuk semua mode.
- D3 utuh: capability `permissions: []`, status dikirim lewat `eval` dengan string yang di-escape `serde_json`.
- **[INFORMATIONAL] (6/10) `backend/launch-desktop.ps1` `Stop-OwnedServer` langkah (3):** menyapu ulang PID dari snapshot lebih dari 5 dtk setelah diambil. Bila PID sudah dipakai ulang Windows untuk proses lain, proses tak terkait bisa ikut mati. Perbaikan di T14-2: simpan `(PID, CreationDate)` saat snapshot, dan matikan hanya bila keduanya masih cocok.
- Dibawa ke T14-2: pesan galat launcher masih menyebut "password sudah diset?" (bukan penyebab galat, lihat e). Rapikan petunjuknya.
