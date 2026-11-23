# TODOS

### Tahap 13: temuan audit RENDAH/INFO yang ditunda (P3)

**What:** Temuan dari `docs/designs/tahap-13-cso-findings-{b,c}.md` yang belum dikerjakan:
- F-B01: URL endpoint push diterima sembarang.
- F-B02: cermin lampiran bisa terhapus.
- F-B03: restore menghidupkan kembali state auth/real lama.
- F-B04: ACL folder data longgar.
- F-B05/F-B06: cache SW dan header keamanan.
- F-C02: opentelemetry.
- F-C03: kuota lampiran dan race.
- F-C06/F-C07.

**Why:** Pengguna memilih menunda (Tahap 13, Q2). Tidak ada yang memblokir order real.

**Effort:** S–M · **Priority:** P3 · **Depends on:** —

## Review

### Bawa catatan reviewer office-hours ke review Tahap 2 dan 3

**What:** Selesaikan catatan reviewer R3-3..R3-7 dan R3-13 di `/plan-eng-review` Tahap 2, serta R3-9, R3-10, R3-15 di `/plan-eng-review` Tahap 3.

**Why:** Catatan ini sengaja ditunda saat review Tahap 0 + 1a (keputusan D2). Kalau terlewat, aturan order seperti partial fill, batas panjang comment `td:<client_id>`, dan status hasil konfirmasi pengguna bisa hilang dari implementasi Tahap 2.

**Pros:** Catatan muncul otomatis di Scope Challenge review berikutnya (cross-reference TODOS).

**Cons:** Satu file tambahan yang perlu dirawat; item ini harus dipindah ke Completed setelah kedua review selesai.

**Context:** Teks lengkap tiap catatan ada di `docs/designs/tradedesk-foundation.md`, bagian "Reviewer Concerns".
- Tahap 2 (order):
  - R3-3: kewajiban menulis `td:<client_id>` ke comment, dan batas panjangnya;
  - R3-4: perintah `QUEUED` saat restart menjadi `NOT_EXECUTED`;
  - R3-5: status setelah tombol "Sudah/Tidak tereksekusi";
  - R3-6: field waktu per jenis objek (`time` vs `time_setup`);
  - R3-7: partial fill;
  - R3-13: garis entry hanya untuk pending order.
- Tahap 3 (alat gambar):
  - R3-9: perangkat dan alat ukur untuk ambang 16 ms;
  - R3-10: urutan fallback `klinecharts/pro` / `lightweight-charts` sebelum mesin sendiri;
  - R3-15: kunci gambar untuk simbol tanpa peta, dan migrasinya.

Mulai dengan menjalankan `/plan-eng-review` sebelum membangun tahap tersebut.

**Effort:** S
**Priority:** P2
**Depends on:** Tahap 1a selesai (spike multi-terminal + uji 48 jam)

### Sisa risiko: pemetaan simbol lintas-broker belum teruji

**What:** Buka akun demo di broker MT5 kedua (bukan Exness) dan pasang terminal portable. Lalu uji usulan dan konfirmasi peta simbol (mis. EURUSDm ↔ EURUSD) dengan dua broker nyata.

**Why:** Kedua akun demo saat ini dari Exness, jadi pemetaan lintas-broker belum pernah teruji. Risk cockpit Tahap 5 (satu ide ke banyak akun) bergantung pada peta ini.

**Context:** Keputusan D3 di eng review Tahap 2 (docs/designs/tahap-2-plan.md, R1) memindahkan syarat ini dari "sebelum Tahap 2" ke "sebelum Tahap 5". Lihat juga docs/designs/tradedesk-foundation.md, Success Criteria.

**Effort:** S (human: ~1 jam / CC: ~15 menit)
**Priority:** P2 (sisa risiko, bukan blocker; G2/T7 dilewati atas pilihan pengguna 2026-10-20)
**Depends on:** Tahap 2 selesai

**Status:** dilewati di Tahap 5 atas pilihan pengguna (docs/designs/tahap-5-plan.md, "Keputusan pengguna 2026-10-20"). Uji sebelum memakai cockpit dengan broker selain Exness.

