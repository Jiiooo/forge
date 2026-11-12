# Tugas: T12 Tipe chart lengkap + snapshot kanvas

Status: T12a SELESAI dan LULUS review (2026-11-12); **T12b DIBATALKAN oleh pengguna (2026-11-12)**
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
1. Dropdown "Candles" di topbar diganti menu tipe chart bergaya TradingView: per kategori, dengan ikon, garis pemisah, dan bintang favorit. Pilihan dan favorit disimpan di prefs.
2. Tombol kamera di topbar untuk snapshot chart (gambar, indikator, dan watermark), dengan pilihan **Unduh PNG**, **Salin ke clipboard**, dan **Buka di tab baru**. Di HP ada tambahan **Bagikan** (Web Share).

## Kondisi kode sekarang (diperiksa)
- `store.ts`: `ChartType` hanya `candle_solid | candle_up_stroke | ohlc | area`. Topbar memakai `<select>` (`Topbar.tsx:129`). `LiveChart` memanggil `setStyles({candle:{type}})`.
- KLineChart v10 punya tipe bawaan `candle_solid`, `candle_stroke`, `candle_up_stroke`, `candle_down_stroke`, `ohlc`, `area`, dan `getConvertPictureUrl(includeOverlay, 'png', bg)`.
- Data masuk lewat `setDataLoader` (`init`, `forward` lazy-load, `subscribeBar` live/replay). Bar MT5 punya `tick_volume` (volume CFD = tick volume, bukan volume nyata).
- Profil volume tick T5-5 sudah ada di `drawing/tickProfile.ts`.

## Pembagian tahap (usulan, perlu persetujuan)

### T12a: dikerjakan sekarang (berbasis waktu, 1 bar = 1 bar MT5)
| Tipe | Cara | Catatan |
|---|---|---|
| Bars | bawaan `ohlc` | |
| Candles | bawaan `candle_solid` | |
| Hollow candles | bawaan `candle_up_stroke` | |
| Volume candles | candle disembunyikan, figur kustom: lebar badan ∝ tick volume | Tick volume, diberi label |
| Line | bawaan `area` dengan isi transparan | |
| Line with markers | Line + titik per close (indikator kustom `td_series` di pane candle) | |
| Step line | `td_series` mode step | |
| Area | bawaan `area` | |
| HLC area | `td_series`: garis H/L/C + isi H–C hijau, C–L merah | |
| Baseline | `td_series`: garis close, isi atas/bawah baseline (default: close bar pertama yang terlihat; bisa diganti angka di Pengaturan nanti) | |
| Columns | `td_series`: kolom close dari dasar pane | |
| High-low | `td_series`: batang H–L tanpa O/C | |
| Heikin Ashi | transformasi data di data loader (`toHeikinAshi`, berantai dengan bar sebelumnya, diperbarui pada bar live/replay) | Harga di sumbu dan tooltip = nilai HA. Badge "HA" di legenda. Garis order dan harga bid/ask tetap harga nyata. |

Cara umum tipe kustom: `candle.type = 'area'` dengan warna transparan supaya skala Y dan crosshair tetap dari data asli, lalu satu indikator `td_series` (`registerIndicator`, `draw` kustom di canvas, `calc` mengembalikan data kosong) menggambar seri. Indikator ini disembunyikan dari legenda, pohon objek, dan daftar indikator pengguna.

Jaminan fitur di semua tipe T12a: timer candle, garis order/posisi, alat gambar (titik waktu+harga tidak berubah), replay, alert garis, dan menu klik kanan tetap jalan, karena sumbu waktu sama dengan bar MT5.

### T12b: DIBATALKAN oleh pengguna (2026-11-12)
Pengguna memutuskan tipe di bawah **tidak akan dibuat**. Semua entri abu-abu "segera" (dan keterangan "butuh data bid/ask") sudah dihapus dari menu dan kode. Tabel disimpan sebagai catatan alasan.

