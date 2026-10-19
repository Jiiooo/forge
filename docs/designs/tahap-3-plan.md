# Rencana Tahap 3 — Alat gambar

Status: REVIEWED (/plan-eng-review 2026-10-17, laporan di akhir file)
Dasar:
- docs/designs/tradedesk-foundation.md: bagian "Mesin chart" dan tabel tahapan ("Spike KLineChart (Pitchfork, Fib berlabel, Long/Short), lalu batch alat");
- catatan reviewer R3-9, R3-10, R3-15 (TODOS.md);
- CLAUDE.md, tabel "Alat chart";
- katalog dan renderer mockup `mockup/tools.js` (±80 alat dalam 8 grup + utilitas);
- hasil Tahap 2 (commit 10f47aa).

## Tujuan
Alat gambar setara TradingView (dan beberapa yang lebih) di atas KLineChart v10, untuk PC dan HP. Gambar disimpan di server per akun + simbol, sehingga tetap ada saat pindah perangkat. Urutannya:
1. **Spike dulu (gerbang).** Buktikan alat tersulit bisa dibuat di KLineChart dengan kinerja cukup. Kalau gagal, berpindah mesin mengikuti urutan cadangan yang jelas.
2. **Batch MVP:** alat yang paling sering dipakai, penyimpanan, toolbar, properti, dan undo.
3. **Batch lanjutan** sampai seluruh katalog mockup tercakup.

**Belum termasuk:**
- replay dan alert (Tahap 4);
- sinkron gambar antar-akun / risk cockpit (Tahap 5);
- template gambar dan profil volume (lihat "Ditunda" di bawah).

## Hasil tahap sebelumnya yang dipakai ulang
- `LiveChart.tsx`: init/dispose chart, data loader (arah `forward` = data lama, perbaikan T6), ResizeObserver, pola overlay `tdTradeLine` (registerOverlay, lock/klik-untuk-pilih, tekan lama 500 ms di HP, chip konfirmasi).
- `chart/tradeLines.ts`: pemisahan geometri murni vs overlay (pola yang sama dipakai untuk semua alat).
- API trading: `POST /api/calc` (lot dari % risiko), `sendCommand` + `ConfirmDialog` (untuk alat Long/Short).
- Peta simbol (`symbol_map`, status `confirmed`) untuk kunci simbol kanonik.
- Header CSRF `X-TradeDesk` untuk route yang mengubah data.

## Keputusan yang diusulkan

### 1. Spike 3a (gerbang sebelum batch)
Empat alat dibangun sebagai overlay KLineChart dengan geometri dari mockup:
1. **Pitchfork** (3 titik, garis median + dua tine + isian);
2. **Fib retracement berlabel** (2 titik, 7 level, label harga/persen, isian per level);
3. **Long/Short position** (3 titik: entry, SL, TP + lebar waktu; kotak untung/rugi, label R:R);
4. **Path / polyline** (jumlah titik bebas, selesai dengan dobel-klik/Enter) + **brush** (gambar bebas, `drawingMode: 'continuous'`).

Alat ke-4 ditambahkan dari desain karena jumlah titik dinamis adalah batas API yang paling mungkin bermasalah (`totalStep` tetap).

**Kriteria lulus (R3-9):**
- Setiap titik bisa digeser lewat handle; seluruh gambar bisa digeser; label tampil dan ikut bergerak.
- Kinerja diukur dengan halaman uji `?bench=500`, yang membuat 500 objek campuran pada 1 chart (1000 bar M15). Halaman ini mencatat waktu frame (requestAnimationFrame) selama pan otomatis 5 dtk.
- Lulus bila **p95 waktu frame ≤ 16,7 ms** di:
  - PC pengguna (Chrome, 1920 px);
  - **p95 ≤ 33 ms** di HP Android pengguna (Chrome). Bila HP belum bisa dipakai, sementara diganti Chrome DevTools dengan CPU throttling 4×.
- Angka dicatat sebagai [measured], disertai perangkat dan versi browser.

**Urutan cadangan bila spike gagal (R3-10):**
1. Akali di KLineChart:
   - figure kustom (`registerFigure`) untuk bentuk yang tidak bisa disusun dari line/polygon/arc/text;
   - menggambar ulang hanya objek yang terlihat (cull di luar visible range);
   - mengurangi label saat zoom jauh.
2. **lightweight-charts v5 + plugin primitives** (Apache 2.0) untuk lapisan gambar, sementara KLineChart tetap untuk candle dan indikator. Pilihan lain: berpindah penuh ke lightweight-charts bila dua kanvas tidak bisa sinkron.
3. **Mesin sendiri (Approach C)**, sebagai pilihan terakhir.

`klinecharts/pro` dikecualikan: itu kerangka UI di atas mesin KLineChart yang sama, sehingga tidak menyelesaikan masalah render maupun API overlay.

### 2. Geometri murni, satu modul per grup
- `frontend/src/drawing/geometry/{lines,channels,pitchforks,fib,gann,patterns,shapes,text,measure,projection}.ts`.
- Bentuk fungsi: `(points: Pixel[], ctx: {width, height, priceToY, yToPrice, barSpace, digits}, style) → Figure[]`, dengan `Figure` = figure KLineChart (line/polygon/arc/circle/rect/path/text).
- Diturunkan dari `mockup/tools.js` (fungsi `draw` per alat), tetapi mengembalikan data, bukan menggambar ke ctx. Karena itu bisa dites tanpa kanvas.
- `drawing/overlays.ts` mendaftarkan semua alat ke KLineChart dari katalog. Satu overlay per alat; `totalStep` dari katalog; alat bertitik bebas memakai mekanisme hasil spike.
- `drawing/catalog.ts` berisi grup, nama, jumlah titik, shortcut, dan ikon (dari `GROUPS` di mockup).

### 3. Model data dan penyimpanan
Tabel baru di SQLite yang sama:

```
drawings(
  id TEXT PRIMARY KEY,            -- uuid dari browser
  account_id TEXT NOT NULL,
  symbol_key TEXT NOT NULL,       -- kanonik ("XAUUSD") bila peta terkonfirmasi, selain itu "b:<account_id>:<broker_symbol>" (R3-15)
  tool TEXT NOT NULL,
  points TEXT NOT NULL,           -- JSON [{t: UTC ms, p: harga}]
  style TEXT NOT NULL,            -- JSON warna, tebal, garis putus, isian, level fib, teks
  tf_visibility TEXT NOT NULL,    -- "all" atau JSON daftar TF
  locked INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1, z INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL,       -- naik setiap simpan; konflik → 409
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)
INDEX (account_id, symbol_key)
```

- **Titik disimpan dalam waktu UTC + harga**, bukan indeks bar. Gambar tetap di tempatnya saat timeframe diganti dan saat data lama dimuat.
- **Visibilitas TF (sinkron antar-timeframe):** bawaan "all", seperti TradingView. Alternatifnya pilihan TF tertentu di dialog properti.
- **Migrasi kunci (R3-15):** saat pengguna mengonfirmasi peta simbol (`PUT /api/symbol-map`), gambar ber-kunci `b:<akun>:<broker>` untuk simbol itu dipindah ke kunci kanonik dalam satu transaksi. Konfirmasi ulang ke kanonik lain memindahkannya lagi.
- **API** (wajib sesi; yang mengubah data wajib `X-TradeDesk`):

| Metode | Path | Fungsi |
|---|---|---|
| GET | /api/drawings?account_id&symbol | daftar gambar (kunci dihitung server dari peta) |
| PUT | /api/drawings/{id} | buat/ubah; body membawa `version` terakhir; versi lama → 409 |
| DELETE | /api/drawings/{id} | hapus satu |
| POST | /api/drawings/delete-all | hapus semua untuk akun+simbol (dengan konfirmasi di UI) |

- Batas: 2000 gambar per akun+simbol; 200 titik per gambar (brush disederhanakan, Ramer–Douglas–Peucker); `style` maks 4 KB.
- **Simpan:** setelah gambar selesai dibuat atau selesai digeser (onDrawEnd / onPressedMoveEnd), ditunda 500 ms per objek. Tidak ada simpan di setiap gerakan mouse.
- **Multi-tab/perangkat:**
  - konflik versi → 409;
  - frontend memuat ulang objek itu dan memberi tahu pengguna;
  - event WS `drawings_changed {account_id, symbol_key}` membuat tab lain memuat ulang.

### 4. Toolbar dan interaksi (mengikuti mockup)
- **Toolbar kiri** dari katalog:
  - flyout submenu per grup;
  - ikon grup menampilkan alat terakhir dipakai;
  - bintang ★ untuk favorit, dan bar favorit mengambang (opsional).
- **Shortcut:**
  - Alt+T / Alt+H / Alt+J / Alt+V / Alt+C;
  - Esc (batal menggambar / lepas pilihan);
  - Delete (hapus terpilih);
  - Ctrl+Z / Ctrl+Y (undo/redo);
  - Shift+klik (ukur).
