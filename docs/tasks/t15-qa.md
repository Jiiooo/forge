# Tugas: T15-QA Uji penuh aplikasi desktop mandiri

Status: SELESAI (menunggu review Opus)
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-15-plan.md](../designs/tahap-15-plan.md). Sebelumnya: t15-0..t15-3 (lihat Review), pola uji [t14-qa.md](t14-qa.md).

## Tujuan
Membuktikan installer `TradeDesk_0.15.0_x64-setup.exe` (build `desktop/build-bundle.ps1`) bekerja untuk alur harian dari **aplikasi terpasang** (mode bundel), termasuk worker MT5 dan chart yang belum diuji di T15-3. Tugas uji saja: **jangan mengubah kode**; bug dicatat.

## Lingkup
- Boleh: file tugas ini + aset bukti kecil di `docs/tasks/t15-qa-assets/`.
- TIDAK: kode apa pun; DB/password/server port 8000, `%APPDATA%\TradeDesk\data`, dan shortcut milik pengguna (cadangkan + pulihkan, cocokkan hash seperti T15-3). Pasang ke folder scratch (`/S /D=<scratch>`).

## Aturan keamanan (wajib)
- Port 8782 (`TRADEDESK_PORT=8782` / `desktop.json` uji lewat `TRADEDESK_DESKTOP_CONFIG`), data uji di scratch, hanya akun demo dengan terminal portable uji (bukan terminal yang sedang dipakai pengguna; bila tidak ada yang bebas, berhenti dan tanya).
- **Tidak ada order apa pun**, termasuk demo. Jangan setel `TRADEDESK_ALLOW_REAL`.
- Hapus file uji di `~/Downloads` setelah selesai.

## Skenario (hasil + bukti per baris)
1. Pasang `/S` ke scratch; buka exe terpasang → mode bundel (splash "Data: <scratch>"), tanpa dialog folder.
2. Salin data dari "repo palsu" (DB uji berisi 1 akun demo + password uji) → login → akun demo HEALTHY (worker spawn dari `runtime\python.exe`) → chart live bergerak (bila pasar tutup, catat).
3. Ulang singkat inti T14-QA dari aplikasi terpasang: multi-chart 2 grid + simpan layout + buka ulang; replay maju bar; 1 indikator MT5 + 1 Pine; trendline tersimpan setelah buka ulang; alert harga uji → toast + notifikasi Windows; ekspor CSV jurnal; kalkulator risiko + garis draf (tanpa order).
4. Alert indikator MT5 (memakai `shared/mt5_specs.json` di bundel) bisa dibuat dan dievaluasi (status di daftar alert).
5. Tutup/buka 3 kali → tidak ada `tradedesk-desktop`, `powershell` launcher, `python` dari `runtime`, `terminal64` uji tersisa; port 8782 bebas; catat lama tutup.
6. Kill paksa exe → semuanya ikut mati.
7. Instance kedua → fokus ke jendela yang ada.
8. "Mulai kosong" (config uji baru) → pesan login belum ada password jelas; setel password lewat perintah di panduan §17 → login berhasil.
9. Update: pasang ulang installer di atasnya saat aplikasi tertutup → data dan layout tetap; bila aplikasi sedang terbuka, catat perilaku installer.
10. Uninstall → folder program + shortcut hilang, data uji tetap. Pulihkan shortcut pengguna (hash identik).
11. Ikuti panduan §17 sebagai pengguna baru: catat langkah yang membingungkan/salah.

## Kriteria selesai
- [x] Tabel 1–11: LULUS / GAGAL / TIDAK DIUJI (alasan)
- [x] Daftar bug (langkah reproduksi + tingkat)
- [x] Tidak ada perubahan kode; commit file tugas (+aset), `git push origin main`

## Berhenti dan lapor bila
- Terminal MT5 milik pengguna menghalangi, atau ada perilaku yang mengancam data/proses pengguna.

## Laporan (diisi pelaksana)