| Tipe | Alasan (catatan lama) |
|---|---|
| Renko, Line break, Kagi, Point & figure, Range | Sumbu-X bukan waktu. Satu "bata" bisa mencakup banyak bar atau kurang dari satu bar. Gambar (berjangkar waktu), timer, replay, dan lazy-load riwayat semuanya rusak. Perlu mode chart terpisah: gambar disembunyikan dan alat gambar dinonaktifkan, timer mati, replay mati, garis order tetap (berbasis harga), serta parameter ukuran kotak/ATR. Range idealnya dari tick. |
| Volume footprint | Butuh volume bid/ask per harga per bar. MT5 CFD hanya memberi tick tanpa sisi agresor yang andal. Hasilnya akan menyesatkan. |
| Time price opportunity (TPO) | Realistis dari bar M1 (huruf per 30 menit), tetapi butuh mesin profil per sesi dan pane overlay sendiri. |
| Session volume profile | Bisa memakai ulang `tickProfile.ts` per sesi. Masuk akal sebagai T12c kecil setelah T12a. |

~~Di menu, tipe T12b tetap tampil abu-abu dengan label "segera".~~ Dihapus 2026-11-12.

## Rancangan UI (ringkas, sesuai DESIGN.md)
- Tombol topbar: ikon tipe aktif + nama (nama disembunyikan di HP) + chevron. Membuka popover (PC) atau bottom sheet (HP) memakai komponen Modal/flyout yang sudah ada (pola `ToolFlyout`).
- Item: ikon lucide atau SVG kecil 18 px, label, dan bintang di kanan (`aria-pressed`). Pemisah antar-kategori mengikuti urutan screenshot.
- Favorit: bila ada, muncul tombol cepat di topbar (seperti FavBar alat gambar, maksimum 4). Klik bintang tidak menutup menu.
- Prefs: `chartType` (union diperluas, nilai lama tetap valid) dan `chartTypeFavorites: ChartType[]`. Normalisasi membuang id yang tidak dikenal.
- Keyboard: panah atas/bawah, Enter, Esc. Fokus kembali ke tombol.

### Snapshot
- Tombol kamera (lucide `Camera`) di zona kanan topbar, di samping fullscreen. Menu: Unduh PNG · Salin gambar · Buka di tab baru · (HP) Bagikan.
- `chart/snapshot.ts`: `getConvertPictureUrl(true, 'png', bg tema)`, lalu digambar ke canvas baru dengan pita watermark bawah: `SIMBOL · TF · nama akun · waktu (zona waktu pengaturan) · TradeDesk`. Hasilnya `Blob`.
- Nama file: `TradeDesk_XAUUSD_M5_2026-11-12_0751.png`.
- Salin: `navigator.clipboard.write([new ClipboardItem({'image/png': blobPromise})])`. Promise diteruskan langsung agar Safari iOS menerima. Bila gagal, tampil toast "Browser tidak mengizinkan salin gambar" dengan tombol Unduh.
- Tab baru: `window.open('', '_blank')` dipanggil sinkron saat klik (supaya tidak diblokir popup blocker), lalu `location = blobURL`. URL dicabut setelah 60 detik.
- Tidak ikut tertangkap (dicatat di panduan): elemen DOM di atas kanvas (chip garis order, panel order, menu), dan isi iframe Pine bila dirender di luar kanvas. Pelaksana memeriksa Pine: bila digambar lewat overlay/indikator KLineChart, ia ikut tertangkap.

## Lingkup file
- Boleh diubah: `frontend/src/store.ts`, `components/Topbar.tsx`, `components/LiveChart.tsx`, `App.tsx` (wiring), file baru `chart/chartTypes.ts` (katalog + ikon), `chart/ChartTypeMenu.tsx`, `chart/seriesIndicator.ts`, `chart/heikinAshi.ts`, `chart/snapshot.ts`, `chart/SnapshotMenu.tsx`, CSS terkait, tes `*.test.ts(x)`, `docs/panduan-pengguna.md` + PDF.
- Tidak boleh disentuh: backend, kode order/akun, `drawing/*` (kecuali bila sebuah tipe perlu menyembunyikan gambar, dan itu baru di T12b).

