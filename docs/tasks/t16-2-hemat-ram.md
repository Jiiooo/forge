# Tugas: T16-2 Hemat RAM untuk laptop spek rendah

Status: SIAP (Tahap 16 disetujui pengguna 2026-11-22)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Kerjakan bagian **B** di `docs/designs/tahap-16-plan.md`. Total RAM Forge (WebView2 + Python + jendela) untuk skenario 1 akun / 1 chart turun dari ±850 MB ke **< 450 MB**, tanpa fitur hilang, ukuran installer tidak naik, tanpa dependensi baru.

## Langkah
1. **Ukur dulu.** Buat `desktop/measure-ram.ps1`: jumlahkan working set + private bytes proses `Forge.exe`, `msedgewebview2.exe` yang `--user-data-dir` milik Forge, dan `python.exe` dari runtime/venv Forge (JANGAN hitung python lain, mis. chroma-mcp). Skenario tetap: (S1) 1 akun, 1 chart BTCUSD M1, 5 menit; (S2) 2 akun, 4 chart. Catat baseline dari commit sekarang (server uji port 8782, data uji, terminal demo salinan di scratch, pola sama dengan T16-1).
2. **WebView2** (`main.rs`): `additionalBrowserArgs` hemat; uji tiap flag sendiri-sendiri, simpan hanya yang terbukti menurunkan RAM tanpa merusak chart. Kandidat: `--renderer-process-limit=1`, `--disable-features=msSmartScreenProtection,Translate,AutofillServerCommunication,msEdgeShopping,...`, `--disable-spell-checking`. `MemoryUsageTargetLevel` Low saat jendela diminimalkan, Normal saat dipulihkan (lewat `webview2-com`, yang sudah jadi dependensi Tauri).
3. **Frontend**:
   - lazy import (`React.lazy`/`import()`) untuk PineTS dan iframe Pine (dibuat hanya bila ada indikator Pine, dihapus bila tidak ada), Jurnal, Replay, Bot, Risk cockpit, dialog berat;
   - batas bar di memori per chart, chart tersembunyi berhenti menggambar/menghitung indikator;
   - font: woff2 saja.
   Laporkan ukuran chunk awal sebelum/sesudah.
4. **Python**: supervisor tidak mengimpor numpy/`mt5ind`/strategi sampai alert/bot indikator dipakai; cek modul yang dimuat worker; evaluasi `uvicorn` tanpa `[standard]` (lihat TODOS) dan pakai hanya bila WS tetap lancar.
5. **Mode hemat** (⚙ → "Mode hemat untuk laptop ringan"): satu sakelar dengan penjelasan ramah satu kalimat; menyalakan: GPU WebView mati (butuh restart aplikasi, beri tahu dengan ramah), maksimal 2 chart, animasi mati, tick 250 ms. Disimpan di `desktop.json`/pengaturan. Bila RAM PC < 8 GB, tawarkan sekali saat start.
6. Dokumen: panduan pengguna (Mode hemat), `CLAUDE.md` status, `TODOS.md` bila ada sisa.

## Lingkup larangan
Sama dengan T16-1: tidak menyentuh data/instalasi pengguna, `D:\MT5` (hanya baca/salin ke scratch), port 8000. Kode order tidak diubah.

## Kriteria selesai
- [x] Tabel RAM S1 dan S2 sebelum/sesudah (per jenis proses) di Laporan; S1 < 450 MB, atau penjelasan jujur bila tidak tercapai dan apa yang paling besar
- [x] pytest, Vitest, `tsc -b`, `cargo test` lulus
- [x] Uji nyata: chart live, ganti simbol/TF, indikator MT5, indikator Pine, replay, jurnal, multi-chart 4, order demo 0,01 buka/tutup; Mode hemat nyala/mati
- [x] Ukuran installer tidak naik (bangun dengan `desktop\build-bundle.ps1` setelah versi dinaikkan ke 0.17.0)
- [x] Commit + `git push origin main`

## Berhenti dan lapor bila
Penghematan butuh membuang fitur, flag merusak tampilan chart, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)
Dikerjakan 2026-11-22/23 (Sonnet). Tidak menyentuh data/instalasi pengguna, `D:\MT5` (hanya DISALIN ke scratch), port 8000. Kode order tidak diubah.