### Replay intrabar dari data M1

**What:** Replay dan simulasi SL/TP memakai bar M1 di dalam tiap candle untuk urutan harga yang lebih realistis.

**Why:** Tahap 4 memakai aturan konservatif "SL dulu" bila SL dan TP tersentuh di candle yang sama. Mockup menyebut intrabar sebagai tahap lanjut. Ditunda lewat keputusan D5 eng review Tahap 4.

**Pros:** Hasil replay trading lebih akurat; `/api/candles` sudah bisa memberi M1.

**Cons:** Unduhan data jauh lebih besar dan dibatasi "Max bars in chart" terminal.

**Context:** `frontend/src/replay/sim.ts` dan agregasi D4 di `controller.ts`. Lihat docs/designs/tahap-4-plan.md.

**Effort:** S
**Priority:** P3
**Depends on:** Tahap 4 selesai

### VPS Windows + autostart saat boot (Tahap 6)

**What:** Pindahkan terminal MT5 + backend ke VPS Windows, jalan otomatis saat boot (Task Scheduler/NSSM) dan pulih sendiri setelah restart.

**Why:** Ditunda dari Tahap 5 lewat keputusan D2 (2026-10-19). Tanpa VPS, alert server dan data berhenti saat PC mati/tidur.

**Status (2026-10-20):** bagian autostart selesai di Tahap 6 (6A, docs/autostart.md). Sewa/pindah VPS tetap P2 dan ditunda atas pilihan pengguna; acuan langkah: docs/vps-checklist.md.

**Context:** Mockup fase 5d; docs/designs/tahap-5-plan.md (D2, D7). Jalankan `/cso` sebelum pindah.

**Effort:** M
**Priority:** P2
**Depends on:** Tahap 5 selesai

## Completed

### Alert pada gambar dan indikator (Tahap 5, T5-6)

**What:** Alert dicek di server untuk gambar (hline, hray, trendline, ray, kanal paralel; interpolasi di indeks bar TF gambar) dan indikator (RSI/SMA/EMA, dicek saat bar tutup). Kolom `kind` + `ref` di tabel `alerts`, modul `indicators.py`, `POST/PUT /api/alerts` menerima `kind` + `ref`, alert ikut gambar saat diubah/dihapus (cancelled). Selesai 2026-10-20; uji nyata MT5 belum (dibawa ke T9); lihat docs/tasks/t5-6-alert-gambar-indikator.md.

### Volume profile dengan data tick (Tahap 5, T5-5)

**What:** Alat "Volume profile (rentang, tick)": `GET /api/volume-profile` -> worker `copy_ticks_range` (busy_until, agregasi di worker, batas 7 hari / 3 juta tick) -> overlay histogram + POC + value area 70%. Selesai 2026-10-20; uji nyata MT5 belum (dibawa ke T9); lihat docs/tasks/t5-5-volume-profile.md.

### Template gambar (Tahap 5, T5-4)

**What:** Template gaya per alat (global, bernama, satu bawaan per alat): tabel `drawing_templates`, route `/api/drawing-templates`, menu "Template ▾" di toolbar gambar terpilih. Bawaan diterapkan ke gambar baru. Selesai 2026-10-20; lihat docs/tasks/t5-4-template-gambar.md.

### Tabel tab Alert melebar di HP (375 px)

**What:** Di lebar 375 px kolom Status terpotong, kolom Dibuat dan tombol ↻/✕ di luar layar. Ubah tab Alert jadi kartu/baris bertumpuk di layar sempit.

**Why:** Temuan T6 Tahap 4 langkah 7; tombol hapus/aktifkan ulang sulit dijangkau di HP.

**Context:** `frontend/src/alerts/AlertsTab.tsx`, `App.css`.

**Effort:** S
**Priority:** P2
**Depends on:** Tahap 4 selesai

**Completed:** T5-2 (2026-10-19): tab Alert jadi kartu < 600 px (CSS `.alerts-table`).

