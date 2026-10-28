# Tugas: T7C-1: indikator Pine di aplikasi (simpan source, sandbox, dialog, pemetaan output)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa menempel skrip Pine v5/v6 (`indicator()`), menyimpannya, lalu memasangnya di chart seperti indikator MT5. Satu skrip boleh dipasang berkali-kali dengan input berbeda. Skrip dijalankan dengan PineTS di iframe sandbox yang tidak bisa menyentuh sesi, API, maupun jaringan. Skrip yang tidak didukung ditolak dengan pesan dan nomor baris.

Acuan (wajib dibaca):
- docs/designs/tahap-7-plan.md 7C (subset, 7C.1–7C.3) dan A5
- Review T7C-0 di docs/tasks/t7c-0-spike-pinets.md (**4 syarat wajib**)
- `spikes/t7c0-pine/README.md` bagian 4 (isolasi) dan 6 (bentuk output, cara mengganti input)
- Kerangka 7B: `frontend/src/indicators/mt5/` (`types.ts`, `specs.ts`, `register.ts`), `store.ts` (instance `pine:<id>` sudah dipertahankan), `IndicatorDialog.tsx`
- Pola store backend: `backend/tradedesk/templates_store.py` + route `/api/drawing-templates` di `api.py`

## Lingkup
- Backend (baru/ubah): `backend/tradedesk/custom_indicators.py` (store), route di `api.py`, tes `backend/tests/test_custom_indicators.py`. Tabel ada di DB utama, jadi ikut backup otomatis.
- Frontend: `frontend/src/pine/**` (baru), `frontend/src/indicators/mt5/register.ts`/`specs.ts` hanya untuk menyambungkan tipe `pine:`, `IndicatorDialog.tsx`, `LiveChart.tsx` (bagian indikator), `api.ts`, `package.json` (`pinets` **0.13.1** persis), CSS.
- TIDAK boleh disentuh: kode order/akun/bot/alert, `__golden__/`, `spikes/` (hanya dibaca), rumus indikator MT5.

## Desain (sudah ditetapkan perancang)
1. **Store backend** `custom_indicators(id TEXT PK, name TEXT, source TEXT, engine TEXT, engine_version TEXT, version INTEGER, created_at, updated_at)`.
   - Route: `GET /api/custom-indicators`, `PUT /api/custom-indicators/{id}` (CSRF, versi lama → 409), `DELETE /api/custom-indicators/{id}` (CSRF).
   - Batas: source ≤ 64 KB, nama ≤ 60 karakter, maksimal 50 skrip, id cocok `ID_RE`.
   - Server **hanya menyimpan**: tidak ada parsing atau eksekusi Pine di backend. Tes membuktikan source berisi `<script>` disimpan dan dikembalikan apa adanya (escape adalah tugas UI).
2. **Validasi di frontend** (`pine/validate.ts`, untuk UX; keamanan tetap di sandbox):
   - Baris non-kosong/non-komentar pertama yang bermakna wajib `//@version=5` atau `//@version=6`.
   - Tolak awalan `//@PineTS`.
   - Wajib ada `indicator(`.
   - Tolak `strategy(`, `request.`, `line.new`, `label.new`, `box.new`, `table.`, `polyline.`, `varip`, `import `, `type `/`method ` di awal pernyataan.
   - Setiap penolakan memberi pesan dan nomor baris. Pindai dengan tokenizer sederhana yang mengabaikan komentar dan string, bukan regex pada teks mentah. Tes mencakup kasus jebakan: kata kunci di dalam string atau komentar tidak boleh ditolak.