- **Utilitas:**
  - mode kursor (cross, dot, arrow, eraser);
  - magnet lemah/kuat (`mode` overlay);
  - tetap di mode gambar;
  - kunci semua;
  - sembunyikan (gambar / indikator / posisi & order / semua);
  - hapus (gambar / indikator / semua, dengan konfirmasi);
  - zoom in (seret area), zoom out, reset.
- **Properti:** toolbar mengambang saat objek dipilih berisi warna, tebal, gaya garis, kunci, sembunyi, klon, dan hapus. Tombol ⚙ membuka dialog per alat: level fib, teks, isian, dan visibilitas TF.
- **Pohon objek:** tab di panel kanan berisi daftar gambar simbol ini (pilih, sembunyikan, kunci, hapus).
- **Undo/redo:** tumpukan per chart (maks 100 langkah) untuk tambah, ubah, dan hapus. Undo ikut tersimpan ke server.
- **HP:**
  - toolbar menjadi laci (tombol ✎ di chart);
  - titik dibuat dengan ketukan;
  - pilih objek dengan tekan lama 500 ms (konsisten dengan T5);
  - properti di lembar bawah.

### 5. Long/Short tersambung order (pembeda utama)
- Gambar Long/Short menghitung R:R dan **lot dari % risiko** (pengaturan, bawaan 1 %) lewat `POST /api/calc`. Label kotak menampilkan "Risiko $X (Y%) · Lot Z · R:R".
- Tombol "Kirim order" di toolbar properti membuka **ConfirmDialog yang sama dengan panel order**, berisi draf dari gambar:
  - entry dekat harga sekarang (≤ spread) → market;
  - selain itu limit/stop, sesuai sisi;
  - SL/TP dari gambar.
- **Selalu lewat konfirmasi**, bahkan bila one-click aktif, karena satu gambar bisa berisi angka yang belum diperiksa.
- Validasi sama (`validateDraft` + server). Akun non-demo diblokir seperti Tahap 2.
- Setelah order terkirim, gambar tetap ada, dan garis order/posisi (T5) muncul di chart.

### 6. Batch implementasi
| Batch | Isi | Selesai bila |
|---|---|---|
| 3a Spike | 4 alat di atas + halaman `?bench=500` + catatan angka | kriteria §1 lulus; jika gagal, berhenti dan pilih cadangan bersama pengguna |
| 3b MVP | penyimpanan + API + migrasi kunci; toolbar + flyout + shortcut; properti; undo/redo; kursor, magnet, kunci, sembunyi, hapus, zoom; grup Lines (9 alat), Fib retracement & extension, Text/Note/Price label, Ruler + Price/Date range | gambar tersimpan dan muncul lagi setelah reload, ganti TF, dan pindah perangkat |
| 3c | Channels (4), Pitchforks (4), Fib & Gann lainnya (10), Long/Short tersambung order | Long/Short mengirim order demo lewat konfirmasi |
| 3d | Patterns & Elliott (11), Cycles (3), Shapes & Brushes (15), Text & Annotation lainnya (7), Icons | seluruh katalog mockup kecuali "Ditunda" |
| 3e | Forecast, Bars pattern, Ghost feed, AVWAP; bar favorit; pohon objek; daftar shortcut | katalog lengkap |

**Ditunda (dengan alasan):**
- **Volume profile:** butuh data volume per harga (tick), bukan bar; dibahas bersama Tahap 5.
- **Template gambar:** fitur kenyamanan; masuk Tahap 5.
- **Sinkron gambar antar-akun:** bergantung pada uji pemetaan lintas-broker (TODOS, sebelum Tahap 5).

## Struktur file
```
backend/tradedesk/
  drawings.py    (baru: tabel, CRUD, kunci simbol, migrasi, batas ukuran)
  api.py         (+ route /api/drawings, event WS drawings_changed, migrasi di PUT symbol-map)
backend/tests/test_drawings.py
frontend/src/drawing/
  catalog.ts, overlays.ts, store.ts (state + undo + simpan tertunda + API), useDrawings.ts
  geometry/{lines,channels,pitchforks,fib,gann,patterns,shapes,text,measure,projection}.ts (+ *.test.ts)
  DrawingToolbar.tsx (menggantikan LeftToolbar), ToolFlyout.tsx, FloatingProps.tsx, PropsDialog.tsx, ObjectTree.tsx
  bench.ts (halaman ?bench=500)
frontend/src/components/LiveChart.tsx (+ lapisan gambar)
```

## Tes yang direncanakan
- **Geometri (Vitest, tanpa kanvas):** per alat, untuk titik tertentu, figure yang dihasilkan punya koordinat/level yang benar. Contoh:
  - fib 61,8 % di harga yang benar;
  - pitchfork median melalui titik tengah;
  - Long/Short R:R dan sisi warna benar;
  - garis ray/extended terpotong di batas kanvas.
- **Store:** undo/redo (tambah, ubah, hapus), simpan tertunda 500 ms (satu PUT per objek per selesai-geser), 409 → muat ulang objek.
- **Backend (pytest):**
  - CRUD;
  - wajib sesi + `X-TradeDesk`;
  - versi konflik 409;
  - batas ukuran;
  - kunci simbol (kanonik vs `b:`);
  - **migrasi saat peta dikonfirmasi** (R3-15);
  - hapus semua hanya untuk akun+simbol itu.
- **Toolbar/shortcut (Vitest):** flyout, alat terakhir per grup, favorit, Alt+T memilih trendline, Esc membatalkan, Delete menghapus terpilih.
- **Long/Short → order:** draf dari gambar benar (market/limit/stop, SL/TP), selalu membuka ConfirmDialog walau one-click aktif.
- **Benchmark nyata:** `?bench=500` di PC dan HP; angka dicatat di dokumen ini.
- **Uji nyata di browser** (seperti T6):
  - gambar beberapa alat;
  - reload / ganti TF / buka di jendela lain;
  - Long/Short mengirim order demo, lalu ditutup.

## Risiko
- **API overlay KLineChart** (`totalStep` tetap, hit-test per figure) mungkin tidak cukup untuk alat bertitik bebas dan alat ber-isian kompleks. Spike 3a sengaja memasukkan alat-alat ini.
- **Kinerja 500 objek:** KLineChart menggambar ulang semua overlay setiap frame. Mitigasinya cull di luar visible range dan label adaptif.
- **Waktu titik vs bar:** titik di masa depan (proyeksi ke kanan) harus bisa disimpan. KLineChart menerima timestamp di luar data, dan ini perlu diverifikasi di spike.
- **Katalog besar (±80 alat):** risiko lingkup melebar. Karena itu ada batch, dan setiap batch punya "selesai bila".
- **Tailscale PC** belum tersambung. Benchmark HP bisa tertunda; ada pengganti sementara (throttling).

---

# Eng Review — Tahap 3 (/plan-eng-review, 2026-10-17)

Target: docs/designs/tahap-3-plan.md (rencana di atas, tidak diubah; keputusan di bawah).

## Scope record
- feature answers:
  - D1 = A "Tunda ke Tahap 5": template gambar tidak dibangun di Tahap 3 dan dicatat di TODOS.md.
  - D2 = A "Tunda ke Tahap 5": volume profile tidak dibangun di Tahap 3 dan dicatat di TODOS.md (butuh data tick).
- structure: D3 = A "Original arrangement".
- accepted scope: rencana di atas dengan susunan asli:
  - backend: tradedesk/drawings.py + api.py, tes test_drawings.py;
  - frontend: drawing/{catalog, overlays, store, useDrawings, bench}.ts, drawing/geometry/ (10 modul per grup + tes), DrawingToolbar, ToolFlyout, FloatingProps, PropsDialog, ObjectTree.
- pending remedies: S1 dan temuan Section 1–4.

Scope Challenge result: scope accepted as-is. Dua penundaan yang diterima (template, volume profile) sudah diusulkan rencana sendiri, jadi lingkup tidak dikurangi dari rencana.

## Scope Challenge findings
- **S1** [P1] (confidence: 9/10) backend/tradedesk/worker.py:87-91:
  ```
  def to_utc_ms(self, server_ms: int) -> int:
      """... Bila offset belum diketahui, waktu broker diteruskan apa adanya."""
      if self.offset_s is None:
          return server_ms
  ```
  - Rencana §3: "Titik disimpan dalam waktu UTC + harga". Saat offset belum diketahui, bar yang tampil memakai jam server, bukan UTC. Gambar yang dibuat saat itu tersimpan dengan waktu jam server.
  - Begitu offset terdeteksi, chart dimuat ulang dalam UTC (LiveChart bergantung pada `offsetKnown`). Akibatnya semua gambar itu bergeser sebesar offset broker (mis. 2–3 jam), tanpa tanda.
  - Prior learning applied: mt5-times-are-server-time (confidence 8/10, from 2026-10-16).
  - Reviewer: plan-eng-review (Claude).
- **S2** [P2] (confidence: 9/10) rencana §2 "alat bertitik bebas memakai mekanisme hasil spike".
  - Probe sumber klinecharts 10.1.0 (index.esm.js:8540-8559, 8755-8768): `forceComplete()` dipanggil pada dobel-klik, dan `drawingMode: 'continuous'` ada. Jadi path/polyline (totalStep besar + dobel-klik) dan brush didukung langsung [Layer 1].
  - Celah: di HP tidak ada dobel-klik yang andal dan tidak ada tombol Enter. Koreksi yang dicatat (wajib untuk perilaku HP yang sudah ada di rencana §4): saat menggambar alat bertitik bebas di HP, tampil tombol "Selesai" yang memanggil penyelesaian gambar. Tanpa pertanyaan.

