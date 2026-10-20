# Tugas: T5-10 Telusuri alert indikator yang terpicu di tengah bar (temuan T9a #4)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Masalah (terukur, 2026-10-20)
Uji nyata T9a: alert `SMA(2) M1 · harga crossing` di BTCUSD exness-demo-1 dibuat pukul 15:46:43 (jam PC). Alert terpicu dengan `fired_at` 1792486076117 = 15:47:56,1, yaitu detik ke-56 dalam menit. Aturan T5-6 menyatakan alert indikator hanya dicek saat bar **tutup**, yaitu saat bar berikutnya tiba sekitar detik 0. Bukti ada di docs/designs/tahap-5-plan.md, "Hasil uji nyata Tahap 5 (T9a, PC)".

Dugaan, belum dibuktikan:
- (a) jam server broker lebih cepat ±4 dtk dari jam PC, sehingga bar M1 baru memang tiba di detik 56 jam PC; atau
- (b) evaluasi lewat `AlertChecker.set_history` (alerts.py:471-480) saat riwayat dimuat ulang di tengah bar, misalnya sesudah `on_bar` mendeteksi `gap` dan membuang `hist` (:494-502), atau lewat jalur `missing_history` di loop quote; atau
- (c) penyebab lain.

## Lingkup
- Boleh diubah: `backend/tradedesk/alerts.py`, `backend/tradedesk/api.py` (hanya jalur muat riwayat alert), tes `backend/tests/test_alerts_t56.py` (tambah, jangan mengubah tes lama), logging diagnostik di `alerts.py` (`log.info` saat muat ulang riwayat dan saat evaluasi bar tutup, berisi key + waktu bar), dan bagian "Laporan" file ini.
- TIDAK boleh: kode order/akun, `tests/test_alerts.py` Tahap 4, DB/password pengguna, `tailscale serve`.

## Langkah
1. **Reproduksi di tes:** tulis tes yang memodelkan tiap dugaan. Contoh untuk (b): alert dibuat, bar tiba normal, lalu `set_history` dipanggil ulang di tengah bar dengan riwayat yang sama dan close bar berjalan berbeda. Pastikan **tidak** ada pemicu di luar kedatangan bar baru. Bila tes gagal, itulah penyebabnya.
2. **Ukur (a):** tambah ke balasan `GET /api/symbol-info` (atau log debug) waktu tick terakhir dari broker (`time_msc`, sudah UTC sesudah offset) bersama jam server. Di uji nyata, bandingkan keduanya beberapa kali dan catat selisihnya.
3. **Perbaikan sesuai penyebab:**
   - (b) evaluasi indikator hanya boleh terjadi di `on_bar` saat `t > cur_t`. `set_history` cukup mengisi riwayat dan **mencatat waktu bar tutup terakhir yang sudah dievaluasi**, tanpa memicu, kecuali ada bar tutup baru yang belum pernah dievaluasi sejak alert dibuat. Ini tetap mencegah celah saat server mati, tanpa repaint.
   - (a) bukan bug. Tampilkan `fired_at` berdasarkan waktu buka bar berikutnya (waktu broker, UTC ms) sebagai `bar_close_t`, dan catat di dokumen bahwa jam PC dan broker bisa selisih beberapa detik.
4. **Logging:** satu baris log per muat ulang riwayat (key, jumlah bar, alasan: start/buat alert/gap). Pakai ini untuk menjawab risiko review T5-6 tentang muat ulang 5000 candles yang sering di M1.
5. **Uji nyata kecil** (sesudah koordinasi dengan pengguna lewat Opus): server pengguna perlu dihentikan sebentar seperti di T5-9a. Jangan jalankan uji nyata tanpa pesan dari Opus bahwa pengguna sudah setuju. Bila belum ada, tulis BELUM.

## Kriteria selesai
- [ ] Penyebab ditunjukkan dengan tes yang gagal sebelum perbaikan dan lulus sesudahnya, atau dibuktikan (a) dengan angka selisih jam
- [ ] `pytest -q` lulus (sebutkan jumlah); `tests/test_alerts.py` tidak diubah
- [ ] Laporan diisi; commit hanya file dalam lingkup

