# Tugas: T6-1 autostart di PC + health lokal + log file

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Setelah pengguna menjalankan satu skrip (sebagai admin), TradeDesk (server + `tailscale serve` + terminal MT5 lewat worker) jalan sendiri saat logon Windows, menyala ulang bila mati atau hang, PC tidak tidur, layar dikunci setelah autologon, dan server menulis log harian bercap waktu. Acuan: docs/designs/tahap-6-plan.md bagian 6A, R1 (D1 = autologon + kunci layar), A1, A5, T6-1.

## Lingkup
- File yang boleh diubah/dibuat:
  - `backend/install-autostart.ps1` (baru), `backend/watchdog.ps1` (baru)
  - `backend/tradedesk/logging_setup.py` (baru), `backend/tradedesk/api.py` (hanya: route `/api/health`, panggil logging_setup di `main`), `backend/tradedesk/config.py` (env baru bila perlu)
  - `backend/tests/test_health.py`, `backend/tests/test_logging_setup.py` (baru)
  - `docs/autostart.md` (baru), bagian "Laporan" file ini
- File yang TIDAK boleh disentuh: `orders.py`, `supervisor.py`, `worker.py`, `mt5gw.py`, `run-tailscale.ps1` (dipanggil apa adanya), kode frontend, kode order/akun lainnya.
- DILARANG: menjalankan `install-autostart.ps1` tanpa `-DryRun`, menjalankan `powercfg`/`schtasks`/`Register-ScheduledTask` sungguhan, memasang Autologon, atau menyentuh sandi Windows. Semua itu tugas pengguna. Jangan menghentikan server pengguna; uji server memakai `TRADEDESK_DB=<file di scratchpad>` + port lain.

## Langkah
1. **`/api/health`** (GET, tanpa login, tanpa CSRF): jawab `{"ok": true, "healthy": <jumlah akun HEALTHY>}` saja, tanpa id/login/server akun. Hanya untuk klien `127.0.0.1`/`::1` (cek `request.client.host`; klien lain → 404). Catatan: lewat `tailscale serve` permintaan juga datang dari 127.0.0.1, jadi tolak juga bila ada header `X-Forwarded-For` atau `Tailscale-User-Login` (cek header yang benar-benar dikirim `tailscale serve`; bila ragu, berhenti dan lapor). Pastikan route tidak tertangkap middleware login/origin yang sudah ada.
2. **`logging_setup.py`**: handler file harian `logs/server-YYYY-MM-DD.log` (folder `TRADEDESK_LOG_DIR`, bawaan `<folder db>/logs`), format dengan cap waktu ISO + level + logger, tetap ke konsol juga; hapus file log > `TRADEDESK_LOG_KEEP_DAYS` (14) saat start dan saat ganti hari. Log uvicorn ikut masuk. Dipanggil dari `main()` di api.py.
3. **`watchdog.ps1`**: GET `http://127.0.0.1:<port>/api/health` batas waktu 10 dtk; simpan hitungan gagal berturut-turut di file state; 3× gagal → hentikan proses python server (cari berdasarkan command line `-m tradedesk.api`, bukan semua python) dan tulis `logs/watchdog.log`; sukses → reset hitungan. `-DryRun` mencetak tindakan tanpa membunuh apa pun.
4. **`install-autostart.ps1`** (`-DryRun`, `-Uninstall`, wajib admin kecuali `-DryRun`):
   - Task "TradeDesk": pemicu at logon pengguna saat ini, jalankan `powershell -ExecutionPolicy Bypass -File <backend>\run-tailscale.ps1` dengan working dir `backend`, "run only when user is logged on" (sesi desktop, bukan service), Restart on failure tiap 1 menit 999×, tanpa batas waktu eksekusi, jangan mulai instance baru bila sudah jalan.
   - Task "TradeDesk-watchdog": tiap 5 menit, jalankan `watchdog.ps1`.
   - Task "TradeDesk-lock": at logon, tunda ±60 dtk, `rundll32.exe user32.dll,LockWorkStation`.
   - Daya AC: catat nilai lama `standby-timeout-ac` dan `hibernate-timeout-ac` ke file (`autostart-power-backup.json`), lalu set 0. `-Uninstall` menghapus ketiga task dan mengembalikan nilai daya dari file itu.
   - Cek autologon (`HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon` `AutoAdminLogon` = 1, hanya baca) → peringatan jelas bila belum aktif, dengan rujukan ke docs/autostart.md. Jangan pernah menulis registry itu.
   - `-DryRun`: cetak semua task, perintah, dan nilai daya yang akan dipakai; tidak mengubah apa pun dan tidak butuh admin.
