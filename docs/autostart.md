# Autostart TradeDesk di PC (Tahap 6A)

Tujuan: setelah PC menyala dan Windows login otomatis, TradeDesk (server + `tailscale serve` + terminal MT5 lewat worker) jalan sendiri, menyala ulang bila mati atau hang, PC tidak tidur, dan layar langsung dikunci.

Dipasang sebagai **Scheduled Task "at logon"**, bukan Windows Service, karena terminal MT5 butuh sesi desktop. Konsekuensinya: Windows harus login otomatis (Autologon) dan layar dikunci setelahnya.

## 1. Pasang Autologon (sekali, oleh Anda)
1. Unduh **Autologon** dari Sysinternals di situs resmi Microsoft: https://learn.microsoft.com/sysinternals/downloads/autologon
2. Jalankan `Autologon.exe`, isi username dan password Windows Anda, klik **Enable**. Sandi disimpan terenkripsi (LSA secret), bukan teks biasa.
3. Skrip pemasangan **tidak pernah** menulis registry Autologon; ia hanya memeriksa `AutoAdminLogon` dan memperingatkan bila belum aktif.

Risiko yang diterima (D1): siapa pun yang menyalakan PC bisa sampai ke layar login yang sudah masuk. Karena itu task "TradeDesk-lock" mengunci layar ±1 menit setelah logon. Aplikasi dan terminal MT5 tetap jalan di balik layar terkunci.

## 2. Pasang task (sekali, sebagai Administrator)
Lihat rencananya dulu (tidak mengubah apa pun, tanpa admin):
```
powershell -ExecutionPolicy Bypass -File backend\install-autostart.ps1 -DryRun
```
Pasang (buka PowerShell **sebagai Administrator**):
```
powershell -ExecutionPolicy Bypass -File backend\install-autostart.ps1
```
Yang dipasang:
| Task | Pemicu | Isi |
|---|---|---|
| `TradeDesk` | at logon | `backend\run-tailscale.ps1` (server + `tailscale serve`); restart tiap 1 menit bila gagal; tanpa batas waktu; tidak ada instance ganda |

Sejak 2026-11-06 (keputusan pengguna) task `TradeDesk-watchdog` dan `TradeDesk-lock` **tidak dipasang lagi** dan dihapus bila ada. Pengecekan server dilakukan launcher desktop hanya selama jendela TradeDesk terbuka (bagian 7), dan layar tidak dikunci otomatis. Task dijalankan lewat `conhost.exe --headless` sehingga tidak ada jendela konsol yang muncul.

Daya (colokan/AC): timeout tidur dan hibernasi diset 0 (tidak pernah). Nilai lama dicatat di `backend\autostart-power-backup.json` dan dikembalikan oleh `-Uninstall`.

## 3. Cara memeriksa
- **Task Scheduler** (`taskschd.msc`) → Task Scheduler Library: tiga task di atas, kolom *Last Run Result*.
- **Log server**: `backend\data\logs\server-YYYY-MM-DD.log` (folder bisa diubah dengan `TRADEDESK_LOG_DIR`; disimpan `TRADEDESK_LOG_KEEP_DAYS`=14 hari). Log uvicorn ikut masuk.
- **Log watchdog**: `backend\data\logs\watchdog.log` (hanya terisi saat ada kegagalan/restart).
- **Health manual** (dari PC itu sendiri): `curl http://127.0.0.1:8000/api/health` → `{"ok":true,"healthy":N}`. Endpoint ini hanya menjawab klien loopback langsung; lewat `tailscale serve`/HP jawabannya 404 (disengaja).

## 4. Mencabut
```
powershell -ExecutionPolicy Bypass -File backend\install-autostart.ps1 -Uninstall
```
(Administrator.) Menghapus ketiga task dan mengembalikan timeout tidur/hibernasi dari file cadangan. Matikan Autologon sendiri: jalankan `Autologon.exe` → **Disable**.

