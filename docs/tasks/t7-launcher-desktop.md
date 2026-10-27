# Tugas: Launcher desktop TradeDesk + pesan error yang jelas

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna (2026-10-27) ingin:
1. Error ditampilkan dengan jelas: penyebabnya apa dan apa yang harus dilakukan, bukan "Failed to fetch".
2. Membuka aplikasi TradeDesk otomatis menyalakan server dan terminal MT5.
3. Menutup jendela TradeDesk (tombol ×) mematikan semuanya: server, worker, terminal MT5, dan jendela konsol server.

Latar: PWA yang terpasang tidak bisa menjalankan proses lokal. Karena itu dibuat launcher (PowerShell, disembunyikan lewat shortcut) yang menjalankan server, membuka jendela aplikasi Edge/Chrome `--app` dengan profil tersendiri, menunggu jendela itu ditutup, lalu membersihkan semuanya.

## Keputusan (Opus)
- **Launcher** `backend/launch-desktop.ps1`:
  1. Bila server sudah jalan di port 8000 (mis. dari autostart Task Scheduler), launcher **tidak** menyalakan server baru dan **tidak** mematikannya saat jendela ditutup. Launcher hanya membersihkan yang ia nyalakan sendiri. Tampilkan catatan singkat di log.
  2. Bila server belum jalan: pilih mode. Bila Tailscale tersambung (`tailscale ip -4` berisi IP), pakai `run-tailscale.ps1`. Bila tidak, jalankan server mode PC (`.venv\Scripts\python -m tradedesk.api`). Server dijalankan di jendela PowerShell **minimized** berjudul "TradeDesk server", supaya log tetap bisa dilihat.
  3. Tunggu `GET /api/health` sampai 60 dtk. Selama menunggu, tampilkan jendela kecil "TradeDesk sedang dinyalakan…" (WinForms sederhana, atau cukup halaman `--app` yang akan reload). Bila gagal, tampilkan MessageBox dengan penyebab yang jelas (lihat bagian Pesan error) dan isi 20 baris terakhir log server, lalu bersihkan.
  4. Buka browser `--app=http://127.0.0.1:8000 --user-data-dir=<backend\data\desktop-profile>` (Edge, cadangannya Chrome), lalu tunggu proses itu selesai (`Start-Process -PassThru` + `WaitForExit`). Profil terpisah wajib, supaya proses tidak menempel ke Edge yang sudah terbuka dan langsung keluar.
  5. Setelah jendela ditutup: matikan pohon proses server yang ia nyalakan (pola sama dengan `restart-server.ps1`: python `-m tradedesk.api` + `taskkill /T /F`). Lalu matikan proses `terminal64.exe` yang path-nya sama dengan `terminal_path` akun di registry (baca dari DB / `registry.py`; cara mencocokkan path ada di `metrics.py`). Jangan menyentuh terminal MT5 lain. Terakhir tutup jendela konsol server.
  6. Mencegah dua instance: bila launcher kedua dijalankan saat yang pertama masih hidup, cukup fokuskan atau buka jendela app saja (mutex bernama, atau file lock di `backend\data\launcher.lock` dengan PID).
- **Shortcut**: perbarui `backend/install-desktop-shortcut.ps1` supaya membuat shortcut Desktop + Start Menu "TradeDesk" yang menjalankan `powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File backend\launch-desktop.ps1`, memakai ikon `.ico` yang dibuat dari `frontend/public/icon-512.png` (simpan `backend/tradedesk.ico`; boleh dibuat dengan System.Drawing).
- **Pesan error di frontend** (`frontend/src/Login.tsx` dan helper fetch di `frontend/src/api.ts`): kalau fetch gagal di tingkat jaringan (TypeError / "Failed to fetch"), tampilkan "Server TradeDesk tidak berjalan atau tidak bisa dihubungi. Buka TradeDesk lewat shortcut desktop, atau jalankan server (lihat docs/autostart.md)." Pesan HTTP lain (401 password salah, 5xx) tetap memakai `detail` dari server, dengan awalan yang jelas, mis. "Password salah", "Server error (500): …". Banner koneksi putus di aplikasi utama, bila ada, memakai kalimat yang sama.
- **run-tailscale.ps1**: bila `tailscale ip -4` kosong atau gagal, `throw` dengan pesan "Tailscale belum tersambung (status: <BackendState>). Sambungkan Tailscale dari ikon tray, atau jalankan server mode PC: .venv\Scripts\python -m tradedesk.api". Jangan crash dengan "null-valued expression".

## Lingkup
- Boleh diubah/dibuat: `backend/launch-desktop.ps1` (baru), `backend/install-desktop-shortcut.ps1`, `backend/run-tailscale.ps1` (hanya bagian cek Tailscale), `backend/tradedesk.ico` (baru), `frontend/src/Login.tsx`, `frontend/src/api.ts` (hanya penanganan error jaringan), tes frontend terkait, `docs/autostart.md` (tambah bagian "Launcher desktop"), `CLAUDE.md` (satu baris di "Menjalankan aplikasi"), dan file tugas ini.
- TIDAK boleh disentuh: kode order/akun/bot, worker, supervisor, watchdog, install-autostart, database pengguna, password pengguna.

## Langkah
1. Baca skrip yang ada (`run-tailscale.ps1`, `restart-server.ps1`, `watchdog.ps1`, `install-desktop-shortcut.ps1`) dan `metrics.py` (pencocokan path terminal).
2. Perbaiki pesan error frontend + tes Vitest (fetch melempar TypeError → pesan "Server TradeDesk tidak berjalan…").
3. Perbaiki cek Tailscale di `run-tailscale.ps1` (uji dengan `-DryRun` saat Tailscale mati).
4. Tulis `launch-desktop.ps1` dengan `-DryRun` (cetak keputusan: server sudah jalan / mode PC / mode Tailscale, path browser, PID yang akan dimatikan, terminal yang akan ditutup).
5. Uji nyata **hanya bila server pengguna sedang mati**. Bila server port 8000 sedang jalan, uji launcher di port lain dengan `TRADEDESK_DB` uji, kalau memungkinkan (tambahkan parameter `-Port`). Jangan mematikan server atau terminal pengguna tanpa tanya. Bila uji penuh butuh mematikan server pengguna, berhenti dan laporkan langkah uji untuk pengguna.
6. Perbarui shortcut script, docs, dan CLAUDE.md. `npm test`, `npm run build`, dan pytest harus lulus. Commit.

## Kriteria selesai
- [ ] `npm test` lulus (ada tes pesan "Server TradeDesk tidak berjalan"), `npm run build` OK
- [ ] `backend/.venv/Scripts/python -m pytest -q` lulus
- [ ] `run-tailscale.ps1 -DryRun` saat Tailscale mati mencetak pesan jelas dan keluar kode ≠ 0, tanpa "null-valued expression"
- [ ] `launch-desktop.ps1 -DryRun` mencetak rencana yang benar untuk kasus "server sudah jalan" dan "server mati"
- [ ] Launcher hanya mematikan proses yang ia nyalakan, plus `terminal64.exe` yang path-nya terdaftar di registry
- [ ] Docs + CLAUDE.md diperbarui; commit dengan pesan jelas

## Berhenti dan lapor bila
- Uji perlu mematikan server/terminal pengguna yang sedang jalan
- Ternyata MT5 terminal tidak bisa dicocokkan dengan path registry
- Rencana tidak cocok dengan kode yang ada

## Laporan (diisi pelaksana)

## Review (diisi perancang)
