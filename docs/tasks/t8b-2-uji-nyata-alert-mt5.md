# Tugas: T8B-2: Uji nyata alert indikator MT5 bersama pengguna (akun demo)

Status: SELESAI SEBAGIAN
Perancang: Opus · Pelaksana: Sonnet (memandu pengguna)

## Tujuan
Membuktikan di server pengguna yang berjalan dengan pasar buka bahwa alert indikator MT5 benar. Lima hal yang harus terbukti:
1. Alert berbunyi tepat saat bar tutup yang memenuhi kondisi, dengan notifikasi Web Push/aplikasi.
2. Nilai indikator di bar itu sama dengan tooltip chart aplikasi **dan** dengan Data Window terminal MT5.
3. Alert yang tidak memenuhi kondisi tidak berbunyi.
4. Restart server tidak memicu alert palsu.
5. Alert lama (bila ada) tetap jalan.

Tidak ada order.

Acuan:
- docs/designs/tahap-8-plan.md, "Selesai bila" 8B
- Laporan + Review di docs/tasks/t8b-0-alert-mt5-server.md (T5-10, `eval_error`, jendela 2000) dan docs/tasks/t8b-1-ui-alert-mt5.md
- CLAUDE.md "Menjalankan aplikasi"

## Aturan
- Hanya akun demo; **tidak ada order** di tugas ini.
- Server/terminal hanya di-restart setelah pengguna menjawab "ya". Password hanya diketik pengguna.
- Alert uji dihapus di akhir. Alert milik pengguna tidak boleh diubah atau dihapus.
- Tidak ada perubahan kode. Bug dicatat di Laporan, lalu berhenti; Opus yang menulis perbaikan.
- Waktu pasar: lakukan saat pasar buka (Senin–Jumat). Bila pasar tutup, berhenti dan lapor.

## Langkah
1. **Persiapan:**
   - `git log -1`, lalu `cd frontend && npm run build`;
   - catat `/api/health`;
   - minta "ya", lalu restart server dengan cara yang dipakai pengguna (launcher, `restart-server.ps1`, atau `run-tailscale.ps1`);
   - catat alert lama pengguna yang aktif (baca saja, `GET /api/alerts`).
2. **Buat 4 alert uji di M1** pada akun demo dan simbol likuid (mis. EURUSD atau XAUUSD; pakai nama simbol akun). Pengguna membuatnya di UI, dengan bantuan instruksi Anda:
   - A. dari chart: instance MACD(12,26,9) → "Memotong garis lain" MACD × Signal, arah **keduanya**;
   - B. dari dialog alert: RSI(14) Close → "Melewati nilai" **50**, arah keduanya;
   - C. dari chart: AO → "Berubah warna" ke warna 1 (naik);
   - D. dari chart: MA(9, SMA, Close) → "Berubah arah", keduanya;
   - E. kontrol negatif: RSI(14) "Melewati nilai" **99** ke atas (tidak boleh berbunyi).

   Catat waktu pembuatan. Untuk AD, pastikan "Melewati nilai" nonaktif di UI.
3. **Tunggu ±15–30 menit.** Untuk tiap alert yang berbunyi, catat:
   - waktu bunyi vs waktu bar tutup (`fired_at` − waktu buka bar berikutnya);
   - notifikasi yang muncul (aplikasi/Web Push);
   - nilai buffer di bar itu, dari tooltip chart aplikasi dan dari Data Window terminal MT5 (pengguna membuka indikator yang sama di terminal demo). Bandingkan sampai digit yang ditampilkan, lalu catat sama atau beda;
   - apakah kondisinya memang terpenuhi di bar itu (mis. MACD memotong Signal di bar tutup itu, tidak di bar sebelumnya).

   E harus tetap aktif. Bila A/B/C/D belum berbunyi dalam 30 menit, catat keadaannya dan lanjutkan dengan yang sudah ada (minimal 2 yang berbunyi).
4. **Restart dengan alert aktif:** buat ulang alert yang sudah berbunyi (atau buat yang baru), minta "ya", restart server, lalu cek:
   - tidak ada alert yang berbunyi hanya karena restart (T5-10);
   - status "dipantau" kembali;
   - log server mencatat riwayat dimuat (2000/5000 bar).