## 5. Uji G2 (restart penuh)
1. Pastikan Autologon aktif, task terpasang, lalu **Restart** PC (bukan tidur/shutdown cepat).
2. Catat jam saat Windows mulai menyala (t0). Setelah login otomatis, ukur:
   - **boot → HEALTHY**: waktu sampai `GET /api/accounts` di aplikasi menunjukkan semua akun HEALTHY (atau `/api/health` menunjukkan `healthy` = jumlah akun).
   - **boot → HTTPS 200 dari HP**: waktu sampai `https://jiiooo-1.<tailnet>.ts.net` terbuka di HP (Tailscale, tanpa menyentuh PC).
3. Periksa layar terkunci ±1 menit setelah login dan log hari itu terisi.
4. Buka Task Manager → tab Performance/Details, catat **RAM terpakai** (total dan python/terminal64) untuk ukuran VPS di 6C.
5. Catat hasilnya di `docs/tasks/t6-1-autostart.md` (bagian Laporan).

## 6. Restart server
Jangan pakai **End/Run** di Task Scheduler: End hanya menghentikan peluncur, proses python tetap hidup dan memegang port. Pakai:
```
powershell -ExecutionPolicy Bypass -File backend\restart-server.ps1 [-Port 8000] [-DryRun] [-NoTask]
```
Skrip mencari proses yang LISTEN di port dan bercommand line `-m tradedesk.api` (pola sama dengan watchdog), mematikan pohonnya (`taskkill /T /F`, worker MT5 ikut mati), lalu `Start-ScheduledTask TradeDesk` dan menunggu `/api/health` sampai 90 dtk. Bila task tidak ada atau `-NoTask`, skrip mencetak cara menjalankan manual. `-DryRun` hanya mencetak target. Posisi terbuka tidak tersentuh, tetapi bot RUNNING menjadi PAUSED setelah restart (tekan Mulai).

## 7. Launcher desktop (T7)
Satu ikon "TradeDesk" (Desktop + Start Menu) untuk pemakaian harian di PC tanpa autostart:
```
powershell -ExecutionPolicy Bypass -File backend\install-desktop-shortcut.ps1
```
Shortcut menjalankan `backend\launch-desktop.ps1` (tersembunyi). Alurnya:
- **Server sudah jalan** (mis. dari autostart): hanya membuka jendela aplikasi; menutupnya **tidak** mematikan apa pun.
- **Server mati**: menyalakan server di jendela PowerShell minimized "TradeDesk server" (mode Tailscale bila tersambung, kalau tidak mode PC), menunggu `/api/health` maks 60 dtk (gagal → kotak pesan berisi 20 baris log), lalu membuka jendela Edge/Chrome `--app` dengan profil `backend\data\desktop-profile`.
- **Menutup jendela (×)**: mematikan pohon proses server yang ia nyalakan (worker ikut mati), lalu menutup `terminal64.exe` yang path-nya terdaftar di registry akun. Terminal MT5 lain tidak disentuh. Catatan: `tailscale serve --bg` yang dipasang `run-tailscale.ps1` tetap aktif.
- **Watchdog selama jendela terbuka**: tiap 5 menit launcher mengecek `/api/health`. 3× gagal berturut-turut → server milik launcher dimatikan lalu dinyalakan ulang; bila server dari autostart, launcher menjalankan `watchdog.ps1` (mulai ulang task `TradeDesk`). Catatan di `backend\data\logs\watchdog.log`. Jendela ditutup → pengecekan berhenti.
- Launcher kedua saat yang pertama hidup hanya membuka/fokus jendela aplikasi.
- Opsi: `-DryRun` (cetak keputusan tanpa menjalankan), `-Port` (selain 8000 selalu mode PC; untuk uji bersama `TRADEDESK_DB`/`TRADEDESK_ACCOUNTS` uji), `-KeepTerminals`.
- Jangan dipakai bersamaan dengan server autostart bila ingin menutup server lewat jendela: dalam kasus itu server dianggap "sudah jalan" dan dibiarkan.
