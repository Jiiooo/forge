# Tugas: Tahap 4 T5 — Batch 4d: UI alert + notifikasi

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa membuat, menggeser, mengaktifkan ulang, dan menghapus alert harga dari chart dan tab "Alert". Saat terpicu muncul toast + suara di semua tab, dan notifikasi Android/PC lewat Web Push bila diaktifkan. Akun yang tidak dipantau terlihat jelas. Acuan: docs/designs/tahap-4-plan.md §4, R1 (D2), R2 (D3), T5 di "Implementation Tasks"; mockup `mockup/app.js` (`openAlert`, `addAlert`, garis alert oranye, tab Alert ±baris 464-476, 679-690, 749-751); backend dari T1/T2 (`/api/alerts`, `/api/push/*`, event `alert_fired`, `alerts_changed` dengan `monitored`).

## Lingkup
- File yang boleh diubah: `frontend/src/alerts/*` (baru: `AlertDialog.tsx`, `AlertsTab.tsx`, `alertLines.ts`, `useAlerts.ts`, `notify.ts` + tes), `frontend/public/sw.js` (baru), `frontend/src/api.ts`, `frontend/src/components/{LiveChart,Topbar}.tsx`, `frontend/src/trading/TradeTabs.tsx` (hanya mendaftarkan tab Alert, pola prop seperti `replayJournal`), `frontend/src/App.tsx`/`App.css`, `frontend/vite.config.ts` bila perlu agar `sw.js` disajikan di root.
- File yang TIDAK boleh disentuh: backend (laporkan bila ada yang kurang), `frontend/src/replay/*`, `frontend/src/drawing/*` (kecuali shortcut Alt+A bila harus didaftarkan di sana), `frontend/src/trading/*` selain TradeTabs.

## Langkah
1. **api.ts:** `alerts.list/create/update/remove`, `push.key/subscribe/unsubscribe/test`. Semua POST/PUT/DELETE membawa header `X-TradeDesk` dan body JSON (`{}` bila kosong; lihat catatan T2).
2. **useAlerts.ts:** daftar alert akun aktif + `monitored`; muat ulang saat `alerts_changed`, saat resync, dan saat WS tersambung lagi (pola `useDrawings`/`useTrading`). Saat `alert_fired`: toast "⏰ <simbol> <pesan> @ <harga>" + suara pendek (WebAudio beep, tanpa file), di semua tab yang terbuka. Deduplikasi per `id` agar resync tidak memunculkan toast dua kali.
3. **AlertDialog.tsx:** dibuka dari tombol ⏰ Alert di topbar, Alt+A, dan item "Tambah alert @ harga" di menu klik kanan chart (bila belum ada menu klik kanan, cukup tombol dan Alt+A; laporkan). Isi: harga (bawaan harga kursor/bid), kondisi (Crossing / Naik di atas / Turun di bawah), pesan (≤ 200 karakter). **Peringatan** (catatan review T1): bila kondisi "Naik di atas" dan bid sudah di atas level (atau "Turun di bawah" dan bid sudah di bawah), tampilkan "Harga sudah di atas level ini; alert hanya terpicu setelah harga turun lalu naik lagi melewatinya" dan tetap izinkan membuat. 503 "Menunggu harga" → pesan jelas. id = uuid dari browser (POST idempoten).
4. **alertLines.ts + LiveChart:** garis oranye `⏰ <harga>` untuk alert aktif simbol ini, bisa digeser dengan pola garis order (pilih dulu → geser → chip konfirmasi, `chart/tradeLines.ts` / `TradeLineChip.tsx`); konfirmasi → PUT dengan `version`; 409 → muat ulang + pesan. Akun tidak dipantau (D3) → garis abu-abu putus-putus. Garis disembunyikan saat chart dalam replay.
5. **AlertsTab.tsx** (tab "Alert" di panel bawah, badge jumlah aktif): simbol, kondisi, harga, pesan, status (aktif / terpicu + waktu / "Tidak dipantau" bila akun tidak dipantau), dibuat, tombol aktifkan ulang (alert terpicu), hapus (✕). Kosong: "Belum ada alert. Klik ⏰ Alert di atas atau Alt+A."
6. **Notifikasi (D2):**
   - `public/sw.js`: event `push` → `showNotification(title, {body, tag: id, icon})`; `notificationclick` → fokus/buka aplikasi.
   - `notify.ts`: tombol "Aktifkan notifikasi" (di tab Alert atau pengaturan): cek `window.isSecureContext` dan dukungan `serviceWorker`/`PushManager`. Tidak aman → teks "Notifikasi HP butuh alamat https://<nama-tailscale>; buka lewat alamat itu" (tanpa error). Aman → daftar SW, minta izin, `pushManager.subscribe({userVisibleOnly: true, applicationServerKey})` dengan kunci dari `/api/push/key`, kirim ke `/api/push/subscriptions` dengan label perangkat (user agent pendek). Tombol "Kirim uji" → `/api/push/test`. Tombol "Matikan" → unsubscribe + DELETE.
   - Saat tab terbuka dan terlihat, tidak perlu `Notification` tambahan (toast sudah ada); notifikasi sistem datang dari push.
