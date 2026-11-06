# Tugas: T8C-1: UI form bot `indicator_rules` + pratinjau (frontend saja)

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Di tab Bot, pengguna bisa membuat dan mengubah bot `indicator_rules`:
- menyusun 1–2 kondisi per sisi (beli/jual);
- mengatur SL/TP (ATR atau jarak harga) dan "keluar saat sinyal berlawanan";
- melihat pratinjau sinyal 20 bar terakhir **sebelum** menyimpan.

Bot `sma_cross` tetap bekerja seperti sekarang. Backend tidak diubah.

Acuan:
- docs/designs/tahap-8-plan.md: 8C.3, R2
- Laporan + Review di docs/tasks/t8c-0-strategi-indicator-rules.md: bentuk parameter `{entry_buy?, entry_sell?, sl, tp?, exit_on_opposite}`, kondisi kejadian/keadaan, respons `POST /api/bots/preview` `{entries:[{t, conflict, intents}], warmup_ok, min_bars, bars}`
- Backend (baca saja): `backend/tradedesk/strategies/indicator_rules.py` (`validate_condition`, `validate`), `api.py` `/bots/preview`
- Frontend: `src/bots/BotsTab.tsx` (form buat :172, form ubah :60–66 yang kini mengubah semua param jadi angka), `src/api.ts` (`bots`), `src/alerts/Mt5AlertForm.tsx` (pemilih indikator/buffer/op dari T8B-1), `src/components/IndicatorDialog.tsx` (`InputField`), `src/indicators/mt5/specs.ts`

## Lingkup
- Boleh diubah/dibuat:
  - `src/bots/**`
  - `src/api.ts` (tipe bot + `bots.preview`)
  - komponen kondisi bersama dengan alert: ekstrak dari `Mt5AlertForm` bila perlu, **tanpa mengubah perilaku form alert** (tes T8B-1 tetap lulus)
  - CSS, tes Vitest
- TIDAK boleh disentuh: `backend/`, `shared/`, kunci real/rem di UI (saklar real bot, kill switch) selain menampilkannya apa adanya.

## Desain (ditetapkan)
1. **Komponen `ConditionEditor`:** satu kondisi berisi tipe indikator + input, buffer, op, dir, value/other/color.
   - Op mencakup kejadian (`cross_value`, `cross_buffer`, `color_change`, `direction_change`) dan keadaan (`above_value`, `below_value`, `above_buffer`, `below_buffer`, `color_is`).
   - Aturan AD/OBV dan buffer warna sama dengan form alert.
   - Pakai ulang pemilih tipe/input/buffer dari `Mt5AlertForm` lewat komponen bersama. Jangan menulis pemilih kedua.
2. **Form `indicator_rules`** (buat + ubah):
   - Bagian "Beli" dan "Jual", masing-masing 0–2 kondisi. Tombol tambah/hapus kondisi; minimal satu sisi wajib berisi kondisi. Label "semua kondisi harus benar (DAN)".
   - SL wajib: jenis ATR (periode, kali) atau jarak harga.
   - TP opsional: ATR, jarak harga, atau tanpa.
   - Checkbox "Tutup posisi saat sinyal berlawanan".
   - Simbol/TF/akun dan batas (limits) memakai bagian yang sudah ada.
   - **Pratinjau:** tombol "Pratinjau" memanggil `POST /api/bots/preview` dengan parameter saat ini dan menampilkan 20 baris (waktu, Beli/Jual/Tutup/—, SL/TP, tanda konflik). Bila `warmup_ok` false, tampilkan peringatan "data pemanasan kurang".
   - Tombol Simpan boleh dipakai tanpa pratinjau, tetapi teks kecil menyarankan pratinjau dulu.
3. **Perbaiki form ubah** (`BotsTab.tsx:60–66`): form datar angka hanya dipakai untuk `sma_cross`. `indicator_rules` memakai form di atas, dan ubah mengirim parameter lengkap. Tambah tes yang membuktikan parameter bertingkat tidak rusak saat diubah.
4. **Ringkasan bot** di daftar: mis. "indicator_rules · Beli: MACD×Signal naik DAN RSI(14) > 50 · Jual: … · SL 1,5×ATR(14)". Pakai fungsi murni yang dites; boleh memakai ulang `describeMt5` dari alert bila cocok.
5. Error 422 dari backend tampil apa adanya.
6. **HP:** layak di 375 px tanpa scroll horizontal.

## Langkah
1. Baca acuan. Catat di Laporan setiap ketidakcocokan dengan validator backend.
2. Ekstrak komponen bersama (bila perlu) + `ConditionEditor` + tes, lalu commit + push. Tes T8B-1 harus tetap lulus tanpa diubah perilakunya.
3. Form buat/ubah + pratinjau + perbaikan form ubah + ringkasan + tes, lalu commit + push. Tes yang dibutuhkan:
   - parameter terkirim sesuai bentuk backend;
   - 0 kondisi ditolak di UI;
   - lebih dari 2 kondisi tidak bisa ditambah;
   - pratinjau menampilkan 20 baris dan konflik;
   - ubah tidak merusak parameter bertingkat;
   - `sma_cross` tidak berubah.
4. Cek di browser dengan server uji (`TRADEDESK_DB=<file lain>`, password uji sendiri, port 8011, worker palsu; jangan menimpa password pengguna; **jangan menjalankan bot**, cukup buat lalu pratinjau):
   - buat bot "MACD × Signal naik DAN RSI > 50 → beli; kebalikannya → jual; SL 1,5×ATR; tutup saat berlawanan", lalu pratinjau dan simpan dalam keadaan tidak berjalan;
   - ambil tangkapan layar PC dan 375 px ke `docs/tasks/t8c-1-bukti/`.