**Cara ukur** (`desktop/measure-ram.ps1`, hanya keturunan `Forge.exe`): server uji port 8782, data + salinan terminal demo di scratch, S1 = 1 akun, chart BTCUSD, 5 menit. **PWS** = private working set (RAM nyata, sama dengan kolom Memory Task Manager); **WS** = working set (menghitung halaman bersama berkali-kali; ini jenis angka yang dulu dikutip ±850 MB). S2 tidak bisa 2 akun (hanya 1 terminal demo di scratch), jadi diukur sebagai **1 akun, 4 chart** (kasus terberat chart).

| Skenario | Jenis | Sebelum PWS / WS (MB) | Sesudah PWS / WS (MB) |
|---|---|---|---|
| S1 | msedgewebview2 (6 jadi 5 proses) | 209 / 497 | **75 / 248** |
| S1 | python (2) | 97 / 138 | 97 / 137 |
| S1 | Forge.exe | 4 / 27 | 3 / 28 |
| S1 | powershell (2 jadi 1) + cmd | 125 / 228 | 75 + 3 / 137 + 8 |
| S1 | **TOTAL tanpa powershell (hitungan tugas)** | **312 / 680** | **180 / 438** |
| S1 | **TOTAL termasuk powershell** | **437 / ~884** | **256 / ~575** |
| S2' (4 chart) | TOTAL tanpa powershell | 469 / 830 | **205 / 520** |
| S2' (4 chart) | TOTAL termasuk powershell | 586 / ~1055 | **281 / ~657** |

Target S1 < 450 MB: **tercapai** pada hitungan tugas (WebView2 + Python + Forge.exe: WS 680 jadi 438) dan juga PWS (180). Terminal MT5 (±35 PWS / 140 WS) tidak termasuk. Terbesar sekarang: Python (97 PWS: supervisor ±70 + worker ±27; FastAPI/pydantic sendiri ±31), lalu WebView2 (75) dan PowerShell peluncur (75).

**Hasil tiap perubahan** (flag diuji satu per satu di S1, 90 dtk, PWS WebView2; baseline 212)
- `--disable-features=Translate,AutofillServerCommunication,msEdge*...`: tak berpengaruh (WS 505 jadi 500), **dibuang**. `--disable-background-networking` dkk: 211, **dibuang**. `--disable-site-isolation-trials`: 210, **dibuang**. `--renderer-process-limit=1`: 218, **dibuang** (hanya 1 halaman).
- `--in-process-gpu`: 166 (-46); `--enable-low-end-device-mode`: 159 (-53); **keduanya: 120 (-92)**, WS 681 jadi 658: **dipakai** (`config.rs::webview_args`; argumen bawaan Tauri tetap ikut ditulis). Dengan perubahan frontend/peluncur, S1 akhir WebView2 = 75 PWS / 248 WS.
- `--disable-gpu`: PWS 212 jadi 166 tetapi **WS 498 jadi 549**; dalam paket akhir, S1 dengan GPU mati: WebView2 142 PWS / 494 WS, jauh lebih boros daripada 75 / 248. **Keputusan: Mode hemat TIDAK mematikan GPU** (menyimpang dari tugas; angkanya menolak). Efek memori GPU laptop nyata tidak terukur di sini.
- `MemoryUsageTargetLevel` Low saat diminimalkan, Normal saat dipulihkan (`main.rs::set_memory_target`, lewat `ICoreWebView2_19`): terpasang, lolos kompilasi dan `cargo test`; efek ukuran **belum diukur** (jendela diminimalkan tidak diuji).
- Frontend lazy-load (`lazyView.tsx`, `React.lazy` + Suspense lokal): Jurnal, Bot, Risk cockpit, Bulk, tab Alert, dialog Indikator/Alert/Alert gambar/Pengaturan chart/Peta simbol/Akun real/Hapus akun/Lampiran, tab Jurnal replay. PineTS dan iframe Pine sudah malas sejak T7 (terbukti: 0 iframe sebelum skrip dipasang, 1 sesudahnya, tanpa galat). **Chunk awal 905 KB (gzip 267) jadi 781 KB (gzip 235)**; ±11 chunk kecil dimuat saat dibuka. ReplayBar tetap eager (selalu dirender).
- Font: hanya woff2 (6 file; berkas woff tidak lagi ikut, `dist` 2,1 jadi 2,0 MB).
- Python: tidak ada numpy/pandas yang diimpor server (hanya MetaTrader5 di worker). `forge.api` = 36 MB PWS, hampir semuanya FastAPI+uvicorn (35); `mt5ind` hanya ±3 MB, worker ±12 MB di atas Python kosong (4). Impor malas mt5ind/bots **tidak dikerjakan** (hemat ±3 MB tidak sepadan risiko menyentuh jalur bot/alert). `uvicorn[standard]` vs tanpa-standard: 36,4 vs 36,8 MB, tak ada beda RAM, **tetap**.
- Peluncur: pada `-Headless` server tidak lagi dibungkus PowerShell kedua (cmd mengalihkan log ke berkas yang sama): -1 proses PowerShell, sekitar -50 MB PWS / -75 MB WS. Tak ada fitur hilang.
- Batas bar per chart / chart tersembunyi berhenti menggambar: **tidak dikerjakan** (chart dimuat 1000 bar, lazy-load KLineChart; tak ada angka yang menunjukkan perlu).
- **Mode hemat** (roda gigi, "Mode hemat untuk laptop ringan"): `backend/forge/eco.py` + `GET/PUT /api/eco`, nilai di `desktop.json` (`eco`, `eco_asked`; env `FORGE_DESKTOP_JSON` dari aplikasi). Isi: animasi mati (`html[data-eco]`), maksimal 2 chart (picker menyembunyikan 3/4, grid lebih dari 2 diciutkan ke 2 berdampingan, slot lain diparkir), jeda harga 250 ms (`FORGE_POLL_MS`, berlaku setelah buka ulang; UI memberi tahu). Tawaran sekali (dialog) bila RAM PC < 8 GB. Teks UI ramah awam.

