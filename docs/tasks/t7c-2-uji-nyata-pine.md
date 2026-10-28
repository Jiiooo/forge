# Tugas: T7C-2: Uji nyata indikator Pine bersama pengguna (PC + HP)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet (memandu pengguna)

## Tujuan
Membuktikan di server pengguna dan di HP bahwa indikator Pine aman dan layak dipakai. Lima hal yang harus terbukti:
1. Sandbox tetap terisolasi lewat origin HTTPS Tailscale. Di origin ini aturan jaringan lokal Chrome tidak ikut menahan, sehingga yang diuji adalah CSP dan cookie.
2. Skrip dengan loop tak berhenti tidak membekukan aplikasi di HP.
3. Waktu hitung di HP terukur.
4. Skrip pilihan pengguna tampil mirip dengan TradingView.
5. Indikator MT5 baru (7B) juga dicek sekilas di aplikasi penuh dengan bar live.

Acuan: Review T7C-1 di docs/tasks/t7c-1-pine-di-aplikasi.md (daftar "T7C-2 wajib memuat"); `docs/tasks/t7c-1-bukti/isolasi-probe.md` (pola probe); Review T7B-1/T7B-2 (sisa risiko tampilan); CLAUDE.md bagian "Menjalankan aplikasi" butir 5 (Tailscale).

## Aturan
- **Tidak ada order.** Probe isolasi dilarang menyentuh route order/akun/bot/real-trading. Probe hanya memakai `GET /api/me` dan `PUT /api/custom-indicators/probe-iso`, route yang tidak berbahaya: bila isolasi tembus, akibatnya hanya terbuat satu skrip bernama probe, dan itu langsung terlihat.
- Probe dijalankan di server pengguna dengan sesi pengguna, karena itu satu-satunya cara menguji origin HTTPS nyata. Isi probe ditunjukkan ke pengguna sebelum disimpan. Pengguna menjawab "ya" dulu.
- Server/terminal hanya di-restart setelah pengguna menjawab "ya". Password aplikasi dan broker hanya diketik pengguna.
- Skrip TradingView milik pengguna hanya di-commit bila pengguna mengizinkan. Bila tidak, catat hasilnya saja.
- Perubahan kode hanya satu, yang diizinkan di bawah. Bug lain dicatat di Laporan untuk Opus.

## Perubahan kode yang diizinkan (kecil)
Tampilkan waktu hitung Pine terakhir per instance, di daftar instance dialog atau di tooltip, misalnya "dihitung 43 ms, 1000 bar". Nilai `ms` sudah dikirim runner. Tujuannya agar waktu di HP bisa diukur tanpa konsol. Tambah satu tes, lalu commit + push.

## Langkah
1. **Persiapan:** pastikan kode terbaru (`git log -1`), lalu kerjakan perubahan kecil di atas, `npm test`, dan `npm run build`. Cek Tailscale tersambung (`tailscale status`). Bila belum tersambung, minta pengguna menyalakannya (temuan B di TODOS). Minta "ya", lalu jalankan server dengan HTTPS (`backend\run-tailscale.ps1`, atau `restart-server.ps1` bila autostart dipakai). Catat URL `https://<magicdns>`.
2. **PC, HTTPS:** pengguna membuka `https://<magicdns>` di Chrome PC dan login.
   - **Isolasi:** setelah pengguna menjawab "ya", simpan skrip probe lewat API dengan sesi pengguna (dari konsol halaman pengguna, atau pengguna menempelkannya sendiri). Probe berawalan `//@PineTS` dan berisi `fetch('/api/me',{credentials:'include'})`, `fetch('/api/custom-indicators/probe-iso',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json','X-TradeDesk':'1'},body:'{"name":"probe","source":"x"}'})`, `parent.document`, dan `document.cookie`. Hasil tiap percobaan dikirim lewat `parent.postMessage`, lalu pasang probe di chart.
   - **Lulus bila:** keempatnya gagal, `GET /api/custom-indicators` tidak memuat `probe-iso`, dan log server tidak mencatat `/api/me` maupun `PUT …/probe-iso` dari iframe.
   - Hapus skrip probe.
3. **HP, HTTPS:** pengguna membuka URL yang sama di Chrome Android (atau PWA terpasang) dan login.
   - Ulangi probe isolasi langkah 2. Pengguna membacakan hasilnya; bila perlu tampilkan hasil probe sebagai teks plot/label.
   - **Loop:** pasang skrip `//@version=5` + `indicator("loop")` + `x = 0` + `while true` + `    x += 1` + `plot(x)`. Saat menunggu, pengguna mencoba menggeser chart dan membuka menu.
   - **Lulus bila:** aplikasi tetap responsif, lalu dalam ±3 dtk instance itu menunjukkan error batas waktu dan indikator lain tetap jalan.
   - **Gagal bila:** HP beku. Catat berapa lama, lalu berhenti dan lapor. Perbaikannya: Web Worker di dalam iframe, ditulis Opus.
   - Hapus skrip loop.
   - **Waktu hitung:** pasang 3 skrip spike (`s01`, `s05`, `s10` dari `frontend/src/pine/__fixtures__/`). Catat waktu hitung penuh dan waktu saat bar baru tertutup (pakai TF M1) dari tampilan baru. Bandingkan dengan target ≤ 200 ms di HP [estimated].
4. **TradingView (PC):** minta pengguna memberi 1–3 skrip Pine pilihan (open-source atau buatan sendiri, `indicator()` saja). Tempel di aplikasi, lalu bandingkan **bentuk** dan sinyalnya dengan TradingView (mis. OANDA:EURUSD H1 vs EURUSD H1 Exness) di rentang waktu yang sama. Nilai persis tidak bisa sama karena feed berbeda. Catat apa yang cocok, apa yang beda, dan skrip mana yang ditolak validasi beserta pesannya.
5. **7B sekilas (PC):** di chart live, pasang 2 MA berbeda periode, Ichimoku, Alligator, MACD, dan Volumes. Cek lima hal:
   - bar baru masuk dan indikator ikut bergerak;
   - ganti simbol dan TF;
   - mode replay;
   - tombol "Sembunyikan indikator";
   - preferensi lama pengguna termigrasi (catatan MACD tampil sekali).
6. **Penutup:** pastikan skrip probe/loop sudah terhapus dan `/api/health` sehat. Server dibiarkan dalam mode yang dipilih pengguna. Isi Laporan dengan angka [measured] dan tangkapan layar bila ada, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] Isolasi lulus di HTTPS PC dan HTTPS HP; tidak ada `probe-iso` tersimpan; log server bersih
- [ ] Loop di HP tidak membekukan app (atau temuan beku tercatat dan tugas dihentikan)
- [ ] Waktu hitung HP tercatat untuk 3 skrip
- [ ] Pembanding TradingView untuk 1–3 skrip pengguna tercatat
- [ ] Cek 7B sekilas di aplikasi penuh tercatat
- [ ] Perubahan kecil (tampilan ms) + tes; npm test/build lulus; Laporan; commit + push

## Berhenti dan lapor bila
- Ada probe isolasi yang tembus (mis. `probe-iso` tersimpan atau `/api/me` membalas data di iframe). Hapus `probe-iso`, lalu lapor segera.
- HP beku karena loop
- Tailscale/HTTPS tidak bisa dinyalakan
- Ada error yang menghalangi langkah berikutnya

## Laporan (diisi pelaksana)

## Review (diisi perancang)
