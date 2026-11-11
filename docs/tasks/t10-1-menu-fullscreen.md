# Tugas: T10-1 Menu klik kanan chart + mode fullscreen/fokus

Status: SIAP (disetujui pengguna 2026-11-11, D5 = submenu jadikan bawaan)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
1. Klik kanan (PC) atau tekan lama (HP) di kanvas chart membuka menu ala TradingView. Tidak ada aksi menu yang mengirim order: aksi order hanya mengisi panel order yang sudah ada.
2. Mode fullscreen + fokus: hanya chart, toolbar gambar, dan skala harga yang tampil. Saat keluar, tata letak semula pulih tanpa mengubah ukuran panel yang tersimpan.

## Lingkup
- Boleh diubah: `frontend/src/App.tsx`, `App.css`, `components/LiveChart.tsx`, `components/Topbar.tsx`, `trading/OrderPanel.tsx` (hanya prop `prefill`), `alerts/AlertDialog.tsx` (hanya prop `initialPrice`), `drawing/DrawingToolbar.tsx` (ekstrak `resetChartView`). File baru: `chart/ChartMenu.tsx`, `chart/chartMenu.ts` (logika murni), `chart/useLongPress.ts`, `layout/useFocusMode.ts`, beserta tesnya. Juga `docs/panduan-pengguna.md` dan PDF-nya.
- Tidak boleh disentuh: backend, `useTrading.ts`, `realKeys.ts`, `validate.ts`, `ConfirmDialog.tsx`, dan jalur kirim order.

## Keputusan desain
- **D1 Order tidak pernah langsung terkirim.** Menu memanggil `setOrderPrefill({ accountId, symbol, side, type, price, nonce })`. OrderPanel menerapkan prefill hanya bila `accountId`+`symbol` cocok dengan props saat ini dan `nonce` baru (temuan R1). OrderPanel menerima `prefill`, lalu hanya menyetel `type` dan `price`, membuka bottom sheet HP ke setengah tinggi, dan memfokuskan panel. Pengiriman tetap lewat tombol + `ConfirmDialog` yang sudah ada. Tes memastikan `commands.send` tidak dipanggil.
- **D2 Jenis order dihitung seperti di TV.** Harga di atas ask menghasilkan "Sell limit" dan "Buy stop". Harga di bawah bid menghasilkan "Buy limit" dan "Sell stop". Harga di antara bid dan ask menonaktifkan item order. Item order juga nonaktif (dengan alasan tertulis) saat replay, `!ready`, atau akun real yang terkunci. Panel order tetap menampilkan pesan kuncinya sendiri.
- **D3 Harga kursor** = `chart.convertFromPixel({y}, {paneId:'candle_pane'}).value`, dibulatkan ke `digits`. Klik di luar candle pane (sub-pane indikator atau sumbu) tidak membuka menu, dan menu bawaan browser juga tidak muncul.
- **D4 Isi menu:** Reset tampilan (Alt+R) · Salin harga X · Tambah alert di X… (Alt+A, `AlertDialog initialPrice`) · Sell/Buy limit/stop @X · Template gambar ▸ · Hapus N gambar… · Hapus N indikator… · Pengaturan chart… Hapus memakai `window.confirm` yang sama dengan DrawingToolbar. Item hapus nonaktif bila jumlahnya 0.
- **D5 Template gambar.** Aplikasi belum punya template tingkat chart. Submenu menampilkan template per alat, dan klik menjadikannya bawaan alat itu (`saveTemplate({...t, is_default:true})`). Disetujui pengguna 2026-11-11.
- **D6 Pengaturan chart** membuka menu ⚙ topbar. State `open` diangkat menjadi prop `settingsOpen/onSettingsOpen`.
- **D7 Klik kanan pada gambar.** Saat ini klik kanan gambar belum punya perilaku khusus. Overlay diberi `onRightClick` yang memilih gambar itu (FloatingProps muncul), lalu event ditandai agar menu chart tidak terbuka. Klik kanan di tooltip/sub-pane indikator tidak membuka menu chart.
- **D8 Tekan lama di HP:** `pointerType==='touch'`, 550 ms, gerak < 8 px, tidak sedang menggambar (`activeTool`), tidak dalam mode pilih bar replay. Bila jari bergerak (pan/zoom), timer dibatalkan. Menu di HP tampil sebagai bottom sheet dengan target sentuh 40 px.
- **D9 Penutupan menu:** Esc, klik di luar, scroll, ganti simbol/TF/akun. Posisi menu dijepit agar tidak keluar viewport.
- **D10 Fokus = state CSS saja.** Kelas `.focus-mode` pada root menyembunyikan `.side`, semua Splitter, `.trade-wrap`, MobileNav, dan banner non-kritis. Topbar tetap tampil karena memuat tombol keluar dan TF. Nilai `usePanelSize` tidak diubah, jadi tata letak pulih sendiri. Resize chart sudah ditangani ResizeObserver di LiveChart.tsx:192, jadi tidak perlu panggilan tambahan (temuan R4).
- **D11 Fullscreen API** `document.documentElement.requestFullscreen()` bila tersedia. Event `fullscreenchange` ke false (Esc browser) ikut mematikan fokus. Tanpa API (iOS Safari) hanya fokus yang aktif, dan Esc/tombol keluar ditangani aplikasi. F11 dan Shift+F memanggil `preventDefault`, kecuali saat fokus ada di input. Esc aplikasi diabaikan bila ada dialog, menu, atau alat gambar aktif. KillSwitch dan toast alert tetap tampil di mode fokus.