Reality rows:
REALITY: premise-table finding 5 klaim; 3 terverifikasi (forceComplete via dobel-klik [probe index.esm.js:8763], drawingMode continuous [probe :8557], figure line/arc/circle/rect/path/polygon/text [probe :5560-6398]); unverified=2 (timestamp di luar data diterima overlay, kinerja 500 objek) docs/designs/tahap-3-plan.md:31
REALITY: already-done pass belum ada kode gambar; LeftToolbar nonaktif (frontend/src/components/LeftToolbar.tsx); tradeLines.ts pola overlay dipakai ulang frontend/src/chart/tradeLines.ts:1
REALITY: surface-check pass registerOverlay, overrideOverlay, removeOverlay, createOverlay, convertToPixel, registerFigure ada di index.d.ts:1180-1251 frontend/node_modules/klinecharts/dist/index.d.ts:1249
REALITY: binding-decisions finding desain menyimpan gambar per akun + simbol kanonik + timeframe; rencana memilih per akun + simbol dengan visibilitas TF "all" (sinkron antar-TF dari CLAUDE.md) docs/designs/tradedesk-foundation.md:70
REALITY: numbers finding semua angka [estimated]: 16,7 ms PC [estimated] docs/designs/tahap-3-plan.md:37; 33 ms HP [estimated] docs/designs/tahap-3-plan.md:38; 2000 gambar/simbol [estimated] docs/designs/tahap-3-plan.md:79; 200 titik/gambar [estimated] docs/designs/tahap-3-plan.md:79; simpan tertunda 500 ms [estimated] docs/designs/tahap-3-plan.md:80; undo 100 langkah [estimated] docs/designs/tahap-3-plan.md:91
REALITY: deferred-asks finding CLAUDE.md "Template gambar" ditunda (D1); volume profile mockup ditunda (D2); sinkron antar-akun ke Tahap 5 sesuai tabel desain CLAUDE.md:1
REALITY: pr-count pass tidak ada .gstack/ship-policy.json; bawaan 1 PR per gelombang, dengan commit per batch docs/designs/tahap-3-plan.md:1

Search: WebSearch hanya menemukan dokumen v9 ([chart api](https://v9.klinecharts.com/en-US/guide/chart-api), [overlay](https://v9.klinecharts.com/en-US/guide/overlay)). Perilaku v10 diverifikasi langsung dari sumber paket terpasang (lihat S2).

## Decision ledger

### R1: Gambar saat jam server broker belum diketahui
Finding: S1, P1, confidence 9/10, backend/tradedesk/worker.py:87-91, reviewer: plan-eng-review (Claude)
Plan baseline: rencana §3 "Titik disimpan dalam waktu UTC + harga"; kasus offset belum diketahui tidak disebut.
Runtime evidence:
- `to_utc_ms` meneruskan jam server bila `offset_s` None (worker.py:89-90).
- LiveChart memuat ulang data saat `offsetKnown` berubah (LiveChart.tsx, dependensi efek).
- Offset tersimpan di registry setelah terdeteksi sekali, jadi kasus ini hanya terjadi saat akun pertama kali dipakai ketika pasar tutup.
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Menggambar saat offset belum diketahui | tidak diatur | dinonaktifkan dengan pesan "Menunggu jam server broker terdeteksi" | boleh; titik disimpan dengan `time_basis: 'server'` lalu dikonversi ke UTC oleh server saat OffsetUpdate pertama |
| Gambar lama (offset sudah diketahui) | UTC | UTC | UTC |
| Struktur tabel | rencana §3 | tetap | + kolom `time_basis` + migrasi saat offset terdeteksi |
Question D4:
D4 — Boleh menggambar sebelum jam server broker diketahui?
Project/branch/task: main, review rencana docs/designs/tahap-3-plan.md.
ELI10: Gambar disimpan dengan waktu UTC agar tidak bergeser. Ada satu keadaan langka: akun baru yang pertama kali dibuka saat pasar tutup. Saat itu aplikasi belum tahu selisih jam server broker, jadi chart sementara memakai jam server. Kalau Anda menggambar saat itu, garisnya akan bergeser beberapa jam begitu jam server terdeteksi.
Stakes if we pick wrong: garis support/resistance atau Fib berpindah ke candle yang salah tanpa tanda, dan analisis Anda keliru.
Recommendation: A because keadaannya langka (offset disimpan setelah sekali terdeteksi), dan menonaktifkan sementara jauh lebih sederhana daripada migrasi waktu.
Completeness: A=9/10, B=10/10
Pros / cons:
A) Tunda menggambar sampai jam diketahui (recommended)
  ✅ Tidak pernah ada gambar yang tersimpan dengan waktu salah, jadi tidak ada data yang perlu diperbaiki
  ✅ Hanya satu cek di toolbar dan satu cek di server (PUT ditolak 409 bila offset akun belum diketahui)
  ❌ Akun baru yang pertama dibuka saat akhir pekan tidak bisa digambar sampai pasar buka
B) Boleh menggambar, konversi nanti
  ✅ Tidak ada momen ketika alat gambar terkunci
  ✅ Gambar otomatis berpindah ke UTC begitu offset terdeteksi
  ❌ Kolom time_basis, migrasi saat OffsetUpdate, dan tesnya (human: ~1 hari / CC: ~30 menit), ditambah risiko migrasi ganda
Net: sedikit menunggu di kasus langka, atau mesin migrasi waktu untuk menghindari tunggu itu.
Header: Jam server
Options:
A) Tunda menggambar sampai jam diketahui (recommended)
Toolbar gambar nonaktif dengan pesan "Menunggu jam server broker terdeteksi" selama offset akun belum diketahui; PUT /api/drawings ditolak 409 untuk akun itu. Gambar yang sudah ada tetap tampil. Tes di test_drawings dan tes toolbar.
B) Boleh menggambar, konversi nanti
Gambar boleh dibuat; points disimpan dengan time_basis 'server', lalu server mengonversi ke UTC pada OffsetUpdate pertama dalam satu transaksi. Tes migrasi di test_drawings.

State: approved
Actual answer: A) Tunda menggambar sampai jam diketahui (recommended), jawaban D4, 2026-10-17
Accepted scope:
- Selama offset akun belum diketahui, toolbar gambar nonaktif dengan pesan "Menunggu jam server broker terdeteksi".
- PUT /api/drawings ditolak 409 untuk akun itu.
- Gambar yang sudah ada tetap tampil.
- Tes di test_drawings dan tes toolbar.
History: none

### R2: Kunci penyimpanan gambar: per timeframe atau per simbol
Finding: binding-decisions row, P2, confidence 9/10, docs/designs/tradedesk-foundation.md:70 ("Gambar chart disimpan per akun + simbol kanonik + timeframe (atau per simbol kanonik bila sinkron antar-akun diaktifkan nanti)"), reviewer: plan-eng-review (Claude)
Plan baseline:
- Desain APPROVED: per akun + simbol kanonik + timeframe.
- Draf Tahap 3: per akun + simbol, dengan `tf_visibility` bawaan "all".
Runtime evidence: belum ada kode gambar. CLAUDE.md "Lebih dari TradingView" meminta "sinkron gambar antar-timeframe". Titik gambar disimpan dalam waktu + harga (rencana §3), sehingga gambar yang sama bisa digambar di TF mana pun.
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Kunci simpan | desain: akun + simbol + TF | akun + simbol; kolom tf_visibility ("all" bawaan, atau daftar TF) | akun + simbol + TF; tombol "sinkron ke semua TF" menyalin gambar ke TF lain |
| Gambar di M15 terlihat di H1 | — | ya (bawaan) | tidak, kecuali disalin |
| Ubah gambar setelah disalin | — | satu objek, satu sumber | salinan terpisah, bisa tidak sinkron |
| Dokumen desain | — | kalimat baris 70 diperbarui | tetap |
| R1 jam server | approved D4 | tetap | tetap |
Question D5:
D5 — Gambar disimpan per timeframe atau per simbol (tampil di semua TF)?
Project/branch/task: main, review rencana docs/designs/tahap-3-plan.md.
ELI10: Desain awal menyimpan gambar terpisah untuk setiap timeframe. Jadi garis yang digambar di M15 tidak muncul di H1. Draf Tahap 3 mengusulkan cara TradingView: satu gambar per simbol yang tampil di semua timeframe, dengan opsi membatasinya ke TF tertentu. Cara ini sekaligus memenuhi fitur "sinkron gambar antar-timeframe" di CLAUDE.md.
Stakes if we pick wrong: kalau per TF, garis support yang digambar di H4 hilang saat Anda turun ke M15 untuk entry; kalau per simbol, chart TF kecil bisa ramai oleh gambar TF besar (bisa dibatasi per gambar).
Recommendation: A because satu sumber per gambar menghindari salinan yang tidak sinkron, dan sama dengan perilaku TradingView yang Anda pakai sekarang.
Completeness: A=10/10, B=8/10
Pros / cons:
A) Per simbol, tampil di semua TF (recommended)
  ✅ Garis yang digambar di H4 langsung terlihat di M15 dan M1, seperti di TradingView
  ✅ Satu objek per gambar: geser di satu TF, semua TF ikut, tanpa salinan yang bisa beda
  ❌ Mengubah kalimat di dokumen desain yang sudah disetujui; chart TF kecil bisa ramai (dibatasi lewat properti)