5. **Kinerja nyata:** dari log server, catat tanda waktu evaluasi bar tutup (bila ada), dan pastikan tidak ada "tidak dipantau"/`eval_error` selama uji. Catat CPU proses server kasar (Task Manager) saat bar tutup.
6. **Alert lama:** bila pengguna punya alert RSI/SMA/EMA lama yang aktif, pastikan tetap berlabel "lama" dan "dipantau". Jangan diubah.
7. **Penutup:**
   - hapus alert uji A–E dan alert buatan langkah 4;
   - `/api/health` sehat;
   - isi Laporan dengan angka [measured] dan tangkapan layar bila ada (`docs/tasks/t8b-2-bukti/`);
   - commit file tugas + bukti, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] ≥ 2 alert MT5 berbunyi saat bar tutup yang benar; E tidak berbunyi
- [ ] Nilai buffer di bar bunyi sama dengan tooltip aplikasi dan Data Window MT5 (atau perbedaan tercatat)
- [ ] Notifikasi muncul; waktu bunyi tercatat
- [ ] Restart tidak memicu alert palsu
- [ ] Tidak ada `eval_error`; alert lama tidak terganggu
- [ ] Alert uji dihapus; Laporan + commit + push

## Berhenti dan lapor bila
- Alert berbunyi di bar yang kondisinya tidak terpenuhi, atau E berbunyi
- Nilai server/aplikasi berbeda dari MT5 lebih dari pembulatan tampilan
- Restart memicu alert
- `eval_error`/"tidak dipantau" muncul tanpa sebab yang jelas
- Pasar tutup atau server tidak bisa dijalankan

## Laporan (diisi pelaksana)
Status: SELESAI SEBAGIAN (kriteria nilai-vs-Data-Window-MT5 tidak terpenuhi, lihat catatan). Tidak ada perubahan kode.

### Persiapan
- Rabu 2026-11-04, pasar buka. Awal sesi server dan `/api/health` mati (watchdog sudah gagal 07:20–07:40); build frontend lulus (`npm run build`). Atas "ya" pengguna, server dinyalakan lewat `restart-server.ps1` → health `healthy=2` dalam 5 dtk.
- Alert lama pengguna: tidak ada yang aktif (hanya 3 alert harga BTCUSD `exness-demo-2` berstatus fired sejak 19 Okt; tidak diubah).
- Pengguna lebih dulu menjawab "sudah dibuat" padahal belum (log tanpa `POST /api/alerts`); atas permintaan pengguna ("saya ingin kamu buatin") alert dibuat lewat browser pane Claude, pengguna login sendiri (password tidak disentuh sesi AI).

### Alert uji (EURUSD M1, `exness-demo-1`; ref terbaca dari DB sesuai rencana)
| | Alert | dibuat | Bunyi (`fired_at`) | Bar kondisi |
|---|---|---|---|---|
| A | MACD(12,26,9) MACD×Signal, cross | 08:34:01 | 08:38:53.609 | bar 08:38 (broker): MACD 0.0004803<Sig 0.0005209 → 0.0005175>0.0005173 |
| C | AO berubah ke warna 1 | 08:35:15 | 08:38:53.611 | AO 08:37 0.0008978 (turun) → 08:38 0.0009601 (naik) |
| D | MA(9,SMA,Close) berubah arah | 08:35:44 | ≈08:48:54 | MA9 selisih +0.000039 (08:46) → −0.000048 (08:47) |
| B | RSI(14) melewati 50 | 08:34:19 | ≈08:49:... (fired_at 1793756933863) | RSI 53.25 (08:47) → 46.85 (08:48) |
| E | RSI(14) melewati 99 ke atas (kontrol) | 08:34:45 | tidak berbunyi | RSI maks ±76 |

Kolom "Bar kondisi" dihitung ulang sendiri (JS) dari `/api/candles` (EMA/SMA/Wilder-RSI), bukan dari MT5. Semua 4 alert berbunyi di bar yang kondisinya memang terpenuhi, dan tidak di bar sebelumnya. E tetap aktif.

