# Tugas: T6-5 daftar periksa VPS, skrip restart server, dan pembaruan dokumen Tahap 6

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Menutup tugas kode/dokumen terakhir Tahap 6 (docs/designs/tahap-6-plan.md 6C, T6-5, S3) dan tindak lanjut temuan T6-1 ("End" task tidak menghentikan proses python, docs/tasks/t6-1-autostart.md bagian "Temuan saat T6-4").

## Syarat keras (uji 1 hari T6-4 sedang berjalan)
- **Jangan** menghentikan, me-restart, atau memanggil server pengguna di 127.0.0.1:8000 selain `GET /api/health`. Jangan mengubah bot `wortlf`, DB pengguna, atau task Windows. Jangan menjalankan `restart-server.ps1` tanpa `-DryRun` terhadap server pengguna.
- Uji yang butuh server: jalankan server sendiri dengan `TRADEDESK_DB` di scratchpad, `TRADEDESK_PORT` lain (mis. 8031), dan password uji sendiri, dengan `accounts.json` kosong/tanpa akun (jangan menyalakan terminal MT5 pengguna).

## Lingkup dan langkah
1. **`backend/restart-server.ps1`** (`-DryRun`, `-Port` bawaan 8000): cari proses yang LISTEN di port, naik ke induk launcher venv bila cmdline-nya `-m tradedesk.api`, `taskkill /T /F` pohon itu, lalu `Start-ScheduledTask TradeDesk` bila task ada (bila tidak ada, cetak cara menjalankan manual). Tunggu `/api/health` sampai 90 dtk dan cetak hasil + waktu. Pola sama dengan `watchdog.ps1` (pakai ulang logika pencarian proses bila bisa, tanpa mengubah perilaku watchdog). Uji: `-DryRun -Port 8000` (hanya mencetak target, tidak membunuh) dan uji nyata terhadap server uji port 8031 tanpa task (`-Port 8031`).
2. **`docs/autostart.md`**: tambahkan bagian "Restart server" (pakai `restart-server.ps1`; jangan pakai End/Run di Task Scheduler karena proses python tetap hidup).
3. **`docs/vps-checklist.md`** (baru, Bahasa Indonesia): spesifikasi minimum berdasarkan pengukuran PC (RAM terpakai 7632/15714 MB tanpa server di G2; ukur sendiri RAM proses python + terminal64 saat ini lewat Get-Process, hanya membaca), Windows Server/10/11 dengan sesi desktop (MT5 GUI, bukan service), Tailscale, salin `backend/` + `frontend/dist` + terminal portable, pulihkan DB dari backup (`python -m tradedesk.backup restore`), `install-autostart.ps1` + Autologon, jalankan `/cso` sebelum pindah, uji G2 di VPS, catatan bahwa bot ikut pindah dan saklar mati sebaiknya dinyalakan selama pindah.
4. **Dokumen status**: `TODOS.md` item "VPS Windows + autostart saat boot (Tahap 6)": autostart selesai di Tahap 6 (6A), sewa/pindah VPS tetap P2 dengan acuan docs/vps-checklist.md. `docs/designs/tradedesk-foundation.md:138` baris tahap 6 disamakan dengan CLAUDE.md (S3). `CLAUDE.md` bagian "Status saat ini": tambah satu butir Tahap 6 (autostart + bot demo-only selesai di PC, T6-4 uji 1 hari masih berjalan, uji HP/tutup posisi/rugi harian tertunda, VPS ditunda pengguna) dan bagian "Menjalankan aplikasi" sebutkan `install-autostart.ps1`/`restart-server.ps1`. Jangan mengubah aturan kerja di CLAUDE.md.

## Kriteria selesai
- [ ] `restart-server.ps1 -DryRun` dan uji nyata pada server uji port 8031 berhasil (keluaran di Laporan); server pengguna tetap hidup (bukti `GET /api/health` sebelum/sesudah dan PID tidak berubah)
- [ ] pytest dan `npm test` lulus (konfirmasi, tanpa perubahan kode Python/TS kecuali bila perlu)
- [ ] Dokumen di langkah 2–4 diperbarui
- [ ] Commit hanya file di lingkup, pesan diakhiri baris Co-Authored-By sesuai pengingat sistem

## Berhenti dan lapor bila
- Tugas tidak bisa dikerjakan tanpa mengganggu server/bot pengguna
- Butuh keputusan pengguna

## Laporan (diisi pelaksana)

## Review (diisi perancang)