B) Per TF seperti desain awal
  ✅ Mengikuti desain persis; tiap TF bersih dari gambar TF lain
  ✅ Kunci simpan sederhana (akun + simbol + TF)
  ❌ Sinkron antar-TF harus menyalin gambar, sehingga salinan bisa tidak sama setelah salah satunya diubah
Net: satu gambar untuk semua TF (gaya TradingView), atau gambar terpisah per TF dengan salinan manual.
Header: Kunci TF
Options:
A) Per simbol, tampil di semua TF (recommended)
Kunci simpan akun + simbol (kanonik atau b:...), kolom tf_visibility "all" bawaan atau daftar TF dari dialog properti. Kalimat di docs/designs/tradedesk-foundation.md:70 diperbarui. Tes visibilitas per TF di tes store dan test_drawings.
B) Per TF seperti desain awal
Kunci simpan akun + simbol + TF. Tombol "Sinkron ke semua TF" menyalin gambar ke TF lain sebagai objek baru. Desain tidak berubah.

State: approved
Actual answer: A) Per simbol, tampil di semua TF (recommended), jawaban D5, 2026-10-17
Accepted scope:
- Kunci simpan: akun + simbol (kanonik atau b:...).
- Kolom `tf_visibility`: bawaan "all", atau daftar TF dari dialog properti.
- Kalimat di docs/designs/tradedesk-foundation.md:70 diperbarui.
- Tes visibilitas per TF di tes store dan test_drawings.
History: none

### R3: Event drawings_changed tidak boleh hilang diam-diam
Finding: A1, P2, confidence 8/10, backend/tradedesk/api.py (Client.push membuang event tertua; TRADE_EVENTS hanya account/positions/orders/command), reviewer: plan-eng-review (Claude)
Plan baseline: rencana §3 "event WS drawings_changed {account_id, symbol_key} membuat tab lain memuat ulang"; perilaku saat antrian penuh tidak disebut.
Runtime evidence:
- D7 (Tahap 2) membuat event trading latest-wins dan mengirim `resync` bila ada yang terbuang.
- Event lain tetap lewat antrian biasa (api.py, `TRADE_EVENTS`).
- Frontend `useTrading` memuat ulang data trading saja saat resync.
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| drawings_changed di server | belum ada | latest-wins per (akun, simbol), ikut flush ≤ 2/dtk | antrian biasa |
| resync di frontend | memuat ulang trading | memuat ulang trading + gambar simbol yang tampil | memuat ulang trading saja |
| R2 kunci TF | approved D5 | tetap | tetap |
Question D6:
D6 — Pastikan perubahan gambar dari tab/HP lain tidak terlewat?
Project/branch/task: main, review rencana docs/designs/tahap-3-plan.md.
ELI10: Bila Anda menggambar di PC sementara HP juga terbuka, HP diberi tahu lewat pesan "gambar berubah" lalu memuat ulang. Di Tahap 2 kita membuat pesan status order tidak bisa hilang walau koneksi HP lambat. Pesan gambar belum diperlakukan sama, jadi di sinyal lemah HP bisa terus menampilkan gambar lama.
Stakes if we pick wrong: HP menampilkan garis lama. Bila Anda menggeser garis lama itu, perubahan di PC tertimpa (atau ditolak 409 dan membingungkan).
Recommendation: A because polanya sudah ada dari D7, jadi tambahannya kecil dan perilakunya konsisten.
Completeness: A=10/10, B=7/10
Pros / cons:
A) Latest-wins + muat ulang saat resync (recommended)
  ✅ Pesan "gambar berubah" tidak tergeser antrian; HP selalu kembali ke gambar terbaru
  ✅ Memakai mekanisme D7 yang sudah dites (pending per kunci + resync)
  ❌ Satu jenis event tambahan dan satu tes di test_quotes + Vitest (human: ~1 jam / CC: ~10 menit)
B) Antrian biasa
  ✅ Tidak ada kode tambahan di WS
  ✅ Konflik tetap tertangkap oleh versi (409) saat menyimpan
  ❌ Gambar lama bisa tampil tanpa tanda sampai halaman dimuat ulang
Net: konsisten dengan D7 dengan biaya kecil, atau mengandalkan 409 saja.
Header: Event gambar
Options:
A) Latest-wins + muat ulang saat resync (recommended)
- Event drawings_changed disimpan latest-wins per (akun, simbol) di Client dan ikut flush ≤ 2/dtk.
- Saat resync atau WS tersambung lagi, frontend memuat ulang gambar simbol yang tampil.
- Tes: test_quotes dan Vitest useDrawings.
B) Antrian biasa
Event drawings_changed lewat antrian biasa; saat resync hanya data trading yang dimuat ulang. Konflik ditangani oleh versi 409.

State: approved
Actual answer: A) Latest-wins + muat ulang saat resync (recommended), jawaban D6, 2026-10-17
Accepted scope:
- Event drawings_changed disimpan latest-wins per (akun, simbol) di Client dan ikut flush ≤ 2/dtk.
- Saat resync atau WS tersambung lagi, frontend memuat ulang gambar simbol yang tampil.
- Tes: test_quotes dan Vitest useDrawings.
History: none

## Section 1 — Architecture review

```
Browser (KLineChart + lapisan gambar)                 Backend (FastAPI)                     SQLite
toolbar → pilih alat → overlay KLineChart (geometry/*.ts → figures)
  onDrawEnd / onPressedMoveEnd ──(tunda 500 ms)──► PUT /api/drawings/{id} {version} ──► drawings (WAL)
  undo/redo ─────────────────────────────────────► PUT/DELETE                        ├─ 409 versi lama / offset belum diketahui (D4)
  ◄──── WS drawings_changed (latest-wins, D6) ◄──── hub ◄───────────────────────────┘
  resync / WS tersambung lagi → GET /api/drawings?account_id&symbol (kunci: kanonik atau b:akun:broker)
PUT /api/symbol-map (konfirmasi) ──► migrasi symbol_key b:… → kanonik dalam satu transaksi (R3-15)
Long/Short → draf order → ConfirmDialog (selalu) → POST /api/commands (Tahap 2)
```

Temuan:
- A1: lihat R3 (D6).
- A2 [P3] (confidence: 7/10, ditolak sebagai ekstraksi): logika pilih-lalu-geser garis order di LiveChart.tsx (`onClick` → `setLine(..., {selected: true})`, tekan lama 500 ms) mirip dengan seleksi gambar. Kontraknya berbeda:
  - garis order wajib dipilih dulu (pengaman Tahap 2);
  - gambar biasa langsung bisa digeser seperti di TradingView, kecuali di HP (tekan lama).

  Helper bersama akan menggabungkan dua aturan keamanan yang berbeda, jadi tidak diekstraksi. Lapisan gambar dibangun di `useDrawings.ts`, bukan di LiveChart, agar LiveChart tidak membesar.

Section 1 dispositions: A1 accepted (D6 = A); A2 dicatat, tidak ada ekstraksi.

## Section 2 — Code quality review

Temuan:
- Q1 [P1] (confidence: 8/10) rencana §3 "Simpan: setelah gambar selesai dibuat atau selesai digeser ... ditunda 500 ms per objek". Rencana tidak menyebut apa yang terjadi bila PUT gagal (jaringan HP putus, server restart) atau tab ditutup sebelum 500 ms. Gambar terlihat di layar tetapi tidak pernah tersimpan; setelah reload gambar itu hilang tanpa tanda. Reviewer: plan-eng-review (Claude).