### Uji HP Tahap 4: HTTPS Tailscale + Web Push (sebelum Tahap 5)

**What:** Jalankan instruksi "Instruksi uji di HP" di docs/designs/tahap-4-plan.md (hasil T6): aktifkan HTTPS Certificates di Tailscale, `run-tailscale.ps1`, buka `https://<magicdns>` di Chrome Android, aktifkan notifikasi, "Kirim uji", alert dengan HP terkunci, ketuk bar replay, geser garis alert dengan jari.

**Why:** Web Push dan `sw.js` belum pernah jalan nyata (browser bawaan menolak izin); geser garis alert dan klik bar replay belum pernah diuji dengan input nyata.

**Context:** Hasil T6 Tahap 4. Bila gagal, catat di dokumen yang sama dan minta Opus menulis tugas perbaikan.

**Effort:** S (human: ~20 menit)
**Priority:** P1 sebelum Tahap 5
**Depends on:** Tailscale PC tersambung

**Selesai:** lulus di gerbang G1 Tahap 5, 2026-10-19 (docs/designs/tahap-5-plan.md, "Hasil gerbang G1").

### Bench HP fisik Tahap 3 (sebelum Tahap 5)

**What:** Jalankan `backend\run-tailscale.ps1`, buka `http://<magicdns>:8000/?bench=500` di Chrome Android, catat p95 (target ≤ 33 ms). Cek juga tekan lama 500 ms untuk memilih gambar dan tombol "Selesai" untuk alat bertitik bebas.

**Why:** Masih BELUM DIUJI (tahap-3-plan.md:780, :805); sempat salah tercatat di Completed, dikoreksi di eng review Tahap 5 (S1). Gerbang G1 Tahap 5. Hanya bagian ini dari uji Tahap 3 yang belum diuji (T6, 2026-10-19). Emulasi mode HP di browser bawaan tidak bisa mengukur (frame 0). Pengguna memilih menundanya.

**Context:** Bagian hasil T6 di docs/designs/tahap-3-plan.md. Bila p95 gagal, ikuti urutan cadangan §1 di dokumen itu sebelum memperluas Tahap 4/5.

**Effort:** S (human: ~10 menit)
**Priority:** P1 sebelum Tahap 5
**Depends on:** Tailscale PC tersambung

**Selesai:** lulus di gerbang G1 Tahap 5, 2026-10-19 (docs/designs/tahap-5-plan.md, "Hasil gerbang G1").

### T7A-4 temuan A: Algo Trading mati di terminal hasil salinan

**What:** Terminal baru dari `D:\MT5\_template` punya tombol Algo Trading mati, sehingga order pertama akun baru REJECTED 10027. Pilihan: nyalakan Algo Trading di `_template` (lalu cek `make-terminal-template.ps1` mempertahankannya), tambah petunjuk di dialog Tambah akun, dan/atau pesan order 10027 yang menunjuk tombol Algo Trading.

**Why:** Ditemukan di uji nyata T7A-4 (docs/tasks/t7a-4-uji-nyata-akun.md); tiap akun baru akan gagal order pertama sampai pengguna menyalakannya.

**Effort:** S · **Priority:** P2 (sebelum menambah akun berikutnya) · **Depends on:** —

### T7A-4 temuan B: autostart tanpa fallback saat Tailscale belum tersambung

**What:** `restart-server.ps1`/autostart (`run-tailscale.ps1`) keluar kode 1 bila Tailscale NoState; watchdog mengulang tiap 15 menit tanpa server berjalan. Launcher desktop punya mode PC, jalur autostart tidak. Putuskan: tetap HTTPS-only (D5) dan beri notifikasi/log jelas, atau fallback bind 127.0.0.1 tanpa akses HP.

**Why:** Uji T7A-4 2026-10-28: server mati sejak 07:09 sampai pengguna membuka ikon TradeDesk.

**Effort:** S · **Priority:** P2 · **Depends on:** keputusan pengguna

### Tahap 7: uji pengguna yang tertunda