### Waktu bunyi [measured]
- Log `tradedesk.bars` "Bar tutup baru" 08:38:53.602 → `fired_at` 08:38:53.609 (selisih ≈7 ms). Bar baru muncul sekitar 6–7 dtk sebelum jam PC menunjukkan menit penuh, konsisten dengan jam broker Exness lebih cepat (catatan T5-10).
- Notifikasi aplikasi muncul menurut pengguna (nilai tidak disebut); Web Push tidak diperiksa terpisah.

### Restart dengan alert aktif
- Restart kedua (setelah "ya"): `restart-server.ps1` menghentikan server tetapi task `TradeDesk` gagal naik karena `run-tailscale.ps1` menolak (Tailscale `NoState`, tidak tersambung). Server dinyalakan manual mode PC (`python -m tradedesk.api`, 127.0.0.1) → health `healthy=2`. Server kini tidak lewat Tailscale/HTTPS: pengguna perlu menyambungkan Tailscale lalu `restart-server.ps1` bila ingin akses HP.
- Log: "Riwayat bar dimuat exness-demo-1/EURUSD/M1: 5001 bar" 10:59:43; bar tutup 10:59:53 tidak memicu alert. E tetap `active`. Tidak ada alert palsu.
- Keterbatasan: saat restart hanya E yang aktif (A–D sudah berbunyi dan tidak dibuat ulang), jadi uji "tidak ada alert palsu" lemah untuk operator berbasis kejadian. T5-10 tetap dicakup tes unit.

### Kinerja / kesehatan
- Tidak ada `eval_error` pada `GET /api/alerts` dan tidak ada "tidak dipantau"; tidak ada ERROR/Traceback di log. CPU server kasar: akumulasi 136 dtk CPU dalam ±3 jam; tidak diukur per bar tutup (Task Manager tidak dibuka).

### Tidak terpenuhi / catatan
1. **Data Window terminal MT5 tidak dibaca**: pengguna menjawab "tidak bisa baca MT5". Perbandingan nilai buffer dengan MT5 dan tooltip aplikasi belum ada; hanya pengecekan independen dari candle. Perlu diulang oleh pengguna bila ingin kriteria ini.
2. Detik tepat `fired_at` B hanya dari DB (1793756933863 ms), bukan dari log.
3. Chart pengguna kini punya indikator tambahan AO dan MA(9) (ditambahkan sesi ini, tidak dihapus).

### Penutup
- Kelima alert uji dihapus (`DELETE` 200 ×5, sisa alert 0). Alert milik pengguna tidak ada yang disentuh.
- `/api/health` `ok=true, healthy=2` (mode PC, tanpa Tailscale).

## Review (diisi perancang)
2026-11-04, Opus: **diterima sebagian. Gelombang 8B selesai di PC.**
- Terbukti nyata: 4 op (MACD×Signal, RSI melewati 50, AO berubah warna, MA berubah arah) berbunyi tepat di bar tutup yang memenuhi kondisi, dan tidak di bar sebelumnya. Kontrol E tidak berbunyi. Bunyi ±7 ms setelah log bar tutup. Tidak ada `eval_error`. Riwayat 5001 bar dimuat setelah restart, tanpa alert palsu. Alert uji dihapus, dan alert milik pengguna tidak disentuh.
- Tidak terpenuhi: perbandingan langsung dengan Data Window MT5 (pengguna tidak bisa membacanya). Sisa risiko diterima karena rumus server sudah terbukti sama dengan MT5 lewat CSV emas (G1, 7 file, 1e-9). Pemeriksaan di uji ini dihitung ulang dari candle, jadi independen dari kode server.
- Uji restart lemah (hanya E yang aktif). T5-10 tetap dijaga tes unit.
- Temuan operasional (sudah ada di TODOS "T7A-4 temuan B"): `restart-server.ps1` gagal bila Tailscale belum tersambung, sehingga server kini jalan mode PC tanpa HTTPS. Pengguna perlu menyambungkan Tailscale lalu menjalankan `restart-server.ps1` untuk akses HP.
- Catatan untuk pengguna: chart `exness-demo-1` EURUSD kini punya indikator tambahan AO dan MA(9) dari uji ini; boleh dihapus lewat dialog indikator.

