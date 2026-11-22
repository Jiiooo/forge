# Autostart Forge di PC (Tahap 6A)

Tujuan: setelah PC menyala dan Windows login otomatis, Forge (server + `tailscale serve` + terminal MT5 lewat worker) jalan sendiri, menyala ulang bila mati atau hang, PC tidak tidur, dan layar langsung dikunci.

Dipasang sebagai **Scheduled Task "at logon"**, bukan Windows Service, karena terminal MT5 butuh sesi desktop. Task baru jalan setelah Anda login Windows.

## 1. Autologon (tidak dipakai)
Fitur Autologon dihapus atas keputusan pengguna (2026-11-06). Task Forge baru jalan setelah Anda login Windows sendiri. Pemakaian harian yang disarankan: launcher desktop (bagian 7), tanpa task autostart.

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
| `Forge` (sejak 0.17.0; task `TradeDesk` lama dihapus saat `install-autostart.ps1` dijalankan) | at logon | `backend\run-tailscale.ps1` (server + `tailscale serve`); restart tiap 1 menit bila gagal; tanpa batas waktu; tidak ada instance ganda |

Sejak 2026-11-06 (keputusan pengguna) task `TradeDesk-watchdog` dan `TradeDesk-lock` (nama lama) **tidak dipasang lagi** dan dihapus bila ada. Pengecekan server dilakukan launcher desktop hanya selama jendela TradeDesk terbuka (bagian 7), dan layar tidak dikunci otomatis. Task dijalankan lewat `conhost.exe --headless` sehingga tidak ada jendela konsol yang muncul.

Daya (colokan/AC): timeout tidur dan hibernasi diset 0 (tidak pernah). Nilai lama dicatat di `backend\autostart-power-backup.json` dan dikembalikan oleh `-Uninstall`.

## 3. Cara memeriksa
- **Task Scheduler** (`taskschd.msc`) → Task Scheduler Library: tiga task di atas, kolom *Last Run Result*.
- **Log server**: `backend\data\logs\server-YYYY-MM-DD.log` (folder bisa diubah dengan `FORGE_LOG_DIR`; disimpan `FORGE_LOG_KEEP_DAYS`=14 hari). Log uvicorn ikut masuk.
- **Log watchdog**: `backend\data\logs\watchdog.log` (hanya terisi saat ada kegagalan/restart).
- **Health manual** (dari PC itu sendiri): `curl http://127.0.0.1:8000/api/health` → `{"ok":true,"healthy":N}`. Endpoint ini hanya menjawab klien loopback langsung; lewat `tailscale serve`/HP jawabannya 404 (disengaja).

## 4. Mencabut
```
powershell -ExecutionPolicy Bypass -File backend\install-autostart.ps1 -Uninstall
```
(Administrator.) Menghapus ketiga task dan mengembalikan timeout tidur/hibernasi dari file cadangan.

## 5. Uji G2 (restart penuh)
1. Pastikan task terpasang, lalu **Restart** PC (bukan tidur/shutdown cepat).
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
Skrip mencari proses yang LISTEN di port dan bercommand line `-m forge.api` (pola sama dengan watchdog), mematikan pohonnya (`taskkill /T /F`, worker MT5 ikut mati), lalu `Start-ScheduledTask TradeDesk` dan menunggu `/api/health` sampai 90 dtk. Bila task tidak ada atau `-NoTask`, skrip mencetak cara menjalankan manual. `-DryRun` hanya mencetak target. Posisi terbuka tidak tersentuh, tetapi bot RUNNING menjadi PAUSED setelah restart (tekan Mulai).

## 7. Launcher desktop (T7)
Satu ikon "Forge" (Desktop + Start Menu) untuk pemakaian harian di PC tanpa autostart:
```
powershell -ExecutionPolicy Bypass -File backend\install-desktop-shortcut.ps1
```
Shortcut menjalankan `backend\launch-desktop.ps1` (tersembunyi). Alurnya:
- **Server sudah jalan** (mis. dari autostart): hanya membuka jendela aplikasi; menutupnya **tidak** mematikan apa pun.
- **Server mati**: menyalakan server di jendela PowerShell minimized "Forge server" (mode Tailscale bila tersambung, kalau tidak mode PC), menunggu `/api/health` maks 60 dtk (gagal → kotak pesan berisi 20 baris log), lalu membuka jendela Edge/Chrome `--app` dengan profil `backend\data\desktop-profile`.
- **Menutup jendela (×)**: mematikan pohon proses server yang ia nyalakan (worker ikut mati), lalu menutup `terminal64.exe` yang path-nya terdaftar di registry akun. Terminal MT5 lain tidak disentuh. Catatan: `tailscale serve --bg` yang dipasang `run-tailscale.ps1` tetap aktif.
- **Watchdog selama jendela terbuka**: tiap 5 menit launcher mengecek `/api/health`. 3× gagal berturut-turut → server milik launcher dimatikan lalu dinyalakan ulang; bila server dari autostart, launcher menjalankan `watchdog.ps1` (mulai ulang task `TradeDesk`). Catatan di `backend\data\logs\watchdog.log`. Jendela ditutup → pengecekan berhenti.
- Launcher kedua saat yang pertama hidup hanya membuka/fokus jendela aplikasi.
- Opsi: `-DryRun` (cetak keputusan tanpa menjalankan), `-Port` (selain 8000 selalu mode PC; untuk uji bersama `FORGE_DB`/`FORGE_ACCOUNTS` uji), `-KeepTerminals`.
- Jangan dipakai bersamaan dengan server autostart bila ingin menutup server lewat jendela: dalam kasus itu server dianggap "sudah jalan" dan dibiarkan.

---

## 8. Aplikasi desktop dan autostart (Tahap 14)
Aplikasi desktop (installer NSIS, lihat [panduan-pengguna.md bagian 17](panduan-pengguna.md#17-aplikasi-desktop)) memakai `launch-desktop.ps1 -Headless`, jadi logika di bagian 7 berlaku sama, tanpa jendela Edge/Chrome:
- **Server sudah jalan** (autostart atau dinyalakan sendiri, dan `/api/health` sehat): mode "sudah-jalan". Aplikasi meminjam server itu dan **tidak mematikannya** saat ditutup; terminal MT5 juga tidak disentuh.
- **Server mati:** aplikasi menyalakan server dan MT5 dalam satu Job Object; saat ditutup, MT5 ditutup rapi, server dimatikan, dan job menjadi pengaman bila aplikasi crash. `-KeepTerminals` tidak ada di aplikasi desktop (tetap ada di launcher lama).
- Autostart dan aplikasi desktop boleh dipakai bersama: autostart menyalakan server saat logon, aplikasi tinggal membukanya. Port dan folder backend dibaca dari `%APPDATA%\Forge\desktop.json`.
- **Mode installer mandiri (Tahap 15):** launcher yang dipakai adalah salinan di folder pasang (`%LOCALAPPDATA%\Forge\backend`) dengan Python bundel dan data di `%APPDATA%\Forge\data` (`-DataDir`). Autostart lama (`install-autostart.ps1`) tetap memakai repo dan venv, jadi bila keduanya dipakai bersamaan, aplikasi hanya meminjam server autostart yang datanya di folder repo. Pilih satu sumber data agar tidak bingung.
