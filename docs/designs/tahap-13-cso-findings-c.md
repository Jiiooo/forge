# Tahap 13, Lane C: temuan audit (A4 endpoint Tahap 10–12, A7 dependensi, A8 sapuan)

Auditor: sesi baca-saja (Sonnet), 2026-11-16. Keparahan dinilai terhadap model ancaman §3a rencana. Tidak ada kode diubah.
Satu efek samping lingkungan: `pip-audit` dipasang ke `backend/.venv` untuk menjalankan A7 (tidak menyentuh repo).

**Ringkasan: KRITIS 0, TINGGI 0, SEDANG 0, RENDAH 3, INFO 4.** Tidak ada temuan yang memblokir order real dari lane ini.

## Temuan

### F-C01 RENDAH (keyakinan 8/10) A7: `certifi 2026.7.22` memuat root CA yang rantainya bocor
- Sumber: `pip-audit` PYSEC-2026-4320 / GHSA-6q48-6c7w-9gw2, perbaikan di `certifi>=2026.10.18`. Dependensi transitif (httpx/requests, kemungkinan jalur Web Push `push.py`).
- Skenario: penyerang yang sudah punya posisi jaringan (MITM) di jalur keluar PC dan memegang kunci intermediate eMudhra yang bocor dapat menyajikan sertifikat sah-palsu ke klien Python. Lalu lintas keluar aplikasi hanya Web Push/panggilan non-uang; tidak ada kredensial broker. Penyerang model §3a tidak punya posisi ini.
- Saran: `pip install -U certifi` lalu pin di lock/constraints (tugas t16 dependensi).

### F-C02 RENDAH/INFO (keyakinan 6/10) A7: `opentelemetry-api 1.45.1` ReDoS di `TraceContextTextMapPropagator.extract()`
- Sumber: CVE-2026-126360 (GHSA-mf5v-w3w3-f6cg), perbaikan 1.45.2. Tertarik oleh `fastapi`; aplikasi tidak memakai propagator trace (tidak ada import opentelemetry di `backend/tradedesk`), jadi jalur rentan tidak terjangkau.
- Saran: ikut upgrade rutin; bukan penghalang.

### F-C03 RENDAH (keyakinan 8/10) A4: lampiran jurnal tanpa kuota total dan hitungan 5-per-trade rawan race
- `backend/tradedesk/api.py:625-646` (cek `count_files >= JOURNAL_MAX_FILES` lalu `add_file` terpisah, tanpa transaksi) dan `journal.py:569-577`.
- Skenario: klien terautentikasi (cookie dicuri) mengunggah paralel; cek hitungan lolos bersamaan sehingga >5 file per trade. Juga tidak ada batas jumlah trade × 2 MB, jadi disk bisa dipenuhi oleh sesi yang sudah terautentikasi (DoS lokal, tanpa kenaikan hak). File lampiran juga tidak masuk backup (lihat `backup.py`, tidak merujuk `files_dir`), sehingga cakupan pemulihan tidak lengkap.
- Saran: hitung dan insert dalam satu transaksi `BEGIN IMMEDIATE`; tambah batas total byte (mis. 200 MB); dokumentasikan bahwa lampiran tidak ikut backup.

### F-C04 RENDAH (keyakinan 7/10) A8: validasi kolom `save_sync` memakai `assert`
- `backend/tradedesk/journal.py:429-435`: `assert set(kw) <= cols` lalu nama kolom di-f-string ke `UPDATE`. Dengan `python -O` assert hilang. Saat ini `kw` hanya dari kode internal (bukan input pengguna), jadi tidak bisa dieksploitasi.
- Saran: ganti dengan `if ... raise ValueError`. Pola sama aman di `journal.py:230,270` (nama kolom konstan).

### F-C05 INFO A4: `POST /api/calc` tanpa `require_csrf`
- `api.py:922`. Route hanya menghitung (`calc_risk` → `order_calc_profit`/`order_calc_margin`), tidak mengirim order, dan tetap wajib sesi + SameSite=Strict + Origin allowlist. Tidak ada dampak. Konsistensi: pertimbangkan memasang header agar seragam.

