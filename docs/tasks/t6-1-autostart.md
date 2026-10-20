# Tugas: T6-1 autostart di PC + health lokal + log file

Status: SIAP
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

## Review (diisi perancang)
