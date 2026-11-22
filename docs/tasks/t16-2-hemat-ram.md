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
- [ ] Tabel RAM S1 dan S2 sebelum/sesudah (per jenis proses) di Laporan; S1 < 450 MB, atau penjelasan jujur bila tidak tercapai dan apa yang paling besar
- [ ] pytest, Vitest, `tsc -b`, `cargo test` lulus
- [ ] Uji nyata: chart live, ganti simbol/TF, indikator MT5, indikator Pine, replay, jurnal, multi-chart 4, order demo 0,01 buka/tutup; Mode hemat nyala/mati
- [ ] Ukuran installer tidak naik (bangun dengan `desktop\build-bundle.ps1` setelah versi dinaikkan ke 0.17.0)
- [ ] Commit + `git push origin main`

## Berhenti dan lapor bila
Penghematan butuh membuang fitur, flag merusak tampilan chart, atau butuh keputusan pengguna.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
