# Tugas: T8B-2: Uji nyata alert indikator MT5 bersama pengguna (akun demo)

Status: SIAP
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

## Review (diisi perancang)
