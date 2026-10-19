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

## Completed

### Bench HP fisik Tahap 3 (sebelum Tahap 5)

**What:** Jalankan `backend\run-tailscale.ps1`, buka `http://<magicdns>:8000/?bench=500` di Chrome Android, catat p95 (target ≤ 33 ms). Cek juga tekan lama 500 ms untuk memilih gambar dan tombol "Selesai" untuk alat bertitik bebas.

**Why:** Hanya bagian ini dari uji Tahap 3 yang belum diuji (T6, 2026-10-19). Emulasi mode HP di browser bawaan tidak bisa mengukur (frame 0). Pengguna memilih menundanya.

**Context:** Bagian hasil T6 di docs/designs/tahap-3-plan.md. Bila p95 gagal, ikuti urutan cadangan §1 di dokumen itu sebelum memperluas Tahap 4/5.

**Effort:** S (human: ~10 menit)
**Priority:** P1 sebelum Tahap 5
**Depends on:** Tailscale PC tersambung