## Langkah
1. `chart/chartMenu.ts` (murni): `priceAt`, `orderChoices(price,bid,ask)`, `menuItems(ctx)` yang mengembalikan item + status nonaktif + alasan. Ekstrak `resetChartView(chart)` lalu pakai di DrawingToolbar dan Alt+R.
2. `ChartMenu.tsx` + `useLongPress.ts`; sambungkan `contextmenu`/long-press di LiveChart (callback `onContextMenu({x,y,price})`).
3. Prop `prefill` di OrderPanel dan `initialPrice` di AlertDialog; wiring di App.
4. `useFocusMode.ts` + tombol topbar (ikon Maximize/Minimize, aria-pressed) + CSS.
5. Tes Vitest: urutan pilihan order dari harga vs bid/ask; menu tidak memanggil `send`; prefill hanya mengisi; hapus butuh konfirmasi (batal → tidak terhapus); klik di sub-pane tidak membuka menu; long-press batal saat bergerak; fokus menyembunyikan panel lalu memulihkan ukuran panel tersimpan; fullscreenchange → keluar; Esc diabaikan saat dialog terbuka; F11/Shift+F diabaikan di input.
6. QA visual PC 1400/1024 dan HP 390 di server uji (`TRADEDESK_DB` terpisah, password uji sendiri, akun demo). Simpan foto di `docs/tasks/t10-1-shots/`.
7. Perbarui panduan + PDF, commit, lalu push.

## Kriteria selesai
- [x] `npm test` dan `npm run build` lulus, termasuk tes baru di atas
- [x] Tidak ada jalur menu yang memanggil API order (dibuktikan tes)
- [x] QA PC + HP dengan server uji ber-DB terpisah, foto tersimpan
- [x] Panduan + PDF diperbarui
- [x] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- KLineChart tidak memberi cara membedakan klik kanan pada overlay dari klik kanan di kanvas
- Tekan lama bentrok dengan crosshair sentuh KLineChart sehingga tidak bisa dipakai
- Perlu mengubah jalur kirim order

## Laporan (diisi pelaksana)
Selesai. `npm test` 62 berkas / 621 lulus (+32 tes baru), `npm run build` lulus. Backend dan jalur kirim order tidak disentuh.

**Dibangun:** `chart/chartMenuLogic.ts` (logika murni: `priceAt`, `orderChoices`, `menuItems`, `resetChartView`, penanda klik kanan overlay), `chart/ChartMenu.tsx`, `chart/useLongPress.ts`, `layout/useFocusMode.ts`; prop `prefill` di OrderPanel (hanya tipe + harga, cocok akun+simbol+nonce baru, ada petunjuk "tekan SELL/BUY"), `initialPrice` di AlertDialog, `onRightClick` gambar di useDrawings (pilih gambar, tidak buka menu chart), menu ⚙ Topbar jadi terkendali (`settingsOpen`), tombol fokus di topbar, Alt+R, CSS `.chart-menu` (sheet bawah di HP) dan `.focus-mode`.

