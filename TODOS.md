# TODOS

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

### Uji pemetaan simbol lintas-broker sebelum Tahap 5

**What:** Buka akun demo di broker MT5 kedua (bukan Exness) dan pasang terminal portable. Lalu uji usulan dan konfirmasi peta simbol (mis. EURUSDm ↔ EURUSD) dengan dua broker nyata.

**Why:** Kedua akun demo saat ini dari Exness, jadi pemetaan lintas-broker belum pernah teruji. Risk cockpit Tahap 5 (satu ide ke banyak akun) bergantung pada peta ini.

**Context:** Keputusan D3 di eng review Tahap 2 (docs/designs/tahap-2-plan.md, R1) memindahkan syarat ini dari "sebelum Tahap 2" ke "sebelum Tahap 5". Lihat juga docs/designs/tradedesk-foundation.md, Success Criteria.

**Effort:** S (human: ~1 jam / CC: ~15 menit)
**Priority:** P1 sebelum Tahap 5
**Depends on:** Tahap 2 selesai

### Template gambar (Tahap 5)

**What:** Menyimpan gaya alat gambar (warna, tebal, level Fib, teks) sebagai template bernama, lalu memakainya saat menggambar.

**Why:** Ada di daftar "Lebih dari TradingView" (CLAUDE.md). Ditunda lewat keputusan D1 eng review Tahap 3 agar Tahap 3 fokus pada alat, penyimpanan, dan kinerja.

**Context:** `drawings.style` disimpan sebagai JSON, jadi template cukup berupa tabel kecil `drawing_templates(tool, name, style)` tanpa migrasi gambar.

**Effort:** S
**Priority:** P2
**Depends on:** Tahap 3 selesai

### Volume profile dengan data tick (Tahap 5)

**What:** Histogram volume per level harga untuk rentang yang dipilih.

**Why:** Ada di mockup. Ditunda lewat keputusan D2 eng review Tahap 3 karena versi dari bar hanya perkiraan dan bisa menyesatkan.

**Context:** Worker sudah membaca tick (`symbol_info_tick`); butuh `copy_ticks_range` dan agregasi per harga di backend.

**Effort:** M
**Priority:** P3
**Depends on:** Tahap 3 selesai

### Alert pada gambar dan indikator

**What:** Alert saat harga menembus gambar (trendline, kanal, hline dari alat gambar) atau saat indikator (RSI, MA) melewati nilai tertentu, dicek di server.

**Why:** Fitur yang sering dipakai di TradingView. Ditunda lewat keputusan D6 eng review Tahap 4 agar Tahap 4 cukup dengan alert level harga.

**Pros:** Memakai gambar yang sudah disimpan di server (titik waktu UTC + harga), jadi garis bisa dihitung per waktu.

**Cons:** Butuh perhitungan garis miring per bar dan indikator dari candle di server, plus tesnya.

**Context:** Pemeriksa alert Tahap 4 (`backend/tradedesk/alerts.py`) menerima tick; tambahkan jenis kondisi baru yang membaca `drawings` atau candle. Lihat docs/designs/tahap-4-plan.md, R-TODO D6.

**Effort:** M
**Priority:** P2
**Depends on:** Tahap 4 selesai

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

**Context:** Mockup fase 5d; docs/designs/tahap-5-plan.md (D2, D7). Jalankan `/cso` sebelum pindah.

**Effort:** M
**Priority:** P2
**Depends on:** Tahap 5 selesai

## Completed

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