## Langkah (T12a)
1. Katalog `chartTypes.ts`: id, label, kategori, ikon, `status: 'ready' | 'soon'`, `render: native | series | transform`. Perluas `ChartType` di `store.ts`, tambah `chartTypeFavorites`, lalu normalisasi dan tes.
2. `heikinAshi.ts` (fungsi murni, tes: berantai, bar live memperbarui bar terakhir, lazy-load `forward` dihitung ulang dari seluruh daftar). Pasang di data loader `LiveChart` dan replay. Ganti tipe HA ↔ lainnya memicu `resetData()`.
3. `seriesIndicator.ts`: satu indikator `td_series` dengan mode line/markers/step/hlc/baseline/columns/highlow/volcandle. Warna dari token tema. `LiveChart` memasang/melepasnya sesuai tipe dan mentransparankan candle. Pastikan tidak bocor ke `applyIndicators`, legenda, atau alert indikator.
4. `ChartTypeMenu.tsx` menggantikan `<select>`: popover di PC, sheet di HP, bintang, tombol favorit, dan tes interaksi.
5. `snapshot.ts` + `SnapshotMenu.tsx`: komposisi watermark (tes dengan canvas mock), unduh, salin, tab baru, bagikan, dan toast galat.
6. QA visual di server uji (`TRADEDESK_DB` terpisah, password uji sendiri, port selain 8000) di PC dan viewport HP. Periksa tiap tipe dengan timer, garis posisi demo yang **sudah ada** (jangan buka/tutup posisi), alat gambar, dan replay. Ambil screenshot ke `docs/tasks/t12-shots/`.
7. Panduan pengguna: bagian "Tipe chart" dan "Snapshot", lalu PDF (`make-pdf`). Commit, lalu `git push origin main`.

## Kriteria selesai
- [x] Tes Vitest baru (katalog/prefs, HA, series modes, menu, snapshot) lulus
- [x] `npm test` dan `npm run build` lulus
- [x] QA visual PC + HP di server uji terpisah, dengan screenshot
- [x] Panduan + PDF diperbarui
- [x] Commit + push ke `main`

## Berhenti dan lapor bila
- KLineChart tidak bisa menyembunyikan candle tanpa merusak skala Y atau crosshair
- Snapshot tidak menangkap gambar/indikator
- Perlu menyentuh backend atau kode order

## Review (perancang, ringkas: eng + desain)
- **Arsitektur:** satu indikator seri kustom lebih kecil risikonya daripada `registerFigure` per tipe atau fork KLineChart. Sumbu waktu tidak berubah, jadi semua fitur berjangkar waktu aman. HA adalah satu-satunya transformasi data dan harus stateless terhadap seluruh daftar (hitung ulang saat `forward`) agar lazy-load tidak salah.
- **Risiko:** (1) HA menampilkan harga sintetis. Mitigasinya badge "HA" serta bid/ask dan garis order tetap nyata. (2) Indikator `td_series` bisa tercampur dengan indikator pengguna. Mitigasinya id khusus yang difilter di `applyIndicators` dan legenda, dengan tes. (3) Clipboard gambar di Safari iOS rapuh. Mitigasinya pola `ClipboardItem(Promise)` dan fallback Unduh/Bagikan.
- **Desain:** menu mengikuti urutan dan kategori screenshot TradingView. Tipe yang ditunda terlihat tetapi nonaktif, supaya pengguna tahu fitur itu direncanakan. Ukuran sentuh di HP minimal 44 px.
- **Tes:** fungsi murni (HA, normalisasi prefs, watermark/nama file) dites unit. Menu dites dengan Testing Library. Rendering kanvas diperiksa lewat QA visual.

## Laporan (diisi pelaksana)

