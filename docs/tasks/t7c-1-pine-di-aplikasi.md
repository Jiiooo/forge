# Tugas: T7C-1: indikator Pine di aplikasi (simpan source, sandbox, dialog, pemetaan output)

Status: SIAP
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

## Review (diisi perancang)
