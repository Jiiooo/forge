# Tugas: T15-0 Spike Python embeddable dibundel

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-15-plan.md](../designs/tahap-15-plan.md) (D1, D5, R1, R2, §9 F2)

## Tujuan
Membuktikan TradeDesk bisa jalan dari folder bundel di luar repo memakai **Python 3.14 embeddable resmi** (python.org, versi sama dengan `.venv`: 3.14.7 x64) + paket runtime hasil `pip install --target`, tanpa `.venv`. Bila gagal, laporkan dan berhenti (rencana kembali ke D1).

## Lingkup
- Boleh: folder spike `spikes/t15-0-bundle/` (skrip + README + hasil ukur; **jangan commit** runtime/paket/zip, tambahkan `.gitignore`), file tugas ini.
- TIDAK boleh: kode aplikasi (`backend/`, `frontend/src`, `desktop/`), DB/password/server port 8000 milik pengguna.

## Langkah
1. Skrip `spikes/t15-0-bundle/build.ps1`: unduh `python-3.14.7-embed-amd64.zip` dari python.org (cek SHA256 dari halaman rilis resmi, tulis hash di skrip), ekstrak ke `spikes/t15-0-bundle/out/runtime/`, atur `python314._pth` (`Lib\site-packages`, `import site`, path ke `..\backend`), `pip install --target out/runtime/Lib/site-packages` dependensi runtime dari `backend/pyproject.toml` (tanpa dev; pip boleh dari `.venv`). Salin `backend/tradedesk`, `backend/launch-desktop.ps1`, `frontend/dist` (build dulu bila perlu), `shared/mt5_specs.json` ke `out/` dengan tata letak `out/backend/`, `out/frontend/dist/`, `out/shared/` (catatan F2: `mt5ind/_schema.py` memakai `parents[3]`).
2. Uji import: `out/runtime/python.exe -I -c "import tradedesk.api, tradedesk.mt5ind, MetaTrader5, numpy"` dari folder lain (bukan repo).
3. Jalankan server: `TRADEDESK_PORT=8782`, `TRADEDESK_DB`/`TRADEDESK_ACCOUNTS`/`TRADEDESK_METRICS` di scratch, `TRADEDESK_FRONTEND=out/frontend/dist`, password uji sendiri (`python -m tradedesk.auth set-password` dengan DB uji). Tambah 1 akun demo yang sudah ada terminal portabel-nya (bukan terminal yang sedang dipakai pengguna; bila semua terminal demo sedang dipakai, berhenti dan tanya). Buktikan: worker `multiprocessing` spawn HEALTHY, `/api/candles` berisi bar, UI terbuka di `http://127.0.0.1:8782`, alert indikator MT5 bisa dibuat (memakai `mt5ind`). **Tanpa order.**
4. Ukur: ukuran `out/` (MB, jumlah file), ukuran zip 7z/zip-deflate sebagai perkiraan installer, waktu start sampai `/api/health` ok.
5. Matikan semua proses uji; tidak ada python/terminal64 uji tersisa; port 8782 bebas.

## Kriteria selesai
- [ ] Langkah 1–5 dijalankan, hasil + angka di Laporan
- [ ] Daftar paket runtime yang benar-benar dibutuhkan (dan yang bisa dibuang)
- [ ] Commit spike (tanpa biner) + file tugas, lalu `git push origin main`

## Berhenti dan lapor bila
- Wheel cp314 tidak tersedia / `multiprocessing` spawn gagal di embeddable dan tidak ada perbaikan sederhana di `_pth`.
- Terminal MT5 milik pengguna menghalangi.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