7. **HP:** dialog jadi lembar bawah; tab Alert terbaca di 375 px.
8. **Tes (Vitest):** dialog (validasi, peringatan sisi, 503), useAlerts (alerts_changed memuat ulang, alert_fired toast sekali walau resync, monitored=false → label), garis geser → PUT dengan harga dan versi yang benar, 409 → muat ulang, tab (aktifkan ulang, hapus), notify.ts (konteks tidak aman → pesan, aman → subscribe + POST dengan API palsu).

## Kriteria selesai
- [ ] `npm test`, `npx tsc -b`, `npm run build` OK; `pytest -q` tetap lulus
- [ ] Uji browser PC (server uji: TRADEDESK_DB + password uji di scratchpad, jangan sentuh milik pengguna): buat alert dekat harga di akun demo, garis muncul, geser lalu konfirmasi, alert terpicu → toast + baris berstatus terpicu, aktifkan ulang, hapus. Di `http://127.0.0.1` (konteks aman) aktifkan notifikasi dan "Kirim uji" bila browser uji mendukung push; bila tidak, catat sebagai belum diuji (diuji di T6 di HP).
- [ ] Commit dengan pesan jelas ("Tahap 4 T5: ...")

## Berhenti dan lapor bila
- Backend kurang sesuatu yang dibutuhkan UI (jangan ubah backend sendiri)
- Rencana tidak cocok dengan kode yang ada, atau butuh keputusan pengguna

## Laporan (diisi pelaksana)
Selesai. `npm test` 205 lulus (23 baru; `PositionOrder.test.tsx` tidak goyah kali ini), `npx tsc -b` bersih, `npm run build` OK (`dist/sw.js` ada), pytest 302 lulus. Backend tidak disentuh dan tidak ada yang kurang.

Dibuat di `frontend/src/alerts/`: `alertLines.ts` (murni), `notify.ts` (beep WebAudio + pendaftaran push dengan lingkungan yang bisa disuntik), `useAlerts.ts`, `AlertDialog.tsx`, `AlertChartLines.tsx` (komponen `AlertLines`; nama berkas beda dari `alertLines.ts` karena Windows tidak membedakan huruf besar/kecil), `AlertsTab.tsx` (+ `NotifyPanel`), tes `alerts.test.tsx` dan `AlertChartLines.test.tsx`; `public/sw.js`. Perubahan lain: `api.ts` (alerts.*, push.*, event `alert_fired`/`alerts_changed` di `Live`), `Topbar.tsx` (tombol ⏰ Alert), `TradeTabs.tsx` (tab Alert lewat prop `alertsPanel`/`alertCount`), `App.tsx`/`App.css` (Alt+A, dialog, toast, garis). `LiveChart.tsx` TIDAK diubah: garis alert adalah komponen sendiri yang menerima `chart` dari App (pola yang sama dengan garis replay), jadi `vite.config.ts` juga tidak perlu diubah (`public/sw.js` disajikan di root oleh dist).

Hal yang perlu diketahui:
- Tidak ada menu klik kanan di chart, jadi dialog hanya dari tombol ⏰ dan Alt+A (Alt+A tidak bentrok dengan alat gambar; diabaikan saat mengetik).
- Garis alert memakai overlay sendiri `tdAlertLine`: klik untuk memilih, geser, chip ✓/✕ (batal otomatis 10 dtk), konfirmasi -> PUT `{version, price}`; galat/409 -> pesan di chip, garis kembali, daftar dimuat ulang. Tersembunyi saat replay. Akun tidak dipantau -> abu-abu putus-putus dengan label "(tidak dipantau)".
- Toast alert 8 dtk di semua tab/akun (dedupe per `id:fired_at`), beep tanpa file suara.
- 503 "Menunggu harga" di dialog diterjemahkan jadi pesan yang jelas; harga bawaan = bid pertama yang masuk.

Uji browser PC (server uji port 8011, DB + password uji di scratchpad), BTCUSD akun demo: dialog (Alt+A/tombol) -> alert Crossing @ 82620 dengan pesan "uji T5" -> garis oranye "⏰ 82620.00" dan badge tab Alert = 1 -> harga menyilang, alert terpicu otomatis (server) -> toast muncul dan baris di tab Alert berstatus "Terpicu 19 Okt, 11.42 @ 82621.88" -> ↻ aktifkan ulang (status Aktif) -> ✕ hapus ("Belum ada alert..."). Lembar bawah dialog di emulasi 375 px bagus. BELUM TERUJI: (1) menggeser garis di browser (drag sintetis alat uji tidak menggerakkan overlay; geser -> chip -> PUT diuji di Vitest dengan chart palsu), (2) Web Push: browser pane menolak izin notifikasi ("Izin notifikasi ditolak di browser", pesan tampil rapi), jadi pendaftaran/Kirim uji/sw.js belum diuji nyata, ditunda ke T6 di HP; (3) peringatan tidak dipantau (D3) di browser, hanya Vitest; (4) tab Alert di 375 px hanya CSS bawaan tabel, tidak dilihat langsung.

## Review (diisi perancang)
Diterima (Opus, 2026-10-19). `vitest run` diulang: 205 lulus. Diff 9bc7cfc dibaca: garis alert sebagai komponen terpisah (LiveChart tidak berubah), dedupe toast per id+fired_at, peringatan sisi di dialog ada. Belum teruji nyata dan masuk T6: geser garis di browser, Web Push + sw.js (browser pane menolak izin), tanda tidak dipantau (D3), tab Alert di 375 px. Menu klik kanan chart belum ada, jadi alert dibuat dari tombol dan Alt+A saja (diterima).