3. **Daftar input** dari pindaian source: `input.int/float/bool/string(options)/source/color` → `InputDef` 7B (key = nama variabel, default/min/max/options/title). Nilai diterapkan lewat `runPretranspiled(fn, {<varId>: nilai})` sesuai README 6. Bila sebuah input tidak terbaca pemindai, tampilkan dengan nilai bawaan dan non-aktif. Jangan menebak.
4. **Sandbox** (`pine/host.ts` + `pine/sandbox-runner.ts`):
   - Satu iframe tersembunyi per halaman, `sandbox="allow-scripts"` tanpa `allow-same-origin`.
   - `srcdoc` memuat CSP `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'`, bundel PineTS **di-inline**, dan runner.
   - Bundel dimuat lazy (dynamic import `?raw` atau setara) hanya ketika ada instance Pine; tes membuktikan chunk utama tidak membengkak.
   - Induk hanya menerima pesan dengan `event.source === iframe.contentWindow` dan `id` permintaan yang dikenal.
   - Runner hanya membalas `{id, ok, plots|error}`.
   - Batas waktu 3 dtk per hitung. Bila terlampaui, iframe dibuang lalu dibuat ulang, dan instance itu ditandai error.
   - Hasil dibatasi: jumlah plot ≤ 64, panjang = jumlah bar.
5. **Kapan menghitung** (syarat 3):
   - Hitung penuh saat instance dipasang, input berubah, atau simbol/TF/data awal berubah.
   - Saat bar baru tertutup: hitung ulang 1000 bar terakhir.
   - Bar berjalan: debounce ≥ 1 dtk, tanpa hitung per tick.
   - Pine yang belum selesai dihitung tidak memblokir chart (indikator kosong dulu).
6. **Pemetaan output** (README 6):
   - plot garis/step/circles/histogram/columns → buffer; warna per bar → warna per titik saat menggambar.
   - `hline` → level.
   - `fill` antar dua plot/hline → area isi.
   - `bgcolor` → pita warna latar di pane.
   - `plotshape`/`plotchar` → penanda di atas/bawah bar.
   - `overlay` → pane main/sub.
   - `drawing_*` diabaikan dengan peringatan.
   - Gambar memakai jalur `draw` sendiri seperti `register.ts` (satu template KLineChart `PINE`, hasil per instance disimpan di host). Ketika hasil baru datang, picu gambar ulang tanpa membuat instance baru.
7. **Dialog**:
   - Tab/bagian "Pine" di `IndicatorDialog`: daftar skrip tersimpan, "Skrip baru" (nama + textarea source, tombol Periksa yang menampilkan penolakan per baris), Simpan, Hapus.
   - Hapus skrip yang masih dipakai instance: tanya dulu, lalu instance ikut dihapus.
   - Memasang skrip menghasilkan instance `type: "pine:<id>"` dengan form Parameter dari daftar input dan Gaya per plot, memakai komponen form skema yang sama.
   - Instance yang source-nya belum termuat atau sudah terhapus tetap ada di prefs (Q4) dan tampil "skrip tidak ditemukan".
   - Teks lisensi singkat di dialog: "Mesin Pine: PineTS (AGPL-3.0)".
8. **Lisensi**: tambah `THIRD_PARTY_NOTICES.md` di root berisi PineTS 0.13.1 AGPL-3.0. Isinya: aman untuk pemakaian pribadi; bila TradeDesk dibagikan atau dijual, source wajib dibuka atau beli lisensi komersial LuxAlgo.

## Langkah
1. Backend store + route + tes (pytest). Commit + push.
2. `pine/validate.ts` + `pine/inputs.ts` + tes Vitest (≥ 20 kasus, termasuk jebakan string/komentar dan semua kata terlarang).
3. Host + runner sandbox + tes jsdom: protokol pesan, sumber pesan asing ditolak, batas waktu memicu pembuatan ulang, batas jumlah plot. Uji isolasi di browser nyata dikerjakan di langkah 6.
4. Pemetaan output + template `PINE` + hubungan ke `LiveChart` dan jadwal hitung (langkah 5 Desain) + tes pemetaan memakai keluaran PineTS asli dari 2–3 skrip `spikes/t7c0-pine/scripts/` (dijalankan di Node, PineTS ada di devDeps frontend, versi sama).
5. Dialog Pine + tes komponen (simpan, periksa → penolakan per baris, pasang dua instance input berbeda, hapus skrip yang dipakai, skrip tidak ditemukan).
6. **Uji browser** dengan server uji (`TRADEDESK_DB=<file lain>`, password uji sendiri, port 8011; jangan menimpa password aplikasi pengguna):
   - Login, tempel skrip `s01`, `s05`, `s10` dari spike, pasang, lalu ganti input.
   - Tempel skrip uji jahat yang di dalam iframe mencoba `fetch('/api/me',{credentials:'include'})`, `fetch('/api/commands',{method:'POST'})`, `parent.document`, dan `document.cookie`. Buktikan semuanya gagal, dengan log server untuk dua yang pertama.
   - Ukur waktu hitung 1000 bar di app.
   - Ambil tangkapan layar PC dan lebar 375 px.
