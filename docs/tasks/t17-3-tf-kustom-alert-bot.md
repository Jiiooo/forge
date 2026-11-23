# Tugas: T17-3 Timeframe kustom di alert dan bot

Status: SELESAI (menunggu review Opus) (keputusan D1 pengguna 2026-11-23: TF kustom juga di alert dan bot)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
TF kustom (`M<n>`, `H<n>`, `D<n>`, lihat `forge/timeframes.py` dan `forge/aggregate.py` dari T17-2) bisa dipakai di semua jenis alert (garis, gambar, indikator MT5) dan bot (`indicator_rules` + preview). Baca dulu Laporan di `docs/tasks/t17-2-tf-kustom-chart.md`, bagian "Rancangan (untuk T17-3)".

## Langkah
1. Validasi: ganti `tf not in TIMEFRAMES` menjadi `is_valid(tf)` di `alerts.py` (3 tempat + `drawing_ref`), `bots.py`, `api.py` (bot preview). Pesan galat ramah awam (`tf_error_text`).
2. `bar_history.py`: pakai `tf_ms()` (bukan dict `TF_MS` resmi) agar TF kustom jalan. Candle datang dari worker yang sudah menggabungkan, jadi tidak boleh ada penggabungan ganda. Batas jendela 2000/5000 tetap berlaku. Periksa juga deteksi "candle tertutup" untuk kotak terakhir hari yang lebih pendek: kotak dianggap tutup saat kotak berikutnya muncul, bukan saat `t + durasi`.
3. Frontend: `Mt5AlertForm` dan form bot menerima TF kustom (pakai `TfSelect` + grup "Buatan sendiri" dari favorit); hapus fallback ke H1. Alert gambar di TF kustom tidak lagi ditolak.
4. Timer candle kustom intraday (Batas #3 T17-2): hitung mundur memakai akhir kotak sebenarnya (min(awal+durasi, awal hari broker berikutnya)). Cermin di `bucket_start`.
5. Dokumen: panduan pengguna (alert/bot di TF kustom), `CLAUDE.md` status.

## Lingkup larangan
Tanpa kode order (eksekusi bot ke MT5 tidak diubah; hanya validasi TF dan sumber bar). Tanpa data/instalasi pengguna, `D:\MT5` hanya baca/salin ke scratch, port 8000 tidak disentuh, jangan matikan proses yang bukan milik sesi ini. Uji di 8782. Akun demo saja; jangan nyalakan saklar real. Matikan server dan terminal uji milik sendiri setelah selesai.

## Kriteria selesai
- [x] pytest: validasi TF kustom di alert/bot/preview, `bar_history` TF kustom (tanpa penggabungan ganda, kotak terakhir hari), alert MT5 dan `indicator_rules` memicu di M45; Vitest: form alert/bot + timer kotak terakhir
- [x] Uji nyata demo 8782: alert garis di M45 dibuat dan memicu (atau dievaluasi di log), alert indikator MT5 di H5, bot preview di M7 (200, warmup ok). Bot TIDAK dinyalakan untuk order kecuali mode demo dan pengguna sudah setuju; preview cukup.
- [x] pytest, Vitest, `tsc -b` lulus; commit + `git push origin main`

## Berhenti dan lapor bila
Perlu mengubah kode order, rencana bertentangan dengan kode, atau butuh keputusan pengguna.

# Tugas: T17-3 Timeframe kustom di alert dan bot

Status: SELESAI (menunggu review Opus) (keputusan D1 pengguna 2026-11-23: TF kustom juga di alert dan bot)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
TF kustom (`M<n>`, `H<n>`, `D<n>`, lihat `forge/timeframes.py` dan `forge/aggregate.py` dari T17-2) bisa dipakai di semua jenis alert (garis, gambar, indikator MT5) dan bot (`indicator_rules` + preview). Baca dulu Laporan di `docs/tasks/t17-2-tf-kustom-chart.md`, bagian "Rancangan (untuk T17-3)".

## Langkah
1. Validasi: ganti `tf not in TIMEFRAMES` menjadi `is_valid(tf)` di `alerts.py` (3 tempat + `drawing_ref`), `bots.py`, `api.py` (bot preview). Pesan galat ramah awam (`tf_error_text`).
2. `bar_history.py`: pakai `tf_ms()` (bukan dict `TF_MS` resmi) agar TF kustom jalan. Candle datang dari worker yang sudah menggabungkan, jadi tidak boleh ada penggabungan ganda. Batas jendela 2000/5000 tetap berlaku. Periksa juga deteksi "candle tertutup" untuk kotak terakhir hari yang lebih pendek: kotak dianggap tutup saat kotak berikutnya muncul, bukan saat `t + durasi`.
3. Frontend: `Mt5AlertForm` dan form bot menerima TF kustom (pakai `TfSelect` + grup "Buatan sendiri" dari favorit); hapus fallback ke H1. Alert gambar di TF kustom tidak lagi ditolak.
4. Timer candle kustom intraday (Batas #3 T17-2): hitung mundur memakai akhir kotak sebenarnya (min(awal+durasi, awal hari broker berikutnya)). Cermin di `bucket_start`.
5. Dokumen: panduan pengguna (alert/bot di TF kustom), `CLAUDE.md` status.

## Lingkup larangan
Tanpa kode order (eksekusi bot ke MT5 tidak diubah; hanya validasi TF dan sumber bar). Tanpa data/instalasi pengguna, `D:\MT5` hanya baca/salin ke scratch, port 8000 tidak disentuh, jangan matikan proses yang bukan milik sesi ini. Uji di 8782. Akun demo saja; jangan nyalakan saklar real. Matikan server dan terminal uji milik sendiri setelah selesai.

## Kriteria selesai
- [x] pytest: validasi TF kustom di alert/bot/preview, `bar_history` TF kustom (tanpa penggabungan ganda, kotak terakhir hari), alert MT5 dan `indicator_rules` memicu di M45; Vitest: form alert/bot + timer kotak terakhir
- [x] Uji nyata demo 8782: alert garis di M45 dibuat dan memicu (atau dievaluasi di log), alert indikator MT5 di H5, bot preview di M7 (200, warmup ok). Bot TIDAK dinyalakan untuk order kecuali mode demo dan pengguna sudah setuju; preview cukup.
- [x] pytest, Vitest, `tsc -b` lulus; commit + `git push origin main`

## Berhenti dan lapor bila
Perlu mengubah kode order, rencana bertentangan dengan kode, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)
**Hasil:** semua kriteria tercentang. pytest 1181 lulus, Vitest 829 lulus, `tsc -b` bersih. Tanpa kode order; port 8000 dan `D:\MT5` tidak disentuh (terminal demo disalin ke scratch).

**Perubahan:**
- Backend: `alerts.py` (3 validator + `drawing_ref` + `bar_index`), `bots.py`, `api.py` (preview) memakai `is_valid` + `tf_error_text`; `bar_history.py` memakai `tf_ms()` (tanpa penggabungan ganda: bar dari worker dipakai apa adanya). Bar tutup dideteksi saat bar berikutnya muncul; celah = selisih > durasi nominal, jadi kotak terakhir hari yang pendek bukan celah (tes M50). `test_timeframes.py` disesuaikan (`bar_history` tak lagi punya `TF_MS`).
- Tes baru: validasi M45/H5/M7 di alert indikator, bot, preview (200), alert MT5; `bar_history` kotak pendek + celah nyata; alert indikator memicu di M45. Tes lama yang memakai `M7` sebagai TF salah diganti `X7`.
- Frontend: `TfSelect` punya grup "Buatan sendiri" (TF terpilih + favorit kustom lewat `extra`); `Mt5AlertForm` tidak lagi jatuh ke H1 untuk TF kustom dan menerima `customTfs` (diteruskan `App` -> `AlertDialog`). Form bot memakai TF chart (tanpa pemilih), jadi otomatis menerima kustom. Timer: `barCloseMs(start, tf, offsetMs)` memotong kotak terakhir hari; `LiveChart` menyimpan `offset_s` dari `/candles`.

**Uji nyata (demo Exness 10000002, port 8782, DB uji; server + terminal uji dimatikan):** BTCUSD: alert garis di M45 dibuat (200), riwayat M45 dimuat 5001 bar dan dievaluasi; alert indikator MT5 RSI di H5 dibuat (200, aktif, riwayat H5 5001 bar); bot preview M7 200 dengan 20 entri. Alert belum memicu selama uji singkat (harga tidak melintas); pemicuan dibuktikan tes unit M45. Bot tidak dinyalakan, tidak ada order.

**Batas:** pengujian visual form alert di browser belum dilakukan (hanya Vitest); uji HP fisik belum.


## Review (diisi perancang)

## Review (diisi perancang)