### F-C06 INFO A4: sniff lampiran hanya magic byte
- `api.py:636-640`: hanya 3/8 byte awal PNG/JPEG. Polyglot (JPEG valid + HTML) disajikan `image/jpeg`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline` (`api.py:649-657`), tanpa `Content-Security-Policy`. Browser tidak mengeksekusi HTML dari tipe `image/*`, jadi tidak eksploitabel. Opsional: tambah `Content-Security-Policy: default-src 'none'; sandbox`.

### F-C07 INFO A4: CSV `_csv_cell` menutup injeksi formula; kolom numerik dan `side` tidak dilindungi
- `api.py:526-528,531-560`: awalan `= + - @ \t \r` ditambah `'` pada akun, simbol, source, tag, catatan. `side`/`status` berasal dari server (enum), angka dari MT5. Aman. Awalan baris baru tidak dicakup tetapi Excel tidak menganggapnya formula.

## Yang diperiksa dan bersih
- **Akses lintas akun/posisi (A4):** semua route jurnal dengan `account_id/position_id/seq` memanggil `_journal_trade` (`trade_exists`) atau memeriksa `st["specs"]`; id tidak dikenal → 404. Lampiran per `file_id` diverifikasi regex `[0-9a-f]{32}` sebelum menyentuh disk (tidak ada path traversal; nama file di disk `token_hex(16)+ext` dari server). Aplikasi satu pengguna, jadi tidak ada batas kepemilikan lain.
- **CSRF:** semua route jurnal/layout yang mengubah data memakai `require_csrf` atau `_csrf_upload` (`api.py:466,593,625,659,1383,1397,1411`); semua di bawah `APIRouter` dengan `require_session`.
- **XSS tersimpan:** `grep` seluruh `frontend/src` tanpa `dangerouslySetInnerHTML`, `innerHTML`, `insertAdjacentHTML`, `document.write`; catatan, tag, nama layout dirender sebagai teks oleh React. `href/src` dinamis hanya URL API sendiri (`JournalPage.tsx:103`, `TradeDetail.tsx:188,200`) dan blob snapshot.
- **Layout (`layouts.py`):** SQL berparameter, id dibatasi `ID_RE`, nama ≤60, dokumen ≤256 KB, ≤50 layout, kunci versi optimistis, hapus layout terakhir ditolak.
- **SQL (`journal.py`, `sltp.py`, `journal_stats.py`):** seluruh nilai pengguna lewat parameter; f-string hanya untuk nama kolom konstan atau daftar `?` (`sltp.py:46`). Filter `tag` memakai `json_each` berparameter. `tz` divalidasi `ZoneInfo` (error → 422).
- **`/calc`:** angka divalidasi (finite, >0, bukan bool), tepat satu mode, `risk_pct ≤ 100`, simbol harus `str`, akun harus dikenal; hanya `calc_risk` ke worker, tidak ada `order_send`.
- **Subprocess/PowerShell (`terminals.py`, `probe.py`, `account_admin.py`):** semua `subprocess` memakai daftar argumen tanpa `shell=True` (`terminals.py:114,125`, `probe.py:100`). Path terminal diturunkan server dari id yang divalidasi `^[a-z0-9][a-z0-9-]{2,31}$` di bawah root template; penghapusan folder punya 6 pengaman (di dalam root, bukan template, ada `terminal64.exe`, bukan symlink/junction, tidak aktif, tidak berjalan). Tidak ada eval/exec/pickle/yaml.load di backend (di luar `mt5ind` yang tidak relevan).
- **Rahasia:** git history 296 commit, tidak ada token/kunci privat/`.env`/`.db`/`vapid` yang pernah ditambahkan (`git log --diff-filter=A`); pola `ghp_/sk-/AKIA/PRIVATE KEY` tidak ditemukan; `.gitignore` mencakup `.env*`, `*.db`, `backups/`, `accounts.json`, `backend/data`. Log auth hanya `print` pesan UI untuk set-password; tidak ada pencatatan password/token/cookie di `auth.py/api.py/push.py/config.py`.
- **Dependensi:** `npm audit` (penuh dan `--omit=dev`): 0 kerentanan. `pip-audit`: hanya F-C01 dan F-C02.

## Tidak dicakup lane ini (lane lain / belum)
Auth, reauth, kunci tiga lapis (A1/A2), Tailscale/PWA/Push, Pine, backup (A3/A5/A6); log runtime nyata dan skrip MQL5 tidak ditelusuri baris demi baris; tidak ada uji dinamis dijalankan.
