# Tugas: T8B-1: UI alert indikator MT5 (frontend saja)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa membuat alert pada buffer mana pun dari 38 indikator MT5, dengan dua jalan:
1. langsung dari indikator yang terpasang di chart, lewat tombol "Buat alert" di dialog indikator;
2. dari dialog alert biasa.

Kondisi yang bisa dipilih ada empat: melewati nilai, memotong garis lain, berubah warna, dan berubah arah. Tab Alert menampilkan deskripsi alert yang mudah dibaca, label "lama" untuk alert RSI/SMA/EMA, dan tanda "Tidak dipantau" bila server gagal menghitung. Backend tidak diubah.

Acuan:
- docs/designs/tahap-8-plan.md: 8B.1, 8B.5, R6, R7
- Laporan + Review di docs/tasks/t8b-0-alert-mt5-server.md (bentuk ref final, `eval_error`, aturan `color_change`/`direction_change`)
- Backend (baca saja): `backend/tradedesk/alerts.py` `validate_ref_mt5` (:231), `MT5_OPS`, `ABSOLUTE_LEVEL_TYPES`, `color_buffer_of`; `api.py` (`eval_error` :1082)
- Frontend: `src/alerts/AlertDialog.tsx`, `AlertsTab.tsx`, `alertLines.ts`, `useAlerts.ts`, `src/api.ts` (`AlertRef`, `AlertRow`), `src/components/IndicatorDialog.tsx` (daftar Aktif, form skema), `src/indicators/mt5/specs.ts` (`SPECS`, `specOf`, `normalizeInputs`), `App.tsx` (:256–265)

## Lingkup
- Boleh diubah/dibuat: `frontend/src/alerts/**`, `src/api.ts` (tipe alert saja), `src/components/IndicatorDialog.tsx` (tombol "Buat alert" + kabel), `src/App.tsx` (kabel dialog), CSS, tes Vitest.
- TIDAK boleh disentuh: `backend/`, `shared/`, `src/indicators/mt5/*` selain impor, kode order/bot/Pine.

## Desain (ditetapkan)
1. **Tipe** (`api.ts`): `AlertRef` mendapat varian MT5:
   ```
   {type, inputs, tf, buffer, op: 'cross_value'|'cross_buffer'|'color_change'|'direction_change',
    value?, other?: {buffer} | {type, inputs, buffer}, color?}
   ```
   `AlertRow.eval_error?: string`. Varian lama `{ind, n, tf, value?}` tetap ada.
2. **Komponen `Mt5AlertForm`** (`src/alerts/Mt5AlertForm.tsx`) dipakai oleh dua jalan:
   - **Indikator:** jalan dari chart → tipe dan input terkunci, diisi dari instance (tampilkan ringkasannya, mis. "MACD (12, 26, 9, Close)"). Jalan dari dialog alert → pilih tipe dari `SPECS` (dikelompokkan seperti dialog indikator), lalu input diubah dengan form skema yang sama dengan dialog indikator. Pakai komponen yang ada; jangan menulis form kedua.
   - **TF:** bawaan TF chart saat ini; pilihan `ALERT_TFS`.
   - **Buffer:** buffer bernilai dari skema (`style !== 'none'`), dengan label dari skema.
   - **Kondisi** (4 op) dan field per op:
     - `cross_value`: input nilai, dengan bawaan nilai buffer di bar tutup terakhir bila mudah didapat, atau level pertama skema (mis. RSI 70). Untuk `MT5_AD`/`MT5_OBV` opsi ini **nonaktif** dengan teks dari pesan backend (R6).
     - `cross_buffer`: pilih buffer lain di indikator yang sama, **atau** buffer dari instance MT5 lain yang aktif di chart (mis. MA 9 × MA 21). Untuk AD/OBV hanya buffer indikator yang sama.
     - `color_change`: hanya muncul bila spec punya buffer warna. Pilih warna tujuan dari palette (kotak warna + nama "warna 1/2/…" atau label palette bila ada).
     - `direction_change`: tanpa field tambahan.
   - **Arah** (`cond` up/down/cross): label disesuaikan per op, mis. "memotong ke atas", "berbalik naik". Untuk `color_change` arah disembunyikan dan dikirim `cross`.
   - Pesan opsional (batas yang sama), dan catatan kecil "Dihitung server saat bar {tf} tutup, dari 2000 bar".
   - Kirim `POST /api/alerts` dengan `kind: 'indicator'` + ref MT5. Error 422 dari server ditampilkan apa adanya; 503 memakai pesan "menunggu data" yang sudah ada.