## Berhenti dan lapor bila
- Penyebab tidak bisa direproduksi di tes dan uji nyata belum diizinkan
- Perbaikan butuh mengubah cara chart/worker mengirim Bar

## Laporan (diisi pelaksana)
- **Penyebab (b) terbukti di tes:** `test_history_reload_mid_bar_does_not_fire` gagal sebelum perbaikan. `set_history` selalu memanggil `_eval_indicators`, jadi muat ulang riwayat di tengah bar (mis. setelah gap atau jalur `missing_history`) memakai close bar tutup terakhir versi broker yang bisa beda dari yang terlihat lewat `on_bar`, lalu memicu alert di tengah bar (detik 56). Dugaan (a) belum diukur: butuh uji nyata, **BELUM** (tidak ada pesan Opus bahwa pengguna setuju). Selisih jam tidak dijelaskan oleh tes ini, jadi bisa jadi penyebab tambahan.
- **Perbaikan** (`alerts.py`): `evaluated_t[key]` mencatat waktu bar berjalan saat evaluasi terakhir. `set_history` hanya mengevaluasi bila belum pernah dievaluasi (start server) atau ada bar tutup baru (`bars[-1].t > evaluated_t`); muat ulang di bar yang sama hanya mengisi riwayat. `on_bar` mengisi `evaluated_t`; dilepas bersama langganan.
- **Logging:** `log.info` per muat ulang riwayat (key, jumlah bar, bar berjalan, alasan) dan per evaluasi bar tutup. Param `reason` ada tapi api.py belum mengisinya (default "muat"). Langkah 2 (`time_msc` di symbol-info) dan penamaan `bar_close_t` tidak dikerjakan; menunggu uji nyata.
- Tes tambahan di `test_alerts_t56.py`: mid-bar tidak memicu; bar tutup terlewat (server mati) tetap dievaluasi. `pytest -q` penuh: 390 lulus; `test_alerts.py` tidak diubah.
- Catatan: saya sempat menjalankan `git stash` keliru, langsung `stash pop`; tidak ada perubahan hilang.

## Review (diisi perancang)
**Diterima sebagian (Opus, 2026-10-20).** Penyebab (b) terbukti: ada tes yang gagal sebelum perbaikan. Perbaikan 4a523fa membuat `set_history` hanya mengevaluasi saat start atau saat ada bar tutup baru. Diperiksa ulang: `pytest -q` 390 lulus, `test_alerts.py` tidak diubah, tree bersih, stash list kosong. Pelaksana sempat memakai `git stash` (melanggar aturan sesi) lalu langsung `pop`, dan tidak ada yang hilang. Saat start server, bar tutup terakhir tetap dievaluasi sekali (mengejar pemicu yang terlewat selama server mati); ini disengaja.
**Belum:** dugaan (a), selisih jam broker vs PC, belum diukur, dan uji nyata ulang alert indikator belum dilakukan. Keduanya butuh izin pengguna untuk menghentikan server sebentar. Server pengguna masih memakai alerts.py lama sampai di-restart.
**Uji nyata ulang (Opus, 2026-10-20, dengan izin pengguna):**
- Selisih jam diukur langsung lewat MT5 (exness-demo-1, `trade_mode` 0 = demo; 57 tick BTCUSD dalam 60 dtk): `time_msc` broker − jam PC = min 4498, **median 4736**, maks 4762 ms. Jam broker ±4,7 dtk lebih cepat dari PC, jadi dugaan (a) **juga benar**: "detik 56 jam PC" = detik ±0,7 jam broker.
- Kode 4a523fa, server uji 8026 (DB uji): SMA(2) dan SMA(3) M1 dibuat 16:44:26, keduanya `fired` 16:44:55,8 jam PC = **±0,6 dtk setelah bar M1 tutup menurut jam broker**. LULUS. Posisi/order kedua akun kosong.
- Kesimpulan temuan T9a #4: di uji T9a pemicu kemungkinan memang saat bar tutup (selisih jam), dan jalur `set_history` yang bisa memicu di tengah bar (b) sudah ditutup. Catatan: log `tradedesk.alerts` level INFO tidak muncul di stdout server (logging belum dikonfigurasi), jadi jumlah muat ulang riwayat tetap belum terukur.
- Server pengguna dijalankan lagi dengan kode terbaru (HTTPS 200).