7. `npm test`, `npm run build`, dan `pytest -q` lulus. Catat ukuran chunk utama sebelum/sesudah. Isi Laporan, commit, lalu **`git push origin main`** (setiap commit langsung di-push).

## Kriteria selesai
- [ ] Store + route + tes backend; source tidak pernah dijalankan di server
- [ ] Validasi menolak semua pola terlarang dengan nomor baris; jebakan string/komentar lulus
- [ ] Sandbox: tanpa `allow-same-origin`, CSP, cek `event.source`, batas waktu 3 dtk, dan bundel lazy
- [ ] Isolasi terbukti di browser terhadap server uji (4 percobaan di langkah 6)
- [ ] Output plot/hline/fill/bgcolor/shape tampil; dua instance satu skrip dengan input berbeda
- [ ] Jadwal hitung tidak per tick; angka 1000 bar tercatat
- [ ] `THIRD_PARTY_NOTICES.md`; tes, build, dan pytest lulus; commit + push

## Berhenti dan lapor bila
- PineTS tidak bisa berjalan dengan bundel di-inline di `srcdoc` dan CSP di atas
- Ada percobaan isolasi yang berhasil
- KLineChart tidak bisa menggambar hasil asinkron tanpa membuat ulang instance
- Ukuran chunk utama naik > 50 KB gzip (artinya bundel PineTS tidak lazy)
- Perlu mengubah kode order/akun atau rumus MT5

## Laporan (diisi pelaksana)
Selesai 2026-10-28 (Sonnet). Commit: `1285367` (backend), `c233be5` (frontend + notices) dan commit akhir ini (perbaikan kecil + laporan + bukti), semuanya sudah di-push ke `origin/main`.

**Yang dibangun**
- Backend: `backend/tradedesk/custom_indicators.py` (+ route `GET/PUT/DELETE /api/custom-indicators` di `api.py`, CSRF, 409 versi, batas 64 KB / 60 karakter / 50 skrip, `ID_RE`). Server hanya menyimpan: tes membuktikan source berisi `<script>` dan `//@PineTS` dikembalikan apa adanya. Tabel di DB utama (ikut backup).
- Frontend `frontend/src/pine/`: `scan.ts` (tokenizer: komentar dan isi string dikosongkan), `validate.ts` (versi 5/6, tolak `//@PineTS` di baris mana pun, `indicator(` wajib, tolak `strategy(`, `library(`, `request.`, `line.new`, `label.new`, `box.new`, `table.`, `polyline.`, `varip`, `import`, `type`/`method`; pesan + nomor baris), `inputs.ts` (pindai `input.int/float/bool/string/source/color`; yang tak terbaca tampil nonaktif dan tidak dikirim), `host.ts` + `runner-src.ts` (iframe `sandbox="allow-scripts"` tanpa `allow-same-origin`, CSP, bundel inline, cek `event.source` + id dikenal, batas waktu 3 dtk lalu iframe dibuang/dibuat ulang, hasil divalidasi: ≤ 64 plot, panjang = jumlah bar, warna disaring), `bundle.ts` (import dinamis `?raw`, chunk terpisah), `scheduler.ts` (jadwal hitung), `chart.ts` (template KLineChart `PINE`, calc async, gambar plot/step/titik/histogram, `hline`, `fill`, `bgcolor`, `plotshape`/`plotchar`, tooltip), `spec.ts` (IndicatorSpec sintetis agar dialog memakai form skema 7B yang sama), `scripts.ts` (store skrip).
- UI: tab "MT5 / Pine" di `IndicatorDialog` + `PineSection.tsx` (skrip baru/ubah, Periksa per baris, Simpan, Pasang berkali-kali dengan input berbeda, Hapus dengan konfirmasi; hapus skrip yang dipakai ikut menghapus instance; instance tanpa skrip tampil "Pine: skrip tidak ditemukan" dan tetap di prefs). Teks "Mesin Pine: PineTS 0.13.1 (AGPL-3.0)". `LiveChart.tsx` memanggil `syncPineIndicators`.
- `THIRD_PARTY_NOTICES.md` (PineTS 0.13.1, AGPL-3.0). `pinets` dikunci persis `0.13.1` (devDependency, `--ignore-scripts`).
- Perubahan kecil di kerangka 7B (hanya penyambung): `InputDef.type` ditambah `'string' | 'color'` dan `disabled?`; `coerceInput` mengenal dua tipe itu. Tes lama `IndicatorDialog.test.tsx` "instance pine:*" diperbarui karena label instance tanpa skrip kini "Pine: skrip tidak ditemukan" (perilaku memang berubah oleh tugas ini).

