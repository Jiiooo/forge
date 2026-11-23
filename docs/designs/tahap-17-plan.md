# Tahap 17: Timeframe lengkap

Status: DISETUJUI pengguna 2026-11-23. D1 = TF kustom juga di alert dan bot.
Sumber: permintaan pengguna 2026-11-23: "buatkan rencana tambah timeframe lengkap".

## Keadaan sekarang
Daftar 9 TF (`M1 M5 M15 M30 H1 H4 D1 W1 MN1`) ditulis ulang di banyak tempat:
- backend: `protocol.TIMEFRAMES`, `bar_history.TF_MS`, validasi di `alerts`, `bots`, `drawings`, `api` (`/candles`, bot preview, layout);
- frontend: `api.TIMEFRAMES`/`Tf`, `replay/controller.TF_MS`, `chart/candleTimer.TF_MS`, `alerts/alertLines.ALERT_TFS`, Topbar (9 tombol), pemilih TF di alert/bot/properti gambar, `layout/layoutDoc`.

`mt5gw` memetakan nama ke `mt5.TIMEFRAME_<nama>`, jadi semua TF resmi MT5 sudah bisa diambil tanpa kode baru di worker.

## A. 21 timeframe resmi MT5 (T17-1)
M1 M2 M3 M4 M5 M6 M10 M12 M15 M20 M30 · H1 H2 H3 H4 H6 H8 H12 · D1 W1 MN1.

1. **Satu sumber**: `shared/timeframes.json` berisi nama, durasi ms (MN1 = kalender), dan grup (Menit/Jam/Hari). Backend dan frontend membacanya, mengikuti pola `shared/mt5_specs.json`. Semua salinan daftar di atas dihapus. Tes memastikan backend dan frontend memakai daftar yang sama.
2. Semua bagian memakai daftar itu: chart, replay, timer candle, alert (garis, gambar, indikator MT5), bot, visibilitas gambar per TF, layout, sinkron TF multi-chart.
3. **Data lama tetap sah**: layout, alert, bot, dan gambar yang menyimpan TF lama tidak berubah. Visibilitas gambar "hanya TF tertentu" tetap seperti tersimpan, sehingga TF baru tidak otomatis ikut. Untuk itu ada pilihan "semua TF" yang sudah ada.
4. **UI ramah awam**:
   - Topbar menampilkan **TF favorit** sebagai tombol (default 9 TF sekarang, jadi tampilan tidak berubah), ditambah tombol ▾ yang membuka daftar lengkap per grup.
   - Klik ☆ di daftar untuk menambah/mengurangi favorit (disimpan di preferensi).
   - Di HP: satu tombol TF yang membuka lembar pilihan.
   - Pintasan keyboard: ketik angka + huruf (mis. `2` `h` → H2).
5. Indikator MT5 dan Pine tidak bergantung pada TF; CSV emas tetap berlaku. Uji 2 TF baru dibandingkan dengan nilai terminal.

## B. Timeframe kustom (T17-2)
Contoh: M7, M45, H5, D2. Dibuat dengan menggabungkan candle TF resmi.

1. Format: `M<n>` (n 1..1439), `H<n>` (n 1..23), `D<n>` (n 2..7). Sumber = TF resmi terbesar yang membagi habis durasinya (M45 dari M15, H5 dari H1, M7 dari M1, D2 dari D1).
2. **Penggabungan di backend** (satu fungsi `aggregate()` dipakai `/candles`, live, `bar_history`, replay):
   - candle intraday disejajarkan ke awal hari jam broker (sama seperti cara MT5);
   - candle terakhir yang belum selesai diperbarui dari tick;
   - `D<n>` disejajarkan ke 1 Jan 1970 (seperti TradingView);
   - celah akhir pekan tidak membuat candle kosong.
3. Batas wajar: maksimum 5000 candle hasil (aturan `/candles` lama). Bila sumber butuh > 100 000 bar M1, minta TF sumber yang lebih besar, atau tolak dengan pesan ramah.
4. UI: di daftar TF ada "Buat timeframe sendiri…" (angka + satuan menit/jam/hari, pratinjau "1 candle = 45 menit"), bisa dijadikan favorit.
5. **Keputusan D1 (pengguna)**: TF kustom berlaku di **chart, replay, dan gambar saja** (rekomendasi, lebih sederhana dan cepat), atau juga di **alert dan bot**. Alert/bot butuh penggabungan berjalan terus di server (`bar_history`) dan tes lebih banyak, sekitar +1 tugas.

## Dampak ukuran/performa
- Tanpa dependensi baru. JSON daftar TF < 2 KB.
- TF kustom: penggabungan O(n) di Python, < 20 ms untuk 5000 candle. Memori `bar_history` hanya untuk pasangan simbol+TF yang dipakai alert/bot.
- Topbar tidak bertambah lebar karena memakai favorit.

## Uji
- pytest: daftar TF tunggal, validasi semua endpoint, migrasi data lama, `aggregate()` (penyejajaran harian, akhir pekan, candle berjalan, batas 5000), live update.
- Vitest: pemilih TF + favorit, replay `tfMs` semua TF, timer candle (termasuk D1/W1/MN1, yang dulu dikecualikan).
- Uji nyata demo port 8782: chart M2, H6, H12, M45, H5; replay M3; alert garis di H2; bot preview di M10 (dan TF kustom bila D1 = ya). Candle M2/H6 dicocokkan dengan terminal MT5.
- Tanpa order (tidak menyentuh kode order).

## Urutan
T17-1 (21 TF resmi) → `/review` → T17-2 (TF kustom: chart, replay, gambar) → `/review` → T17-3 (TF kustom di alert dan bot, `bar_history`) → `/review` → QA → installer 0.18.0 → pasang di laptop pengguna.

## Review rencana (Opus, gaya /plan-eng-review, 2026-11-23)
- Risiko 1: daftar TF tersebar di 25 file, sehingga mudah ada yang terlewat. Mitigasi: satu sumber `shared/timeframes.json` + tes grep yang gagal bila ada literal daftar TF di luar modul itu.
- Risiko 2: TF kustom bisa salah sejajar dengan MT5 (awal hari jam broker, DST). Mitigasi: penyejajaran memakai offset server yang sudah dideteksi worker. Tes dengan data M1 nyata dibandingkan hasil `copy_rates` H2/H4 (TF resmi sebagai pembanding).
- Risiko 3: replay memakai `tfMs` dan `canServe(tf >= baseTf)`, padahal TF kustom tidak selalu kelipatan base (M7 vs base M5). Mitigasi: `canServe` mensyaratkan habis dibagi.
- Data pengguna aman: tidak ada migrasi skema yang mengubah isi lama.
