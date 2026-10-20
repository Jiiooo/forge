# Daftar periksa pindah ke VPS Windows (Tahap 6C)

Status: **belum dikerjakan, ditunda atas pilihan pengguna** (2026-10-20). Dokumen ini hanya daftar periksa; tidak ada sewa atau pemasangan VPS di Tahap 6. Acuan: [tahap-6-plan.md](designs/tahap-6-plan.md) 6C, [autostart.md](autostart.md), TODOS.md ("VPS Windows + autostart").

## 1. Spesifikasi minimum
Pengukuran di PC pengguna (2026-10-20, 2 terminal demo + server + bot berjalan, hanya dibaca lewat `Get-Process`):

| Proses | Working set | Private bytes |
|---|---|---|
| python (server + 2 worker; 4 proses) | ±2–34 MB masing-masing, total ±87 MB | ±53–398 MB per proses |
| terminal64 (2 terminal portable) | 15 MB + 10 MB | 80 MB + 69 MB |
| tailscaled + tailscale-ipn | ±167 MB | ±200 MB |

Catatan: working set saat diukur kecil karena proses idle; private bytes lebih mendekati kebutuhan nyata. Sebagai acuan G2 (restart penuh), RAM terpakai seluruh PC adalah 7632 / 15714 MB tanpa server, jadi sebagian besar RAM PC dipakai aplikasi lain, bukan TradeDesk.

Perkiraan untuk VPS (dengan margin; tiap akun tambahan ≈ +1 worker python + 1 terminal64 ≈ +300–500 MB):
- 2 vCPU, **4 GB RAM** untuk ≤3 akun (8 GB lebih nyaman); disk SSD ≥ 40 GB.
- Windows Server 2019/2022 atau Windows 10/11 dengan **sesi desktop**. Terminal MT5 adalah aplikasi GUI, bukan service, jadi harus ada sesi yang login (RDP saja tidak cukup bila sesi terputus; ikuti pola Autologon di autostart.md).
- Uptime dan lokasi dekat server broker mengurangi latensi.

## 2. Persiapan di VPS
- [ ] Pasang Python 3.14, Node (hanya bila perlu build ulang), dan **Tailscale** (login ke tailnet yang sama; pakai HTTPS lewat `tailscale serve`, jangan buka port ke internet).
- [ ] Salin `backend/` (tanpa `.venv`, buat ulang venv + `pip install -e .`), `frontend/dist`, `accounts.json`, dan folder terminal MT5 portable.
- [ ] Login ke tiap akun demo di terminal (sekali, centang "Save password"). Password broker tidak pernah disalin ke aplikasi.
- [ ] Hentikan server di PC lama dulu. Pulihkan DB dari backup: `python -m tradedesk.backup restore <file>` (hanya saat server mati; backup ada di `data\backups`).
- [ ] Jalankan `/cso` (audit keamanan) sebelum pindah (TODOS).

## 3. Autostart
- [ ] Pasang Autologon (Sysinternals) dan jalankan `install-autostart.ps1` sebagai Administrator, lalu ikuti [autostart.md](autostart.md).
- [ ] **Uji G2 di VPS**: restart penuh; ukur boot → HEALTHY dan boot → HTTPS 200 dari HP, catat RAM terpakai.
- [ ] Restart server selanjutnya lewat `restart-server.ps1`, bukan End/Run di Task Scheduler.

## 4. Bot ikut pindah
- Bot (tabel `bots` di DB) ikut terpulihkan bersama DB. **Nyalakan saklar "Matikan semua bot" selama pindah** dan hanya Mulai lagi setelah G2 VPS lulus dan data akun tampak benar.
- Setelah restart, bot yang tadinya RUNNING menjadi PAUSED (aturan D2); tekan Mulai manual.
- Tetap demo-only: `TRADEDESK_ALLOW_REAL` jangan disetel di VPS.

## 5. Setelah pindah
- [ ] Alert server dan data tetap jalan saat PC pribadi mati (tujuan utama VPS).
- [ ] Matikan task autostart di PC lama (`install-autostart.ps1 -Uninstall`) agar tidak ada dua server pada akun yang sama.