**Jadwal hitung (syarat 3)**: penuh saat dipasang / input / skrip / simbol-TF berubah / riwayat lebih lama dimuat (≤ 5000 bar); bar baru tertutup → 1000 bar terakhir digabung ke hasil lama; tick bar berjalan → debounce ≥ 1 dtk, tidak per tick; galat bersifat tetap sampai skrip/input berubah (tidak mengulang skrip yang kena batas waktu tiap permintaan). Pine yang belum selesai tidak memblokir chart (calc async; indikator kosong dulu).

**Uji**
- `npm test`: 47 file / 470 tes lulus (baru: validate 40, inputs 16, extract 12 memakai PineTS asli dari fixture s01/s03/s06/s10/r3 + tes input mengganti literal, host 9 (jsdom: protokol, sumber asing ditolak, id palsu, batas waktu → iframe dibuat ulang), scheduler 10, lazy 3, dialog Pine 10). `tsc -b` bersih. `pytest -q`: 704 lulus (custom_indicators 13 tes baru). `npm run build` lulus.
- **Ukuran chunk utama**: sebelum 683.051 B (197,6 KB gzip) → sesudah 716.240 B (211,2 KB gzip), **+13,6 KB gzip** (< batas 50 KB). Bundel PineTS di chunk terpisah `pinets.min.browser-*.js` 818 KB / 218 KB gzip, hanya diunduh ketika ada instance Pine; `lazy.test.ts` menjaga tidak ada impor statis.
- **Uji browser** (server uji 8011, FakeMT5, DB/password uji sendiri; password aplikasi pengguna tidak disentuh; server uji sudah dimatikan): login, tempel `s01` lewat UI (Simpan + Pasang + ganti Length/Mult), `s10` (bgcolor, fill, warna per bar, plotshape label B/S, step) dan `s05` (panel bawah + hline) terpasang dan tergambar bersamaan dengan 4 MA MT5. Tangkapan layar: `docs/tasks/t7c-1-bukti/pc-800x600.jpg` dan `hp-375.jpg` (lebar 375 px).
- **Isolasi (4 percobaan wajib + 3 tambahan) terhadap iframe aplikasi yang sebenarnya: semua gagal**; log server tidak mencatat `/api/me` maupun `/api/commands` dari iframe; kontrol positif dari halaman induk tercatat. Rincian: `docs/tasks/t7c-1-bukti/isolasi-probe.md`.
- **Waktu hitung 1000 bar di app (PC, iframe)**: hitung penuh pertama 43 ms; empat hitung ulang berikutnya (ganti Length) 20–24 ms; hitung ekor 1000 bar saat bar baru M1 tertutup: 35, 44, 29, 6 ms (S01, S10, S05, JAHAT). Dalam 63 dtk pada M1: tepat 4 hitung (satu per instance, di batas menit), nol hitung di antaranya. HP belum diukur (tugas T7C-2).

