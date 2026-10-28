# Tugas: T7A-4 — Uji nyata Tambah/Hapus akun bersama pengguna (akun demo)

Status: SELESAI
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
Tanggal 2026-10-28. Semua langkah 1–9 selesai di server pengguna; tidak ada perubahan kode. Akun uji: exness-demo-3 = 10000003 @ Exness-MT5Trial7 (demo).

1. **Persiapan:** commit 31fb6c9, `npm run build` OK. Server mati saat mulai (port 8000 tidak ada proses), tidak ada terminal MT5, t7a0-spike tidak terbuka.
2. **Menyalakan server:** `restart-server.ps1` GAGAL (task keluar kode 1): jalur autostart `run-tailscale.ps1` wajib Tailscale, status NoState ("Tailscale is starting"), watchdog mengulang tiap 15 mnt tanpa hasil sejak 07:09 [measured, watchdog.log]. Bukan bug kode; atas saran, pengguna membuka ikon TradeDesk (`launch-desktop.ps1`, mode PC bila Tailscale tidak tersambung) → `/api/health` `healthy:2` pukul 08:00 (kode baru; langkah restart pertama terpenuhi karena server memang mati).
3. **Tambah akun:** POST /api/accounts/pending 08:56:15 (202) → confirm 08:58:43 (200) = 148 dtk total termasuk login manual pengguna di terminal baru; health `healthy:3` pukul 08:59:02. Tidak ada restart server; terminal exness-demo-1/2 PID tetap (20728/22744) sepanjang alur [measured]. Angka `restarts` per akun di tab Akun tidak saya baca (butuh sesi login); pengguna tidak melaporkan perubahan. Waktu per state COPYING/WAITING_LOGIN tidak dicatat terpisah (poll /pending ±1 dtk, log tidak memuat nama state). Identitas tersimpan di DB: login 10000003, server Exness-MT5Trial7, label "test demo", created_by=app. Catatan: nama broker tersimpan "Exness Technologies Ltd" (dari terminal), akun lama "Exness".
4. **Order:** 3 percobaan pertama (09:02) REJECTED retcode 10027 "Algo Trading di terminal mati": terminal salinan baru punya tombol Algo Trading mati. Setelah pengguna menyalakannya: BUY 0,01 XAUUSD SL 4040 → FILLED (10009), terkirim 230 ms setelah dibuat; tutup posisi tiket 4941121928 → FILLED, 243 ms [measured, tabel commands].
5. **Restart server:** pengguna menutup lalu membuka ulang ikon TradeDesk; `healthy:3` saat dicek 09:16:10, ketiga terminal PID baru (6780/20828/21368) login otomatis (Save password) [measured].
6. **Launcher DryRun -Port 8011:** "Path terminal terdaftar" memuat exness-demo-1, -2, dan -3 [measured].
7. **Hapus exness-demo-3:** DELETE /api/accounts/exness-demo-3 → 200 pukul 09:19:23; terminal exness-demo-3 tidak ada di proses; `D:\MT5\exness-demo-3` hilang (isi D:\MT5: exness-demo-1, exness-demo-2, t7a0-spike, _template); backup baru `tradedesk-20261028-021919.db` (253.952 B, 09:19:19 WIB); akun soft-delete (`deleted_at`=1793153959, baris tetap di DB, sesuai desain); riwayat tetap: `count(*) FROM commands WHERE account_id='exness-demo-3'` = 5 (3 REJECTED + open + close). Isi respons `folder_deleted` dan teks dialog tidak saya lihat langsung (pengguna melakukan di UI dan tidak melaporkan folder selain D:\MT5\exness-demo-3; folder lain utuh).
8. **Akun terakhir:** tidak diuji langsung (sesuai tugas). `pytest tests/test_account_admin.py` 38 passed, termasuk `test_last_account_is_never_deletable` dan `test_last_account_check_comes_after_confirm_check` [measured].
9. **Penutup:** `launch-desktop -DryRun -Port 8011` hanya memuat exness-demo-1 dan -2; `/api/health` `healthy:2` (09:19:39). Server pengguna kini dijalankan lewat launcher (mode PC), bukan autostart/Tailscale.

**Temuan untuk Opus (tidak diperbaiki):**
- A. Terminal hasil salinan (`_template`) punya Algo Trading mati → order pertama di akun baru REJECTED 10027. Pertimbangkan menyalakannya di template, atau memberi petunjuk di dialog Tambah akun / menampilkan pesan yang menunjuk ke tombol itu.
- B. `restart-server.ps1` / autostart gagal diam-diam bila Tailscale belum tersambung (watchdog mengulang berkala); tidak ada fallback mode PC di jalur autostart. Kemungkinan perilaku yang disengaja (D5 HTTPS-only), tetapi perlu diputuskan.
- C. Angka `restarts` exness-demo-1/2 dan state per tahap tidak terekam dari sisi saya; tidak ada bukti gangguan akun lama.

Kriteria selesai: semua tercapai kecuali butir "akun lama tidak terganggu" yang dibuktikan lewat PID terminal dan `healthy` saja (bukan angka restarts).

## Review (diisi perancang)
2026-10-28, Opus: **diterima.** Laporan dicek terhadap kriteria selesai; tidak ada perubahan kode (commit 0b3f80f hanya file tugas).
- Tambah tanpa restart: lulus (148 dtk termasuk login manual; PID terminal exness-demo-1/2 tetap; `healthy:3`). Bukti "akun lama tidak terganggu" lewat PID + health, bukan angka `restarts`; cukup untuk gerbang ini.
- Order demo buka/tutup FILLED; restart server → akun baru jalan otomatis (DB otoritatif terbukti nyata); launcher DryRun ikut menambah dan membuang; hapus: folder hilang, folder lain utuh, backup dibuat, 5 baris `commands` tetap.
- Akun terakhir: hanya lewat tes (sesuai tugas, tidak menghapus akun lama).
- Temuan A (Algo Trading mati di terminal salinan → 10027) dan B (autostart tanpa fallback saat Tailscale belum siap) dicatat di TODOS.md; tidak memblokir 7B. C diterima.
- Gelombang 7A selesai untuk demo. Trading real tetap tugas pengguna setelah `/cso --code` penuh.

