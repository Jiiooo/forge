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
- [x] pytest, Vitest, `tsc -b` lulus; tes daftar tunggal + tes tanpa literal
- [x] Uji nyata demo: chart M2, M3, H2, H6, H12 tampil; candle M2 dan H6 dicocokkan dengan `copy_rates` terminal (5 candle terakhir sama); replay di M3; alert garis di H2 dibuat; bot preview di M10; favorit tersimpan setelah muat ulang
- [x] Ukuran bundle frontend tidak naik berarti (laporkan)
- [x] Commit + `git push origin main`

## Berhenti dan lapor bila
Rencana bertentangan dengan kode, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)
Dikerjakan 2026-11-23 (Sonnet). Tidak menyentuh kode order, data/instalasi pengguna, `D:\MT5` (hanya DISALIN ke scratch), port 8000.

**Hasil**: pytest penuh lulus (tes baru `test_timeframes.py`: 21 TF urut, durasi, validasi, tanpa literal daftar TF di luar modul), Vitest 815 lulus (+`timeframes.test.ts`, `TfPicker.test.tsx`), `tsc -b` bersih.

**Yang diubah**
- `shared/timeframes.json` (21 TF + grup + `defaultFavorites`), `backend/forge/timeframes.py`, `frontend/src/timeframes.ts` (Tf kini `string` agar TF kustom T17-2 bisa menyusul; `tfMs`, `tfPeriod`, `tfLabel`, `parseTfShortcut`). `protocol.TIMEFRAMES` turunan; `bar_history.TF_MS`, `replay TF_MS`, `candleTimer TF_MS` (kini mendukung semua TF), `LiveChart PERIOD`, `ALERT_TFS` dihapus. Modul alerts/api/bots/drawings/replay_store mengimpor dari `forge.timeframes`.
- `canServe` replay: durasi TF habis dibagi durasi base (W1/MN1 selalu).
- UI: `TfPicker` (tombol favorit + ▾ daftar bergrup + ☆ + pintasan angka+huruf, pref `tfFavorites`; TF aktif non-favorit tetap tampil; HP: tombol tunggal berisi nama TF), `TfSelect` (dropdown bergrup di form alert MT5), properti gambar bergrup. Data lama tanpa migrasi.
- `build-bundle.ps1` menyalin `shared/timeframes.json`; `vite.config` `fs.allow ['..']`; tsconfig `resolveJsonModule`.
- Dua tes lama memakai M2 sebagai TF tidak sah, diganti M7.

**Uji nyata (port 8782, DB uji, salinan terminal demo di scratch, akun demo 10000002)**: `/api/candles` M1..H12 semua 200; candle M2, M3, H2, H6, H12 dibandingkan dengan `copy_rates` klien MT5 terpisah: 4 candle tertutup identik (open/close). UI: chart tampil, daftar lengkap 21 TF bergrup, ☆ H2 menambah favorit dan **tersimpan setelah muat ulang**, pintasan `2` `m` = M2, `1` `2` `h` = H12, replay di M3 jalan (pilih bar awal + Shift+→). Alert garis (hline) di H2 dibuat (200), bot preview di M10 (200, 20 entri, warmup ok). Tidak ada order.
**Bundel**: aset frontend 1.906.116 → 1.910.952 byte (+4,8 KB, 0,25%).

**Catatan untuk reviewer**: (1) `bucketStart` replay membagi epoch UTC untuk TF jam, jadi H4/H6/H8/H12 di replay belum sejajar awal hari jam broker (H4 sudah begitu sebelumnya); perbaikan cocok di T17-2 (`aggregate()`). (2) Uji tampilan HP (lembar pilihan TF) belum dilakukan, hanya CSS. (3) Header chart KLineChart menampilkan angka periode saja ("· 2"), perilaku lama. (4) Terminal salinan di scratch (login demo) mungkin masih berjalan; server uji 8782 milik sesi ini.

## Review (diisi perancang)

Opus, 2026-11-23: **LULUS.** Satu sumber `shared/timeframes.json` + tes tanpa literal; candle 5 TF baru identik dengan `copy_rates`; favorit tersimpan; bundel +4,8 KB; kode order tidak disentuh. Catatan (1) pindah ke T17-2: replay `bucketStart` TF jam belum sejajar awal hari jam broker, diselesaikan bersama `aggregate()`. Sisa: uji HP fisik lembar TF (TODOS).
