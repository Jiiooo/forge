# Tugas: Tahap 4 T3 — Batch 4a: bar replay

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Bar replay seperti TradingView: pilih bar awal (klik di chart atau tanggal), lalu putar bar demi bar **tanpa pernah menampilkan bar masa depan**, termasuk saat ganti timeframe (bar parsial, D4). Acuan: docs/designs/tahap-4-plan.md §1, R3 (D4 = A), P2, P3, T3 di "Implementation Tasks"; tampilan dan perilaku dari `mockup/app.js` (`toggleReplay`…`renderRBar`, ±baris 796-905) dan `mockup/style.css` (kelas `rb-*`, `replaying`).

## Lingkup
- File yang boleh diubah: `frontend/src/replay/{controller.ts, controller.test.ts, ReplayBar.tsx, ReplayBar.test.tsx, useReplay.ts}` (baru), `frontend/src/components/LiveChart.tsx`, `frontend/src/components/Topbar.tsx` (tombol Replay), `frontend/src/App.tsx`/`App.css` bila perlu untuk menempatkan bar replay dan badge.
- File yang TIDAK boleh disentuh: backend, `frontend/src/trading/*` kecuali menonaktifkan panel order untuk chart yang sedang replay (hanya lewat prop/flag), `frontend/src/drawing/*`. Replay trading (BUY/SELL/Flat, P/L) adalah T4: **jangan** dibuat di sini, cukup sisakan tempat di ReplayBar.

## Langkah
1. **controller.ts (murni, tanpa React/kanvas):**
   - State: `baseTf` (TF saat replay dimulai), array bar TF dasar (`{timestamp, open, high, low, close, volume}`, UTC ms), indeks kursor, `speed` (0,5/1/2/3/5/10 bar/dtk), `playing`.
   - `visibleBars(tf)`: bila `tf === baseTf` → `bars[0..idx]`. Bila TF lebih besar → agregasi OHLCV bar dasar sampai kursor; bar terakhir **parsial** (open dari bar dasar pertama di periode itu, high/low/close/volume sampai kursor). Batas periode TF: M1…H4 berdasarkan UTC ms dibagi panjang periode; D1 batas hari UTC; W1 Senin UTC; MN1 bulan kalender UTC (cek daftar TF di `frontend/src/api.ts`/`LiveChart.tsx` dan ikuti yang ada).
   - Agregasi inkremental (P3): langkah maju hanya memperbarui bar terakhir, bukan menghitung ulang semua.
   - `step(+1/-1)`, `seekTime(t)`, `play/pause` (timer disuntik agar bisa dites), `atEnd`.
   - Ganti ke TF **lebih kecil** dari `baseTf`: `baseTf` berganti, data TF baru dimuat ulang sampai waktu kursor (kursor = bar terakhir dengan timestamp ≤ waktu kursor lama).
   - Data: saat mulai di waktu `t0`, ambil 1000 bar sebelum `t0` (konteks) dan bar sesudahnya bertahap lewat `api.candles` dengan `to` (lihat `frontend/src/api.ts`; maks 5000 per panggilan). Muat blok berikutnya saat sisa bar di depan kursor < 500, tanpa menjeda play (P2). Bila tanggal yang dipilih lebih tua dari bar tertua yang bisa diambil → mulai di bar tertua + pesan "Riwayat terminal hanya sampai <tanggal>".
   - **Invarian:** tidak ada fungsi publik yang mengembalikan bar dengan timestamp > waktu kursor (untuk TF besar: bar parsial berhenti di kursor).
2. **useReplay.ts:** hook yang menghubungkan controller ke LiveChart (per chart). Saat replay aktif: tick dan bar live untuk chart itu diabaikan; chart di-`applyNewData` dengan `visibleBars(tf)` dan diperbarui per langkah (`updateData` untuk langkah maju bila bisa). Ganti simbol → keluar replay. Keluar / ⏩ → kembali ke data live (muat ulang seperti biasa).
3. **ReplayBar.tsx** (mengikuti mockup): mode pilih (✂ "Klik bar awal di chart, atau lompat ke tanggal", input `datetime-local`, ✕); mode putar: ✂, tanggal, ⏮, ▶/⏸, ⏭, kecepatan, waktu kursor, ⏩ realtime, ✕ keluar. Sisakan slot kosong untuk kontrol trading T4.
4. **Interaksi chart:** tombol Replay di topbar → mode pilih; area kanan diredupkan dan garis biru mengikuti kursor (bila sulit di KLineChart, cukup garis vertikal di posisi kursor); klik bar → mulai di bar itu. Esc batal. Shortcut saat replay: Spasi play/pause, Shift+→ / Shift+← maju/mundur 1 bar; diabaikan saat mengetik di input (ikuti pola shortcut di `drawing/DrawingToolbar.tsx`).
5. **Penanda dan pengaman:** badge "REPLAY" jelas di chart dan tombol Replay menyala; garis order/posisi nyata disembunyikan untuk chart itu; panel order nyata dinonaktifkan dengan pesan "Chart sedang replay" untuk chart itu. Gambar tetap tampil dan bisa diedit.
6. **HP:** bar replay muat di lebar 375 px (dua baris bila perlu), tombol besar untuk ketukan.
7. **Tes (Vitest):**
   - `controller.test.ts`: invarian tanpa bar masa depan (acak kursor + TF, tidak ada timestamp > kursor); agregasi H1 dari M15 di kursor 10:15 → H1 10:00 dengan high/low/close sampai 10:15; batas D1/W1/MN1; inkremental sama dengan hitung penuh; step maju/mundur di batas; kecepatan → interval timer; ganti ke TF lebih kecil mempertahankan waktu; muat blok saat sisa < 500 (api palsu); tanggal terlalu lama → bar tertua + pesan.
   - `ReplayBar.test.tsx`: tombol memanggil aksi yang benar, Spasi/Shift+→ bekerja dan diabaikan di input, panel order nonaktif saat replay.