**Catatan / keputusan kecil**
- Dialog memuat ulang daftar skrip dari server tiap dibuka (skrip dari perangkat lain). Nama label `useCount` diganti `countUsing` karena lint mengira hook.
- Validasi di UI hanya untuk UX; host tidak memvalidasi ulang sebelum menjalankan (agar sandbox yang diuji, bukan validator). Sandbox tetap penahan keamanan; skrip yang masuk lewat API dengan `//@PineTS` berjalan di iframe terkurung (terbukti di atas). Bila pengguna mau pertahanan berlapis, menambah penolakan saat hitung adalah perubahan satu baris di `chart.ts` (usul, tidak dikerjakan).
- Pane Pine bawah memakai presisi 4 desimal (tetap, belum dari skrip). Pane ditentukan dari `indicator(overlay=...)` hasil pindaian source (bukan hasil hitung), jadi `overlay` berupa variabel dianggap false.
- Server HTTP statis mengirim `index.html` tanpa pengendali cache sehingga browser sempat memakai bundel lama saat uji; bukan bagian tugas ini (tidak diubah).
- Sisa untuk T7C-2: uji isolasi di HTTPS Tailscale (HP), pembanding visual TradingView (skrip pengguna), pengukuran HP, `input.color` tipe `color.new(...)`/ekspresi tampil nonaktif (sengaja).

## Review (diisi perancang)
2026-10-28, Opus: **diterima.**
- Dicek ulang: `npx vitest run` 470/470, `npm run build` OK, `pytest -q` 704 lulus; ketiga commit (1285367, c233be5, 04d6e9b) ada di origin.
- Kode sandbox dibaca baris per baris (`host.ts`, `runner-src.ts`, `bundle.ts`):
  - iframe `sandbox="allow-scripts"` tanpa `allow-same-origin`, CSP di `srcdoc`, `</script` di bundel di-escape;
  - induk hanya menerima pesan dari `contentWindow` iframe dengan id yang dikenal;
  - hasil dari iframe dianggap tidak dipercaya (`sanitizeResult`: jenis plot, panjang = bar, warna regex hex, teks dipotong, ≤ 64 plot);
  - tidak ada `innerHTML`/`dangerouslySetInnerHTML` di `pine/` maupun dialog;
  - bundel lazy (+13,6 KB gzip di chunk utama).
- Backend hanya menyimpan source (batas 64 KB/60/50, CSRF, 409); source berisi `<script>`/`//@PineTS` dikembalikan apa adanya, dan tidak ada eksekusi.
- Bukti isolasi di app nyata (`t7c-1-bukti/isolasi-probe.md`): 7 percobaan gagal, log server tidak mencatat `/api/me`/`/api/commands` dari iframe, dan kontrol positif dari induk tercatat.
- **Uji tambahan Opus [measured]:** loop sibuk 4 dtk di iframe sandbox ber-CSP (halaman uji terpisah, Chromium desktop) **tidak membekukan** halaman induk. Jeda timer induk maks 1000 ms, dan itu throttling tab latar, bukan blokir 4 dtk. Artinya di desktop iframe sandbox berjalan di proses/thread terpisah, sehingga batas waktu 3 dtk bisa bekerja. **Belum terbukti di Chrome Android.** Bila di HP loop membekukan app, PineTS harus dipindah ke Web Worker di dalam iframe (`worker-src blob:`).
- Sisa risiko / catatan:
  1. Satu iframe dipakai bersama semua skrip, jadi skrip jahat bisa memalsukan hasil skrip lain (hanya salah gambar, tetap disaring). Diterima karena semua skrip milik pengguna sendiri.
  2. Usul lapis kedua (host menolak `//@PineTS` sebelum menjalankan) ditunda ke T7-Z, karena sandbox sudah terbukti sebagai penahan.
  3. `overlay` berupa variabel dianggap false.
- **T7C-2 wajib memuat:** uji isolasi di HTTPS Tailscale (HP), uji loop tak berhenti di HP, waktu hitung di HP, dan pembanding visual TradingView dengan skrip pengguna.