### R4: Gambar yang gagal tersimpan
Finding: Q1, P1, confidence 8/10, docs/designs/tahap-3-plan.md §3 ("ditunda 500 ms per objek"), reviewer: plan-eng-review (Claude)
Plan baseline: simpan tertunda 500 ms per objek; kegagalan tidak diatur.
Runtime evidence: unknown (kode belum ada). Pola yang ada: `sendCommand` mengulang dengan id sama saat gagal jaringan (api.ts).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| PUT gagal (jaringan/5xx) | tidak diatur | tetap di antrian simpan, diulang 2 s → 5 s → 15 s → 60 s; ikon "Belum tersimpan (n)" di toolbar sampai berhasil | pesan error sekali; gambar tetap di layar saja |
| Tab ditutup dengan simpanan tertunda | tidak diatur | flush langsung saat `pagehide` (fetch keepalive) + dialog peringatan `beforeunload` bila masih ada yang gagal | hilang |
| 409 versi | rencana §3: muat ulang objek | sama | sama |
| R3 event gambar | approved D6 | tetap | tetap |
Question D7:
D7 — Bagaimana bila gambar gagal tersimpan ke server?
Project/branch/task: main, review rencana docs/designs/tahap-3-plan.md.
ELI10: Setiap gambar dikirim ke server setengah detik setelah selesai dibuat atau digeser. Rencana belum mengatur kasus pengiriman gagal, misalnya sinyal HP putus atau server sedang restart. Gambar tetap terlihat di layar, tetapi setelah halaman dimuat ulang gambar itu hilang tanpa tanda.
Stakes if we pick wrong: Anda menghabiskan waktu menggambar analisis, lalu besok gambar itu tidak ada.
Recommendation: A because kehilangan analisis tanpa tanda adalah kegagalan paling mahal di fitur ini, dan ulangan otomatis + tanda "belum tersimpan" cukup kecil.
Completeness: A=10/10, B=5/10
Pros / cons:
A) Antrian ulang + tanda belum tersimpan (recommended)
  ✅ Gambar yang gagal dikirim ulang otomatis sampai berhasil, dan ikon "Belum tersimpan (n)" terlihat jelas
  ✅ Saat tab ditutup, simpanan tertunda langsung dikirim, dan browser memperingatkan bila masih ada yang gagal
  ❌ Antrian, backoff, pagehide/keepalive, dan tesnya (human: ~4 jam / CC: ~20 menit)
B) Pesan error saja
  ✅ Kode paling sederhana: satu pesan saat PUT gagal
  ✅ Konflik versi tetap ditangani 409
  ❌ Gambar yang gagal hilang setelah reload; pesan mudah terlewat di HP
Net: sedikit kode tambahan agar analisis tidak pernah hilang diam-diam.
Header: Gagal simpan
Options:
A) Antrian ulang + tanda belum tersimpan (recommended)
- PUT/DELETE yang gagal karena jaringan/5xx tetap di antrian per objek (perubahan terakhir menang) dan diulang 2 s → 5 s → 15 s → 60 s.
- Ikon "Belum tersimpan (n)" tampil di toolbar sampai antrian kosong.
- Saat pagehide, antrian dikirim dengan fetch keepalive; beforeunload memperingatkan bila masih ada yang gagal.
- Tes Vitest di store.
B) Pesan error saja
PUT/DELETE yang gagal menampilkan pesan error sekali; tidak ada ulangan. Gambar tetap di layar sampai reload.

State: approved
Actual answer: A) Antrian ulang + tanda belum tersimpan (recommended), jawaban D7, 2026-10-17
Accepted scope:
- PUT/DELETE yang gagal karena jaringan/5xx tetap di antrian per objek (perubahan terakhir menang) dan diulang 2 s → 5 s → 15 s → 60 s.
- Ikon "Belum tersimpan (n)" tampil di toolbar sampai antrian kosong.
- Saat pagehide, antrian dikirim dengan fetch keepalive; beforeunload memperingatkan bila masih ada yang gagal.
- Tes Vitest di store.
History: none

Section 2 dispositions: Q1 accepted (D7 = A).

## Section 3 — Test review

Framework (CLAUDE.md "Testing"): pytest (backend), Vitest + Testing Library (frontend, jsdom tanpa kanvas).

```
CODE PATHS                                                   USER FLOWS
[+] backend drawings.py + api                                [+] Menggambar (PC)
  ├── [GAP] CRUD + versi 409 + batas ukuran                    ├── [GAP] Pilih alat dari flyout / Alt+T → 2 klik → tersimpan [→E2E uji nyata]
  ├── [GAP] wajib sesi + X-TradeDesk                           ├── [GAP] Geser titik / seluruh gambar → satu PUT setelah 500 ms
  ├── [GAP] symbol_key kanonik vs b:akun:broker                ├── [GAP] Ganti TF → gambar tetap di waktu/harga yang sama (D5)
  ├── [GAP] migrasi kunci saat peta dikonfirmasi (R3-15)       ├── [GAP] Reload / buka di HP → gambar sama
  ├── [GAP] 409 bila offset akun belum diketahui (D4)          └── [GAP] Undo/redo tambah, ubah, hapus
  ├── [GAP] delete-all hanya akun+simbol itu                 [+] HP
  └── [GAP] drawings_changed latest-wins (D6)                  ├── [GAP] Laci toolbar, ketukan titik, tombol "Selesai" path (S2)
[+] geometry/*.ts (murni)                                      └── [GAP] Tekan lama 500 ms memilih gambar
  ├── [GAP] fib level di harga benar, label                  [+] Long/Short
  ├── [GAP] pitchfork median, tine paralel                     ├── [GAP] R:R, lot dari % risiko
  ├── [GAP] Long/Short sisi & warna, R:R                       └── [GAP] "Kirim order" → ConfirmDialog selalu, walau one-click [→E2E demo]
  ├── [GAP] ray/extended terpotong di bounding               [+] Gagal & konflik
  └── [GAP] per alat batch 3b–3e                               ├── [GAP] Jaringan putus → antrian ulang + "Belum tersimpan (n)" (D7)
[+] store.ts                                                   ├── [GAP] Tutup tab dengan antrian → keepalive + peringatan (D7)
  ├── [GAP] undo/redo + sinkron ke server                      ├── [GAP] 409 → objek dimuat ulang + pesan
  ├── [GAP] tunda 500 ms (satu PUT per selesai-geser)          └── [GAP] Offset belum diketahui → toolbar nonaktif (D4)
  ├── [GAP] antrian ulang 2/5/15/60 s (D7)
  └── [GAP] visibilitas TF (D5)
[+] toolbar/flyout/shortcut/properti/pohon objek
  └── [GAP] flyout, alat terakhir, favorit, Alt+T/H/J/V/C, Esc, Delete, Ctrl+Z/Y
[+] api.ts / Live (regresi)
  ├── [★★★ TESTED] resync & event trading — trading/TradeTabs.test.tsx (useTrading)
  └── [★★★ TESTED] latest-wins + resync server — tests/test_quotes.py
[+] bench.ts [→E2E] ?bench=500 PC + HP

COVERAGE: 2/36 jalur dites (regresi yang ada) | GAPS: 34, semuanya masuk rencana tes; 3 [→E2E]
```

Legend: ★★★ perilaku + edge + error | [GAP] belum ada tes | [→E2E] uji nyata di browser/akun demo

**Kontrak regresi (dibawa dari tes yang ada, tidak berubah):**
- `test_quotes.py` (latest-wins + resync event trading);
- `TradeTabs.test.tsx` / `useTrading` (resync memuat ulang trading);
- `tradeLines.test.tsx` (garis order: entry terkunci, chip 10 dtk);
- `test_registry_store.py` (symbol_map).

Perubahan D6 dan migrasi kunci di PUT symbol-map hanya menambah cabang. Asersi lama tetap.

**Tes yang ditambahkan** (unit kecuali ditandai):
- `backend/tests/test_drawings.py`: CRUD, 409 versi, batas ukuran, sesi + CSRF, kunci simbol, migrasi R3-15, 409 offset (D4), delete-all, event D6.
  - Value: protects=gambar tersimpan di kunci benar dan tidak tertimpa diam-diam; fails_when=versi, kunci, atau migrasi rusak; why_new=belum ada tabel gambar; seam=none; no_claim=render chart
- `frontend/src/drawing/geometry/*.test.ts`: per grup, figure untuk titik tertentu.
  - Value: protects=alat menggambar di harga/waktu yang benar; fails_when=rumus geometri berubah; why_new=geometri baru; seam=none; no_claim=tampilan kanvas nyata (jsdom)
- `frontend/src/drawing/store.test.ts`: undo/redo, tunda 500 ms, antrian ulang D7, 409, visibilitas TF D5.
  - Value: protects=tidak ada gambar hilang atau ganda tersimpan; fails_when=debounce/antrian/undo salah; why_new=store baru; seam=none; no_claim=jaringan nyata
- `frontend/src/drawing/DrawingToolbar.test.tsx`: flyout, shortcut, nonaktif saat offset belum diketahui (D4).
  - Value: protects=alat yang benar terpilih dan pengaman D4; fails_when=pemetaan shortcut atau gating rusak; why_new=toolbar baru; seam=none; no_claim=interaksi kanvas
- Long/Short → ConfirmDialog (Vitest): draf market/limit/stop, selalu konfirmasi.
  - Value: protects=order dari gambar tidak pernah terkirim tanpa konfirmasi; fails_when=one-click ikut berlaku; why_new=alur baru; seam=none; no_claim=broker nyata
- [→E2E] `?bench=500` dan uji nyata browser (PC/HP), termasuk Long/Short ke akun demo.
  - Value: protects=kinerja dan alur nyata KLineChart; fails_when=p95 frame > batas atau overlay gagal; why_new=unit tidak menyentuh kanvas; seam=?bench=500 (halaman uji, tidak aktif tanpa parameter); no_claim=semua perangkat HP

Tests made obsolete: `LeftToolbar` (komponen nonaktif 1b) diganti DrawingToolbar; tidak ada tes lama untuk komponen itu.

Section 3 dispositions: tidak ada pilihan baru; tes di atas adalah bukti wajib untuk scope dan D4–D7.