3. **Jalan dari chart:** di daftar Aktif `IndicatorDialog`, tiap instance MT5 (bukan `pine:`) mendapat tombol "Buat alert". Tombol ini menutup atau menumpuk dialog indikator (pilih yang konsisten dengan pola Modal yang ada) dan membuka `Mt5AlertForm` dengan instance itu. Untuk Pine: tidak ada tombol (R1); tooltip/teks singkat "Alert tidak tersedia untuk Pine".
4. **`AlertDialog`:** pilihan Jenis "Indikator" memakai `Mt5AlertForm` dalam mode pilih tipe. Form RSI/SMA/EMA lama **dihapus dari UI** (R7: UI hanya membuat bentuk baru). Alert lama yang sudah ada tetap tampil dan berjalan.
5. **`AlertsTab`:**
   - deskripsi alert MT5, mis. "MACD(12,26,9) Main memotong Signal ke atas · H1", "RSI(14) melewati 70 ke bawah · M15", "AO berubah ke warna 1 · H1", "MA(21) berbalik naik · H4";
   - alert lama mendapat label "lama";
   - `eval_error` ditampilkan sebagai "Tidak dipantau: <pesan>" di baris itu, di samping tanda tidak dipantau per akun yang sudah ada.
   - Fungsi deskripsi dibuat murni (`describeAlert`) dan dites.
6. **HP:** form dan tab layak di lebar 375 px tanpa scroll horizontal.

## Langkah
1. Baca acuan. Catat di Laporan setiap ketidakcocokan antara rencana dan validator backend, misalnya nama buffer warna.
2. Tipe + `describeAlert` + tes, lalu commit + push.
3. `Mt5AlertForm` + kabel ke `AlertDialog` dan `IndicatorDialog` + tes komponen, lalu commit + push. Tes komponen yang dibutuhkan:
   - 4 op mengirim ref yang benar;
   - AD/OBV `cross_value` nonaktif;
   - `cross_buffer` dengan instance lain;
   - `color_change` hanya untuk spec berwarna;
   - jalan dari chart mengunci tipe/input;
   - Pine tanpa tombol;
   - 422 tampil.
4. `AlertsTab` (deskripsi, label lama, `eval_error`) + tes.
5. Cek di browser dengan server uji (`TRADEDESK_DB=<file lain>`, password uji sendiri, port 8011, worker palsu seperti T7C-1; jangan menimpa password aplikasi pengguna):
   - buat alert MACD main × signal dari chart dan RSI melewati nilai dari dialog alert;
   - lihat keduanya di tab Alert;
   - buktikan AD `cross_value` nonaktif;
   - ambil tangkapan layar PC dan 375 px ke `docs/tasks/t8b-1-bukti/`.
6. `npm test`, `npm run build`, dan `backend/.venv/Scripts/python -m pytest -q` lulus. Isi Laporan, commit, lalu **`git push origin main`**.

## Kriteria selesai
- [x] Alert MT5 bisa dibuat dari chart (instance terkunci) dan dari dialog alert (pilih tipe)
- [x] 4 op dengan field yang benar; AD/OBV `cross_value` nonaktif; `color_change` hanya bila ada buffer warna
- [x] Form RSI/SMA/EMA lama tidak lagi di UI; alert lama tetap tampil dengan label "lama"
- [x] Deskripsi alert terbaca dan `eval_error` tampil
- [x] Layak di 375 px; tangkapan layar ada
- [x] Backend tidak berubah; npm test/build/pytest lulus; commit + push

## Berhenti dan lapor bila
- Validator backend menolak bentuk ref yang dirancang di sini (perlu ubah backend)
- Butuh keputusan desain UI di luar rencana
- Form skema dialog indikator tidak bisa dipakai ulang tanpa refactor besar

## Laporan (diisi pelaksana)
Status: SELESAI. Commit: ada7ff9..(lihat `git log`): tipe + `describeAlert`, `Mt5AlertForm` + kabel + tes, `AlertsTab`, CSS HP, bukti. Backend dan `shared/` tidak berubah.

### Yang dikerjakan
- `api.ts`: `Mt5AlertRef`/`Mt5AlertOp`, `AlertRef` mendapat varian MT5, `AlertRow.eval_error`.
- `alerts/alertLines.ts`: `describeAlert` (alias `alertSummary`, murni), `describeMt5`, `mt5Name`, `mt5BufferText`, `isLegacyIndicator`, `colorName`. `checkIndicator`/`IndKind` lama tetap ada untuk tes lama tetapi tidak dipakai UI.
- `alerts/Mt5AlertForm.tsx` (baru): mode terkunci (dari instance: ringkasan "MACD (12, 26, 9, Close)") dan mode pilih tipe (optgroup seperti dialog indikator, input lewat `InputField` yang diekspor dari `IndicatorDialog`, tanpa form kedua). 4 op, arah per op, `cross_buffer` ke buffer sama atau instance MT5 lain di chart, `color_change` hanya bila spec punya `colorFrom` (kotak warna dari `palette`), AD/OBV `cross_value` nonaktif dengan pesan backend (R6), 422 tampil apa adanya, 503 pesan "menunggu data".
- `AlertDialog`: jenis Indikator = `Mt5AlertForm`; form RSI/SMA/EMA lama dihapus dari UI (R7). Props baru `chartTf`, `instances`, `lockedInstance`.
- `IndicatorDialog`: tombol "⏰ Buat alert" per instance MT5 (menutup dialog indikator lalu membuka `AlertDialog` terkunci, lewat `App.tsx`); Pine tanpa tombol, teks "Alert tidak tersedia untuk Pine".
- `AlertsTab`: deskripsi alert MT5, label "lama", "Tidak dipantau: <eval_error>" per baris. CSS: form, label lama, baris indikator `flex-wrap` agar tidak meluap di 375 px.