**What:**
1. **Pine di HP** (docs/tasks/t7c-2-uji-nyata-pine.md langkah 3):
   - probe isolasi lewat HTTPS;
   - skrip loop tak berhenti (`while true`): aplikasi harus tetap responsif dan menampilkan galat batas waktu ±3 dtk;
   - waktu hitung 3 skrip `frontend/src/pine/__fixtures__/` s01/s05/s10, yang tampil di dialog.
2. **Pembanding TradingView:** 1–3 skrip Pine pilihan pengguna, bandingkan bentuk dan sinyalnya.
3. **Migrasi preferensi** indikator lama di browser pengguna, termasuk catatan MACD yang tampil sekali.
4. **Kinerja indikator MT5 di HP:** 20 instance; di PC ±12–19 ms per update.

**Why:** Ditunda pengguna di T7C-2 (2026-10-28). Loop di HP satu-satunya sisa risiko yang bisa membekukan app. Bila beku, Opus menulis tugas: PineTS dipindah ke Web Worker di dalam iframe (`worker-src blob:`).

**Effort:** S (human: ~30 menit) · **Priority:** P1 sebelum memakai Pine di HP · **Depends on:** Tailscale tersambung

### Tahap 7: sebelum order real pertama (SELESAI di Tahap 13, 2026-11-17; sisa: checklist pengguna di tahap-13-cso-plan.md §10)

**What:** Jalankan `/cso --code` penuh (bukan `--paths` sebagian seperti di T7A-5) dan `/review` atas jalur kunci tiga lapis. Setelah itu baru pengguna sendiri menyetel `FORGE_ALLOW_REAL=1` dan menyalakan saklar akun.

**Why:** Review T7A-5 menjalankan /cso partial. Counter gagal reauth per IP di belakang tailscale efektif satu bucket 127.0.0.1.

**Effort:** S · **Priority:** P1 sebelum trading real · **Depends on:** —

### Tahap 7: perbaikan kecil Pine (P3)

**What:**
- Host menolak source `//@PineTS` sebelum menjalankan (lapis kedua; sandbox sudah terbukti sebagai penahan utama).
- `overlay` berupa variabel dianggap false.
- Presisi pane bawah Pine tetap 4 desimal.
- Ruang kanan indikator MT5 tidak disetel ulang saat zoom.
- Label sumbu Y memakai lipat desimal bawaan library.

**Why:** Catatan review T7B-1, T7C-1. **Effort:** S · **Priority:** P3

### Tahap 8: uji bot indicator_rules oleh pengguna (T8C-2 ditunda)

**What:** Uji nyata bot `indicator_rules` ±1 hari pasar di akun **demo** dengan batas ketat (lot 0,01, posisi maks 1, rugi harian ≤ 2 %), mengikuti langkah di docs/tasks/t8c-2-uji-nyata-bot-indicator-rules.md: pratinjau → Mulai, cek masuk/keluar sesuai aturan, SL/TP, rem, restart, dan kill switch.

**Why:** Ditunda pengguna 2026-11-06 ("ingin mengetest aplikasinya sendiri jika semua sudah di build"). Bot belum pernah berjalan dengan sinyal nyata; T8C-0/T8C-1 hanya diuji dengan tes + data palsu.

**Effort:** M (human: ±1 hari pasar, cek berkala) · **Priority:** P1 sebelum memakai bot indicator_rules · **Depends on:** pasar buka, akun demo

### Tahap 8: perbaikan kecil (P3)

**What:** (1) `indicator_rules`: exception `mt5ind.compute` kini menjadikan kondisi salah tanpa event, jadi bot diam tanpa tanda; catat sebagai `strategy_error` (review T8C-0). (2) Close intent bisa terkirim dua kali bila posisi masih di snapshot pada bar berikutnya (kecil). (3) `sys.setswitchinterval(0.0005)` global di supervisor (review T8B-0); alternatif `ProcessPoolExecutor` bila bermasalah. (4) Bandingkan nilai alert dengan Data Window MT5 secara langsung (T8B-2 belum).