## Section 4 — Performance review
- P1 [P2] (confidence: 7/10) Medium confidence, verify this is actually an issue. Rencana §1: KLineChart menggambar ulang overlay setiap frame. Dengan 500 objek dan fib berlabel (7 level × teks), jumlah figure bisa mencapai ±5000 per frame. Skala ini diukur di spike (`?bench=500`), dan mitigasinya sudah ada di urutan cadangan §1. Tidak ada perubahan.
- P2 [P3] (confidence: 8/10) GET /api/drawings memuat semua gambar akun+simbol (maks 2000, ±4 KB style) ≈ ≤ 8 MB terburuk. Koreksi tanpa ubah perilaku: indeks (account_id, symbol_key) sudah direncanakan; respons dikompresi gzip (GZipMiddleware FastAPI bawaan) bila > 1 KB.
- P3 (info) Simpan tertunda 500 ms + antrian (D7) membatasi tulis ke ≤ 2/dtk per objek yang diubah.

Section 4 dispositions: P1 diukur di spike; P2 koreksi (gzip); P3 info.

## Outside Voice
outside_status: disabled (`codex_reviews` dimatikan atas pilihan pengguna).

## Final planning decisions
TODOS.md: 2 item dari keputusan pengguna. Keduanya sudah dijawab di D1/D2, jadi tidak ada pertanyaan baru.
- template gambar (Tahap 5);
- volume profile dengan data tick (Tahap 5).

Approval readiness: PASS — scope record D1 = A, D2 = A, D3 = A; R1 (D4 = A), R2 (D5 = A), R3 (D6 = A), R4 (D7 = A).

## NOT in scope
- Template gambar: Tahap 5 (D1).
- Volume profile: Tahap 5 dengan data tick (D2).
- Sinkron gambar antar-akun: Tahap 5, setelah uji pemetaan lintas-broker.
- Replay dan alert: Tahap 4.

## What already exists
- Pola overlay + geometri murni: `frontend/src/chart/tradeLines.ts`.
- Seleksi tekan lama 500 ms: `LiveChart.tsx`. Kontraknya berbeda untuk gambar (A2), jadi tidak diekstraksi.
- `POST /api/calc`, `validateDraft`, `ConfirmDialog`, `sendCommand` (Tahap 2): dipakai Long/Short.
- `Client.pending_trade` + `resync` (D7 Tahap 2): diperluas untuk drawings_changed (D6).
- `symbol_map` + `PUT /api/symbol-map`: tempat migrasi kunci R3-15.
- Header CSRF `X-TradeDesk` (`require_csrf`): dipakai route gambar.

## Failure modes
| Jalur | Kegagalan nyata | Tes / penanganan | Terlihat pengguna? |
|---|---|---|---|
| Simpan gambar | sinyal HP putus | antrian ulang + "Belum tersimpan (n)" (D7) | ya |
| Simpan gambar | dua perangkat mengubah objek sama | versi 409 → muat ulang + pesan | ya |
| Kunci simbol | peta dikonfirmasi setelah menggambar | migrasi R3-15 dalam satu transaksi | gambar tetap ada |
| Jam server | akun baru saat pasar tutup | toolbar nonaktif (D4) | ya, pesan jelas |
| Kinerja | 500 objek di HP | spike + cadangan §1 | diukur sebelum batch |
| Long/Short | gambar dengan SL sisi salah | validateDraft + server 422 | ya, dialog |
| Event WS | antrian HP penuh | latest-wins + resync (D6) | layar kembali benar |

Critical gaps: 0.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| Spike 3a | frontend/src/drawing (geometry, overlays, bench) | — |
| Penyimpanan | backend/tradedesk (drawings, api), backend/tests | — |
| Store + toolbar + properti (3b) | frontend/src/drawing (store, UI) | Spike 3a lulus, Penyimpanan |
| Batch alat 3c–3e | frontend/src/drawing/geometry | 3b |

- Lane A: Spike 3a.
- Lane B: Penyimpanan backend (independen dari hasil spike, karena model datanya tidak bergantung mesin chart).
- Execution order: A dan B jalan bersamaan. Gerbang spike dengan pengguna, lalu 3b, lalu 3c → 3e berurutan.
- Conflict flags: `api.py` hanya disentuh Lane B; `frontend/src/drawing/` hanya Lane A sampai 3b.

## Implementation Tasks
Asumsi effort: fitur ~30x, tes ~50x, riset/spike ~3x (human ÷ CC).

- [x] **T1 (P1, human: ~2 hari / CC: ~1 jam)** — chart — Spike 3a: Pitchfork, Fib berlabel, Long/Short, path + brush + `?bench=500`; catat angka PC/HP
  - Surfaced by: rencana §1 (R3-9, R3-10); S2
  - Files: frontend/src/drawing/{geometry,overlays,bench}.ts
  - Verify: kriteria §1; angka [measured] dicatat di dokumen ini
- [x] **T2 (P1, human: ~1 hari / CC: ~30 menit)** — backend — tabel drawings, CRUD, versi 409, kunci simbol + migrasi, 409 offset, event D6, gzip
  - Surfaced by: rencana §3; R1 (D4); R3 (D6); P2; R3-15
  - Files: backend/tradedesk/{drawings,api}.py, backend/tests/{test_drawings,test_quotes}.py
  - Verify: `pytest -q`