5. **`docs/autostart.md`** (Bahasa Indonesia, untuk pengguna): pasang Sysinternals Autologon dari situs resmi Microsoft, jalankan `install-autostart.ps1`, cara cek (Task Scheduler, log), cara mencabut (`-Uninstall`, matikan Autologon), langkah uji G2 (restart penuh, ukur boot → HEALTHY dan boot → HTTPS 200 dari HP, catat RAM dari Task Manager untuk 6C).
6. Tes pytest: `/api/health` (isi tanpa data akun; klien non-lokal → 404; header forward → ditolak; tanpa cookie tetap 200), logging_setup (nama file, rotasi menghapus > 14 hari, tidak menghapus file lain). Jalankan `install-autostart.ps1 -DryRun` dan `watchdog.ps1 -DryRun` (server uji hidup dan mati) lalu tempel keluarannya di Laporan.

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus (jumlah tes sebelum/sesudah dicatat)
- [ ] Tes frontend: `npm test` lulus (tidak ada perubahan frontend, cukup konfirmasi)
- [ ] `install-autostart.ps1 -DryRun` dan `watchdog.ps1 -DryRun` jalan di PowerShell 5.1 tanpa error, keluaran di Laporan
- [ ] Server uji menulis `logs/server-<tanggal>.log` bercap waktu (bukti di Laporan)
- [ ] docs/autostart.md ada
- [ ] Commit dengan pesan jelas (hanya file di lingkup)

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada (mis. middleware membuat `/api/health` tidak bisa tanpa login tanpa mengubah auth)
- Tidak bisa membedakan permintaan lokal asli dari permintaan lewat `tailscale serve`
- Butuh keputusan pengguna atau menyentuh order/akun di luar lingkup

## Laporan (diisi pelaksana)
Selesai, commit di main. Tes backend: 390 -> **403 lulus** (+13: 10 test_health termasuk parametrize, 3 test_logging_setup). Frontend `npm test`: 246 lulus (tidak ada perubahan frontend).

**Yang dibuat/diubah:** `tradedesk/logging_setup.py` (baru), `api.py` (route `/api/health`, `setup_logging` di `main`, `log_config=None` ke uvicorn agar log uvicorn masuk file), `config.py` (`TRADEDESK_LOG_DIR`, `TRADEDESK_LOG_KEEP_DAYS`), `backend/watchdog.ps1`, `backend/install-autostart.ps1`, `docs/autostart.md`, 2 file tes.

**Keputusan/catatan untuk reviewer:**
- `/api/health` di router `public` (tidak ada middleware login/origin selain gzip, jadi aman). Ditolak (404) bila klien bukan 127.0.0.1/::1, atau ada salah satu header: `X-Forwarded-For/Host/Proto`, `Forwarded`, `X-Real-IP`, `Tailscale-User-Login`. Saya TIDAK memverifikasi header nyata `tailscale serve` (tidak boleh mengubah serve milik pengguna); daftar ini dari pengetahuan umum (tailscale serve menambah X-Forwarded-* dan Tailscale-User-*). **Perlu dikonfirmasi saat G2**: dari HP, `https://<magicdns>/api/health` harus 404.
- Watchdog hanya mematikan proses server yang **memegang port** (`Get-NetTCPConnection`) dan cmdline-nya `-m tradedesk.api`, naik ke induk launcher venv, `taskkill /T`. Alasan: server pengguna di 8000 dan server uji sama-sama cocok pola cmdline. Terverifikasi: untuk server uji port 8011 target = launcher PID 23600, bukan PID server 8000.
- `run-tailscale.ps1` berakhir kode 0 saat python dimatikan, jadi "restart on failure" tidak terpicu; watchdog karena itu memanggil `Start-ScheduledTask TradeDesk` setelah membunuh (IgnoreNew mencegah ganda). Bila server mati sendiri dengan kode 0, watchdog juga menjalankan jalur yang sama setelah 3× gagal (±15 menit).
- Cadangan daya tidak menimpa file yang sudah ada (pemasangan ulang aman). Parsing `powercfg` memakai dua nilai 0x terakhir (AC = kedua dari belakang), tak bergantung bahasa; belum teruji nyata karena powercfg dilarang.
- Tidak teruji nyata (sengaja, dilarang): `Register-ScheduledTask`, `powercfg`, `-Uninstall` nyata, sintaks `$trigger.Repetition`/`.Delay` di PS 5.1 pada mesin pengguna. Bagian ini baru terbukti saat pengguna memasang dan G2.

