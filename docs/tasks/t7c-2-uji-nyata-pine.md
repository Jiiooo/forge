# Tugas: T7C-2: Uji nyata indikator Pine bersama pengguna (PC + HP)

Status: SELESAI SEBAGIAN (sisa uji HP + TradingView = tugas pengguna, lihat TODOS)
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

Status: **SEBAGIAN**. Dikerjakan: perubahan kode, isolasi di HTTPS PC, cek 7B di PC. **Tertunda atas permintaan pengguna:** semua uji HP (probe isolasi HP, skrip loop, waktu hitung 3 skrip) dan pembanding TradingView (fixture s01/s05/s10 sudah diberikan ke pengguna untuk dicoba sendiri; hasil belum dilaporkan).

**Perubahan kode:** `frontend/src/pine/scheduler.ts` (Snapshot.stat: ms, jumlah bar, mode) dan `IndicatorDialog.tsx` (daftar Aktif menampilkan "dihitung N ms, M bar (penuh/bar baru/tick)", `formatPineStat`) + 1 tes. npm test 471 lulus, build berhasil. Commit db1f735, sudah di-push. Catatan: ms = waktu dinding (kirim ke sandbox + hitung + terima hasil).

**Setup:** Tailscale tersambung, server dijalankan lewat `run-tailscale.ps1` (HTTPS `https://pc.tailnet.ts.net`, serve ke 127.0.0.1:8000, health 2 akun sehat). Server lama dimatikan dengan `restart-server.ps1 -NoTask` setelah pengguna menjawab "ya".

**Isolasi di HTTPS PC (LULUS) [measured]:** probe `//@PineTS` (docs/tasks/t7c-2-bukti/probe-simpan.js) disimpan pengguna lewat konsol dan dipasang di chart. Hasil dari dalam iframe:
- `fetch('/api/me')`: gagal, konsol Chrome: "Refused to connect because it violates the document's Content Security Policy" (jadi CSP yang menahan, bukan aturan jaringan lokal)
- `PUT /api/custom-indicators/probe-iso`: gagal, alasan sama (CSP)
- `parent.document`: SecurityError (frame lintas-origin)
- `document.cookie`: SecurityError ("The document is sandboxed")
- `location.origin` = `null`
- DB: `probe-iso` tetap versi 1 dengan source asli (1333 karakter), bukan `x`. Log server (`backend/data/logs/server-2026-10-28.log`): setelah login hanya satu `PUT …/probe-iso 200` (dari tempelan pengguna, 18:07:04) dan `GET /api/custom-indicators`; tidak ada `GET /api/me` dari iframe (satu `GET /api/me 401` pukul 18:05:53 terjadi sebelum login). Probe dihapus (`DELETE`), tabel `custom_indicators` kosong (diperiksa langsung di DB).
- **Temuan untuk Opus:** probe terhitung ±1000 kali (1000 baris "HASIL PROBE" dan ±1001 galat konsol) dalam beberapa menit. Skrip yang galat tampaknya dijalankan ulang terus-menerus. Bisa jadi akibat balasan `{id, ok:false}` palsu dari probe (menebak id 1..30), tetapi belum diselidiki. Perlu dicek: apakah skrip yang galat murni dihitung ulang tiap pemicu (CPU) di jalur normal.

**Cek 7B di PC [measured] (panel Browser, 127.0.0.1:8000, XAUUSD/EURUSD, akun demo Exness):** terpasang 2 MA (periode 14 dan 50), Ichimoku, Alligator, MACD, Volumes. Semua tergambar dan tooltip tampil.
- Bar baru + indikator bergerak: LULUS (M1 EURUSD, bar 18:23 → 18:24, volume 30 → 8, nilai indikator di header ikut berubah).
- Ganti simbol (XAUUSD → EURUSD) dan TF (M5 → H1 → M1): LULUS, semua indikator dihitung ulang, tidak ada yang hilang.
- Replay: LULUS (replay M1 ke 18:02, indikator mengikuti bar replay; keluar replay kembali ke live).
- "Sembunyikan indikator" (toolbar kiri → Sembunyikan): LULUS (semua indikator hilang, tampil lagi saat dimatikan).
- Migrasi preferensi lama + catatan MACD tampil sekali: **TIDAK TERUJI**. Panel Browser memakai sesi baru tanpa indikator lama ("Belum ada indikator"). Dicakup tes unit saja.
- Konsol: tidak ada galat selain 401 sebelum login.
- Efek samping: indikator uji tersimpan di preferensi UI server (bila prefs disimpan server); pengguna bisa menghapusnya.

**Sisa:** uji HP (probe + loop + waktu hitung), pembanding TradingView, migrasi preferensi di browser pengguna.

## Review (diisi perancang)
2026-10-28, Opus: **diterima sebagian.**
- Lulus [measured]:
  - isolasi lewat origin HTTPS Tailscale di PC; konsol Chrome menyebut **CSP** sebagai penahan (`Refused to connect … Content Security Policy`), jadi kali ini bukan aturan jaringan lokal;
  - `probe-iso` tidak berubah dan log server bersih;
  - cek 7B di chart live: bar baru, ganti simbol/TF, replay, dan sembunyikan;
  - tampilan waktu hitung (db1f735) diterima.
- Temuan "probe dihitung ±1000 kali" diperiksa di `scheduler.ts`: ini perilaku rancangan, bukan bug. Skrip yang **berhasil** dihitung ulang paling sering 1×/dtk selama bar berjalan (`TICK_DEBOUNCE_MS`), sedangkan skrip yang galat berhenti dihitung sampai skrip/input berubah (`request` mengembalikan galat tetap). Biaya ±40 ms/dtk per instance di PC; di HP perlu diukur (TODOS).
- Tertunda atas permintaan pengguna (dipindah ke TODOS):
  - uji HP (probe isolasi, loop tak berhenti, waktu hitung);
  - pembanding visual TradingView;
  - migrasi preferensi lama di browser pengguna.
- Uji loop di HP adalah satu-satunya sisa risiko yang bisa membekukan app. Sampai diuji, jangan menempel skrip Pine yang belum dikenal di HP.