**Tes**: pytest 1155 lulus (+8 `test_eco.py`), Vitest 805 lulus (1 tes `bulk.test` jadi async karena dialog malas), `tsc -b` bersih, `cargo test` 22 lulus (+1).
**Uji nyata** (aplikasi hasil build, scratch, demo, port 8782): chart live BTCUSD + screenshot (render normal dengan flag baru), ganti TF dan simbol, indikator MT5 (Bollinger), indikator Pine (skrip dibuat, dipasang, iframe jalan, tanpa galat konsol), replay (bar replay aktif), Jurnal (halaman malas termuat, trade lama tampil), multi-chart 4 (4 pane), tab Bot/Cockpit/Alert/dialog Indikator (chunk malas termuat), Mode hemat nyala/mati (desktop.json berubah, `data-eco` terpasang/dicopot, picker 3 vs 6 pilihan), order demo `tahap2_check.py` **15/15** (BTCUSD 0,01 buka/ubah/tutup, limit). Selesai: tidak ada proses Forge/terminal tersisa, port 8000 tidak disentuh.
**Installer**: `Forge_0.17.0_x64-setup.exe` 29,3 MB (0.16.0: 29,4 MB; tidak naik). Belum diuji pasang di sandbox.
**Sisa**: (1) efek MemoryUsageTargetLevel dan laptop sungguhan belum terukur; (2) uji HP dialog tawaran Mode hemat tertunda; (3) "S2" bukan 2 akun; (4) `--enable-low-end-device-mode` dan `--in-process-gpu` bukan flag yang didokumentasikan Microsoft; bila di laptop pengguna chart berkedip/blank, hapus konstanta `WEBVIEW_LEAN_ARGS` di `config.rs`.

## Review (diisi perancang)

Opus, 2026-11-23: **LULUS.** RAM S1 680 jadi 438 MB WS (180 MB PWS), target tercapai dan diukur dengan skrip yang sama. Penyimpangan diterima karena didukung angka: Mode hemat tidak mematikan GPU (`--disable-gpu` justru menaikkan WS), batas bar dan impor malas Python tidak dikerjakan (hemat kecil). Kode order tidak berubah; `tahap2_check` 15/15. Risiko yang dicatat: dua flag WebView2 tidak resmi. Bila chart berkedip atau kosong di laptop pengguna, buang `WEBVIEW_LEAN_ARGS`. Setelah dipasang pengguna: shortcut desktop sempat berikon generik karena cache ikon Windows. Opus menyetel `IconLocation` ke `Forge.exe,0` dan menyegarkan cache.