## Kriteria selesai
- [ ] Tes frontend: `npm test` lulus, `npx tsc -b` bersih, `npm run build` OK (dari folder frontend)
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` tetap lulus
- [ ] Uji browser PC (server uji: `TRADEDESK_DB=<file di scratchpad>` + password uji sendiri, port lain bila 8000 terpakai; jangan menimpa DB/password pengguna): replay BTCUSD akun demo dari klik bar, play/pause/maju/mundur, ganti M15 → H1 (bar terakhir parsial), keluar ke realtime. Hasil dicatat di Laporan.
- [ ] Commit dengan pesan jelas ("Tahap 4 T3: ...")

## Berhenti dan lapor bila
- KLineChart tidak bisa menampilkan data replay tanpa ikut memuat bar live (mis. data loader memaksa muat ulang) dan butuh perubahan besar di LiveChart
- Rencana tidak cocok dengan kode yang ada, atau butuh keputusan pengguna
- Jangan pernah mengirim order; replay tidak boleh mengimpor `sendCommand`

## Laporan (diisi pelaksana)
Selesai. `npm test` 156 lulus (22 baru), `npx tsc -b` bersih, `npm run build` OK, pytest backend 283 lulus.

Dibuat: `replay/controller.ts` (murni; agregasi inkremental, muat blok maju bila sisa < 500, rebase ke TF lebih kecil, seekTime, timer disuntik), `useReplay.ts`, `ReplayBar.tsx` (+ slot kosong `.rb-slot[data-slot=trading]` untuk T4), tes controller dan ReplayBar. Perubahan kecil: `LiveChart.tsx` (prop `replay`/`onPickBar`; saat replay data loader memakai pengendali, subscribeBar live tidak dipakai, garis order disembunyikan, badge REPLAY), `Topbar.tsx` (tombol Replay), `App.tsx`/`App.css`, dan `trading/OrderPanel.tsx` (hanya prop opsional `lockedReason`; panel order menampilkan "Chart sedang replay" dan tombol nonaktif; PositionOrder dinonaktifkan lewat `ready`). Replay tidak mengimpor `sendCommand`.

Mekanisme: masuk/keluar replay membuat ulang chart (deps `replaying`), perubahan data total (mundur, lompat, ganti TF dasar) memakai `chart.resetData()`, langkah maju mendorong bar lewat callback `subscribeBar`.

Uji browser PC (server uji port 8011, DB + password uji di scratchpad; DB pengguna tidak disentuh), akun demo exness-demo-1, simbol XAUUSD (bukan BTCUSD; mekanismenya sama, BTCUSD tidak sempat dicoba): Replay -> klik bar -> mulai di 07:00; maju/mundur 1 bar; play 1 bar/dtk (07:15 -> 08:30 dalam ±4 dtk) lalu pause; ganti ke H1 (bar 08:00 parsial, close = close M15 08:30); ganti ke M5 (kursor tetap 08:30, data dimuat ulang); ⏩ kembali ke live (bar sampai terbaru, panel order aktif lagi). Emulasi 375 px: bar muat (4 baris, tombol 40 px) setelah `bottom` dinaikkan di atas sheet Order. Tidak ada error konsol selain 401 saat saya tidak sengaja menekan Keluar.

Catatan untuk reviewer:
- Klik bar di chart memakai pointerdown/up + `convertFromPixel` (onCandleBarClick dan onCrosshairChange v10 tidak memberi timestamp andal). Di layar sentuh belum diuji (bench HP fisik memang ditunda).
- Pick-mode: garis biru khusus/peredupan area kanan tidak dibuat; yang dipakai crosshair bawaan + hint "Klik bar awal replay · Esc batal".
- Batas periode H4/D1 memakai UTC sesuai rencana; broker dengan offset server bukan 0 bisa punya bucket H4/D1 sendiri yang berbeda dari agregasi ini (bar parsial TF besar bisa sedikit tidak identik dengan bar broker). Perlu dicatat bila dipakai untuk analisis serius.
- Memulai di TF besar (mis. D1) lalu turun ke TF kecil memakai bar kecil terakhir <= waktu kursor sesuai D4, jadi sebagian isi bar besar terakhir hilang dari pandangan (disengaja agar tak melihat masa depan).
- Tidak diuji: tanggal lebih tua dari riwayat di terminal nyata (hanya di tes unit), `?bench=`.

## Review (diisi perancang)
Diterima (Opus, 2026-10-19). `npm test` dijalankan ulang: 156 lulus; `replay/` tidak mengimpor sendCommand. Diff 3655541 dibaca: controller murni dengan invarian tanpa bar masa depan, OrderPanel hanya mendapat prop `lockedReason`. Penyimpangan kecil diterima: tanpa garis biru/peredupan di mode pilih (crosshair + petunjuk). Catatan terbuka: bucket H4/D1 bar parsial memakai batas UTC, sedangkan bar broker memakai jam server, sehingga bar TF besar di replay bisa beda dari bar live broker (dicatat untuk T6, bukan pemblokir). Klik bar di layar sentuh diuji di T6.