**Why:** Catatan review T8B-0, T8B-2, T8C-0. **Effort:** S · **Priority:** P3

## Tahap 9 (sisa)
- Uji HP fisik tampilan baru (menu ⚙, sheet order 3 tahap, resize mati di HP).
- ~~Timer candle saat pasar tutup~~: dikonfirmasi berfungsi oleh pengguna (2026-11-12).
- Kontras teks `--up/--down` tema terang (3,4/3,7) dan `--accent` sebagai teks di tema gelap (3,2).

## T10 (menu klik kanan, fullscreen, dialog pengaturan)
- [ ] Uji HP fisik: tekan lama membuka menu tanpa bentrok crosshair, tombol fokus, dialog Pengaturan chart
- [ ] Geser garis order/alert dan harga menu klik kanan di skala log dan persen

- T11 Bulk Operations: uji HP tekan lama menu Bulk; UI bisa memakai event WS `bulk` alih-alih polling. Close by dikonfirmasi berfungsi oleh pengguna (2026-11-12).

- T12a: uji di HP fisik untuk menu tipe chart (bottom sheet) dan panah submenu toolbar gambar (sentuh segitiga di laci alat). Snapshot dikonfirmasi berfungsi oleh pengguna (2026-11-12).
- T12b (Renko, Line break, Kagi, Point & figure, Range, Volume footprint, TPO, Session volume profile): **dibatalkan pengguna 2026-11-12**, tidak dikerjakan.

## Tahap 10 (sisa, dari T13-QA 2026-11-16)
- Uji HP fisik: grid/tab slot di HP, menu layout (bottom sheet), halaman Jurnal, lampiran dari HP.
- Uji live yang dilewati (tanpa terminal demo bebas): 4 chart live (frame, sinkron waktu saat tick, CPU worker, latensi tick) dan sinkron jurnal dari riwayat deal demo (jumlah trade dan net cocok dengan riwayat terminal; tidak ada order tertunda).
- Bersihkan field chart lama di prefs (D10-4) setelah layout server terbukti stabil.
- `test_push.py::test_gone_deletes_other_errors_keep` kadang gagal acak (flaky), bukan regresi.
- Jurnal: kolom R kosong untuk data deal yang hanya punya SL di deal (R memakai SL awal dari perintah/order); periksa dengan riwayat nyata.

## Tahap 11 (sisa, dari T14-QA 2026-11-16)
- (Selesai 2026-11-16, lihat docs/tasks/t14-qa.md) kalkulator vs manual di 3 simbol, order demo dari lot otomatis, garis draf, 2 replay trade, konfirmasi replay aktif.
- Lihat sendiri di PC (panel browser QA tersembunyi): penanda Replay trade ini (entry/exit/SL) tergambar di posisi benar, dan chart mengikuti kursor replay (QA melihat viewport di bar 601–699 dari 1108 sampai `scrollToRealTime()`); replay trade dengan partial close (mis. BTCUSD 4889331483).
- Uji HP fisik: geser garis draf dengan sentuhan dan tombol "Replay trade ini" (di 375 px tanpa overflow, tetapi sentuh belum teruji).
- UX lot otomatis saat note (risiko < lot min): panel dan label garis draf menampilkan "0,00 USD" padahal lot 0,01 berisiko lebih besar; perbaiki tampilannya.
- (Selesai di Tahap 12) pelacakan perubahan SL/TP selama posisi terbuka.

## Tahap 12 (sisa, dari T15-QA 2026-11-16)
- Tugas pengguna: ubah SL dari aplikasi MT5 di HP lalu cek Riwayat SL/TP (harus "Luar"); QA memakai terminal PC lewat paket MetaTrader5, sumbernya sama ("Luar").
- Belum teruji nyata: "SL ke impas" (harga saat uji di bawah entry, SL tidak bisa dipasang di atas entry); dicakup tes otomatis. Uji ulang saat posisi demo sedang untung.
- Replay bertangga: selisih SL puluhan dolar di M1 membuat langkah sulit dibedakan secara visual (skala harga); cek sendiri di PC pada trade dengan perubahan SL kecil. Skala sumbu harga hasil drag di panel QA sulit dikendalikan.
- Detail trade menampilkan harga buka dengan derau floating point ("3866.7720000000004"); bersihkan format angka (kosmetik).
- Posisi yang dibuka dan ditutup saat server mati tidak punya riwayat SL/TP (batas desain D4).