Dijalankan 2026-11-20 (Sonnet). Installer: `TradeDesk_0.15.0_x64-setup.exe` hasil build T15-3 (30.746.970 byte, ±29,3 MiB), dipasang `/S /D=<scratch>\inst` (113,9 MB terpasang, pasang 10,2 dtk). Semua uji di port 8782, `TRADEDESK_DESKTOP_CONFIG` ke `scratch\cfgA` (data `cfgA\data`), "repo palsu" `scratch\fakerepo\backend` (DB salinan dengan hanya akun `exness-demo-1` + password uji + `accounts.json` 1 akun), terminal portable `D:\MT5\exness-demo-1` (tidak sedang dipakai saat uji; tidak ada `terminal64` pengguna berjalan). WebView2 dikendalikan lewat CDP (port 9343, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`). **Tidak ada order apa pun**, `TRADEDESK_ALLOW_REAL` tidak disetel, tidak ada kode diubah. Pasar buka (XAUUSD bergerak).

Keamanan state pengguna: sebelum uji dicadangkan shortcut Desktop/Start Menu, `desktop.json`, `.window-state.json`, exe/uninstall 0.14, dan DB asli; setelah uji (dan pemulihan shortcut yang ditimpa lalu dihapus uninstall) semua hash **identik** (sha256 cocok baseline: desk.lnk `b81f155c…`, start.lnk `d6aedafc…`, desktop.json `9a8af765…`, window-state `ef706b6f…`, exe 0.14 `f78bbd58…`, uninstall 0.14 `ac220fb9…`, DB asli `cb44a7a3…`). `%APPDATA%\TradeDesk` tetap hanya berisi `desktop.json`; port 8000 tidak disentuh. `jurnal.csv` di Downloads dihapus (isi folder sama seperti sebelum uji). Aset bukti: `docs/tasks/t15-qa-assets/`.

| # | Hasil | Bukti / catatan |
|---|---|---|
| 1 | LULUS | Exe terpasang → splash menampilkan "Data: …\cfgA\data" (mode bundel), tanpa dialog pilih folder. `01-splash.png`. |
| 2 | LULUS | Splash menawarkan salin (repo palsu berisi DB) → klik **Salin data** → login password uji → akun demo HEALTHY (`/api/health` healthy=1); server = `inst\runtime\python.exe -I -m tradedesk.api`, worker = anaknya (`-I -c spawn_main`), terminal64 uji menyala. Chart XAUUSD live: bid 3581,722 → 3582,217 → 3583,944 dalam 8 dtk, timer candle jalan. `02-chart-bundle.png`. Catatan fixture: tanpa `accounts.json` di repo palsu, akun bertanda `file` tidak dijalankan ("Belum ada akun…"); itu perilaku desain (datacopy menyalin `accounts.json` bila ada), bukan bug. |
| 3 | LULUS (1 sub-butir tidak diuji visual) | Dari aplikasi terpasang: grid 2 chart (`03-grid2.png`) + **Simpan sebagai** "QA-T15" (`/api/layouts` → `QA-T15`); replay: pilih bar awal 09:30 lalu **Maju 1 bar** ×3 → 11:00 (`04-replay.png`); indikator MT5 Bollinger Bands + skrip Pine "QA SMA14" (`ta.sma(close,14)`) keduanya tergambar (`05-indicators.png`, Pine jalan di sandbox dari bundel); trendline tersimpan di server (`/api/drawings`) dan tampil (`06-trendline.png`); alert harga uji Crossing 3578,700 → **Terpicu @ 3578,685**, toast dalam aplikasi tampil (`07-alert-toast.png`) dan `showNotification("⏰ XAUUSD 3578.68", "Alert harga terpicu")` terpanggil (izin `granted` setelah **Izinkan notifikasi**); spanduk Windows-nya sendiri tidak difoto → TIDAK DIUJI secara visual; ekspor CSV jurnal ke Downloads (`jurnal.csv`, 5871 B, header `account;currency;position;…;sl_widened;sl_to_be`, UTC) lalu dihapus; kalkulator risiko: SL 3560 + "Lot dari %" → "Risiko: 12,85 USD (1.91%)", peringatan lot minimum, garis draf "DRAF SL · -12,85 USD · 0,01 lot" di chart tanpa mengirim order (`09-calc-draft.png`). Setelah tutup/buka ulang (3 siklus, #5): layout 2 grid, Bollinger, Pine, trendline tetap (`10-reopen.png`; garis draf hilang, wajar). |
| 4 | LULUS | Alert indikator MT5 (BANDS(20,0,2) M1) dibuat dari dialog indikator dan tampil di daftar Alert sebagai "Indikator … Aktif". Dua alert uji dengan ambang di sekitar nilai Base terakhir (SMA dihitung sendiri dari `/api/candles`): satu **fired @ 3584,782** pada penutupan bar M1 berikutnya, jadi evaluasi Python `mt5ind` + `shared/mt5_specs.json` dari bundel bekerja. `08-alert-mt5.png`. Catatan: percobaan pertama (ambang 3581,6 turun) tidak terpicu karena persilangan sudah terjadi sebelum alert dibuat (arah diambil dari bar tutup terakhir saat dibuat), bukan bug. |
| 5 | LULUS | 3 siklus tutup (WM_CLOSE)/buka: tutup 2,9 / 3,5 / 3,2 dtk; setelah tiap tutup tidak ada `tradedesk-desktop`, launcher `powershell`, `python` dari `inst\runtime`, atau `terminal64`; port 8782 bebas. Buka sampai `/api/health` ok: 3,4 / 3,3 / 2,9 dtk. |
| 6 | LULUS | `taskkill /F /IM tradedesk-desktop.exe` saat penuh jalan (exe, launcher powershell, 2 python, terminal64): semuanya mati dalam 0,2 dtk, port bebas (Job Object). |
| 7 | LULUS | Exe kedua dijalankan saat yang pertama berjalan: proses kedua langsung keluar (kode 0), tetap satu `tradedesk-desktop`, jendela asli jadi foreground dan tidak terminimalkan, server tetap sehat. |
| 8 | LULUS (dengan temuan B1, B2) | Config uji baru `cfgB` (data kosong) → tawaran salin → **Mulai kosong** → server naik dengan DB kosong. Login menjawab "Server error (503): Password aplikasi belum diset. Jalankan: python -m tradedesk.auth set-password" (`11-login-kosong.png`). Perintah panduan §17 dijalankan dengan jalur scratch (`..\runtime\python.exe -I -m tradedesk.auth set-password`, `TRADEDESK_DB` ke `cfgB\data`): modul termuat dan menunggu input (getpass tidak bisa diisi non-interaktif; password saya setel lewat modul `Auth` di runtime terpasang) → login berhasil. Tetapi setelah login layar hanya "Belum ada akun. Salin backend/accounts.example.json menjadi backend/accounts.json…" tanpa tombol apa pun (`12-kosong-login.png`): akun tidak bisa ditambah dari UI (B1). |
| 9 | LULUS | (a) Aplikasi tertutup: pasang ulang `/S` di atas (12,2 dtk, exit 0); berkas penanda lama yang saya taruh di `backend\tradedesk` dan `runtime` terhapus, `api.py` identik; buka lagi → login → layout (`Utama`, `QA-T15`), 1 trendline, dan 6 alert tetap. (b) Aplikasi terbuka (server+terminal jalan): installer `/S` selesai (exit 0, 11,5 dtk) dan **menutup aplikasi + server + terminal otomatis tanpa dialog/peringatan**; sesudahnya tidak ada proses tersisa, berkas program lengkap (B3). Mode interaktif (tanpa `/S`) tidak diuji. |
| 10 | LULUS | `uninstall.exe /S`: folder program hilang dalam 4,9 dtk; shortcut Desktop dan Start Menu hilang (shortcut ini sebelumnya menimpa shortcut pengguna, sesuai catatan §17); data uji `cfgA\data` dan `cfgB\data` tetap; kunci registri `TradeDesk` 0.15.0 terhapus. Shortcut pengguna dipulihkan dari cadangan, hash identik. |
| 11 | LULUS (dengan temuan) | Mengikuti panduan §17 sebagai pengguna baru: pasang, salin data/Mulai kosong, setel password, update, copot cocok dengan perilaku nyata, kecuali: (i) "Mulai kosong … tambah akun dari UI" tidak bisa dilakukan (B1); (ii) pesan login 503 menyarankan `python -m tradedesk.auth set-password` yang tidak ada di mode installer (B2); (iii) panduan tidak menyebut bahwa update sambil aplikasi terbuka menutup aplikasi diam-diam (B3). |

### Bug / temuan
- **B1 (TINGGI untuk laptop baru; tidak mengenai jalur Salin data):** Jalur "Mulai kosong" (atau laptop baru tanpa data lama) berujung buntu: setelah login layar hanya berisi teks "Belum ada akun. Salin backend/accounts.example.json menjadi backend/accounts.json (tanpa password)." tanpa tombol Tambah akun / menu Akun; panduan §17 dan instalasi-laptop-baru berjanji "tambah akun dari UI". Reproduksi: config uji baru dengan `backend_dir` ke folder yang punya `data\tradedesk.db`, Mulai kosong, setel password, login (`12-kosong-login.png`). Jalan keluar sementara: buat `data\accounts.json` (di mode bundel `TRADEDESK_ACCOUNTS` menunjuk ke sana) lalu tambah akun lain dari UI. Saran: tampilkan layar kosong dengan tombol "Tambah akun" yang membuka dialog T7 bila tidak ada akun, dan koreksi teksnya untuk mode installer.
- **B2 (SEDANG/RENDAH):** Pesan login saat password belum diset ("Jalankan: python -m tradedesk.auth set-password") salah untuk mode installer (tidak ada `python` di PATH; perlu `runtime\python.exe -I -m tradedesk.auth` + `TRADEDESK_DB`). Saran: pesan netral yang menunjuk panduan §17, atau alur setel password pertama di UI (sudah tercatat sebagai sisa di T15-2).
- **B3 (RENDAH/INFO):** Installer `/S` yang dijalankan saat aplikasi terbuka menutup aplikasi (dan server/terminal) tanpa peringatan; aman untuk data, tetapi pekerjaan tak tersimpan di UI hilang. Saran: tulis di panduan "tutup aplikasi sebelum update".
- **INFO:** "One-click trading (tanpa konfirmasi, hanya demo)" tampil tercentang di panel order pada data uji (default dari DB salinan; tidak ada order dikirim). Spanduk Windows dari alert hanya diverifikasi lewat pemanggilan `showNotification`, bukan tangkapan layar.

## Review (diisi perancang)

Opus, 2026-11-20: **LULUS.** Commit dbfd10c hanya file tugas + PNG. 11 butir dari aplikasi terpasang lulus, termasuk worker MT5 + chart + alert MT5 dari bundel yang belum teruji di T15-3. Temuan: B1 (data kosong tanpa akun = buntu, tanpa tombol Tambah akun) TINGGI hanya untuk laptop baru, tidak mengenai jalur pengguna sekarang (Salin data); B2 pesan set-password salah di mode installer; B3 update menutup aplikasi diam-diam. Ketiganya ke TODOS sebagai perbaikan kecil berikutnya. Tahap 15 selesai di PC.