**T12a selesai (Sonnet, 2026-11-12).**
- Dibuat: `chart/chartTypes.ts` (katalog 20 tipe, 13 siap + 7 "segera"), `heikinAshi.ts`, `seriesIndicator.ts` (indikator `td_series`, 7 mode), `ChartTypeMenu.tsx` (popover PC / lembar bawah HP, portal, bintang, favorit maks 4), `snapshot.ts` + `SnapshotMenu.tsx` (unduh/salin/tab baru/bagikan + pita watermark). `store.ts`: `chartType` diperluas + `chartTypeFavorites`, nilai lama tetap valid. Topbar, App, LiveChart disambung; backend dan kode order tidak disentuh.
- Tes: +~30 Vitest baru (katalog/prefs, HA, mode seri dengan ctx tiruan, menu, snapshot). `npm test` 687 lulus, `npm run build` lulus.
- QA visual di server uji (DB scratchpad, port 8773, akun demo; tanpa order/posisi): semua tipe diperiksa, skala Y dan crosshair tetap benar, alat gambar (trend line) tetap di titik waktu/harga yang sama saat ganti tipe, timer candle jalan, replay jalan di Heikin Ashi (replay tidak dimulai trading). Snapshot terverifikasi: PNG 1350x737 berisi candle + indikator + pita `XAUUSD · M15 · Exness 10000001 · waktu · TradeDesk`, nama file benar. Screenshot di `docs/tasks/t12-shots/` (pc-*, hp-*).
- Keputusan/catatan: (1) Line memakai area bawaan isi transparan (tanpa `td_series`). (2) Baseline = close bar pertama yang terlihat (berubah saat digeser; angka manual belum ada, sesuai rencana "nanti"). (3) Heikin Ashi: lazy-load riwayat lama menghitung HA potongan tua dari seluruh daftar, tetapi bar lama di batas sambungan tidak dihitung ulang (selisih hilang cepat; reset penuh akan memicu loop muat). Bar live dihitung dari 300 bar terakhir. (4) Lencana "HA" dan "TICK VOL" ditambahkan di chart. (5) Tombol Bagikan tidak teruji (emulator tanpa Web Share); salin ke clipboard tidak diuji di browser pane (hanya jalur unduh). (6) Snapshot belum diuji dengan indikator Pine. Uji HP fisik tetap tugas pengguna.
- Panduan: bagian "Tipe chart" dan "Snapshot" di bab 2 + baris bilah atas; PDF dibuat ulang.

### Review T12a (Opus, 2026-11-12): LULUS
- fc52aac: 13 tipe, favorit, HA, snapshot, panduan dan PDF. Vitest 69 file, 687 tes lulus (dijalankan ulang oleh perancang).
- HA: bar live dihitung dari 300 bar terakhir, dan lazy-load menghitung ulang seluruh daftar. Bar lama yang sudah tampil tidak dihitung ulang setelah riwayat lama dimuat. Selisihnya kecil karena HA konvergen, jadi bisa diterima.
- Sisa uji pengguna (TODOS): Salin clipboard, Bagikan (Web Share), dan HP fisik.

### Lanjutan T12 (Opus, 2026-11-12): hapus T12b + panah submenu toolbar
- Menu tipe chart kini hanya 13 tipe. Status `soon`, ikon `blocks`, `.ctype-soon`, dan tes "segera" dihapus. Prefs lama berisi `renko`/`footprint`/dst. jatuh ke Candles; favorit asing dibuang (`normalizePrefs`, dites).
- Toolbar gambar kiri: segitiga kecil `.tool-caret` (warna `--text-muted`, hover `--text`) di pojok kanan bawah tombol bermenu: Kursor, 7 grup alat, Zoom, Magnet, Sembunyikan, Hapus. Tombol tanpa submenu tidak berpanah. Pada grup, panah = tombol `tool-more` (dulu `›`) yang membuka flyout; di HP area sentuhnya 18 px. `aria-haspopup`/`aria-expanded` ditambahkan.
- Tes: +2 Vitest toolbar, tes katalog/menu diperbarui. `npm test` 69 file / 689 lulus, `npm run build` lulus.
- QA di server uji (DB scratchpad, port 8774, password uji): panah terlihat di tema gelap dan terang, klik panah Fibonacci membuka flyout, menu tipe 13 item tanpa yang nonaktif, HP 375 px tanpa scroll horizontal. Screenshot: `t12-shots/pc-20..23`, `hp-20-panah-laci.jpg`.
