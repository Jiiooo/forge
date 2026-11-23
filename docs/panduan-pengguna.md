# Panduan Pengguna Forge

Panduan ini menjelaskan cara memakai Forge sehari-hari, dari membuka aplikasi sampai fitur lanjutan. Untuk memasang Forge di laptop baru, baca [instalasi-laptop-baru.md](instalasi-laptop-baru.md).

> **Tahap 10 (2026-11-16):** multi-chart (1-4 chart), layout tersimpan di server, dan Jurnal. Sudah diuji di PC dengan data contoh dan emulasi HP 375 px; sinkron jurnal dari riwayat deal MT5 nyata dan uji di HP fisik belum.
>
> **Tampilan baru (Tahap 9, 2026-11-11):** tema gelap/terang, timer candle, panel yang bisa diubah ukurannya, dan lembar order HP. Sudah diuji di PC dan emulasi HP 390x844; uji di HP fisik belum.
>
> **Status uji (2026-11-06).** Semua fitur di bawah sudah diuji di PC dengan akun demo. Yang **belum diuji nyata**:
> - Bot `indicator_rules` berjalan sehari penuh dengan sinyal pasar sungguhan (uji T8C-2 ditunda).
> - Di HP: pasang PWA, risk cockpit, template gambar, dan indikator Pine.
> - Broker kedua (selain Exness): pemetaan simbol lintas-broker.
> - Trading real: belum pernah dipakai sama sekali.
>
> Pakai fitur-fitur itu dengan hati-hati, sebaiknya dulu di akun demo.