**Keluaran `install-autostart.ps1 -DryRun` (PS 5.1):**
```
[DryRun] pengguna task: JIIOOO\HP (logon interaktif, run only when user is logged on, bukan service)
[DryRun] task TradeDesk          : at logon JIIOOO\HP | powershell.exe -NoProfile -ExecutionPolicy Bypass -File "D:\Project Program	rading-appackendun-tailscale.ps1" | working dir D:\Project Program	rading-appackend | restart tiap 1 menit x999 | tanpa batas waktu | IgnoreNew
[DryRun] task TradeDesk-watchdog : at logon (tunda 2 menit) + ulang tiap 5 menit | powershell.exe -NoProfile -ExecutionPolicy Bypass -File "D:\Project Program	rading-appackend\watchdog.ps1" | working dir D:\Project Program	rading-appackend
[DryRun] task TradeDesk-lock     : at logon, tunda 60 dtk | rundll32.exe user32.dll,LockWorkStation
[DryRun] daya AC: standby-timeout-ac 0 dan hibernate-timeout-ac 0 (nilai lama dicatat ke ...utostart-power-backup.json; tidak ditimpa bila sudah ada)
WARNING: Autologon BELUM aktif (AutoAdminLogon != 1). ... Lihat docsutostart.md (Sysinternals Autologon).
[DryRun] selesai: tidak ada yang diubah.
```
`-Uninstall -DryRun`: mencetak hapus 3 task + peringatan backup daya tidak ada.

**Keluaran `watchdog.ps1 -DryRun`:** server uji hidup (port 8011): `health OK (healthy=0)`. Server uji mati: `health GAGAL (1/1): Unable to connect to the remote server` / `tidak ada proses server yang memegang port 8011` / `[DryRun] akan Start-ScheduledTask TradeDesk dan mereset hitungan gagal`.

**Bukti log:** server uji (TRADEDESK_DB di scratchpad, port 8011) menulis `logs/server-2026-10-20.log`, mis. `2026-10-20 17:13:46,400 INFO uvicorn.error: Started server process [20044]` dan `... INFO tradedesk.backup: backup ok: ...`. Server pengguna di 8000 tidak disentuh.

## Review (diisi perancang)
Opus, 2026-10-20: **DITERIMA.** Diff ad085cc sesuai lingkup (9 file, tanpa sentuhan order/akun/frontend). Diulang sendiri: pytest 403 lulus; `install-autostart.ps1 -DryRun` di PS 5.1 mencetak path yang benar (karakter aneh di Laporan hanya salah tempel `\t`/`\b`/`\r`). `/api/health` di router `public`, loopback saja, header proxy ditolak, hanya jumlah HEALTHY. Watchdog memilih proses berdasarkan port + cmdline dan memanggil `Start-ScheduledTask` karena `run-tailscale.ps1` keluar 0 (tepat).
Belum teruji nyata, menunggu pengguna: pemasangan task + powercfg (admin), Autologon, G2 restart penuh (ukur boot → HEALTHY dan HTTPS 200, catat RAM), dan konfirmasi `https://<magicdns>/api/health` = 404 dari HP.

