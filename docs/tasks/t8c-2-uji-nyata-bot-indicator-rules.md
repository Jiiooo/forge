# Tugas: T8C-2: Uji nyata bot `indicator_rules` 1 hari pasar di akun demo

Status: DITUNDA (uji oleh pengguna sendiri)
Perancang: Opus · Pelaksana: Sonnet (memandu pengguna)

## Tujuan
Membuktikan dengan pasar buka, selama ±1 hari pasar, bahwa bot `indicator_rules` di akun **demo** berperilaku benar:
- membuka posisi hanya di bar yang kondisinya benar, dengan SL dan TP sesuai aturan;
- menutup posisi saat sinyal berlawanan;
- tidak pernah melewati rem (lot maks, posisi maks, rugi harian);
- berhenti saat saklar Matikan semua bot ditekan;
- melanjutkan dengan benar setelah server restart.

Acuan:
- docs/designs/tahap-8-plan.md, "Selesai bila" 8C
- Laporan + Review di docs/tasks/t8c-0-strategi-indicator-rules.md (semantik kondisi n-1/n-2, close intent, pratinjau) dan docs/tasks/t8c-1-ui-bot-indicator-rules.md
- Rem Tahap 6 (docs/designs/tahap-6-plan.md); uji bot T6-4 (docs/tasks/ terkait) sebagai pola

## Aturan
- **Hanya akun demo.** Sebelum Mulai, baca `trade_mode` akun dari `/api/accounts`. Bila bukan demo, berhenti.
- Sesi AI tidak menyetel `TRADEDESK_ALLOW_REAL` dan tidak menyalakan saklar real.
- Batas bot konservatif: lot maks 0,01, posisi maks 1, rugi harian ≤ 2 %, risiko % sesuai bawaan.
- Server/terminal hanya di-restart setelah pengguna menjawab "ya". Password hanya diketik pengguna.
- Tidak ada perubahan kode. Bug dicatat, bot dijeda, lalu berhenti dan lapor; Opus yang menulis perbaikan.
- Bot dan posisi milik pengguna lain (mis. bot `sma_cross` yang ada) tidak boleh diubah.

## Langkah
1. **Persiapan:**
   - `git log -1`, `cd frontend && npm run build`, catat `/api/health`;
   - minta "ya", lalu restart server dengan cara yang dipakai pengguna;
   - catat bot yang sudah ada (baca saja).
2. **Pilih aturan** yang cukup sering memberi sinyal dalam 1 hari, misalnya **EURUSD atau XAUUSD M5**:
   - Beli: MACD(12,26,9) MACD memotong Signal ke atas DAN RSI(14) > 50;
   - Jual: MACD memotong Signal ke bawah DAN RSI(14) < 50;
   - SL 1,5 × ATR(14), TP 3 × ATR(14), tutup saat berlawanan.

   Pengguna membuatnya di UI dengan bantuan Anda. Lalu **Pratinjau**: catat jumlah sinyal di 20 bar terakhir dan `warmup_ok`.
3. **Mulai bot** (pengguna menekan Mulai). Pantau ±1 hari pasar. Cek berkala (mis. tiap 1–2 jam, atau saat pengguna kembali); tidak perlu terus-menerus. Untuk tiap kejadian bot (event, perintah, posisi):
   - **Masuk:** bar sinyal (waktu buka), lalu hitung ulang sendiri dari `/api/candles` (MACD/Signal/RSI, cara yang sama dengan T8B-2) bahwa kondisi beli/jual benar di bar n-1 dan salah di n-2. Catat lot, SL, TP vs `close ± k×ATR` [measured].
   - **Keluar:** apakah lewat SL, TP, atau close intent (event `close_intent`). Untuk close intent, cek bahwa sinyal lawan memang benar di bar itu.
   - Konflik (event `signal_conflict`), bila ada.
   - Rem: posisi tidak pernah > 1, lot tidak pernah > 0,01.
4. **Restart di tengah** (minta "ya"): restart server saat bot RUNNING. Cek perilaku D2 Tahap 6 untuk demo (bot lanjut setelah syarat terpenuhi, tidak membuka posisi ganda) dan tidak ada intent dari riwayat yang baru dimuat.
5. **Kill switch:** di akhir uji, pengguna menekan "Matikan semua bot". Bot tidak membuka posisi baru; tutup posisi manual tetap bisa.
6. **Penutup:**
   - atas pilihan pengguna, tutup posisi bot yang tersisa (tombol tutup posisi bot) atau biarkan;
   - jeda/hapus bot uji sesuai pilihan pengguna, lalu kembalikan saklar kill sesuai keadaan awal;
   - isi Laporan dengan tabel kejadian [measured] dan tangkapan layar bila ada (`docs/tasks/t8c-2-bukti/`);
   - commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] Bot berjalan ±1 hari pasar di akun demo dengan batas konservatif
- [ ] Setiap posisi dibuka di bar yang kondisinya benar (dihitung ulang); SL/TP sesuai aturan
- [ ] Minimal satu penutupan tercatat (SL/TP/close intent); bila ada close intent, sinyal lawan terbukti benar
- [ ] Rem tidak pernah terlewati
- [ ] Restart tidak memicu posisi ganda atau intent palsu; kill switch menghentikan pembukaan baru
- [ ] Laporan + commit + push

## Berhenti dan lapor bila
- Bot membuka posisi di bar yang kondisinya tidak benar, atau tanpa SL
- Rem terlewati (posisi > 1, lot > 0,01)
- Close intent menutup posisi yang bukan milik bot
- Akun ternyata bukan demo
- Restart menghasilkan posisi ganda

## Laporan (diisi pelaksana)

## Review (diisi perancang)
2026-11-06, Opus: **ditunda atas keputusan pengguna**, diteruskan oleh sesi koordinator: "untuk bot skip aja dulu karena saya ingin mengetest aplikasinya sendiri jika semua sudah di build". Sesi T8C-2 berhenti di persiapan (build lulus, health 2 akun sehat). Tidak ada restart, bot, atau order. Langkah di atas tetap menjadi panduan uji bila pengguna mau. Dicatat di TODOS.md.