## Tahap 14 (sisa, dari T14-3 2026-11-18)
- Tugas pengguna: pasang installer di PC sendiri (shortcut Desktop/Start Menu lama tertimpa; launcher lama bisa dipasang ulang), pilih folder backend saat pertama dibuka, lalu pastikan notifikasi alert Windows muncul.
- Belum teruji: Tailscale/HTTPS port 8000 lewat aplikasi desktop (navigasi ke `https://<magicdns>`), pemilih file native untuk lampiran jurnal, dan garis Pine terlihat di jendela desktop.
- Installer belum ditandatangani (SmartScreen "unknown publisher"); bahasa installer Inggris karena Tauri belum punya terjemahan Indonesia.
- T14-QA (uji penuh dengan DB uji + akun demo, tutup/buka 5x tanpa proses yatim, `/review` Opus) belum dikerjakan.

## T14 /review: tutup terminal MT5 paralel (RENDAH)
**What:** `backend/launch-desktop.ps1` `Stop-OwnedServer` menutup terminal berurutan (5 dtk masing-masing), sedangkan aplikasi desktop hanya menunggu 30 dtk (`desktop/src-tauri/src/main.rs` `STOP_WAIT`) sebelum Job Object mematikan paksa. Dengan 5 atau lebih akun, terminal bisa terbunuh paksa.
**Fix:** kirim `CloseMainWindow` ke semua terminal dulu, lalu tunggu bersama (batas 10 dtk total).

## T14-QA temuan (2026-11-19)
- **B1 (SEDANG/RENDAH)**: port 8782/8000 diduduki proses non-TradeDesk → launcher masuk mode pinjam dan menunggu 60 dtk sebelum halaman galat; ekor log di halaman galat berasal dari run lama. Saran: cek identitas `/api/health` atau batas ±10 dtk di mode pinjam; tandai/kosongkan log lama. Lihat docs/tasks/t14-qa.md.
- **B2 (RENDAH)**: jendela aplikasi sesekali ditemukan terminimalkan (mungkin terminal MT5 mengambil fokus). Amati saat pemakaian nyata.
- **B3 (RENDAH, kosmetik)**: legenda/OHLC overlay di grid 4 chart menimpa candle pada panel kecil.

## T15-3 (installer mandiri, 2026-11-20)
- **Tailscale/HP dari mode bundel belum didukung** (launcher bundel menonaktifkan; `run-tailscale.ps1` ikut dibundel tetapi belum dihubungkan). Tugas tersendiri.
- **Hash Python embeddable TOFU:** python.org hanya menyediakan `.sigstore` untuk `python-3.14.7-embed-amd64.zip`; hash dipaku di `desktop/build-bundle.ps1` dari unduhan 2026-11-20, belum diverifikasi sigstore.
- **`uvicorn[standard]`** ikut terbundel; bisa diganti `uvicorn` polos untuk memperkecil ukuran, belum dilakukan.
- Chart demo di exe terpasang belum diuji (T15-3 memakai data uji tanpa akun/terminal); masuk T15-QA.

## T15-QA temuan installer 0.15.0 (2026-11-20)
- **B1 (TINGGI laptop baru): SELESAI di fe03d17.** "Mulai kosong" buntu karena layar "Belum ada akun" tanpa tombol; kini ada tombol Tambah akun (`EmptyAccounts`).
- **B2: SEBAGIAN.** fe03d17 hanya menetralkan teks 503 login; mode installer tetap tanpa layar buat password pertama, jadi "Mulai kosong" masih butuh CLI `runtime\python.exe -I -m forge.auth set-password`. **Sisa:** layar "Buat password aplikasi" di login (hanya saat DB belum punya password, hanya dari PC ini bukan Tailscale/HP, panjang minimum sama dengan CLI).
- **B3: SELESAI di fe03d17 (hanya dokumentasi).** Panduan §17 dan instalasi §13 kini menyuruh menutup aplikasi sebelum update; installer `/S` tetap menutup aplikasi diam-diam.
- Lihat docs/tasks/t15-qa.md (Laporan).