**Penyimpangan dari rencana:** file logika bernama `chartMenuLogic.ts`, bukan `chartMenu.ts`, karena di Windows (nama tak peka huruf besar) bentrok dengan `ChartMenu.tsx` (impor saling memanggil dirinya sendiri). Tes: chartMenuLogic, ChartMenu, useLongPress, useFocusMode, OrderPanel (prefill: hanya mengisi, simbol lain diabaikan, salah sisi ditolak validasi/tidak terkirim, nonce sama tidak diulang). Tes memastikan `createCommand` tidak dipanggil dari menu.

**QA nyata** (server uji port 8771, DB + metrik + backup + log di scratchpad, password uji sendiri, akun demo Exness, tanpa order, tanpa `TRADEDESK_ALLOW_REAL`; server dimatikan, port 8000 pengguna tidak disentuh). Foto di `docs/tasks/t10-1-shots/`: PC 1024 menu, prefill order (Buy stop @ harga kursor, tidak ada konfirmasi/pengiriman), fokus; PC 1400 menu; HP 390 bottom sheet dan fokus. Terverifikasi: klik kanan di sub-pane volume tidak membuka menu, Esc keluar fokus dan layout pulih (panel side tampil lagi).

**Batas uji:** tekan lama HP hanya diuji dengan PointerEvent sintetis (touch) di emulasi 390 px; bentrok dengan crosshair sentuh KLineChart pada jari sungguhan belum teruji (tugas pengguna di HP fisik). Di HP topbar bisa digulir ke samping; tombol fokus ada di sisi kanan topbar. Fullscreen API nyata hanya teramati di pane browser; F11/Shift+F lewat tes.

## Review (diisi perancang)

LULUS (Opus, 2026-11-11). `npm test` 644/644 dan `npm run build` lulus di main 705a4ce. Jalur order dicek: prefill OrderPanel hanya menyetel tipe dan harga, efek reset berjalan lebih dulu, dan prefill diabaikan bila akun/simbol tidak cocok (R1). Tidak ada panggilan kirim order dari `chart/`. Sisa: uji HP fisik (tekan lama, tombol fokus, dialog pengaturan) dan geser garis order di skala log/persen; dicatat di TODOS.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| Eng Review | /plan-eng-review | Menyentuh jalur order | 1 | CLEAR (versi ringkas, Codex mati) | 2 kritis diperbaiki di rencana, 4 info |

- R1 [CRITICAL] (9/10) trading/OrderPanel.tsx:62 `setPrice('')` dijalankan saat simbol/akun berubah. Prefill tanpa simbol bisa mengisi harga simbol lama ke simbol baru. Perbaikan: prefill membawa accountId+symbol+nonce dan diabaikan bila tidak cocok. Sudah masuk D1.
- R2 [CRITICAL] (8/10) D2 memakai quote saat menu dibuka, padahal quote bisa basi. Panel order tetap memvalidasi sisi limit/stop saat kirim (validate.ts), dan tes harus membuktikan prefill yang salah sisi ditolak validasi, tidak terkirim.
- R3 [INFO] (8/10) KLineChart punya `onRightClick` overlay (index.d.ts:1024), jadi D7 layak.
- R4 [INFO] (9/10) `chart.resize()` manual tidak perlu karena sudah ada ResizeObserver.
- R5 [INFO] (7/10) Esc di Fullscreen API tidak sampai ke keydown halaman. Keluar ditangani lewat `fullscreenchange`, dan `requestFullscreen` wajib dipanggil dari gestur pengguna (klik/keydown).
- R6 [INFO] (6/10) Tekan lama bisa bentrok dengan crosshair sentuh KLineChart. Spike dulu di langkah 2, dan berhenti sesuai aturan bila bentrok.

VERDICT: disetujui pengguna, siap dibangun.

NO UNRESOLVED DECISIONS