5. `npm test`, **`npm run build` penuh**, dan `backend/.venv/Scripts/python -m pytest -q` lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [ ] Form `indicator_rules` buat + ubah dengan 1–2 kondisi per sisi, SL/TP, keluar saat berlawanan
- [ ] Pratinjau 20 bar tampil (termasuk konflik dan peringatan pemanasan)
- [ ] Form ubah tidak merusak parameter bertingkat; `sma_cross` tidak berubah
- [ ] Komponen pemilih dipakai bersama dengan form alert; tes T8B-1 lulus
- [ ] Layak di 375 px; tangkapan layar ada
- [ ] npm test, build penuh, dan pytest lulus; commit + push

## Berhenti dan lapor bila
- Validator backend menolak bentuk parameter yang dirancang di sini
- Ekstraksi komponen bersama mengubah perilaku form alert
- Butuh keputusan desain UI di luar rencana

## Laporan (diisi pelaksana)
Status: SELESAI (frontend saja; backend tidak disentuh).

**Dibuat/diubah**
- `alerts/Mt5Picker.tsx` (baru): pemilih tipe + input indikator, dipakai bersama `Mt5AlertForm` dan `ConditionEditor`. `Mt5AlertForm` hanya mengganti blok JSX dengan komponen ini (DOM sama) dan mengekspor `valueBuffers`/`colorBuffers`/`ABSOLUTE_LEVEL`. Tes T8B-1 lulus tanpa diubah.
- `bots/botRules.ts` (murni): draft <-> kondisi backend, `buildParams`, `describeCondition`, `describeBot`. `bots/ConditionEditor.tsx`, `bots/RulesForm.tsx` (form buat+ubah, SL/TP ATR/harga, TP opsional, keluar saat berlawanan, pratinjau 20 baris, konflik, peringatan pemanasan).
- `BotsTab.tsx`: `ParamsForm` mengarah ke `RulesForm` bila `indicator_rules`; form angka datar (`FlatParamsForm`) hanya untuk strategi lain (`sma_cross` tak berubah). Ringkasan bot di kartu (`data-testid=bot-summary`). `NewBot` menampilkan `RulesForm` bila strategi `indicator_rules`.
- `api.ts`: `params` bot jadi `Record<string, any>`, tipe `BotPreview`, `api.bots.preview`. CSS di `App.css`.

**Ketidakcocokan dengan validator backend:** tidak ada. Catatan: kunci buffer/harga memakai huruf besar (`MAIN`, `SIGNAL`, `CLOSE`) mengikuti specs. Pembanding `cross_buffer`/`above_buffer` di bot hanya buffer lain pada indikator yang sama (bot tidak punya instance chart); bot tersimpan dengan pembanding indikator lain tetap dibaca dan dikirim utuh.

**Tes:** `RulesForm.test.tsx` (11 tes: bentuk parameter, 0 kondisi ditolak, maks 2 kondisi, pratinjau 20 baris + konflik + pemanasan, galat 422, ubah tidak merusak parameter bertingkat, ringkasan, sma_cross tetap). `npm test` 556 lulus, `npm run build` penuh berhasil, `pytest` 963 lulus.

**Uji browser** (server uji 8011, FakeMT5 dalam proses, DB/password uji sendiri di scratchpad; data pengguna tidak disentuh; bot TIDAK dijalankan; server uji sudah dimatikan): bot "MACD main x Signal ke atas DAN RSI>50 -> beli; ke bawah DAN RSI<50 -> jual; SL 1,5xATR(14); tutup saat berlawanan" dibuat, dipratinjau (20 baris; data palsu linear jadi tanpa sinyal), disimpan berstatus Berhenti; Parameter lalu Simpan mengembalikan ringkasan yang identik. Satu perbaikan CSS dari temuan PC: `fieldset` meluap 31 px, diperbaiki (`min-inline-size:0`). 375 px: tanpa scroll horizontal (docSW=375). Bukti: `docs/tasks/t8c-1-bukti/pc-800x600.jpg`, `hp-375.jpg`.

**Push:** percobaan pertama gagal (github.com:443 tidak terjangkau), dicoba ulang dan berhasil; `8143088` dan commit T8C-1 (`991eabf`, `3da1a58`) sudah di origin/main.


## Review (diisi perancang)
2026-11-06, Opus: **diterima.**
- Dicek ulang: `npm run build` penuh lulus; `npx vitest run` 556/556; backend dan `shared/` tidak berubah (diff 8143088..HEAD); semua commit ada di origin.
- Tangkapan layar `t8c-1-bukti/pc-800x600.jpg`: ringkasan aturan terbaca ("Beli: MACD … DAN RSI(14) > 50 · Jual: … · SL 1.5×ATR(14) · tutup saat berlawanan"), bot berstatus Berhenti (tidak dijalankan), form "Beli" dengan label DAN.
- Pemilih indikator diekstrak ke `alerts/Mt5Picker.tsx` dan dipakai alert + bot. Tes T8B-1 lulus tanpa diubah. Form ubah datar hanya untuk `sma_cross`; parameter bertingkat dijaga tes.
- Catatan diterima: di bot, pembanding `cross_buffer`/`above_buffer` hanya buffer indikator yang sama (bot tidak punya instance chart). Bentuk lintas indikator tetap didukung backend dan dikirim utuh bila sudah ada.
- Belum diuji: sinyal nyata (data palsu linear tanpa sinyal) dan bot berjalan. Keduanya masuk T8C-2.