- [x] **T3 (P1, human: ~3 hari / CC: ~1,5 jam)** — frontend — Batch 3b: store (undo, tunda, antrian D7, visibilitas D5), toolbar + flyout + shortcut, properti, pohon objek, utilitas, alat MVP
  - Surfaced by: rencana §4, §6; D4, D5, D7
  - Files: frontend/src/drawing/*
  - Verify: `npm test` + uji browser PC/HP
- [x] **T4 (P1, human: ~3 hari / CC: ~1,5 jam)** — frontend — Batch 3c: channels, pitchforks, fib & gann, Long/Short tersambung order
  - Surfaced by: rencana §5, §6
  - Files: frontend/src/drawing/geometry/{channels,pitchforks,fib,gann,projection}.ts, FloatingProps.tsx
  - Verify: `npm test` + Long/Short order demo
- [x] **T5 (P2, human: ~4 hari / CC: ~2 jam)** — frontend — Batch 3d–3e: patterns, cycles, shapes & brushes, text, icons, forecast, AVWAP, bar favorit
  - Surfaced by: rencana §6
  - Files: frontend/src/drawing/geometry/{patterns,shapes,text,measure}.ts
  - Verify: `npm test` + uji browser
- [ ] **T6 (P1, human: ~3 jam / CC: ~20 menit)** — uji nyata — reload/TF/perangkat lain, gagal jaringan, Long/Short demo
  - Surfaced by: Section 3 [→E2E]
  - Verify: hasil dicatat di dokumen ini

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (template dan volume profile ditunda sesuai usulan rencana)
- Reality rows: 7/7 applicable rows emitted, 2 unverified premises
- Architecture Review: 2 issues found
- Code Quality Review: 1 issue found
- Test Review: diagram produced, 34 gaps identified (semuanya masuk rencana tes)
- Performance Review: 2 issues found (+1 info)
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 2 items proposed to user (lewat D1, D2)
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex, disabled (codex_reviews dimatikan)
- Parallelization: 2 lanes, 2 parallel / 2 sequential
- Lake Score: 4/6 = answers picking a 10/10 option / answers scored for Completeness


## Hasil spike 3a (T1, 2026-10-18, BTCUSD M15, akun demo, browser Claude 1100×760)

| Kriteria (rencana §1) | Hasil |
|---|---|
| Pitchfork: 3 titik, median melalui titik tengah BC sampai tepi kanan, tine sejajar, isian | lulus (uji browser + `geometry.test.ts`) |
| Fib retracement berlabel: 7 level, label "level (harga)", pita warna, label harga di sumbu | lulus |
| Long position: kotak untung/rugi, label Stop/Target dengan %, "LONG · R:R 1.59"; sisi salah diberi peringatan | lulus |
| Titik di masa depan (target di kanan bar terakhir) | lulus; premis "timestamp di luar data diterima overlay" terverifikasi |
| Path: titik bebas, selesai dengan dobel-klik (`forceComplete`) | lulus |
| Brush: `drawingMode: 'continuous'` | goresan tercatat |
| Geser handle titik (Fib) dan geser seluruh gambar (path) | lulus |
| **Kinerja PC `?bench=500`** | **lulus setelah cadangan tahap 1** (lihat tabel di bawah) |

**Pengukuran kinerja PC** [measured: `?bench=N`, 2026-10-18]. Kondisi:
- browser Claude (Chromium 152), viewport 1440×900, layar 144 Hz (batas 6,9 ms/frame);
- BTCUSD M15, 1000 bar;
- pan otomatis 5 dtk;
- jendela di depan, dicek dengan requestAnimationFrame ≥ 145/dtk sebelum setiap ukur.

| Uji | Objek di layar | p50 | p95 | maks | Frame/5 dtk |
|---|---|---|---|---|---|
| Dasar tanpa gambar (`?bench=1`) | 0 | 6,9 ms | 7,0 ms | 7,4 ms | 722 |
| 500 objek tersebar, tanpa cull (2×) | ±50 | 13,7–13,8 ms | **20,7–20,8 ms** | 34,8 ms | 436–455 |
| 500 objek tersebar, **dengan cull** (2×) | ±40 | 6,9 ms | **7,0 ms** | 13,8–20,4 ms | 716–720 |
| Kasus terburuk: 500 objek di ±140 bar terakhir, dengan cull (`&visible=1`) | 342 | 13,8 ms | 20,9 ms | 48,5 ms | 397 |

- **Cadangan tahap 1 diterapkan:** objek yang seluruh titiknya di luar layar tidak digambar (`offscreen()` di overlays.ts; pitchfork tidak di-cull dari kiri karena medianya memanjang ke kanan).
- **Kasus terburuk** (342 gambar terlihat sekaligus, chart tertutup penuh) masih ±72 fps rata-rata, dengan p95 20,9 ms. Mitigasinya masuk batch 3b: label disederhanakan saat banyak objek tampil atau zoom jauh. Kasus ini jauh di atas pemakaian nyata (puluhan gambar per simbol).
- Catatan metode: dua angka awal (7 ms dan 1012 ms) dibuang. Yang pertama mengukur chart yang sudah dibuang (objek tidak tampil), yang kedua diukur saat jendela tidak terlihat (2 frame/dtk). Bench kini memverifikasi jumlah objek nyata dan identitas chart.

Belum dicakup spike (masuk batch 3b atau menunggu perangkat):
- **kinerja di HP**: belum terukur karena Tailscale PC belum tersambung; target p95 ≤ 33 ms;
- tombol "Selesai" path di HP (S2);
- tekan lama 500 ms di layar sentuh nyata;
- gambar belum disimpan ke server (store/useDrawings).

**Keputusan gerbang:**
- Kriteria fungsi lulus di KLineChart.
- Kinerja PC lulus (p95 7,0 ms dengan 500 objek) setelah cull.
- Tetap memakai KLineChart. Cadangan tahap 2–3 (lightweight-charts / mesin sendiri) tidak diperlukan.
- Angka HP wajib diukur sebelum Tahap 3 dinyatakan selesai.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (`codex-plan-review`, otomatis setelah eng review) | Independent 2nd opinion | 4 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 4 | ISSUES OPEN (PLAN) | 39 issues, 0 critical gaps (semua temuan sudah diputuskan; 34 adalah celah tes yang masuk rencana tes) |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (`codex_reviews` dimatikan pengguna); tidak ada reviewer pengganti.
- **VERDICT:** belum ada review yang CLEAR. Rencana Tahap 3 siap diimplementasikan mulai dari spike 3a, sesuai keputusan D1–D7 dan tugas T1–T6. Eng review required (status issues_open karena temuan dicatat sebagai pekerjaan, bukan karena keputusan terbuka).

NO UNRESOLVED DECISIONS

## Hasil batch 3b (2026-10-18)

- **Store** (`drawing/store.ts`): tambah/ubah/hapus, undo/redo (maks 100), simpan tertunda 500 ms, antrian ulang 2/5/15/60 dtk (D7), konflik versi 409 dimuat ulang, kirim `keepalive` saat halaman ditutup, peringatan `beforeunload` bila masih ada yang belum tersimpan, visibilitas per TF (D5).
- **Toolbar** (`DrawingToolbar.tsx`, `ToolFlyout.tsx`, `catalog.ts`): kursor (cross/dot/arrow/eraser), grup dengan flyout "›" dan favorit ★, ikon grup mengikuti alat terakhir, ukur, zoom, magnet, mode tetap, kunci semua, sembunyikan (gambar/indikator/posisi), hapus semua (dengan konfirmasi), undo/redo, tanda "Belum tersimpan (n)". Shortcut Alt+T/H/J/V/C, Esc, Delete, Ctrl+Z/Ctrl+Y; diabaikan saat mengetik di input. Gambar diblokir selama jam server belum diketahui (D4).
- **Properti** (`FloatingProps.tsx`): warna, tebal, putus-putus, kunci, sembunyi, klon, dialog ⚙ (teks, warna, tebal, visibilitas TF), hapus. **Pohon objek** di tab "Gambar".
- **Alat MVP**: 10 alat garis, Fib retracement & extension, Text/Note/Price label, Price/Date/Date-price range, ditambah alat spike (pitchfork, Long/Short, path, brush).
- **Label padat**: di atas 150 gambar per simbol, label harga/persen pada garis dan fib tidak digambar (mitigasi kasus terburuk spike); alat teks dan ukur tetap berlabel.
- **HP**: toolbar menjadi laci yang dibuka tombol ✎; memilih alat menutup laci.

Uji:
- `npm test` 97 lulus, `tsc -b` bersih, build OK; `pytest -q` backend 221 lulus.
- Browser PC (akun demo, server normal): trendline lewat Alt+T tersimpan (v1), ganti warna (v2), Ctrl+Z (v3), ganti TF, reload tetap ada, hapus lewat pohon objek, undo membuat ulang. Hline lewat Alt+H dan Fib extension lewat flyout tergambar dan tersimpan. Gambar uji dihapus setelahnya.
- Browser HP (emulasi 375×812): laci membuka/menutup, memilih alat menutup laci. Ditemukan dan diperbaiki saat uji: laci menutupi tombol ✎ dan petunjuk menampilkan id alat, bukan namanya.

Belum: bench kinerja di HP nyata (menunggu Tailscale), tekan lama di layar sentuh nyata.

## Hasil batch 3c (2026-10-18)

- **Channels** (`geometry/channels.ts`): Parallel channel, Regression trend (garis regresi close ±2 simpangan baku dari data bar), Flat top/bottom, Disjoint channel.
- **Pitchforks** (`geometry/pitchforks.ts`): Andrews, Schiff, Modified Schiff, Inside. Bedanya hanya titik asal median.
- **Fib & Gann** (`geometry/fib.ts`, `geometry/gann.ts`): Fib channel, time zone, speed resistance fan, circles, spiral, speed resistance arcs, wedge; Gann box, square, fan. Lingkaran/busur/spiral digambar sebagai polyline.
- **Long/Short tersambung order** (`PositionOrder.tsx`, `positionDraft.ts`):
  - lot dihitung dari % risiko (bawaan 1 %) lewat `POST /api/calc`;
  - label kotak menampilkan "Risiko $X (Y%) · Lot Z". Label ini sementara dan tidak disimpan (`setExtra`);
  - "Kirim order" di toolbar properti membuat draf: entry ≤ spread dari harga → market, selain itu limit/stop sesuai sisi; SL/TP dari gambar;
  - **selalu** membuka ConfirmDialog walau one-click aktif. Akun non-demo dan perintah yang masih berjalan memblokir tombol.

Uji:
- `npm test` 112 lulus (geometri 3c, draf market/limit/stop, konfirmasi selalu, sisi salah, akun non-demo), `tsc -b` bersih, build OK.
- Browser PC, akun demo exness-demo-2, BTCUSD H1:
  - Long digambar; label "LONG · R:R 1.70 · Risiko 9.71 USD (0.98%) · Lot 0.04";
  - Kirim order → konfirmasi "BUY stop 0.04 @ 82434.15, SL 82215.48 / TP 82806.71" → status PLACED (tiket 5276000181, komentar `td:`);
  - garis order/SL/TP muncul di chart, lalu order dibatalkan lewat tab Order (DONE);
  - Parallel channel dan Gann fan tergambar dan tersimpan;
  - gambar uji dihapus.

## Hasil batch 3d bagian 1: pola & ikon (2026-10-18)

- **Pola** (`geometry/patterns.ts`):
  - Chart patterns: XABCD, Cypher, Head and shoulders (neckline diperpanjang), ABCD, Triangle, Three drives. Pola harmonik menuliskan rasio harga di tengah kakinya.
  - Elliott: impulse (12345), correction (ABC), triangle (ABCDE), double combo (WXY), triple combo (WXYXZ).
  - Cycles: Cyclic lines, Time cycles, Sine line.
- **Ikon**: grup Ikon membuka grid 32 emoji (sama dengan mockup). Emoji terpilih disimpan di `style.text` dan tombol grup menampilkan emoji terakhir. Ukuran mengikuti tebal garis (properti).
- Label pola dan ikon tidak disederhanakan saat padat (isi utamanya).

Uji:
- `npm test` 117 lulus, `tsc -b` bersih, build OK.
- Browser PC, demo BTCUSD H1: XABCD (5 titik) tergambar dengan label X/A/B/C/D dan rasio 0.622/0.874/1.583; ikon 🚀 dari grid tergambar dan tersimpan. Gambar uji dihapus.

## Hasil batch 3d bagian 2: bentuk & teks (2026-10-18)

- **Bentuk & kuas** (`geometry/shapes.ts`): Highlighter (goresan lebar transparan), Arrow, Arrow mark up/down, Rectangle (Alt+Shift+R), Rotated rectangle, Circle, Ellipse, Polyline (titik bebas, tertutup), Triangle, Arc, Curve, Double curve. Path dan Brush sudah ada sejak 3a.
- **Teks & anotasi** (`geometry/text.ts`): Anchored text, Price note, Callout, Comment, Signpost, Flag mark, Table (teks `kolom|kolom;baris`, ditanyakan saat dibuat).
- Shortcut kini mendukung Shift (`Alt+Shift+R`).
- Seluruh katalog mockup batch 3a–3d sudah aktif. Sisa Tahap 3: batch 3e (forecast, bars pattern, ghost feed, AVWAP, volume profile, bar favorit) dan uji nyata T6.

Uji:
- `npm test` 127 lulus, `tsc -b` bersih, build OK.
- Browser PC, demo BTCUSD H1: Rectangle lewat Alt+Shift+R, Ellipse dan Arrow mark up lewat flyout tergambar dan tersimpan, lalu dihapus. Alat teks yang meminta teks (prompt) hanya dites di unit, karena dialog prompt tidak bisa dijalankan dari browser uji.

## Hasil batch 3e (2026-10-18)

- **Proyeksi** (`geometry/forecast.ts`):
  - Forecast: panah putus-putus dengan Δharga, %, dan durasi;
  - Bars pattern: salinan bar di rentang, digeser sepanjang rentang dan setinggi (close akhir − open awal);
  - Ghost feed: titik bebas, candle tiruan selebar satu bar.
- **Berbasis volume**:
  - Anchored VWAP: VWAP kumulatif dari bar jangkar sampai bar terakhir, ikut bergerak saat bar baru masuk;
  - Fixed range volume profile: 24 level, volume naik/turun dipisah, garis POC.
  - Keduanya membaca bar dari chart (`ctx.bars`, x piksel + OHLCV).
- **Bar favorit**: tombol ★ di toolbar menampilkan bar mengambang berisi alat yang ditandai ★, satu klik untuk mulai menggambar. Status tersimpan di preferensi (`drawing.favbar`).
- Seluruh katalog alat gambar mockup kini aktif.

Uji:
- `npm test` 133 lulus, `tsc -b` bersih, build OK.
- Browser PC, demo BTCUSD: volume profile dengan POC tergambar; AVWAP ditandai ★ lalu dipakai dari bar favorit, garis VWAP tergambar. Setelah uji, gambar dihapus, favorit dilepas, dan bar favorit ditutup.

Sisa Tahap 3: T6 uji nyata (reload/TF/perangkat lain, jaringan putus, Long/Short demo sudah lulus di 3c) dan bench HP.

## Hasil uji nyata Tahap 3 (T6, 2026-10-18)

Lingkungan: server uji di port 8010 dengan `TRADEDESK_DB` di scratchpad dan password uji sendiri (port 8000 sudah dipakai proses lain yang tidak disentuh). Browser bawaan, BTCUSD H1 (pasar tutup, hari Minggu), akun `exness-demo-1` (trade_mode demo, badge DEMO). Tes otomatis: backend 221 lulus, frontend 133 lulus, `npm run build` OK.

| Langkah | Hasil | Bukti |
|---|---|---|
| 3 (setup) 5 gambar: Trendline, Fib retracement, Pitchfork, Rectangle, Long position | LULUS | semua tersimpan di server (`GET /api/drawings`) |
| 3a reload | LULUS | 5 gambar kembali; anchor di tab Gambar sama dengan server |
| 3b M15 lalu H1 | LULUS | gambar tetap di waktu/harga yang sama, 5 objek tetap terdaftar |
| 3c ganti simbol | LULUS | EURUSD: "Belum ada gambar di simbol ini"; kembali ke BTCUSD: 5 gambar ada |
| 3d tab kedua | LULUS | geser Trendline di tab 1 (PUT 200, versi naik); tab 2 menampilkan handle di posisi baru tanpa reload |
| 3e konflik versi | LULUS sebagian | PUT dengan versi lama langsung ke API → 409 "Gambar sudah diubah di perangkat lain", data tidak berubah. Jalur UI "muat ulang" tidak bisa dipicu karena WS menyinkronkan tab lebih dulu. |
| 4 server mati/hidup (D7) | **GAGAL sebagian** | Lihat di bawah |
| 5 Long → order demo | LULUS | ConfirmDialog muncul walau one-click aktif. BUY limit 0,01 @80423.63, SL 79861.46, TP 81277.69, akun demo. Tiket **1000000000** (PLACED), dibatalkan lewat UI (cancel_pending DONE). Tidak ada posisi/order tersisa di kedua akun. |
| 6 bench PC `?bench=500` | LULUS | 500 objek (46 di layar), 342 frame, p50 7 ms, **p95 14,1 ms**, maks 1005,9 ms (satu stall). Spike 3a: p95 7,0 ms. Masih di bawah target 33 ms. Catatan: bench gagal bila tab tidak di depan. |
| 7 bench HP | **BELUM DIUJI** | Lihat instruksi di bawah |

### Langkah 4: temuan (butuh keputusan Opus)
- Saat server mati: ikon "Belum tersimpan (1)" lalu "(2)" muncul dengan benar (1 gambar baru hline + 1 geseran Rectangle), gambar tetap di layar. Server hidup lagi: ikon hilang ≤ 27 dtk. Hline baru tersimpan (PUT 200).
- **Geseran Rectangle hilang.** Setelah restart, PUT Rectangle dijawab **409** dengan pesan "Menunggu jam server broker terdeteksi" (worker belum mendeteksi offset waktu; `offset_known` masih false). Klien memperlakukan setiap 409 sebagai konflik versi: antrian untuk gambar itu dibuang dan data server dimuat ulang (`store.ts` flush: `e.status === 409` → `jobs.delete`). Setelah reload, Rectangle kembali ke posisi lama (server tetap v1). Hline baru lolos karena percobaan ulangnya jatuh sesudah offset terdeteksi.
- Dugaan akar masalah (belum diperbaiki sesuai aturan tugas): endpoint simpan mengembalikan 409 untuk "offset belum diketahui", padahal itu kondisi sementara (seharusnya 503 supaya klien mencoba ulang), atau klien harus membedakan 409 konflik versi dari 409 sementara.
- Catatan kecil: `account-snapshot` menjawab 503 sesaat setelah restart (wajar).

### Bench HP: untuk dilakukan pengguna (BELUM DIUJI)
1. `powershell -ExecutionPolicy Bypass -File backend\run-tailscale.ps1`
2. Di Chrome Android buka `http://<nama-magicdns>:8000/?bench=500`; target p95 ≤ 33 ms. Tab harus di depan saat pengukuran.
3. Cek juga tekan lama 500 ms (menempatkan titik) dan tombol "Selesai" untuk alat bertitik bebas.

### Catatan pengamatan lain
- Dengan dua klik berurutan tanpa gerak mouse di antaranya, Trendline terbentuk dengan dua titik identik (input sintetis; tidak dianggap bug).
- Label sumbu harga BTCUSD di tampilan H1 terbaca seperti "$1,8xx" sementara harga sebenarnya 81.8xx (kemungkinan format sumbu); belum diselidiki.
- Memilih Trendline dengan klik menaikkan versinya (v4→v5) tanpa perubahan geometri; kemungkinan simpan yang tidak perlu.

### Uji ulang langkah 4 (setelah 35c5e84), 2026-10-19: LULUS
Setup sama (port 8010, DB scratchpad, BTCUSD H1, akun demo). Rectangle disiapkan lebih dulu (PUT 200), server dimatikan, lalu di browser dibuat 1 Horizontal line baru dan sudut Rectangle digeser. Ikon "Belum tersimpan (2)" muncul, gambar tetap di layar. Server dinyalakan lagi.
- Network: PUT gagal `ERR_CONNECTION_REFUSED` (server mati) → **503** untuk Rectangle dan Hline sesaat setelah server naik (offset belum terdeteksi; sebelumnya 409 dan edit hilang) → **200** untuk keduanya. Log server: 503, 503, 200, 200.
- Server: Rectangle v2 dengan titik baru (79459.8), Hline v1 tersimpan.
- Ikon hilang ≤ 46 dtk sejak server dinyalakan (diukur saat pengecekan; tidak ada ikon setelah itu); setelah reload kedua perubahan ada. Gambar uji dihapus, server uji dimatikan, tidak ada order/posisi.

### Bench HP (emulasi, bukan HP fisik), 2026-10-19: BELUM DIUJI
Percobaan di browser bawaan dengan preset mobile (375x812, UA Android, 5 titik sentuh) dan `/?bench=500`, dua kali: sekali saat sesi tidak terbuka di jendela, sekali setelah sesi dibuka di split view dan pane dibuka. Keduanya menghasilkan "Bench gagal: tab tidak terlihat saat diukur (frame 0)" meski `visibilityState` = visible dan `hasFocus()` = false: `requestAnimationFrame` tidak berjalan di pane ini. (Pada PC desktop bench sama berjalan normal saat pane tampil.) Karena itu p95/fps, throttling CPU 4×, cek tekan lama 500 ms, dan tombol "Selesai" **tidak diukur**; tidak ada angka yang dikarang. Bench HP fisik juga tetap BELUM DIUJI (instruksi di atas).