### Pemeriksaan G2 (Opus, 2026-10-20 17:37) — BELUM LULUS, belum terpasang
Pengguna melaporkan sudah memasang Autologon, menjalankan install-autostart.ps1, dan restart. Yang terlihat di PC:
- Boot terakhir `LastBootUpTime` = 2026-10-20 08:39:43, sebelum T6-1 dibuat (17:13). Restart sesudah pemasangan tidak tercatat.
- `Get-ScheduledTask` tidak menemukan task "TradeDesk*" sama sekali.
- `Winlogon\AutoAdminLogon` kosong (Autologon belum aktif).
- Server yang jalan dibuat 16:45 (manual, kode sebelum ad085cc): `/api/health` lokal 404, tidak ada `logs/server-*.log`.
- Yang lulus: `https://<magicdns>/` 200, dan `https://<magicdns>/api/health` 404 (tidak bocor lewat tailscale serve, walau server ini memakai kode lama, jadi belum membuktikan penolakan header).
Kesimpulan: G2 belum dijalankan. Kemungkinan skrip dijalankan tanpa admin atau dengan -DryRun. Ulangi sesuai docs/autostart.md.

### Pemeriksaan G2 kedua (Opus, 2026-10-20 17:41) — tetap BELUM
Setelah pengguna melaporkan pemasangan ulang sebagai admin + restart: `LastBootUpTime` masih 08:39:43, proses server masih PID 26416/9500 (16:45), tidak ada task "TradeDesk*", `AutoAdminLogon` kosong, tidak ada `autostart-power-backup.json` dan tidak ada `logs/`. Tidak ada jejak skrip pernah berjalan di PC ini. Perlu keluaran layar PowerShell admin dari pengguna.

### Pemasangan nyata (pengguna, 2026-10-20 ±17:45)
`install-autostart.ps1` sebagai admin: task TradeDesk, TradeDesk-watchdog, TradeDesk-lock terpasang (Ready, user HP, LogonType Interactive; dicek Opus dengan Get-ScheduledTask). Daya AC lama sudah 0/0, dicatat ke autostart-power-backup.json. Autologon **belum aktif** (AutoAdminLogon kosong). Restart G2 belum dilakukan. File lokal autostart-power-backup.json dan install-log.txt dimasukkan ke .gitignore.

### Hasil G2 (restart nyata, 2026-10-20 17:45) — SEBAGIAN
- Boot 17:45:56. Autologon tetap **belum aktif** (AutoAdminLogon kosong); pengguna login manual.
- Task TradeDesk jalan 17:46:11 (15 dtk setelah boot) → **gagal kode 1**: Tailscale belum jalan ("Tailscale is starting"), dan `run-tailscale.ps1` berhenti bila Tailscale tidak ada. Penyebab: pengguna mematikan Tailscale saat startup dan memilih menyalakannya manual (keputusan pengguna 2026-10-20: "lewatin saja biar saya saja yang aktifkan manual").
- Task TradeDesk-lock jalan 17:47:11, hasil 0 (layar terkunci).
- Watchdog belum pernah jalan saat dicek 17:47 (tunda 2 menit).
- RAM terpakai 7632 / 15714 MB tanpa server dan terminal (dasar untuk 6C).
- Akibatnya: boot → HEALTHY dan boot → HTTPS 200 **BELUM DIUKUR**. Server hanya bisa naik setelah pengguna menyalakan Tailscale; task mencoba ulang tiap 1 menit (×999).
Konsekuensi untuk Tahap 6: "pulih tanpa sentuhan" tidak berlaku selama Tailscale dan Autologon dinyalakan manual. Usulan (butuh keputusan): `run-tailscale.ps1` mode tunggu Tailscale, atau server lokal tetap jalan tanpa Tailscale.

Tambahan (Opus, 18:0x): setelah pengguna menyalakan Tailscale manual, task autostart menaikkan server; `/api/health` lokal pertama kali menjawab 17:58:29 (`healthy: 0` saat itu). Waktu Tailscale dinyalakan tidak tercatat, jadi durasi ke HEALTHY tetap belum terukur.

### Temuan saat T6-4 (Opus, 2026-10-20 18:38)
"End" pada task TradeDesk hanya menghentikan powershell pembungkus; proses `python -m tradedesk.api` (anak) tetap hidup, jadi "Run" tidak memuat kode baru (proses tetap 17:58, `/api/bots` 404). Opus menghentikan pohon proses server dengan `taskkill /T` lalu `Start-ScheduledTask`; server baru siap 18:38:38 (`healthy: 2`, `/api/bots` 401 = route ada). Tindak lanjut: skrip `restart-server.ps1` (atau `-Restart` di install-autostart) yang menghentikan pohon proses server berdasarkan port lalu menjalankan task; dokumentasikan di docs/autostart.md.