## Daftar isi
1. [Membuka, login, dan menutup](#1-membuka-login-dan-menutup)
2. [Chart: simbol, timeframe, watchlist](#2-chart-simbol-timeframe-watchlist)
3. [Indikator MT5 dan Pine](#3-indikator-mt5-dan-pine)
4. [Alat gambar dan template](#4-alat-gambar-dan-template)
5. [Replay dan replay trading](#5-replay-dan-replay-trading)
6. [Alert dan notifikasi](#6-alert-dan-notifikasi)
7. [Panel order dan geser SL/TP](#7-panel-order-dan-geser-sltp)
8. [Risk cockpit multi-akun](#8-risk-cockpit-multi-akun)
9. [Tambah dan hapus akun](#9-tambah-dan-hapus-akun)
10. [Bot](#10-bot)
11. [Trading real (kunci tiga lapis)](#11-trading-real-kunci-tiga-lapis)
12. [Akses dari HP dan PWA](#12-akses-dari-hp-dan-pwa)
13. [Backup dan pemulihan](#13-backup-dan-pemulihan)
14. [Multi-chart dan layout](#14-multi-chart-dan-layout)
15. [Jurnal dan statistik](#15-jurnal-dan-statistik)
16. [Pemecahan masalah](#16-pemecahan-masalah)
17. [Aplikasi desktop](#17-aplikasi-desktop)

---

## 1. Membuka, login, dan menutup

### Membuka
Klik dua kali ikon **Forge** di Desktop (atau cari "Forge" di Start Menu).
- Bila server belum jalan, ikon itu menyalakan server (jendela PowerShell kecil bernama "Forge server", diperkecil di taskbar), menunggu sampai siap (maks 60 detik), lalu membuka jendela aplikasi (Edge/Chrome tanpa bilah alamat).
- Server ikut menyalakan terminal MT5 tiap akun. Jangan tutup jendela "Forge server" maupun terminal MT5 selama memakai aplikasi.
- Bila server sudah jalan (misalnya dari autostart), ikon hanya membuka jendela aplikasi.

Tanpa ikon, Anda juga bisa membuka http://127.0.0.1:8000 di browser setelah server jalan.

### Login
Isi **Password aplikasi** lalu klik **Masuk**. Ini password aplikasi Forge yang Anda buat sendiri saat instalasi, **bukan** password akun broker. Forge tidak pernah meminta atau menyimpan password broker; login broker selalu Anda lakukan di terminal MT5.

Lupa password aplikasi? Set ulang di PC (semua sesi lama otomatis keluar):
```
cd backend
.venv\Scripts\python -m forge.auth set-password
```

### Keluar dan menutup
- Tombol **⎋ Keluar** di bilah atas: keluar dari sesi (server tetap jalan).
- Menutup jendela aplikasi (×): bila jendela itu dibuka oleh ikon yang **menyalakan** server, server dan terminal MT5 akun-akun Forge ikut dimatikan. Terminal MT5 lain tidak disentuh. Bila server sudah jalan sebelumnya (autostart), menutup jendela tidak mematikan apa pun.
- Posisi terbuka **tidak** ditutup saat aplikasi dimatikan; posisi tetap ada di broker. Bot yang sedang berjalan menjadi berhenti sementara (lihat [Bot](#10-bot)).

### Bilah atas
| Bagian | Fungsi |
|---|---|
| Pemilih akun + label **DEMO**/**REAL** | Akun aktif untuk chart dan order (titik hijau = akun sehat) |
| 🔍 nama simbol | Cari simbol |
| Timeframe | Ganti timeframe |
| **Tipe chart** (ikon + nama, mis. Candles) | Menu 13 tipe chart + bintang favorit (lihat bab 2) |
| **Snapshot** (ikon kamera) | Simpan chart sebagai gambar PNG (lihat bab 2) |
| **Indikator** (ikon Σ) | Dialog indikator |
| **Alert** (ikon lonceng, Alt+A) | Tambah alert harga |
| **Replay** (ikon putar-mundur) | Mode replay |
| **Mode fokus** (ikon panah keluar, Shift+F / F11) | Layar penuh + hanya chart (lihat di bawah) |
| **Pengaturan** (ikon roda gigi) | Menu: tema, timer candle, peta simbol, keluar (lihat di bawah) |
| **Matikan semua bot** | Saklar darurat bot |

Di layar lebar 821-1400 px, tulisan di tombol Indikator, Alert, dan Replay disembunyikan supaya semua tombol muat; arahkan kursor ke ikon untuk melihat namanya. Di bawah 1100 px, logo dan status bot juga disembunyikan.

### Menu Pengaturan (roda gigi)
- **Tema:** Sistem (mengikuti perangkat), Gelap, atau Terang. Pilihan disimpan di server, jadi berlaku juga di HP.
- **Timer candle:** centang untuk menampilkan hitung mundur penutupan candle di bawah label harga terakhir. Warna label mengikuti arah candle (hijau naik, merah turun). Timer **hilang otomatis** saat replay, saat opsi dimatikan, dan saat pasar tutup atau data terlambat lebih dari 2 menit. Matikan lewat menu yang sama (hilangnya langsung terlihat).
- **Mode hemat untuk laptop ringan** (hanya di aplikasi Forge untuk komputer): centang bila laptop terasa berat atau RAM-nya kecil (di bawah 8 GB, Forge menawarkannya sendiri sekali saat dibuka). Isinya: gerakan layar dimatikan, maksimal 2 chart (pilihan 3 dan 4 chart disembunyikan; chart ke-3 dan ke-4 hanya disimpan sementara dan kembali bila Mode hemat dimatikan lalu grid dipilih lagi), dan harga diperbarui tiap 0,25 detik (bukan 0,2 detik). **Tutup lalu buka Forge lagi** supaya jeda harga berlaku; sisanya langsung. Bisa dimatikan kapan saja dengan cara yang sama. Saat jendela Forge diminimalkan, Forge juga otomatis menahan pemakaian memorinya (tanpa pengaturan apa pun).
- **Peta simbol** dan **Keluar**.

### Menu klik kanan chart
Klik kanan di area candle (di HP: **tekan lama** sekitar setengah detik tanpa menggeser jari) membuka menu di harga kursor. Di sub-pane indikator, sumbu, atau saat sedang menggambar, menu tidak muncul. Di HP menu tampil sebagai lembar dari bawah. Esc, klik di luar, atau scroll menutupnya.
- **Reset tampilan chart** (Alt+R) dan **Salin harga**.
- **Tambah alert di harga…** (Alt+A): membuka dialog alert dengan harga itu.
- **Sell limit / Buy stop** (harga di atas ask) atau **Buy limit / Sell stop** (harga di bawah bid). Item ini **tidak mengirim order**: hanya mengisi tipe dan harga di panel order (di HP panel naik setengah tinggi). Anda tetap menekan SELL/BUY dan mengonfirmasi seperti biasa. Item nonaktif saat replay, akun terkunci, atau harga berada di antara bid dan ask.
- **Template gambar ▸**: pilih template untuk menjadikannya bawaan alatnya.
- **Hapus N gambar…** / **Hapus N indikator…**: meminta konfirmasi.
- **Pengaturan chart…**: membuka dialog Pengaturan chart (lihat bagian berikut).
Klik kanan pada sebuah gambar hanya memilih gambar itu (panel propertinya muncul), bukan membuka menu chart.

### Pengaturan chart (warna, grid, skala, zona waktu)
Buka dari menu klik kanan chart atau menu ⚙ → **Pengaturan chart…**. Dialog punya tiga tab dan **pratinjau langsung**: chart berubah saat Anda mengubah nilai. **OK** menyimpan, **Batal** (juga Esc dan tombol X) mengembalikan chart ke keadaan saat dialog dibuka. Pengaturan berlaku untuk semua simbol dan akun, dan tersimpan di server (muncul juga di HP).
- **Simbol:** *Warna bar berdasarkan close sebelumnya*; **Body**, **Border**, dan **Sumbu** (wick) masing-masing punya centang dan warna naik/turun (centang mati = bagian itu transparan); **Presisi harga** (0–8 desimal, hanya tampilan; harga order tetap memakai presisi simbol); **Zona waktu** (bawaan jam PC). Zona waktu hanya mengubah label waktu, bukan posisi candle, gambar, atau garis order.
- **Kanvas:** latar solid atau gradien (1–2 warna), grid vertikal/horizontal (centang, warna, solid/putus), crosshair, watermark (teks bebas, bawaan nama simbol + timeframe), dan warna teks, ukuran font (10–16), serta garis skala.
- **Skala & garis:** posisi skala harga (kiri/kanan), jenis skala (normal, logaritmik, persen), label dan garis harga terakhir, label harga tertinggi/terendah. Garis order, posisi, dan alert tidak diatur di sini.
- Tombol **↺** di samping warna mengembalikan satu nilai ke tema; **Kembalikan semua** menghapus semua pengaturan. Nilai yang tidak Anda ubah tetap **mengikuti tema** saat Anda berganti gelap/terang. Warna yang sudah Anda tetapkan (mis. latar gelap) **tidak** ikut berganti, jadi atur juga warna teks skala bila memakai latar kustom di tema lain.
- Menu **Template ▾** (kiri bawah): *Simpan sebagai…* (maks 20), *Terapkan: nama*, tombol ✕ untuk menghapus, dan *Bawaan aplikasi*. Ini terpisah dari template gambar. Di HP dialog tampil layar penuh.

### Mode fokus dan layar penuh
Tombol di bilah atas (atau **Shift+F**, **F11**) menyembunyikan watchlist, panel order, panel bawah, dan navigasi HP, sehingga hanya chart, alat gambar, dan skala harga yang tampil. Bilah atas tetap ada untuk timeframe dan tombol keluar. Browser juga masuk layar penuh bila didukung (iPhone/iPad hanya fokus, tanpa layar penuh). Keluar dengan tombol yang sama, **Esc**, atau Shift+F; Esc tidak berlaku saat ada dialog, menu, atau alat gambar aktif. Ukuran panel yang Anda atur tidak berubah dan pulih sendiri.

### Mengubah ukuran dan melipat panel (PC)
- **Seret** pembatas antara chart dan kolom kanan, antara chart dan panel bawah, serta antara watchlist dan panel order.
- **Dobel-klik** pembatas = kembali ke ukuran awal.
- **Keyboard:** fokuskan pembatas dengan Tab, lalu panah untuk menggeser, **Home** untuk ukuran awal.
- Tombol kecil di pembatas **melipat/membuka** panel. Ukuran dan lipatan tersimpan dan pulih saat dibuka lagi.
- Dialog Indikator dan Peta simbol bisa diubah ukurannya lewat pegangan di pojok kanan bawah.
- Layout ini hanya berlaku di layar lebar (di atas 820 px); HP memakai tab bawah.

---|---|
| Pemilih akun + label **DEMO**/**REAL** | Akun aktif untuk chart dan order |
| 🔍 | Cari simbol |
| Timeframe | Ganti timeframe |
| **ƒ Indikator** | Dialog indikator |
| **Replay** | Mode replay |
| **⏰ Alert** (Alt+A) | Tambah alert harga |
| **Pengaturan → Peta simbol** | Pengaturan → pemetaan simbol |
| Badge kesehatan | Status akun (lihat [Pemecahan masalah](#16-pemecahan-masalah)) |
| **⎋ Keluar** | Keluar sesi |

---

## 2. Chart: simbol, timeframe, watchlist

- **Ganti simbol:** klik 🔍 (Cari simbol), ketik nama (misalnya `XAUUSD`), pilih dari daftar. Nama simbol bisa berbeda antar broker (Exness memakai akhiran seperti `XAUUSDm`).
- **Ganti timeframe:** klik salah satu tombol timeframe di bilah atas (yang aktif bertanda), atau ketik **angka lalu huruf** tanpa mengklik kolom isian: `2` lalu `H` = H2 (2 jam), `1` `5` lalu `M` = M15. Di HP, satu tombol timeframe membuka lembar pilihan.
- **Daftar lengkap:** tombol panah ▾ di samping timeframe membuka 21 timeframe MT5 per kelompok (Menit: M1, M2, M3, M4, M5, M6, M10, M12, M15, M20, M30; Jam: H1, H2, H3, H4, H6, H8, H12; Hari: D1, W1, MN1). Klik bintang ☆ di sebuah baris untuk menjadikannya **tombol cepat** di bilah atas (klik lagi untuk melepas). Awalnya tombol cepat adalah M1, M5, M15, M30, H1, H4, D1, W1, MN1. Pilihan ini tersimpan di server, jadi sama di PC dan HP.
- **Timeframe buatan sendiri:** di daftar ▾ pilih **Buat timeframe sendiri…**, isi angka dan satuan (menit 1–1439, jam 1–23, hari 2–7), mis. 45 menit, 5 jam, atau 2 hari. Pratinjau menampilkan "1 candle = 45 menit"; bila angkanya di luar batas atau sama dengan timeframe yang sudah ada, muncul petunjuk. Klik **Pakai**: chart berpindah dan timeframe itu otomatis jadi tombol cepat (klik ☆ untuk melepas). Candle digabung dari timeframe MT5 yang lebih kecil dan disejajarkan ke awal hari jam broker, seperti MT5; akhir pekan tidak membuat candle kosong. Pintasan ketik juga bisa: `4` `5` lalu `M` = 45 menit. Replay, gambar (pilihan "timeframe tertentu" punya bagian **Buatan sendiri**), indikator, dan timer candle ikut bekerja. **Alert dan bot juga bisa memakai timeframe buatan sendiri:** alert indikator memakai timeframe chart yang sedang dibuka (atau pilih dari bagian **Buatan sendiri** di pilihan timeframe, berisi timeframe favorit Anda), alert garis/gambar mengikuti timeframe saat alert dibuat, dan bot memakai timeframe chart saat bot dibuat. Timer candle di kotak terakhir tiap hari berhenti tepat saat hari broker berganti (kotak itu bisa lebih pendek dari 45 menit/5 jam). Bila diminta terlalu banyak data (mis. 1439 menit), aplikasi meminta Anda memilih timeframe lain.
- Alert indikator dan pengaturan tampil gambar per timeframe memakai daftar yang sama. Alert, bot, dan gambar lama tidak berubah; timeframe baru tidak otomatis menampilkan gambar yang dibatasi ke timeframe tertentu (pilih "Semua timeframe" bila ingin tampil di semuanya).
- **Riwayat:** chart memuat 1000 bar; geser ke kiri untuk memuat bar lebih lama (maks 5000 per permintaan).
- **Watchlist (per akun):** di panel samping tab **Watchlist**. Ketik di kolom "Tambah simbol…" lalu Enter atau **＋**. Klik baris untuk membuka simbolnya di chart. **✕** menghapus dari watchlist. Kolom: Simbol, Bid, Chg%.
- **Pemetaan simbol (Pengaturan → Peta simbol):** menghubungkan nama simbol broker ke nama kanonik (misalnya `XAUUSDm` → `XAUUSD`). Dipakai risk cockpit untuk order ke beberapa akun. Periksa dan konfirmasi usulan pemetaan di sini.
- **Di HP:** navigasi bawah berisi Chart, Watchlist, Trade, Akun.

### Tipe chart
Klik tombol tipe chart di bilah atas (default **Candles**). Menu terbuka per kategori; di HP berupa lembar dari bawah. Pilihan tersimpan.

| Tipe | Keterangan |
|---|---|
| Bars, Candles, Hollow candles | Tipe klasik |
| Volume candles | Lebar badan candle sebanding **tick volume** (volume CFD MT5, bukan volume nyata); lencana "TICK VOL" tampil di chart |
| Line, Line with markers, Step line | Garis harga close; markers memberi titik per bar |
| Area, HLC area, Baseline | Area close; HLC area mengisi High-Close (hijau) dan Close-Low (merah); Baseline mewarnai di atas/bawah close bar pertama yang terlihat |
| Columns, High-low | Kolom close dari dasar; batang High-Low tanpa Open/Close |
| Heikin Ashi | Candle yang dihaluskan. **Harga di sumbu dan tooltip adalah nilai Heikin Ashi, bukan harga pasar** (lencana "HA" di chart). Garis order/posisi dan harga bid/ask tetap harga nyata |

- **Favorit:** klik bintang di samping tipe (maksimum 4). Favorit muncul sebagai tombol cepat di sebelah menu tipe (hanya di layar lebar).
- **Keyboard:** panah atas/bawah, Home/End pindah item, Enter memilih, Esc menutup.
- Semua tipe di atas memakai sumbu waktu yang sama dengan bar MT5, jadi timer candle, garis order/posisi, alat gambar, replay, dan alert garis tetap bekerja di semua tipe.

### Snapshot (gambar chart)
Klik ikon kamera di bilah atas:
- **Unduh PNG:** file `Forge_<SIMBOL>_<TF>_<tanggal>_<jam>.png` (waktu mengikuti zona waktu di Pengaturan chart).
- **Salin gambar:** ke clipboard. Bila browser menolak, muncul pesan dan tombol **Unduh**.
- **Buka di tab baru:** bila popup diblokir, muncul pesan dengan tombol Unduh.
- **Bagikan:** hanya di HP/browser yang mendukung Web Share.

Gambar berisi candle, indikator, dan gambar di chart, plus pita bawah: `SIMBOL · TF · akun · waktu · Forge`. **Tidak ikut** elemen layar di atas chart: chip garis order, panel order, dan menu. Indikator Pine yang digambar di dalam chart ikut tertangkap.

---

## 3. Indikator MT5 dan Pine

Buka **ƒ Indikator**. Dialog punya dua bagian: **MT5** dan **Pine**.

### 38 indikator MT5
Indikator ini dihitung sama persis dengan MT5 (diuji terhadap nilai ekspor MT5).
1. Pilih **MT5**, ketik di "Cari indikator…" (misalnya RSI, MACD, Bollinger).
2. Klik **Tambah**. Indikator yang sama boleh dipasang **lebih dari sekali** (misalnya MA 20 dan MA 50).
3. Klik **⚙** pada indikator terpasang untuk mengatur:
   - **Parameter** (periode, harga, metode, dll.). Isian salah ditandai ("Isi angka", "Harus bilangan bulat").
   - **Gaya**: Garis, Histogram, Titik, atau Panah, plus warna.
   - **Level (pisah koma)**, misalnya `30,70` untuk RSI.
4. **Tampilkan/Sembunyikan** atau **✕** untuk menghapus. **⏰ Buat alert** membuat alert indikator dari indikator itu (lihat [Alert](#6-alert-dan-notifikasi)).

### Indikator Pine kustom (dari TradingView)
1. Di bagian **Pine**, klik **＋ Skrip baru**.
2. Isi **Nama**, lalu tempel kode Pine **v5/v6** yang berupa `indicator()` (strategi tidak didukung). Batas ukuran 64 KB.
3. Klik **Periksa** untuk mencari masalah, lalu **Simpan**.
4. Klik **＋** di samping nama skrip untuk memasangnya di chart. **✎** mengubah, **✕** menghapus skrip.

Catatan:
- Skrip dijalankan di sandbox terisolasi di browser, memakai pustaka PineTS. Tidak semua fungsi Pine didukung; bila hasilnya aneh, bandingkan dulu dengan TradingView.
- Alert **tidak tersedia** untuk indikator Pine. Pakai indikator MT5 bila butuh alert atau bot.

---

## 4. Alat gambar dan template

### Bilah alat gambar (kiri chart)
Klik ikon alat, lalu klik titik-titik di chart. Tombol yang punya **segitiga kecil di pojok kanan bawah** ikonnya memiliki submenu (seperti TradingView). Pada grup alat, klik segitiga itu untuk membuka submenu alat sejenis (garis, Fibonacci, Pitchfork, pola, Long/Short, teks, dll.). Kursor, Zoom, Magnet, Sembunyikan, dan Hapus juga bertanda segitiga; klik tombolnya untuk membuka pilihannya. Tandai **★** di menu alat untuk menaruhnya di bar favorit.

Tombol lain di bilah:
| Tombol | Fungsi |
|---|---|
| Kursor | Kembali ke mode pilih |
| 📏 Ukur | Ukur rentang tanggal dan harga |
| 🔍 Zoom | Zoom in/out, reset tampilan chart |
| 🧲 Magnet | Mati / Weak magnet / Strong magnet (menempel ke OHLC) |
| ✎ Tetap di mode gambar | Alat tidak lepas setelah satu gambar |
| 🔒 Kunci semua gambar | Mencegah gambar tergeser |
| 👁 Sembunyikan | Sembunyikan gambar / indikator / posisi & order / semua |
| 🗑 Hapus | Hapus semua gambar dan/atau indikator |
| ↶ ↷ | Undo (Ctrl+Z) / Redo (Ctrl+Y) |

Delete/Backspace menghapus gambar terpilih; Esc membatalkan gambar yang sedang dibuat.

### Mengatur satu gambar
Klik gambar untuk membuka panel kecil melayang: **⚙ Pengaturan** (Warna, Tebal, Teks, garis putus-putus ┄, **Timeframe** tempat gambar tampil), **⧉ Klon**, **🔒 Kunci**, **👁 Sembunyikan**, **⏰ Tambah alert pada gambar**, **🗑 Hapus**.

Daftar semua gambar simbol ini ada di tab **Gambar** (panel bawah): sembunyikan, kunci, atau hapus dari sana.

Gambar disimpan di server per simbol, jadi tampil juga di HP.

### Template
Di panel gambar ada menu **Template ▾**:
- **Simpan sebagai template…** → isi nama → simpan gaya gambar ini.
- Pilih template untuk menerapkan gaya ke gambar terpilih.
- **★ Jadikan bawaan**: gambar baru dari alat itu langsung memakai template ini.
- **✕** menghapus template.

---

## 5. Replay dan replay trading

Replay memutar ulang pasar bar demi bar untuk latihan. Tidak ada order sungguhan yang dikirim.

1. Klik **Replay**.
2. **✂** Klik bar awal di chart, atau ketik tanggal ("Lompat ke tanggal").
3. Kendali di bilah replay:
   - **Putar/Jeda** (Spasi), **⏭ Maju 1 bar** (Shift+→), **⏮ Mundur 1 bar** (Shift+←).
   - **⏩ Kembali ke realtime**, **✕ Keluar replay** (Esc membatalkan pemilihan bar).
4. **Replay trading (simulasi):** isi Lot, SL dan TP (opsional), lalu klik **BUY** atau **SELL**. Posisi simulasi tampil di chart dan ditutup otomatis saat SL/TP tersentuh. Tutup manual per posisi atau "Tutup semua posisi replay". Hasil sesi tampil di bilah replay.
5. Riwayat sesi replay ada di tab **Jurnal** (bagian "Sesi replay"); 🗑 menghapus sesi.

Selama replay, chart tidak bisa dipakai untuk order sungguhan.

---

## 6. Alert dan notifikasi

Alert dipantau oleh **server**, bukan browser. Jadi alert tetap jalan walau jendela aplikasi atau HP ditutup, **selama server dan terminal MT5 di PC menyala**.

### Jenis alert
- **Alert harga:** klik **⏰ Alert** (Alt+A) → pilih **Harga** → isi harga dan kondisi → **Buat alert**.
- **Alert gambar:** klik garis/gambar di chart → **⏰ Tambah alert pada gambar**. Untuk gambar bergaris banyak, pilih Garis utama (A–B), Garis atas, atau Garis bawah. Bila gambarnya dihapus, alert ikut dibatalkan.
- **Alert indikator MT5:** dari **⏰ Alert** → **Indikator**, atau dari **⏰ Buat alert** di dialog indikator. Pilih indikator dan garisnya, lalu kondisi:
  - Melewati nilai (ke atas / ke bawah / dua arah),
  - Memotong garis lain (ke atas / ke bawah / dua arah),
  - Berubah arah (berbalik naik / turun / dua-duanya),
  - Berubah warna (untuk indikator berwarna).
  Alert indikator dievaluasi tiap ±5 detik saat bar ditutup.

### Mengelola alert
Tab **Alert** (panel bawah) menampilkan Simbol, Kondisi, Harga, Status, Pesan. **↻** mengaktifkan ulang alert yang sudah terpicu, **✕** menghapus. Alert bertanda "lama" (RSI/SMA/EMA bentuk lama) tetap berjalan.

### Notifikasi Web Push
1. Di tab **Alert**, klik **Aktifkan notifikasi**, lalu izinkan di browser.
2. Klik **Kirim uji** untuk mencoba. Bila berhasil tertulis "Notifikasi aktif di perangkat ini."
3. Ulangi di tiap perangkat (PC, HP). Di HP, Web Push butuh alamat **HTTPS** lewat Tailscale (lihat [bagian 12](#12-akses-dari-hp-dan-pwa)). Di iPhone, pasang dulu sebagai PWA.

---

## 7. Panel order dan geser SL/TP

> Semua latihan sebaiknya di akun **DEMO**. Akun real memerlukan kunci tiga lapis ([bagian 11](#11-trading-real-kunci-tiga-lapis)).

### Mengirim order
Panel order (di HP: tab **Trade**):
1. Pilih **Akun** (label DEMO atau AKUN REAL terlihat jelas).
2. Pilih jenis: **Market**, **Limit**, atau **Stop**. Untuk Limit/Stop isi **Harga**.
3. Ukuran: isi **Lot** langsung, atau hitung dari risiko (lihat "Kalkulator risiko" di bawah).
4. **SL** dan **TP**: kosong berarti tanpa SL/TP.
5. Klik **BUY** atau **SELL** → periksa jendela **Konfirmasi order** → konfirmasi.

Status order: Dalam antrian, Tereksekusi, Order terpasang, atau Ditolak. Bila muncul "Status belum pasti — cek tab Jurnal", jangan langsung mengirim ulang; cek tab **Jurnal** dan terminal MT5 dulu.

Batas lot dan deviation per akun diatur di **Setelan trading akun** (Batas lot 0–100, Deviation 0–1000 point).

### Kalkulator risiko
- Sakelar mode **%** atau **uang** (mata uang akun). Isi risiko dan **SL**, lalu klik **Lot dari %** / **Lot dari uang**. Nilai kontrak dan konversi mata uang dihitung oleh terminal MT5 (`order_calc_profit`), bukan tebakan aplikasi.
- **Basis** persen: **Balance** (default) atau **Equity**.
- Lot selalu **dibulatkan ke bawah** ke langkah lot broker, jadi risiko aktual tidak pernah melebihi target. Panel menampilkan risiko aktual, dan alasan bila lot dipotong (batas **Lot maks** akun atau volume maks simbol). Bila risiko target lebih kecil dari lot minimum, tampil catatan dan lot **tidak** diubah.
- **Lot otomatis** (default mati): bila dinyalakan, lot dihitung ulang setiap Anda mengubah risiko, SL, atau simbol (bukan setiap tick harga). Mengetik lot sendiri mematikannya. Bila tidak bisa dihitung (pasar tutup, simbol belum aktif), muncul "tidak bisa dihitung" dan lot lama tetap, jadi baca angkanya di dialog konfirmasi.
- Dialog **Konfirmasi order** menghitung risiko segar untuk lot yang akan dikirim, tanpa mengubah lot.
- Kalkulator tidak pernah mengirim order.

### Garis draf di chart
Saat panel order terisi (entry untuk Limit/Stop, **SL**, **TP**), garis berlabel **DRAF** muncul di chart aktif dengan gaya putus-putus yang berbeda dari garis posisi nyata. Seret garis draf untuk mengisi kolom panel (dibulatkan ke digit simbol). **Menggeser garis draf tidak mengirim apa pun**; order baru terkirim lewat BUY/SELL dan konfirmasi. Garis draf hanya tampil di chart aktif pada akun dan simbol yang sama dengan panel, disembunyikan saat replay, dan terkunci saat alat gambar dipakai. Berbeda dengan garis posisi nyata, yang bila digeser mengubah order sungguhan (dengan chip ✓).

### Order dari gambar Long/Short
Gambar alat Long/Short Position di chart, lalu pilih **Kirim order dari gambar**. Harga, SL, TP, dan R:R diambil dari gambar; lot dari Risiko %. Tetap ada konfirmasi.

### Panel bawah
| Tab | Isi |
|---|---|
| Posisi | Posisi terbuka: **Ubah SL/TP**, **Tutup posisi** (bisa sebagian lewat "Lot tutup"), **Bulk** (tutup massal) |
| Order | Pending order: **Ubah order** (tidak untuk Stop Limit), **Batalkan order**, **Bulk** (hapus massal) |
| Riwayat | Deal yang sudah selesai (misalnya Hari ini) |
| Jurnal | Semua perintah yang dikirim aplikasi dan hasilnya, plus sesi replay |
| Alert, Gambar, Cockpit, Akun | Lihat bagian masing-masing |

Tinggi panel bawah bisa diseret atau dilipat (lihat bagian Bilah atas).

Bagian atas panel menampilkan Balance, Equity, Margin, Free, dan P/L.

### Bulk Operations (tutup atau hapus massal)
Seperti menu **Trade > klik kanan > Bulk Operations** di MT5. Buka dari tab **Posisi** atau **Order**: klik kanan pada tabel (klik kanan pada sebuah baris menjadikan simbol baris itu simbol konteks), tekan lama 0,5 detik di HP, atau klik tombol **Bulk** di sebelah tab.

| Menu | Yang ditutup/dihapus |
|---|---|
| Tutup semua posisi | semua posisi akun |
| Tutup yang untung / yang rugi | posisi dengan profit + swap lebih besar / lebih kecil dari 0 |
| Tutup semua Buy / Sell | posisi satu arah |
| Simbol *X* > Tutup posisi / Buy / Sell | hanya simbol itu |
| Simbol *X* > Close by | pasangan Buy dan Sell simbol itu saling menutup (hanya akun **hedging**; menu disembunyikan di akun netting) |
| Hapus pending order > Semua / Limit / Stop / Stop Limit | pending order sesuai tipe |

Setiap item menampilkan jumlah sasaran, misalnya `(3)`. Item dengan `(0)` nonaktif.

**Alurnya selalu lewat dialog konfirmasi** (one-click trading tidak berlaku untuk Bulk). Dialog menampilkan jumlah, simbol, total lot, perkiraan P/L, dan daftar tiket yang bisa dibuka. P/L hanyalah perkiraan karena harga bisa berubah sebelum eksekusi. Setelah Anda menekan tombol konfirmasi, dialog berubah menjadi daftar hasil per tiket (Berhasil, Gagal beserta alasannya, atau Dilewati).

Aturan yang perlu diketahui:
- **Hanya tiket yang tampil di dialog.** Posisi baru yang muncul setelah dialog dibuka tidak ikut tertutup. Tiket yang sudah hilang atau yang P/L-nya berbalik tanda (untuk tutup untung/rugi) dilewati.
- **Posisi dan order milik bot tidak ikut.** Dialog menyebut jumlahnya ("N posisi milik bot tidak ikut"). Hentikan bot dulu bila ingin menutupnya.
- **Berurutan, maksimal 50 tiket** per aksi. Bila lebih, persempit dulu (misalnya per simbol). Satu akun hanya menjalankan satu aksi Bulk pada satu waktu.
- **Close by**: Buy dan Sell tertua dipasangkan; bila lot berbeda, sisa posisi yang lebih besar dibiarkan terbuka dan dipasangkan lagi bila masih ada lawannya.
- Bila satu perintah berstatus **UNKNOWN** (hasil tidak pasti dari broker), aksi dihentikan dan sisanya dilewati. Selesaikan di tab **Jurnal** (Sudah/Tidak tereksekusi), lalu ulangi bila perlu.
- Mengirim ulang karena jaringan putus aman: aplikasi memakai nomor aksi yang sama, jadi tidak ada order ganda.
- **Akun real:** Bulk hanya jalan bila kunci tiga lapis terbuka (bagian 11), dan dialog meminta Anda mengetik jumlah tiket sebelum tombol aktif.
- Bulk nonaktif saat replay berjalan atau akun belum bisa trading. Setiap aksi tercatat di jurnal akun.

### Geser-untuk-ubah SL/TP
Garis posisi, SL, TP, dan pending order tampil di chart. Seret garis SL/TP (atau garis harga pending order) ke harga baru. Muncul chip dengan harga baru: klik **✓** untuk mengirim perubahan atau **✕** untuk membatalkan. Tidak ada yang dikirim sebelum Anda klik ✓.

---

## 8. Risk cockpit multi-akun

Tab **Cockpit** untuk membuka posisi yang sama di beberapa akun sekaligus dengan risiko terukur.
1. Isi **Simbol (kanonik)** (misalnya `XAUUSD`; pemetaan ke nama tiap broker diambil dari Pengaturan → Peta simbol), arah **BUY/SELL**, **Market** atau **Limit** (Limit wajib isi Entry), **SL** (wajib), TP (opsional), dan risiko.
2. Klik **Hitung**. Tiap akun mendapat baris: Lot, Risiko $, Risiko %, Margin, Free sesudah, Spread.
3. Centang akun yang ingin dipakai, lalu **Konfirmasi semua yang dicentang**.
   - Bila hitungan sudah lebih dari 60 detik, Anda diminta **Hitung** ulang.
   - Bila ada akun real di daftar, muncul peringatan merah.
4. **Risiko terbuka total** menampilkan risiko dari semua posisi terbuka lintas akun.

Uji nyata cockpit baru di 2 akun demo Exness; broker lain belum diuji.

---

## 9. Tambah dan hapus akun

Lihat di tab **Akun** (panel bawah). Setiap akun menampilkan Status, Umur tick, dan tombol **Restart**.

### Tambah akun
Syarat: ada folder template terminal bersih `D:\MT5\_template` (dibuat sekali, lihat [instalasi](instalasi-laptop-baru.md#5-siapkan-terminal-mt5-portable)) dan ruang disk minimal 2 GB.
1. Klik **Tambah akun**.
2. Isi id akun (3–32 karakter: huruf kecil, angka, tanda hubung; misalnya `exness-demo-3`) dan label bila perlu, lalu **Mulai**.
3. Aplikasi menyalin terminal (Menyalin terminal…) lalu membuka terminal MT5 baru **di layar PC**.
4. **Login akun broker di terminal itu** (centang **Save password** milik terminal bila ingin login ulang otomatis). Password tidak pernah masuk ke Forge.
5. Setelah akun terdeteksi, periksa login/server yang tampil, lalu **Simpan**. "Akun berhasil ditambahkan."
6. Trading di akun real tetap terkunci; dibuka di langkah terpisah.

**Batal** menutup terminal dan menghapus folder salinannya.

Penambahan harus dilakukan di PC karena login broker dilakukan di terminal MT5.

### Hapus akun
1. Klik **Hapus** pada akun (minimal satu akun harus tersisa).
2. Bila akun punya bot, hapus bot dulu. Bila ada posisi terbuka, aplikasi memperingatkan.
3. Ketik id akun untuk konfirmasi, lalu **Hapus**. Terminal ditutup dan folder terminalnya dihapus (path folder ditampilkan).

Id akun yang pernah dipakai tidak bisa dipakai lagi.

---

## 10. Bot

Bot membuka dan menutup posisi otomatis menurut strategi. Panel samping, tab **Bot**.

> **Belum diuji nyata:** bot `indicator_rules` belum dijalankan sehari penuh dengan sinyal pasar sungguhan. Pakai di akun **demo** dulu dan awasi.

### Aturan keamanan bawaan
- Bot hanya jalan di akun **demo**. Di akun real bot berstatus "Diblokir: akun bukan demo" kecuali tiga kunci real lengkap ([bagian 11](#11-trading-real-kunci-tiga-lapis)).
- Sebelum setiap order, server memeriksa berurutan: saklar mati, mode akun, status berjalan, SL, batas lot, risiko, jumlah posisi, rugi harian.
- Setelah server restart, bot yang berjalan menjadi **Dijeda**; tekan **Mulai** lagi.

### Membuat bot
1. Pilih **Strategi**:
   - `sma_cross`: persilangan SMA cepat dan lambat, SL/TP dari ATR (SMA cepat, SMA lambat, Periode ATR, SL × ATR, TP × ATR, 0 = tanpa).
   - `indicator_rules`: aturan dari indikator MT5 (lihat di bawah).
2. Bot memakai akun, simbol, dan timeframe chart yang aktif.
3. Klik **Buat bot**. Bot dibuat dalam status **Berhenti**.
4. Atur **Batas**: Lot maks, Risiko/order %, Posisi maks, Rugi harian %. Simpan dengan **Simpan batas**. **Parameter** → **Simpan parameter** untuk mengubah parameter strategi.
5. Klik **Mulai**. **Jeda** menghentikan sementara. **Hapus** menghapus bot.
6. **Tutup posisi bot** menutup semua posisi milik bot itu (dengan konfirmasi). **Kejadian** menampilkan log bot (dimulai, order dikirim, ditolak, dijeda, dll.).

### Strategi `indicator_rules`
- Dua sisi: **Beli** dan **Jual**. Tiap sisi maksimal **2 kondisi** yang harus benar bersamaan (DAN). Sisi tanpa kondisi tidak dipakai.
- Kondisi memakai 38 indikator MT5 dengan pilihan yang sama seperti alert indikator (melewati nilai, memotong garis lain dari indikator yang sama, berubah arah, berubah warna).
- Bila kondisi beli terpenuhi saat ada posisi jual, bot berniat menutup posisi lawan. Tanda "⚠ sinyal bertentangan" muncul bila beli dan jual benar bersamaan.
- SL dan TP: **ATR** (Periode ATR, Kali ATR) atau **Jarak harga**.
- **Pratinjau**: menampilkan hasil aturan di 20 bar terakhir (niat buka/tutup per bar) tanpa mengirim order. Pakai ini untuk memastikan aturan bekerja seperti yang Anda maksud sebelum menekan Mulai.

### Saklar mati (kill switch)
Tombol **Matikan semua bot**: server langsung menolak **semua** order bot. Posisi terbuka **tidak** ditutup. Status berubah menjadi "Saklar mati: aktif". Klik **Nyalakan bot** untuk melepasnya.

### Status bot
Berjalan, Berhenti, Dijeda, "Berhenti: rugi harian" (lanjut di hari broker baru), "Dijeda: perintah tidak pasti" (cek Jurnal dulu, lalu **Buka blokir**), "Dijeda: strategi error", "Diblokir: akun bukan demo".

---

## 11. Trading real (kunci tiga lapis)

> ⚠️ **PERINGATAN.** Order di akun real memakai **uang sungguhan** dan **tidak bisa dibatalkan**. Fitur ini belum pernah dipakai untuk order real. Lakukan audit keamanan dan uji sendiri di demo sebelum membukanya. Akun `contest` diperlakukan sebagai real.

Akun real terkunci secara bawaan. Order real (manual maupun bot) hanya lolos bila **ketiga** kunci terbuka:

1. **Kunci server:** variabel lingkungan `FORGE_ALLOW_REAL=1` (persis `1`) saat server dinyalakan. Tanpa ini, server menolak semua order real apa pun yang ada di UI. Ini sengaja tidak diatur oleh skrip mana pun; Anda harus menyetelnya sendiri di jendela yang menjalankan server.
2. **Saklar akun:** tab **Akun** → **Izinkan trading real** pada akun real → masukkan ulang password aplikasi dan ketik id akun → konfirmasi. Saklar terikat ke login/server akun; bila identitas akun berubah, saklar harus dinyalakan ulang. Matikan dengan **Matikan trading real**.
3. **Saklar bot** (khusus bot): di kartu bot, ketik id bot lalu **Izinkan bot di real**. Matikan dengan **Matikan bot di real**.

Panel order dan cockpit menampilkan label merah "REAL — order memakai uang sungguhan" dan jendela konfirmasi bertuliskan "AKUN REAL". Bila kunci kurang, muncul "Order diblokir: kunci trading real belum lengkap".

Cara paling aman menutup trading real: jalankan server tanpa `FORGE_ALLOW_REAL` (cara bawaan ikon Desktop).

---

## 12. Akses dari HP dan PWA

Forge bisa dibuka dari HP **hanya lewat HTTPS Tailscale**. Server tidak pernah dibuka ke Wi-Fi/LAN biasa.

Persiapan sekali (lihat [instalasi bagian 8](instalasi-laptop-baru.md#8-opsional-akses-dari-hp-lewat-tailscale)): Tailscale terpasang dan login dengan akun yang sama di PC dan HP, Serve dan HTTPS Certificates aktif di tailnet.

Pemakaian:
1. Pastikan Tailscale di PC **tersambung** (ikon tray). Ikon Desktop Forge otomatis memakai mode Tailscale bila tersambung saat menyalakan server.
2. Di HP, nyalakan Tailscale, lalu buka alamat `https://<nama-pc>.<tailnet>.ts.net` (dicetak skrip saat server jalan: "Forge (HTTPS): https://…").
3. Login dengan password aplikasi.

Server mode PC saja (Tailscale mati saat dinyalakan) tidak bisa dibuka dari HP. Tutup aplikasi lalu buka ulang setelah Tailscale tersambung.

### Pasang sebagai aplikasi (PWA)
- **Android (Chrome):** menu ⋮ → **Tambahkan ke layar utama** / **Instal aplikasi**.
- **iPhone (Safari):** tombol Bagikan → **Tambahkan ke Layar Utama**. Web Push di iPhone hanya jalan dari PWA yang terpasang.

Nama menu di atas berasal dari browser, bukan Forge, dan bisa sedikit berbeda per versi. Pemasangan PWA di HP **belum diuji nyata**.

---

### Panel order di HP
Panel order muncul sebagai lembar dari bawah dengan tiga tahap: tertutup (hanya tombol **Order**), setengah (BUY/SELL dan jenis order), dan penuh (semua isian). Ketuk pegangan di atas lembar untuk berpindah tahap, ketuk **Tutup panel order** untuk menutup. Tab bawah **Chart, Watchlist, Trade, Akun** berpindah halaman. Semua tombol di HP minimal 40 px.

## 13. Backup dan pemulihan

- **Otomatis:** saat server start (bila backup terakhir lebih dari 24 jam) lalu tiap 24 jam, ke `backend\data\backups`. Disimpan 14 backup terbaru.
- Isi database: akun, gambar, template, indikator Pine, alert, bot, jurnal, sesi replay, password aplikasi (hash).
- Perintah (dari folder `backend`):
```
.venv\Scripts\python -m forge.backup now
.venv\Scripts\python -m forge.backup list
.venv\Scripts\python -m forge.backup restore <file>
```
- `restore` hanya jalan saat **server mati** (tutup jendela aplikasi atau matikan server dulu). Database lama disimpan ke `backups\pre-restore-*` sebelum ditimpa.
- Salin folder `backend\data\backups` ke flashdisk/cloud pribadi secara berkala bila ingin aman dari kerusakan disk.

---

## 14. Multi-chart dan layout

### Grid chart
- Tombol **Tata letak chart** di bilah atas membuka pemilih grid: 1, 2 (kiri-kanan atau atas-bawah), 3, atau 4 chart (2x2). Setiap chart punya simbol, timeframe, dan tipe chart sendiri.
- **Chart aktif** ditandai bingkai biru. Klik sebuah chart, atau tekan **Alt+1** sampai **Alt+4**, untuk menjadikannya aktif. Bilah atas (simbol, timeframe, tipe chart), alat gambar, dan **panel order** mengikuti chart aktif. Judul panel order, misalnya "Order · XAUUSD · akun", menunjukkan simbol dan akun yang akan dipakai. Berpindah chart aktif tidak pernah mengirim order.
- Mengecilkan grid (4 ke 2) lalu membesarkannya lagi memulihkan chart di slot 3 dan 4 apa adanya.
- **Sinkron** (di pemilih grid, semuanya mati secara awal): *Crosshair*, *Simbol*, *Interval* (timeframe), dan *Waktu* (geser dan zoom). Aktifkan hanya yang dibutuhkan. Replay hanya berjalan di chart aktif dan mematikan sinkron waktu selama replay.
- Gambar tetap milik akun + simbol, bukan milik layout: membuka EURUSD di slot mana pun menampilkan gambar EURUSD yang sama.
- **HP (lebar di bawah sekitar 820 px):** hanya 1 chart yang tampil, dengan deretan tab kecil di atasnya untuk berpindah antar-slot.

### Layout tersimpan
- Tombol **nama layout** di kiri bilah atas membuka menu: daftar layout (★ = default, centang = aktif), **Simpan** (Ctrl+S), **Simpan sebagai…**, **Ganti nama…**, **Jadikan default**, **Autosave**, dan **Hapus…**.
- Layout menyimpan grid, simbol/timeframe/tipe tiap slot, sakelar sinkron, indikator, pengaturan chart, dan ukuran panel. Disimpan di server, jadi PC dan HP melihat layout yang sama.
- **Autosave** menyimpan perubahan sekitar 1,5 detik setelah Anda berhenti mengubah. Bila Anda mematikannya, titik "belum disimpan" muncul di nama layout dan Anda menyimpan dengan Ctrl+S atau tombol **Simpan**.
- Chart aktif dan layout yang sedang dipakai adalah pilihan **per perangkat**, sehingga berganti tab di HP tidak menggeser chart aktif di PC.
- **Konflik:** bila layout yang sama diubah di dua perangkat, muncul banner dengan dua pilihan, **Muat ulang** (ambil versi server, perubahan lokal dibuang) atau **Timpa** (versi Anda menggantikan server). Tidak ada penimpaan diam-diam.
- Layout terakhir tidak bisa dihapus. Pada pertama kali dibuka setelah pembaruan, pengaturan chart lama otomatis menjadi layout pertama.

---

## 15. Jurnal dan statistik

Jurnal membaca riwayat deal akun dari MT5 dan **hanya membaca**: tidak ada tombol order di sana. Buka lewat tombol **Jurnal** di bilah atas (halaman penuh) atau tab **Jurnal** di panel bawah.

### Sinkron
- Server mengambil riwayat deal tiap akun yang sehat tiap sekitar 5 menit dan saat posisi tertutup. Sinkron pertama bertahap mundur sampai 1 tahun, dengan bar progres per akun; statistik yang sudah ada tetap tampil. Tombol sinkron manual dibatasi sekali per 30 detik.
- Akun yang sedang mati tampil sebagai chip abu dengan waktu "terakhir sinkron". Galat sinkron muncul sebagai banner kuning dengan **Coba lagi**.
- Sinkron dilewati bila akun sedang memproses perintah order, supaya order tidak tertunda.

### Filter dan statistik
- Filter: akun (satu atau semua), periode (7 hari, 30 hari, bulan ini, tahun ini, kustom), simbol, sumber (Manual, Bot, Lain), dan tag.
- Kartu ringkasan: Net, Win rate, Profit factor, rata-rata R, Expectancy, dan Max drawdown. Di bawahnya ada kurva equity dan tabel kelompok per **Simbol**, **Jam**, **Hari**, dan **Sesi**.
- **Jam** dan **Hari** memakai zona waktu perangkat Anda. **Sesi** memakai jam **UTC**: Asia 00-08, London 07-16, New York 12-21 (trade yang dibuka pada jam tumpang tindih dihitung di kedua sesi).
- **R** = laba dibagi risiko awal (jarak entry ke SL awal). Trade yang dibuka **tanpa SL awal** memiliki R "-" (arahkan kursor: "Tanpa SL awal") dan tidak ikut rata-rata R.
- Akun dengan mata uang berbeda dihitung terpisah, tidak dijumlahkan.

### Detail trade, catatan, lampiran
- Klik baris trade untuk membuka detail: catatan teks, **tag**, dan lampiran. Simpan catatan dengan tombol **Simpan catatan**. Bila catatan yang sama sudah diubah dari perangkat lain, muncul pesan konflik dan Anda memilih versi mana yang dipakai.
- Lampiran: hanya **PNG atau JPEG**, maksimal **2 MB** per file dan **5 file** per trade. File lain, file terlalu besar, atau lampiran ke-6 ditolak dengan pesan.
- **TP awal** ditampilkan bila diketahui (dari perintah aplikasi atau riwayat MT5); trade lama di luar riwayat menampilkan "TP: tidak diketahui".
- **Riwayat SL/TP** (di detail trade) mencantumkan setiap perubahan SL/TP selama posisi terbuka: waktu, nilai lama → baru, dan sumbernya. Baris pertama, **Awal**, adalah SL/TP saat posisi pertama terlihat server. Sumber: **Forge** (panel order atau geser garis), **Bot**, **Luar** (terminal MT5 di PC, aplikasi MT5 di HP, EA, atau trailing stop terminal; MT5 tidak memberi tahu yang mana), dan **Terdeteksi saat start** (diubah saat server Forge mati; waktunya adalah saat server menyala, ditandai "waktu tidak pasti"). Riwayat hanya dicatat selama server menyala, dan maksimal 500 baris per posisi (sisanya dipadatkan).
- **Tanda disiplin** di tabel dan detail: **SL dilebarkan** (SL dipindah menjauhi harga, risiko bertambah, atau SL dihapus) dan **SL ke impas** (SL pernah sampai harga entry atau lebih menguntungkan). Keduanya bisa difilter dan jumlahnya tampil di bawah kartu ringkasan serta kolom CSV. Aplikasi hanya menunjukkan fakta, bukan saran. **R** tetap memakai SL awal; SL awal dari riwayat server hanya dipakai bila posisi terlihat dalam 10 detik setelah dibuka.
- **Replay trade ini** memutar ulang trade itu di chart. Timeframe dipilih otomatis dari durasi trade (di bawah 2 jam M1, di bawah 12 jam M5, di bawah 3 hari M15, di bawah 14 hari H1, selebihnya H4), replay mulai 100 bar sebelum entry (akhir pekan mengurangi bar yang tersedia). Penanda entry, SL, dan TP tampil sejak awal, sedangkan penanda **exit disembunyikan sampai replay melewati waktunya** (exit di tengah bar muncul di bar berikutnya) agar latihan jujur. SL dan TP digambar **bertangga**: garis berpindah pada waktu perubahan sesungguhnya (lihat Riwayat SL/TP di bawah), dan perubahan yang waktunya belum dilewati kursor tidak ditampilkan. Tombol nonaktif bila akun trade itu tidak aktif. Bila replay lain sedang berjalan, muncul konfirmasi karena posisi simulasi akan dihapus.
- **Buka di chart** membuka simbol trade itu di chart aktif. **Lampirkan ke trade…** (menu Snapshot) menempelkan gambar chart sekarang ke sebuah trade.
- **CSV** (tombol di pojok kanan atas) mengekspor trade sesuai filter. Waktu di CSV memakai **UTC**, sedangkan tabel di layar memakai zona waktu perangkat, jadi jamnya bisa berbeda. Sel yang diawali rumus diberi tanda petik agar aman dibuka di Excel; buka di editor teks bila ragu.

---

## 16. Pemecahan masalah

### "Server Forge tidak berjalan atau tidak bisa dihubungi"
Muncul di halaman login bila server mati.
1. Tutup jendela, lalu buka lagi lewat ikon **Forge** di Desktop.
2. Bila ikon menampilkan kotak pesan "Server belum siap setelah 60 dtk" atau "Server berhenti sendiri", baca 20 baris log di kotak itu. Penyebab umum: password aplikasi belum diset, port 8000 dipakai, atau venv Python rusak.
3. Log lengkap: `backend\data\logs\server-YYYY-MM-DD.log`.
4. Cek manual di PC: buka http://127.0.0.1:8000/api/health → harus `{"ok":true,...}`.

### Tailscale belum tersambung
Pesan: "Tailscale belum tersambung (status: …)".
- Klik ikon Tailscale di tray → **Connect**/login.
- Bila tidak butuh HP, server tetap bisa jalan mode PC: ikon Desktop otomatis memakai mode PC bila Tailscale tidak tersambung.
- "tailscale serve tidak selesai dalam 20 dtk" → aktifkan **Serve** dan **HTTPS Certificates** di admin console Tailscale (https://login.tailscale.com/admin/dns).
- Autostart (task `Forge`) **tidak** jatuh ke mode PC; ia gagal dan mencoba ulang tiap menit sampai Tailscale tersambung.

### Status akun
| Badge | Arti | Yang dilakukan |
|---|---|---|
| Memulai / Memulai ulang | Worker sedang menyambung | Tunggu |
| Terhubung | Normal | – |
| Terganggu | Tick terlambat/terputus sebentar | Tunggu; cek internet dan terminal MT5 |
| **Perlu login** (NEEDS_LOGIN) | Terminal tidak login | Buka terminal MT5 akun itu, login akun broker, lalu klik **Coba lagi** |
| **Akun tidak cocok** (IDENTITY_MISMATCH) | Terminal login ke akun lain (login/server beda dari yang terdaftar) | Login ke akun yang benar di terminal itu, lalu **Coba lagi**. Jangan login akun lain di folder terminal milik akun ini |
| **Gagal** (FAILED) | Lebih dari 5 restart dalam 10 menit | Periksa terminal MT5 (terbuka? login? Algo Trading aktif?), log server, lalu **Coba lagi** atau **Restart** di tab Akun |

### Port 8000 dipakai
Server gagal start dengan pesan alamat sudah dipakai. Biasanya server Forge lama masih hidup.
- Bila memakai autostart: `powershell -ExecutionPolicy Bypass -File backend\restart-server.ps1` (jangan End/Run di Task Scheduler).
- Tanpa autostart: `powershell -ExecutionPolicy Bypass -File backend\restart-server.ps1 -NoTask` mematikan server lama yang memegang port, lalu buka lagi lewat ikon Desktop.
- Cek siapa yang memakai port: `netstat -ano | findstr :8000` lalu cari PID di Task Manager. Bila itu aplikasi lain, tutup aplikasi itu.

### Lain-lain
- **"Status belum pasti — cek tab Jurnal"**: perintah order tidak mendapat jawaban pasti. Cek tab Jurnal dan terminal MT5 sebelum mengirim ulang, agar tidak dobel.
- **Bot tidak jalan setelah restart PC**: bot memang dijeda setelah restart; tekan **Mulai**.
- **Notifikasi tidak muncul di HP**: pastikan membuka lewat alamat HTTPS (bukan http), izin notifikasi diberikan, lalu **Kirim uji**.
- **Chart kosong untuk simbol tertentu**: simbol harus ada di Market Watch terminal MT5 akun itu dan nama simbolnya benar untuk broker itu.
- **Layout tidak tersimpan / titik "belum disimpan" tidak hilang:** autosave mati atau server tidak terjangkau. Tekan **Ctrl+S**; bila muncul banner konflik pilih Muat ulang atau Timpa.
- **Chart kedua kosong setelah mengganti grid:** pastikan akunnya terhubung (badge hijau); slot baru memakai simbol dan timeframe chart aktif.
- **Jurnal kosong atau "Sinkron pertama":** tunggu bar progres selesai; akun harus berstatus Terhubung. Periksa juga filter periode.
- **Jam di CSV beda dengan di layar:** CSV memakai UTC, layar memakai zona waktu perangkat (selisih UTC+7 untuk WIB).

---

## 17. Aplikasi desktop

Aplikasi desktop (Tauri/WebView2) membuka Forge di jendela sendiri dengan ikon di taskbar, tanpa jendela PowerShell. Isinya UI yang sama dengan browser.

**Pasang (installer mandiri, Tahap 15).** Jalankan `Forge_0.16.0_x64-setup.exe` (±29 MB; hasil `desktop\build-bundle.ps1` di `desktop\src-tauri\target\release\bundle\nsis\`, atau salinan dari PC lama). Installer membawa runtime Python, backend, dan UI sendiri, jadi **tidak butuh repo atau venv**. Pemasangan per-user, **tanpa admin**, ±115 MB di `%LOCALAPPDATA%\Forge`, dan membuat shortcut **Forge** di Desktop dan Start Menu. Karena belum ditandatangani, Windows SmartScreen bisa menampilkan "unknown publisher": pilih **More info → Run anyway**. Terminal MT5 tetap dipasang dan dimasuki sendiri.
> Shortcut baru memakai nama yang sama dengan shortcut launcher lama, jadi **menimpanya** di lokasi yang sama (dan ikut terhapus saat uninstall). Launcher lama bisa dipasang ulang kapan saja (lihat "Cadangan launcher lama").

**Data aplikasi.** Di mode installer, database, akun, kunci push, dan backup ada di `%APPDATA%\Forge\data` (di luar folder instalasi, jadi update dan copot tidak menyentuhnya). Backup otomatis di `%APPDATA%\Forge\data\backups`.

**Pertama kali dibuka.**
- Bila `%APPDATA%\Forge\desktop.json` punya `backend_dir` ke folder `backend` lama yang berisi `data\forge.db` (atau `tradedesk.db` lama), dan data baru masih kosong, splash menawarkan **Salin data** (DB, akun, kunci push, metrik disalin; folder lama tidak diubah) atau **Mulai kosong**. Setelah Salin data, password lama tetap berlaku.
- **Mulai kosong** (atau laptop baru tanpa data lama), semuanya dari dalam aplikasi, tanpa PowerShell:
  1. **Buat password.** Layar pertama meminta password baru dua kali (minimal 8 karakter). Ini password untuk membuka Forge, bukan password akun broker. Setelah disimpan Anda langsung masuk. Layar ini hanya muncul di PC itu sendiri dan hanya selama belum ada password; dari HP akan diminta membuka Forge di PC dulu.
  2. **Siapkan MetaTrader 5.** Di layar "Belum ada akun": bila MetaTrader 5 belum terpasang, pasang dari broker Anda (ada tautan unduh), lalu tekan **Periksa lagi**. Bila sudah terpasang, tekan **Siapkan** (aplikasi MetaTrader 5 Anda tidak diubah; Forge membuat salinannya sendiri).
  3. **Tambah akun.** Tombol menyala setelah langkah 2; ikuti dialog untuk login akun di terminal yang terbuka.
  Tempat terminal Forge: `D:\MT5` bila folder itu sudah ada (pengguna lama), selain itu `%APPDATA%\Forge\data\terminals`. Pilihan disimpan, tidak berpindah-pindah.
- Mode installer tidak lagi meminta memilih folder `backend`. Akses HP lewat Tailscale dari mode installer belum didukung (TODOS); untuk HP tetap jalankan `run-tailscale.ps1` dari repo.

**Update.** Tutup aplikasi Forge sebelum menjalankan installer versi baru; bila masih terbuka, installer menutupnya otomatis (server dan terminal MT5 ikut mati) dan tidak membukanya lagi. Jalankan installer di atas yang lama: file program lama dihapus bersih, data tetap.

**Pemakaian.**
- Dibuka: server dan terminal MT5 dinyalakan bila belum jalan, lalu chart tampil. Bila server sudah jalan (mis. dari autostart), aplikasi hanya meminjamnya dan **tidak mematikannya** saat ditutup.
- Ditutup (×): terminal MT5 ditutup rapi, server dimatikan, tidak ada proses tersisa (±3 dtk). Membuka aplikasi kedua hanya memfokuskan jendela yang sudah ada.
- Layar penuh/mode fokus (F11, Shift+F) jalan seperti di browser. Ukuran dan posisi jendela diingat.
- **Notifikasi alert:** WebView2 tidak mendukung Web Push, jadi di aplikasi desktop alert muncul sebagai **notifikasi Windows selama aplikasi terbuka** (tab Alert menampilkan "Notifikasi Windows aktif selama aplikasi terbuka"; bila belum diizinkan tekan **Izinkan notifikasi**). Alert saat aplikasi tertutup tetap sampai ke HP lewat Web Push. Di browser biasa tidak ada perubahan.
- Menu snapshot (kamera): **Buka di tab baru** tidak tersedia di desktop; pakai **Unduh PNG** atau **Salin gambar**.
- Link ke situs luar dibuka di browser bawaan; jendela aplikasi hanya menampilkan Forge.

**Cadangan launcher lama.** Bila aplikasi desktop bermasalah, pasang ikon lama: `powershell -ExecutionPolicy Bypass -File backend\install-desktop-shortcut.ps1` (membuka Edge/Chrome `--app`, lihat [autostart.md](autostart.md#7-launcher-desktop-t7)). Installer tidak menjalankannya otomatis.

**Copot.** Settings → Apps → Forge → Uninstall (atau `%LOCALAPPDATA%\Forge\uninstall.exe`). Hanya program yang dihapus; `%APPDATA%\Forge` (data, password) dibiarkan. Hapus sendiri bila memang ingin menghilangkan semuanya.

### Pindah nama: TradeDesk menjadi Forge (versi 0.16.0)
Sejak versi 0.16.0 aplikasi ini bernama **Forge** dan memakai ikon baru (landasan tempa dengan lilin chart menyala). Yang berubah hanya nama tampilan. **Data, akun, password, dan pengaturan Anda tetap utuh**, karena folder datanya sengaja masih bernama `%APPDATA%\Forge`. Saat Anda memasang Forge di atas TradeDesk lama, installer otomatis mencopot program TradeDesk lama (shortcut dan entri di Settings → Apps ikut hilang) dan memasang Forge ke `%LOCALAPPDATA%\Forge`. Data tidak disentuh. Setelah itu buka Forge dari Desktop atau Start Menu seperti biasa.

### Pindah nama internal: data dari TradeDesk ke Forge (versi 0.17.0)
Sejak 0.17.0 semua nama internal juga Forge. Saat pertama dibuka, Forge **menyalin** data dari `%APPDATA%\TradeDesk` ke `%APPDATA%\Forge` (database, akun, backup, kunci push). Folder lama tidak dihapus dan tidak diubah, jadi aman dan boleh dihapus sendiri kelak. Bila salinan gagal, Forge tetap jalan memakai data lama dan mencatat sebabnya di log. Folder terminal MT5 tidak dipindah (alamatnya tetap seperti yang tersimpan). **Satu hal yang terasa: masuk (login) sekali lagi** setelah update, karena nama cookie berganti. Tema dan ukuran panel tersimpan di server, jadi ikut terbawa. Variabel lingkungan lama `TRADEDESK_*` masih dikenali.

### Makna nama
Besi menjadi kuat karena dipanaskan dan ditempa berulang kali. Proyek ini, dan cara trading Anda, dibentuk dari kegagalan menjadi alat yang tajam. Itulah arti **Forge** (tempaan): setiap kerugian dan percobaan adalah palu yang membentuk disiplin.

**Pemecahan masalah desktop.**
- *Halaman galat dengan teks merah:* baca pesannya. Penyebab umum: port dipakai aplikasi lain, DB terkunci, venv/Python hilang, atau folder backend belum dipilih. Perbaiki lalu tekan **Coba lagi**.
- *"Folder backend tidak ditemukan":* tekan **Pilih folder backend…** dan pilih folder `backend`.
- *Buka folder log:* membuka folder log server untuk dilampirkan saat mencari penyebab.
- *Tidak ada notifikasi alert:* periksa izin di tab Alert, dan pastikan Windows (Focus Assist/Jangan Ganggu) tidak membisukan Forge.
