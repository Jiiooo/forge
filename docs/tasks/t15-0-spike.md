# Tugas: T15-0 Spike Python embeddable dibundel

Status: SELESAI (menunggu review Opus)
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
- [x] Langkah 1–5 dijalankan, hasil + angka di Laporan
- [x] Daftar paket runtime yang benar-benar dibutuhkan (dan yang bisa dibuang)
- [x] Commit spike (tanpa biner) + file tugas, lalu `git push origin main`

## Berhenti dan lapor bila
- Wheel cp314 tidak tersedia / `multiprocessing` spawn gagal di embeddable dan tidak ada perbaikan sederhana di `_pth`.
- Terminal MT5 milik pengguna menghalangi.

## Laporan (diisi pelaksana)

**Hasil: LULUS. Python 3.14.7 embeddable + `pip --target` menjalankan TradeDesk penuh dari folder di luar repo (D1 tetap A).** Dikerjakan 2026-11-20, port 8782, DB/password/accounts di scratch, akun `exness-demo-1`, tanpa order, `TRADEDESK_ALLOW_REAL` tidak disetel.

**Artefak** (`spikes/t15-0-bundle/`, biner di-ignore): `build.ps1` (unduh + cek SHA256, ekstrak, `_pth`, `pip install --target`, salin kode), `run-test.ps1` (server uji di scratch), `check.py` (login, akun, candles, UI, alert MT5), `README.md`.

**Langkah 1 (build).** Zip `python-3.14.7-embed-amd64.zip` 12,7 MB. Halaman rilis python.org tidak menampilkan hash untuk zip ini (hanya `.sigstore`), jadi SHA256 `d297e5ff019966817ad8502465176139f2d3d840fa4ed84b13bed399a6ab1f15` dihitung dari unduhan (TOFU) lalu dipaku di skrip. T15-3 sebaiknya memverifikasi `.sigstore` bila ingin hash resmi. `python314._pth`: `python314.zip`, `.`, `Lib\site-packages`, `..\backend`, `import site`. Tata letak: `out/runtime`, `out/backend/tradedesk`, `out/frontend/dist`, `out/shared/mt5_specs.json`. Semua wheel cp314 tersedia (numpy, cffi, cryptography, pydantic-core, aiohttp, MetaTrader5 5.0.6231 dll).

**Langkah 2 (import).** Dari folder lain dengan `python.exe -I -c "import tradedesk.api, tradedesk.mt5ind, MetaTrader5, numpy"`: OK. `_schema.SPECS_PATH` menunjuk `out/shared/mt5_specs.json` dan ada (F2 terbukti: `parents[3]` cocok dengan tata letak bersaudara). Catatan: `-I` tidak mematikan `_pth`, jadi `..\backend` tetap terbaca.

**Langkah 3 (server).** `python.exe -I -m tradedesk.api`, cwd scratch. Bukti: `/api/health` ok; worker `multiprocessing` spawn (proses python anak + `terminal64.exe` demo-1 muncul) → state **HEALTHY**, `trade_mode: demo`, identitas cocok; `/api/candles?symbol=XAUUSD&tf=M5&limit=200` → 200 bar; `GET /` menyajikan UI `frontend/dist` (200); `POST /api/alerts` kind `indicator` ref `MT5_MA` `cross_value` → 200 (memakai `mt5ind`), lalu dihapus (200). Tidak ada perbaikan `_pth` tambahan yang dibutuhkan untuk spawn. Backup otomatis server juga jalan di scratch.

**Langkah 4 (ukuran/waktu).**
| Item | Nilai |
|---|---|
| `out/` setelah build | ±109 MB, 3157 file (111 MB / 3271 file setelah dijalankan karena `__pycache__`) |
| zip-deflate `out/` (`Compress-Archive`) | **38,5 MB** (perkiraan atas installer; NSIS LZMA biasanya lebih kecil) |
| Python embeddable zip | 12,7 MB; paket `site-packages` ±80 MB tak terkompresi |
| Waktu server start → `/api/health` ok | **1,15–1,20 dtk** (2 kali ukur, cwd scratch, DB baru) |
| Start → akun HEALTHY | tidak terukur presisi (terminal MT5 dinyalakan worker); sudah HEALTHY saat dicek pertama ±beberapa puluh detik setelah start |
Terbesar: numpy 24 MB + `numpy.libs` 21 MB, cryptography 11, pydantic_core 6, pydantic 4, lainnya ≤2 MB.

**Paket runtime (hasil `pip`, 43 dist-info).** Dibutuhkan langsung: fastapi, uvicorn, psutil, argon2-cffi, pywebpush (+py-vapid, http-ece, **aiohttp**, requests, cryptography), certifi, tzdata, MetaTrader5, numpy (dependensi MetaTrader5 sekaligus dipakai `mt5ind`). Transitif: starlette, pydantic(+core), anyio, h11, click, idna, urllib3, charset_normalizer, cffi, pycparser, multidict, yarl, frozenlist, aiosignal, aiohappyeyeballs, attrs, propcache, typing-*, annotated-*, opentelemetry-api (aiohttp/pywebpush? terbawa pip). Ekstra dari `uvicorn[standard]` yang kemungkinan tidak dipakai (uvicorn berjalan tanpa `log_config`, `ws` lewat websockets): watchfiles, httptools, pyyaml, python-dotenv (±5 MB). **Bisa dibuang (belum diuji pembuangannya):** `site-packages/bin/*.exe` (±2 MB, berisi path absolut build), folder `tests/` numpy dll, `*.pyi`, `__pycache__` (T15-3 dapat compile ulang). Saran: ganti `uvicorn[standard]` menjadi `uvicorn` + `websockets` hanya setelah tes `/api/ws` di T15-3; tidak diubah di spike.

**Langkah 5 (bersih-bersih).** Server uji dihentikan, terminal demo-1 ditutup rapi (`CloseMainWindow`; sebelumnya tidak ada terminal64 berjalan). Sisa hanya 2 proses `python.exe` (PID 12364, 12696) yang sudah ada sebelum spike (bukan milik saya, tidak disentuh). Tidak ada `terminal64.exe`, port 8782 bebas, port 8000 tidak disentuh.

**Temuan untuk T15-1..3.**
1. `accounts.json` memakai `terminal_path`; JSON dari PowerShell harus melarikan backslash atau pakai `/` (galat parse di percobaan pertama, bukan masalah bundel).
2. `launch-desktop.ps1` ikut disalin tapi belum dipakai (T15-1).
3. Tidak ada galat spawn/`_pth`; tidak perlu kembali ke D1.

## Review (diisi perancang)

Opus, 2026-11-20: **LULUS.** Commit be24e6f hanya menyentuh `spikes/t15-0-bundle/` (skrip, tanpa biner) dan file tugas. R1/R2/F2 terbukti aman; D1 tetap A. Installer diperkirakan ±35–40 MB. Bawa ke T15-3: verifikasi `.sigstore` untuk zip Python (hash sekarang TOFU), buang `site-packages/bin`, `tests/`, `__pycache__`; pertimbangkan `uvicorn` tanpa `[standard]` hanya setelah uji `/api/ws`.
