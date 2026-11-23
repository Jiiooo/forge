# Tugas: T17-1 21 timeframe resmi MT5 + TF favorit

Status: SIAP (Tahap 17 disetujui pengguna 2026-11-23)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Kerjakan bagian **A** di `docs/designs/tahap-17-plan.md` (baca seluruhnya, termasuk "Review rencana"). Setelah tugas ini, semua fitur menerima 21 TF resmi MT5 dari satu sumber `shared/timeframes.json`, dan Topbar memakai TF favorit + daftar lengkap. TF kustom BUKAN bagian tugas ini (T17-2/T17-3), tapi rancang `shared/timeframes.json` dan helper durasi agar mudah diperluas.

## Langkah
1. `shared/timeframes.json`: daftar urut 21 TF `{name, ms (MN1: null + "calendar": true), group: "Menit"|"Jam"|"Hari"}`. Loader Python (`forge/timeframes.py`: `TIMEFRAMES`, `tf_ms(tf)`, `is_valid(tf)`) dan TS (`frontend/src/timeframes.ts`, impor JSON lewat Vite). `protocol.TIMEFRAMES` dan `api.TIMEFRAMES` jadi turunan dari sini. Cek apakah `build-bundle.ps1` sudah menyalin `shared/` (ya untuk mt5_specs) dan apakah JSON ikut ke dist frontend.
2. Hapus semua salinan daftar/peta durasi: `bar_history.TF_MS`, `replay/controller.TF_MS`, `chart/candleTimer.TF_MS` (dukung juga D1/W1/MN1), `alerts/alertLines.ALERT_TFS`, validasi di `alerts`, `bots`, `drawings`, `api`. Tes "tidak ada literal daftar TF" (grep pola `'M1', 'M5'` dll. di luar modul timeframes).
3. `canServe` replay: syarat habis dibagi (lihat Review rencana, Risiko 3).
4. Topbar: tombol favorit (default 9 TF lama, jadi tampilan awal tidak berubah) + tombol ▾ untuk daftar lengkap per grup dengan ☆ untuk favorit (simpan di preferensi yang sudah ada, kunci `forge.*`). Pintasan ketik angka+huruf. HP: satu tombol yang membuka lembar pilihan. Pemilih TF di alert/bot/properti gambar memakai daftar yang sama (dropdown bergrup). Teks ramah awam.
5. Data lama: layout/alert/bot/gambar tersimpan tetap sah, tanpa migrasi.
6. Dokumen: panduan pengguna (bagian timeframe), `CLAUDE.md` status.

## Lingkup larangan
Tidak menyentuh kode order, data/instalasi pengguna, `D:\MT5` (hanya baca/salin ke scratch), port 8000. Uji di 8782 (lihat cara di `docs/tasks/t16-1-rename-internal.md` Laporan).

## Kriteria selesai
- [ ] pytest, Vitest, `tsc -b` lulus; tes daftar tunggal + tes tanpa literal
- [ ] Uji nyata demo: chart M2, M3, H2, H6, H12 tampil; candle M2 dan H6 dicocokkan dengan `copy_rates` terminal (5 candle terakhir sama); replay di M3; alert garis di H2 dibuat; bot preview di M10; favorit tersimpan setelah muat ulang
- [ ] Ukuran bundle frontend tidak naik berarti (laporkan)
- [ ] Commit + `git push origin main`

## Berhenti dan lapor bila
Rencana bertentangan dengan kode, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