### Catatan ketidakcocokan rencana vs backend
1. `color_change`: UI mengirim `buffer` = buffer nilai berwarna (mis. `AO`, `UPPER`); backend memetakannya ke buffer warna (`COLOR`, `UPPER_COLOR`) via `color_buffer_of` (keputusan kecil #1 T8B-0). Nomor warna = indeks `palette` (0-based), ditampilkan "warna N+1". BW MFI punya 4 warna; spec lain 2. Volumes tidak punya `palette`, UI memakai 2 warna.
2. Bawaan nilai `cross_value` = kosong bila spec tanpa `levels` (bawaan RSI ketika dipilih dari dialog alert = level pertama, 30). Nilai buffer di bar tutup terakhir tidak dipakai ("bila mudah").
3. Label buffer: bila beberapa buffer, deskripsi memakai label skema, mis. "MACD(12,26,9) MACD memotong Signal ke atas · H1" (buffer utama berlabel "MACD", bukan "Main" seperti contoh rencana).
4. (DIPERBAIKI di T8B-1a, lihat bawah) `npm run build` (`tsc -b`) gagal pada satu galat tipe yang sudah ada sebelum tugas ini di `src/indicators/mt5/specs.export.test.ts` (`SpecLike.horizon`; file terlarang dari lingkup, tidak disentuh). `vite build` lulus. Perlu tugas kecil terpisah.
5. Pilihan pembanding lintas instance menyaring AD/OBV persis seperti backend (hanya buffer indikator yang sama).

### Pemeriksaan
- `npm test`: 545 lulus (tes baru: `describeAlert.test.ts` 5, `Mt5AlertForm.test.tsx` 11, tambahan AlertsTab 3, IndicatorDialog 2; dua tes jenis-indikator lama diganti satu tes form MT5). `pytest -q`: 896 lulus. `vite build` lulus.
- Uji browser (server uji 8011, FakeMT5, DB dan password uji sendiri, worker palsu dengan heartbeat; data pengguna tidak disentuh; server uji sudah dimatikan): alert MACD main × signal ke atas dibuat dari chart (instance terkunci), RSI melewati 70 ke bawah dari dialog alert (pilih tipe), keduanya tampil di tab Alert bersama satu alert lama RSI (label "lama"). AD: Melewati nilai, Memotong garis lain, dan Berubah warna nonaktif; bawaan jatuh ke "Berubah arah" dengan teks R6. Di 375 px: form, dialog indikator (baris membungkus, tidak meluap), dan tab Alert tanpa scroll horizontal. Satu perbaikan CSS dari temuan 375 px (baris indikator meluap).
- Belum diuji: `eval_error` di browser (diuji hanya di tes komponen), alert benar-benar berbunyi (itu T8B-2).
- Bukti: `docs/tasks/t8b-1-bukti/` (pc-1..4, hp-375-*).

### Perbaikan review T8B-1a
- `frontend/scripts/export-specs.ts`: `SpecLike` kini `Pick<IndicatorSpec, ...>` (impor `import type` dari `src/indicators/mt5/types`, terhapus saat Node membuang tipe) dan `buildSpecsJson(specs: readonly SpecLike[])`. Tidak ada `exclude` tsconfig. `npm run export-specs` menghasilkan `shared/mt5_specs.json` identik (git status bersih).
- `npm run build` penuh (`tsc -b && vite build`) lulus; `npm test` 545 lulus; `pytest -q` 896 lulus.

## Review (diisi perancang)
2026-11-04, Opus: **diterima.**
- Dicek ulang: `npm run build` penuh lulus setelah T8B-1a (325b31a); `npx vitest run` 545/545; `npm run export-specs` tidak mengubah `shared/`; `tsconfig.app.json` dan `shared/` tidak diubah; backend tidak berubah (diff ada7ff9..325b31a).
- Temuan review → T8B-1a: `tsc -b` rusak sejak T8A-0 (67dd401) karena tipe `SpecLike.horizon`. Itu kelalaian review T8A-0, yang tidak menjalankan build penuh. **Aturan review mulai sekarang:** setiap tugas yang menyentuh frontend direview dengan `npm run build` penuh, bukan hanya Vitest.
- Tampilan dicek dari tangkapan layar `t8b-1-bukti/pc-1-macd-dari-chart.jpg`: instance terkunci, buffer + garis pembanding, arah, dan catatan jendela 2000 bar.
- Catatan pelaksana diterima: label buffer memakai label skema ("MACD" bukan "Main"), nomor warna = indeks palette, dan bawaan `cross_value` kosong bila spec tanpa level.
- Belum diuji nyata: alert benar-benar berbunyi dan `eval_error` di browser. Keduanya masuk T8B-2.

