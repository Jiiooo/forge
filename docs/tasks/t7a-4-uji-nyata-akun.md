# Tugas: T7A-4 — Uji nyata Tambah/Hapus akun bersama pengguna (akun demo)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet (memandu pengguna)

## Tujuan
Membuktikan di server pengguna yang sebenarnya bahwa gelombang 7A bekerja: akun demo ketiga ditambahkan dari UI sampai HEALTHY tanpa restart server, satu order demo kecil berjalan, akun itu dihapus (terminal tertutup, folder hilang), akun terakhir tidak bisa dihapus, dan launcher desktop tetap benar. Trading real **tidak** diuji.

Acuan: docs/designs/tahap-7-plan.md "Selesai bila" 7A, "Hasil gerbang G1"; laporan + review T7A-1, T7A-2, T7A-3, T7A-5 di docs/tasks/.
Akun demo uji: login **10000003 @ Exness-MT5Trial7** (dibuat pengguna di T7A-0; password diketahui pengguna saja). Akun ini juga login di `D:\MT5\t7a0-spike` (tidak terdaftar di aplikasi).

## Aturan
- Hanya akun demo. Bila identitas yang terbaca bukan demo → hentikan.
- Password broker dan password aplikasi **hanya diketik pengguna**; jangan diminta, dicetak, atau disimpan.
- Server dan terminal pengguna hanya di-restart/dimatikan setelah pengguna menjawab "ya" di chat untuk langkah itu.
- Jangan menyetel `TRADEDESK_ALLOW_REAL`, jangan menyalakan kunci trading real.
- Jangan menghapus akun `exness-demo-1`/`exness-demo-2` (penghapusan bersifat permanen, foldernya ikut hilang).
- Tidak ada perubahan kode. Bila menemukan bug, catat di Laporan dan berhenti; Opus menulis tugas perbaikan.

## Langkah
1. **Persiapan (tanpa mengganggu):** `git log --oneline -1` dan pastikan kode terbaru; `cd frontend && npm run build`; catat `GET http://127.0.0.1:8000/api/health`. Pastikan `D:\MT5\t7a0-spike` tidak sedang terbuka (bila terbuka, minta pengguna menutupnya) supaya tidak ada dua terminal dengan login yang sama saat uji.
2. **Restart server** dengan `backend\restart-server.ps1` (minta "ya" dulu; jelaskan bahwa kedua akun akan tersambung ulang ±1 menit, bot demo yang RUNNING lanjut sendiri menurut D2 Tahap 6). Catat waktu sampai `healthy:2`.
3. **Tambah akun** (pengguna di UI tab Akun → "Tambah akun", nama `exness-demo-3`): catat waktu tiap state (COPYING → WAITING_LOGIN). Pengguna login 10000003 di terminal baru yang muncul di layar PC, centang Save password. Catat detik sampai IDENTIFIED, cek identitas tampil DEMO, lalu Simpan → catat waktu sampai badge HEALTHY. Pastikan `exness-demo-1/2` tetap HEALTHY selama itu dan tidak restart (`restarts` di tab Akun tidak bertambah).
4. **Pakai akun baru:** chart XAUUSDm/EURUSDm tampil live di akun baru; pengguna mengirim satu order market demo 0,01 lot dengan SL, lalu menutupnya. Catat status perintah (FILLED/CLOSED) dan bahwa riwayat muncul.
5. **Restart server lagi** (minta "ya"): akun `exness-demo-3` ikut jalan otomatis sampai HEALTHY (bukti DB otoritatif), terminalnya login sendiri (Save password).
6. **Launcher:** `backend\launch-desktop.ps1 -DryRun -Port 8011` → daftar "Path terminal terdaftar" memuat `D:\MT5\exness-demo-3\terminal64.exe` dan dua akun lama.
7. **Hapus akun** `exness-demo-3` dari UI: dialog menampilkan folder `D:\MT5\exness-demo-3`; pengguna mengetik nama akun → Hapus. Catat respons (`folder_deleted`), terminal `exness-demo-3` tidak ada lagi di daftar proses, folder hilang, backup baru ada di `backend\data\backups`, akun hilang dari UI di PC (dan HP bila pengguna membukanya). Riwayat order akun itu tetap ada di DB (`SELECT count(*) FROM commands WHERE account_id='exness-demo-3'`, baca saja).
8. **Akun terakhir:** tunjukkan bahwa tombol Hapus nonaktif hanya bila tersisa satu akun; karena masih ada dua akun, cukup buktikan lewat tes yang sudah ada (`test_account_admin.py` kasus akun terakhir) dan catat — **jangan** menghapus akun lama untuk menguji ini.
9. **Penutup:** `launch-desktop.ps1 -DryRun -Port 8011` tidak lagi memuat `exness-demo-3`; `/api/health` `healthy:2`. Isi Laporan dengan angka [measured] dan tangkapan layar bila ada. Commit hanya file tugas ini.

## Kriteria selesai
- [ ] Akun demo ketiga ditambahkan dari UI sampai HEALTHY tanpa restart, akun lama tidak terganggu
- [ ] Satu order demo kecil di akun baru berhasil dibuka dan ditutup
- [ ] Setelah restart server akun baru tetap jalan
- [ ] Hapus akun: terminal tertutup, folder hilang, backup dibuat, riwayat order tetap
- [ ] Launcher DryRun mengikuti akun baru lalu tidak lagi setelah dihapus
- [ ] Laporan terisi; commit file tugas

## Berhenti dan lapor bila
- Identitas akun baru bukan demo, atau bukan 10000003
- Akun lama berubah state/restart saat akun baru ditambah atau dihapus
- Hapus menyentuh folder selain `D:\MT5\exness-demo-3`
- Ada error di UI/server yang menghalangi langkah berikutnya

## Laporan (diisi pelaksana)

## Review (diisi perancang)