## T16-2 sisa (2026-11-23)
- Ukur efek `MemoryUsageTargetLevel` (jendela diminimalkan) dan Mode hemat di laptop spek rendah sungguhan; uji HP untuk dialog tawaran Mode hemat.
- Bila chart berkedip/blank di laptop pengguna: hapus `WEBVIEW_LEAN_ARGS` (`--in-process-gpu --enable-low-end-device-mode`) di `desktop/src-tauri/src/config.rs`.
- Opsional: impor malas `mt5ind`/bots di server (±3 MB) dan batas bar per chart; tidak dikerjakan karena tidak sepadan.

### Ikon desktop Forge kosong/generik di laptop pengguna (2026-11-23)
**What:** Explorer di laptop pengguna (layar 125%) tidak menampilkan ikon dari file `.ico`/`.exe` yang ada di `%LOCALAPPDATA%`/`%APPDATA%` (termasuk Forge.exe 0.17.1 dan salinan ikon Discord), padahal file yang sama tampil benar dari `%USERPROFILE%`. Ikon PNG-only di `icon.ico` lama juga gagal, dan sudah diganti dengan entri BMP (0.17.1). Penyebab di folder AppData belum ketemu; ACL, cache ikon, dan sandbox sudah disingkirkan.
**Solusi sementara (dipasang manual 2026-11-23):** ikon disalin ke `%USERPROFILE%\.forge\forge.ico`, dan shortcut Desktop/Start Menu memakai `IconLocation` itu. Terbukti tampil benar.
**Untuk installer:** hook post-install menyalin ikon ke `%USERPROFILE%\.forge\forge.ico` lalu menyetel ikon shortcut ke file itu. Uninstall menghapusnya.

## T17-QA temuan (2026-11-23)
- **SELESAI di T17-QA:** strip favorit TF tidak tersembunyi di HP (`.seg-ctl` menimpa `.tf-favs`, regresi T17-1) dan target sentuh form "Buat timeframe sendiri" kecil: diperbaiki di `App.css`.
- **Topbar HP (lama, bukan T17):** pada lebar 375 px zona tengah topbar (akun/simbol/TF/indikator/alert/replay) hanya ±60 px dan harus digeser; perlu dilihat di HP fisik, mungkin diganti baris kedua atau menu.
- **Slot 1 layout tanpa akun:** pada DB baru yang belum pernah memilih akun (hanya 1 akun terdaftar), `prefs.account` kosong sehingga slot 1 tidak menyimpan TF/simbol (judul sel multi-chart tetap "M15" dan TF chart 1 kembali ke M15 saat chart lain aktif). Dengan akun terisi (kasus pengguna dengan ≥2 akun) normal. Perbaikan kecil: isi `account` slot pertama saat dokumen layout dibuat/di-migrasi.
- Sisa dari T17: uji HP fisik (lembar TF, form buat TF), replay `D<n>`/MN1 saat pasar tutup, alert garis TF kustom hingga terpicu nyata.

### Ikon desktop Forge: SELESAI di 0.18.1 (2026-11-24)
Hook `NSIS_HOOK_POSTINSTALL` (`desktop/src-tauri/installer-hooks.nsh`) menyalin `forge.ico` ke `%USERPROFILE%\.forge` dan menyetel ikon shortcut Desktop/Start Menu yang ada. Terbukti: ikon dikosongkan, installer `/S` dijalankan, ikon pulih sebelum Forge dibuka. Batas: pada pemasangan interaktif, shortcut Desktop dibuat di halaman akhir (setelah hook), jadi ikonnya baru benar setelah launcher jalan pertama kali (perilaku lama).
