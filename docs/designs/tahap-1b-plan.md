# Rencana Tahap 1b — Chart live penuh

Status: REVIEWED (/plan-eng-review 2026-10-16, laporan di akhir file)
Dasar: docs/designs/tradedesk-foundation.md (desain APPROVED, tabel tahapan otoritatif), hasil Tahap 1a (commit 1d33148), mockup/index.html.

## Tujuan
Aplikasi bisa dipakai sehari-hari untuk **melihat** pasar dari semua akun, di PC dan HP, dengan aman:
- login aplikasi;
- tampilan utama sesuai mockup (tanpa alat gambar dan tanpa order);
- watchlist harga live per akun;
- indikator dasar;
- pemetaan simbol antar-broker;
- dapat dibuka dari HP lewat jaringan rumah / Tailscale.

**Belum termasuk:** order dan posisi (Tahap 2), alat gambar dan multi-chart (Tahap 3), replay dan alert (Tahap 4), PWA dan VPS (Tahap 5).

## Hasil Tahap 1a yang dipakai ulang
- `backend/tradedesk/{worker,supervisor,protocol,mt5gw,registry,metrics,config}.py`: tetap, dengan perluasan kecil (lihat di bawah).
- `frontend/src/{api.ts,LiveChart.tsx,HealthBadge.tsx}`: dipecah ke struktur UI baru.
- Uji nyata 2,5 menit (2 akun demo Exness): polling p95 201 ms, latensi browser median ~18 ms, ~150 MB RAM per terminal, offset server +0 jam.

## Keputusan yang diusulkan

### 1. Satu origin: backend menyajikan frontend
- FastAPI menyajikan hasil build `frontend/dist` di `/` dan semua API di `/api/*` (REST) serta `/api/ws` (WebSocket).
- Dengan satu origin, cookie sesi dan cek Origin cukup satu aturan, dan HP cukup membuka satu alamat (`http://<ip-tailscale>:8000`).
- Saat development, Vite tetap di 5173 dengan proxy `/api` ke 8000.

### 2. Login aplikasi (satu pengguna)
- Password aplikasi diset lewat CLI: `python -m tradedesk.auth set-password`. Disimpan sebagai hash argon2 (`argon2-cffi`) di tabel `settings`. Ini bukan password broker.
- `POST /api/login` membuat sesi acak 32 byte (tabel `sessions`, kedaluwarsa 7 hari, diperpanjang saat dipakai) dan mengirim cookie `td_session` (HttpOnly, SameSite=Strict, Path=/).
- `POST /api/logout` menghapus sesi.
- Semua `/api/*` kecuali `/api/login` dan `/api/health-public` wajib sesi valid; tanpa sesi → 401. Handshake WebSocket juga wajib sesi + Origin dalam daftar izin; tanpa sesi → tutup 1008.
- Batas percobaan login: 5 gagal per 5 menit per IP → 429.
- Halaman login sederhana di frontend.

### 3. Aturan bind
- Loopback selalu boleh.
- Bind ke alamat lain (LAN/Tailscale) hanya boleh bila password aplikasi sudah diset **dan** `TRADEDESK_ALLOW_REMOTE=1`. Selain itu server menolak start dengan pesan jelas.
- `0.0.0.0` tetap ditolak; alamat harus spesifik (IP LAN atau IP Tailscale).
- Daftar izin Origin otomatis berisi `http://<host>:<port>` yang dipakai bind, ditambah origin dev Vite.

### 4. Pemetaan simbol antar-akun
- `GetSymbols` diperluas dengan `currency_base`, `currency_profit`, `path`, `trade_mode`, `digits`.
- Backend mengusulkan simbol kanonik:
  1. forex/metal: `currency_base + currency_profit` (mis. XAUUSD);
  2. lainnya: nama tanpa akhiran/awalan umum (`m`, `.`, `_i`, `pro`, `.raw`, `#`).
- Tabel `symbol_map(account_id, broker_symbol, canonical, status)` dengan status `proposed` atau `confirmed`. Simbol ambigu (beberapa kandidat untuk satu kanonik) tidak diusulkan.
- Layar **Pengaturan → Simbol**: daftar usulan per akun; konfirmasi satu per satu atau "konfirmasi semua yang tidak ambigu"; bisa diubah manual.
- Watchlist dan pemilih simbol menampilkan nama kanonik bila ada peta terkonfirmasi, selain itu nama broker.
- Angka untuk hitungan order **tidak** diambil dari peta (aturan desain; relevan di Tahap 2).

### 5. Watchlist live per akun
- Watchlist disimpan per akun di tabel `watchlists(account_id, symbol, position)`. Bawaan: XAUUSD, EURUSD, GBPUSD, USDJPY, BTCUSD (yang ada di akun).
- Berlangganan tick (`Subscribe(symbol, tf=None)`) untuk simbol watchlist.
- Server menggabungkan (coalesce) tick per simbol per klien: maksimal 4 pesan/detik per simbol, hanya tick terakhir yang dikirim. Ini menjaga koneksi HP tetap ringan.
- Harga pembukaan hari (untuk Chg%) diambil dari bar D1 terakhir lewat `/api/candles`.

### 6. Tampilan utama (mengikuti mockup, tanpa alat gambar/order)
- **Topbar:** pemilih akun (badge DEMO/REAL + status kesehatan), cari simbol (dialog), tombol timeframe M1–MN1, tipe chart (candle, hollow, bar OHLC, line, area), tombol Indikator, logout.
- **Kiri:** toolbar alat gambar ditampilkan dalam keadaan nonaktif dengan tooltip "Tahap 3".
- **Tengah:** satu chart KLineChart (komponen dari 1a).
- **Kanan:** watchlist akun aktif (bid, Chg%, kedip naik/turun), klik untuk ganti simbol.
- **Bawah:** panel status akun (semua akun: status, umur tick, offset, restart, tombol Coba lagi).
- **HP (< 820 px):** chart penuh, navigasi bawah (Chart, Watchlist, Akun); toolbar alat disembunyikan.

### 7. Indikator dasar
- Indikator bawaan KLineChart: VOL, MA, EMA, BOLL, RSI, MACD.
- Dialog tambah/hapus, plus pengaturan parameter (periode) per indikator.

### 8. Preferensi tersimpan
- Tabel `settings(key, value JSON)` menyimpan: akun aktif, simbol dan TF per akun, tipe chart, dan daftar indikator + parameter.
- Disimpan lewat `PUT /api/settings/ui` (debounce 500 ms).

## API baru/berubah (semua di bawah /api, wajib sesi kecuali disebut)
| Metode | Path | Fungsi |
|---|---|---|
| POST | /api/login | login (tanpa sesi), set cookie |
| POST | /api/logout | hapus sesi |
| GET | /api/me | cek sesi |
| GET | /api/accounts | (pindah dari /accounts) |
| POST | /api/accounts/{id}/retry | (pindah) |
| GET | /api/symbols?account_id | + currency_base, currency_profit, path, canonical, map_status |
| GET | /api/candles | (pindah) |
| GET/PUT | /api/watchlist/{account_id} | baca/ubah watchlist |
| GET | /api/symbol-map?account_id | usulan + status |
| PUT | /api/symbol-map/{account_id} | konfirmasi/ubah peta |
| GET/PUT | /api/settings/ui | preferensi tampilan |
| WS | /api/ws | + pesan `quote` (tick yang digabung) |

## Struktur file
```
backend/tradedesk/
  auth.py        (baru: hash, sesi, rate limit, CLI set-password, dependensi FastAPI)
  symbols.py     (baru: usulan kanonik + simpan/baca peta)
  store.py       (baru: tabel settings, sessions, symbol_map, watchlists di SQLite yang sama)
  api.py         (prefix /api, sesi wajib, sajikan frontend/dist, coalescing quote)
  config.py      (aturan bind baru, origin otomatis)
  worker.py      (GetSymbols diperluas)
frontend/src/
  App.tsx, Login.tsx, layout/{Topbar,LeftToolbar,Watchlist,StatusPanel,MobileNav}.tsx,
  chart/{LiveChart,IndicatorDialog,SymbolSearch}.tsx, settings/SymbolMap.tsx, api.ts, store.ts
```

## Tes yang direncanakan
- `test_auth.py`: hash/verifikasi, sesi kedaluwarsa, 401 tanpa sesi di semua route /api, WS ditolak tanpa sesi, rate limit 429, logout menghapus sesi.
- `test_bind.py`: loopback OK; IP LAN tanpa password atau tanpa `ALLOW_REMOTE` → ditolak; `0.0.0.0` → ditolak.
- `test_symbols.py`: usulan kanonik (EURUSDm→EURUSD, XAUUSD.raw→XAUUSD, BTCUSD#→BTCUSD), ambigu tidak diusulkan, konfirmasi tersimpan.
- `test_quotes.py`: coalescing maksimal 4/detik per simbol per klien, tick terakhir yang menang.
- `test_watchlist_settings.py`: baca/tulis watchlist dan preferensi.
- Frontend (Vitest): Login (error, sukses), Watchlist (kedip, Chg%), StatusPanel (tombol Coba lagi), SymbolMap (konfirmasi).
- Uji nyata singkat: dua akun demo, buka dari browser PC dan dari HP via IP LAN/Tailscale dengan login.

## Risiko
- Menyajikan frontend dari backend mengubah semua path API: tes 1a ikut diperbarui.
- Coalescing dapat menyembunyikan tick yang sangat cepat. Chart memakai event bar, bukan quote, sehingga data chart tetap utuh.
- Bila Tailscale belum terpasang, akses HP diuji lewat LAN rumah dulu.

---

# Eng Review — Tahap 1b (/plan-eng-review, 2026-10-16)
Target: docs/designs/tahap-1b-plan.md. Report file: file ini.

## Scope record
feature answers: tidak ada usulan pemotongan fitur (semua item 1b ada di tabel tahapan desain APPROVED); structure: D2 = Smaller arrangement; accepted scope: fitur 1–8 rencana ini dengan susunan backend auth.py + symbols.py baru, registry.py diperluas (settings, sessions, symbol_map, watchlists) dengan satu koneksi SQLite + satu kunci, api.py/config.py/worker.py diubah; frontend App, Login, api, store + components/{Topbar,LeftToolbar,Watchlist,StatusPanel,MobileNav,LiveChart,IndicatorDialog,SymbolSearch,SymbolMap}; pending remedies: temuan Section 1–4.
Scope Challenge result: scope accepted as-is (susunan lebih kecil tanpa pengurangan fitur).
Setup: D1 = tambah aturan routing gstack ke CLAUDE.md (commit f2e2a5c).

## Scope Challenge findings
1. [koreksi] (confidence: 9/10) rencana:43 "Semua `/api/*` kecuali `/api/login` dan `/api/health-public` wajib sesi valid" — `/api/health-public` tidak didefinisikan di tabel API dan tidak dibutuhkan; dihapus. Satu-satunya route tanpa sesi: `POST /api/login` dan file statis frontend.
2. [binding-decisions] (confidence: 9/10) desain:107 "password aplikasi disimpan sebagai hash argon2 di DB, sesi lewat cookie `HttpOnly` + `SameSite=Strict`" — rencana:40-42 sesuai; dependensi `argon2-cffi` adalah keputusan desain yang disetujui.
3. [reuse] (confidence: 8/10) registry.py:44 `self.conn = sqlite3.connect(path, check_same_thread=False)` — satu koneksi dipakai dari threadpool FastAPI tanpa kunci. Dengan D2 (registry.py pemilik tunggal koneksi), semua akses dibungkus `threading.Lock`; implementasi wajib dari susunan yang disetujui.
Dispositions: 1 dicatat (koreksi rencana), 2 sesuai desain, 3 bagian dari D2.

Reality rows:
REALITY: premise-table pass 4 klaim faktual: hasil uji 1a (metrics CSV backend/metrics), KLineChart v10 punya indikator VOL/MA/EMA/BOLL/RSI/MACD bawaan [docs], MetaTrader5 symbol_info punya currency_base/currency_profit/path [docs], argon2 di desain; unverified=0 docs/designs/tahap-1b-plan.md:21
REALITY: already-done pass belum ada auth/symbols/watchlist di kode; git log 1d33148 docs/designs/tahap-1b-plan.md:107
REALITY: surface-check pass route lama /accounts /symbols /candles /ws (api.py) dipindah ke /api/*; tes 1a ikut diperbarui docs/designs/tahap-1b-plan.md:121
REALITY: binding-decisions pass argon2 + cookie HttpOnly/SameSite=Strict sesuai desain:107; bind 0.0.0.0 tetap ditolak sesuai desain:109 docs/designs/tahap-1b-plan.md:40
REALITY: numbers finding batas 4 pesan/dtk per simbol, 5 percobaan login/5 menit, sesi 7 hari, debounce 500 ms adalah [estimated] kebijakan, bukan hasil ukur docs/designs/tahap-1b-plan.md:74
REALITY: deferred-asks pass semua item 1b tabel desain tercakup; order/alat gambar/PWA tetap di tahap masing-masing docs/designs/tahap-1b-plan.md:13
REALITY: pr-count pass satu gelombang, satu commit/PR; tanpa ship-policy docs/designs/tahap-1b-plan.md:1

## Decision ledger

### R1: Jalur akses jarak jauh (LAN tanpa enkripsi vs Tailscale)
Finding: A1, P1, confidence 8/10, rencana:39 "Bind ke alamat lain (LAN/Tailscale) hanya boleh bila password aplikasi sudah diset" dan :117 "akses HP diuji lewat LAN rumah dulu", reviewer: plan-eng-review (Claude)
Plan baseline: rencana DRAFT — bind ke IP LAN atau IP Tailscale diizinkan bila password diset dan TRADEDESK_ALLOW_REMOTE=1. Desain APPROVED (desain:25): akses dari luar rumah lewat Tailscale.
Runtime evidence: unknown (Tailscale belum dicek terpasang). Fakta: HTTP di LAN tidak terenkripsi; Tailscale mengenkripsi lalu lintas dengan WireGuard.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| R1 bind jarak jauh | IP LAN atau IP Tailscale, HTTP | hanya IP Tailscale (100.64.0.0/10); IP LAN ditolak saat start dengan pesan yang menyarankan Tailscale; tes test_bind_rejects_lan + test_bind_accepts_tailscale | IP LAN dan IP Tailscale, HTTP (rencana sekarang) | IP LAN dengan HTTPS sertifikat self-signed + IP Tailscale |
Question D3:
D3 — Izinkan akses HP lewat LAN tanpa enkripsi, atau hanya lewat Tailscale?
Project/branch/task: main, Tahap 1b config.py (rencana:39, :117).
ELI10: Saat HP membuka TradeDesk lewat Wi-Fi rumah dengan alamat IP biasa, data dikirim tanpa enkripsi (HTTP). Siapa pun yang tersambung ke Wi-Fi yang sama bisa menyadap password aplikasi dan cookie sesi, lalu masuk ke aplikasi Anda. Tailscale (gratis, dipasang di PC dan HP) mengenkripsi semua lalu lintas, dan juga bekerja dari luar rumah.
Stakes if we pick wrong: lewat LAN tanpa enkripsi, sesi bisa dibajak di jaringan yang sama, dan di Tahap 2 sesi yang sama bisa mengirim order; hanya-Tailscale berarti HP perlu memasang aplikasi Tailscale dulu.
Recommendation: A karena Tailscale sudah menjadi keputusan desain untuk akses jarak jauh dan menutup risiko penyadapan tanpa sertifikat.
Completeness: A=10/10, B=5/10, C=8/10
Pros / cons:
A) Hanya Tailscale (recommended)
  ✅ Lalu lintas HP ke PC selalu terenkripsi, di rumah maupun di luar rumah
  ✅ Satu jalur akses yang sama dengan rencana VPS di Tahap 5
  ❌ PC dan HP perlu memasang dan login Tailscale sebelum uji dari HP (human: ~15 menit)
B) LAN tanpa enkripsi + Tailscale
  ✅ Bisa langsung dibuka dari HP di Wi-Fi rumah tanpa memasang apa pun
  ❌ Password aplikasi dan cookie sesi terbaca oleh siapa pun di jaringan yang sama
C) LAN dengan HTTPS self-signed + Tailscale
  ✅ LAN terenkripsi tanpa harus memasang Tailscale di HP
  ❌ Peringatan sertifikat di browser HP dan kerja tambahan mengelola sertifikat (human: ~3 jam / CC: ~20 menit)
Net: memasang Tailscale sekali vs. jalur LAN yang mudah tapi bisa disadap atau repot sertifikat.
Header: Akses HP
Options:
A) Hanya Tailscale (Recommended)
Bind jarak jauh hanya ke IP Tailscale (100.64.0.0/10); IP LAN ditolak saat start dengan pesan yang menyarankan Tailscale. Tes test_bind_rejects_lan + test_bind_accepts_tailscale.
B) LAN tanpa enkripsi + Tailscale
Seperti rencana: IP LAN atau IP Tailscale diizinkan lewat HTTP bila password diset dan TRADEDESK_ALLOW_REMOTE=1. Tidak ada tes tambahan selain test_bind.
C) LAN HTTPS self-signed + Tailscale
IP LAN diizinkan hanya dengan HTTPS (sertifikat self-signed dibuat otomatis, cookie Secure); IP Tailscale tetap HTTP. Tes start HTTPS + cookie Secure.

State: approved
Actual answer: A) Hanya Tailscale (D3, jawaban pengguna 2026-10-16)
Accepted scope: config.py — bind jarak jauh hanya ke IP Tailscale (100.64.0.0/10) bila password diset dan TRADEDESK_ALLOW_REMOTE=1; IP LAN dan 0.0.0.0 ditolak saat start dengan pesan yang menyarankan Tailscale; tes test_bind_rejects_lan + test_bind_accepts_tailscale.
History: —

Approval readiness: PASS — R1 (D3=A); D1 (routing, setup) dan D2 (susunan, scope) bukan remedy; temuan lain dicatat sebagai implementasi wajib dari kontrak yang disetujui (desain APPROVED + rencana ini) atau koreksi.

## Section 1 — Architecture review
```
HP (Tailscale) / PC browser
        │  http://<ip-tailscale atau 127.0.0.1>:8000   (satu origin)
        ▼
FastAPI (api.py)
  ├─ /            → frontend/dist (statis, tanpa sesi)
  ├─ POST /api/login → auth.py: argon2 verify → sesi acak 32 byte (registry.sessions) → cookie td_session
  ├─ /api/* (REST)   → dependensi require_session → 401 bila tidak ada/kedaluwarsa
  └─ /api/ws         → cek Origin (bind origin + TRADEDESK_PUBLIC_ORIGINS + dev Vite) + cek sesi → 1008 bila gagal
        │                 pesan keluar: health, bar, quote (digabung ≤ 4/dtk per simbol per klien)
        ▼
Supervisor → worker per terminal (Tahap 1a, tidak berubah kecuali GetSymbols diperluas)
registry.py (satu koneksi SQLite + threading.Lock): accounts, settings, sessions, symbol_map, watchlists

Aturan bind (config.py, D3):
  127.0.0.1/localhost ............ selalu boleh
  100.64.0.0/10 (Tailscale) ...... boleh bila password diset DAN TRADEDESK_ALLOW_REMOTE=1
  IP LAN / 0.0.0.0 / lainnya ..... ditolak saat start, pesan menyarankan Tailscale
```
Findings:
- [P1] (confidence: 8/10) rencana:39 "Bind ke alamat lain (LAN/Tailscale) hanya boleh bila password aplikasi sudah diset" — HTTP di LAN tidak terenkripsi → R1 (D3).
- [P2] (confidence: 7/10) rencana:41 "Daftar izin Origin otomatis berisi `http://<host>:<port>` yang dipakai bind" — akses lewat nama MagicDNS Tailscale menghasilkan Origin berbeda; daftar izin juga membaca `TRADEDESK_PUBLIC_ORIGINS`. Implementasi wajib kontrak Origin allowlist; tanpa pertanyaan.
- [P2] (confidence: 8/10) rencana:43 "Handshake WebSocket juga wajib sesi + Origin dalam daftar izin" — saat sesi kedaluwarsa di tengah pemakaian, WS ditutup 1008 dan REST memberi 401; frontend wajib kembali ke halaman login (bukan layar kosong). Implementasi wajib; tanpa pertanyaan.
Dispositions: R1 accepted (D3=A); dua lainnya dicatat sebagai implementasi wajib.

## Section 2 — Code quality review
Findings:
- [P2] (confidence: 8/10) api.py (Tahap 1a) `for c in list(self.clients): if c.wants(evt): c.push(evt)` — coalescing quote butuh status per klien (tick terakhir per simbol + flush tiap 250 ms) di kelas `Client` yang sudah ada; bar dan health tetap dikirim langsung. Implementasi wajib rencana:75-76.
- [P2] (confidence: 9/10) tests/test_api.py (Tahap 1a) memakai `/accounts`, `/candles`, `/ws` — semua tes 1a diperbarui ke `/api/*` dan memakai sesi login; perilaku yang dites tidak berubah.
- [P3] (confidence: 7/10) registry.py:1 docstring "Registry akun di SQLite" — diperbarui karena modul kini memegang semua tabel (D2).
- Shared code: tidak ada kandidat ekstraksi baru.
Dispositions: semua dicatat sebagai implementasi wajib.

## Section 3 — Test review
Framework: pytest + Vitest (CLAUDE.md "## Testing").
```
CODE PATHS (diusulkan)                                   USER FLOWS
[+] auth.py                                              [+] Buka TradeDesk pertama kali
  ├── [GAP] hash/verify argon2                             ├── [GAP] belum login → halaman login
  ├── [GAP] sesi dibuat / diperpanjang / kedaluwarsa       ├── [GAP] password salah → pesan error, 6x → 429
  ├── [GAP] rate limit 5/5 menit per IP → 429              └── [GAP] login → layar utama, preferensi terakhir dipulihkan
  └── [GAP] CLI set-password                             [+] Sesi habis saat dipakai
[+] config.py bind                                         └── [GAP] 401/WS 1008 → kembali ke login
  ├── [GAP] loopback OK                                  [+] Watchlist
  ├── [GAP] Tailscale tanpa password/ALLOW_REMOTE → tolak   ├── [GAP] harga berkedip naik/turun, Chg% dari D1
  ├── [GAP] IP LAN → tolak, 0.0.0.0 → tolak                 └── [GAP] klik simbol → chart berganti
  └── [GAP] PUBLIC_ORIGINS masuk daftar izin             [+] Pengaturan → Simbol
[+] api.py                                                 ├── [GAP] konfirmasi usulan / semua yang tidak ambigu
  ├── [GAP] semua /api/* 401 tanpa sesi                    └── [GAP] ubah manual
  ├── [GAP] /api/ws tanpa sesi/Origin asing → 1008       [+] HP via Tailscale
  ├── [GAP] quote ≤ 4/dtk per simbol, tick terakhir menang  └── [GAP] [→E2E] login + chart + watchlist dari HP (manual)
  ├── [GAP] watchlist / settings / symbol-map GET+PUT
  └── [GAP] / menyajikan index.html
[+] symbols.py
  ├── [GAP] EURUSDm→EURUSD, XAUUSD.raw→XAUUSD, BTCUSD#→BTCUSD, base+profit untuk forex/metal
  └── [GAP] ambigu → tidak diusulkan
[+] registry.py  [GAP] tabel baru + akses paralel di bawah kunci
[+] worker.py    [GAP] GetSymbols membawa currency_base/currency_profit/path

COVERAGE: 0/33 paths tested (0%; belum ada kode) | Code paths: 22 | User flows: 11
QUALITY: ★★★:0 ★★:0 ★:0 | GAPS: 33 (1 E2E)
```
Tes yang diusulkan (bukti wajib untuk kontrak yang disetujui):
- backend/tests/test_auth.py: hash/verify, sesi kedaluwarsa dan diperpanjang, 401 tanpa sesi di semua route /api, WS 1008 tanpa sesi, rate limit 429, logout menghapus sesi.
  Value: protects=hanya pemilik yang bisa membaca akun; fails_when=dependensi sesi lepas dari satu route; why_new=belum ada auth; seam=none; no_claim=penyadapan jaringan (dicegah oleh Tailscale, bukan tes)
- backend/tests/test_bind.py: loopback OK; Tailscale tanpa password atau tanpa ALLOW_REMOTE ditolak; Tailscale dengan keduanya OK; IP LAN ditolak; 0.0.0.0 ditolak; PUBLIC_ORIGINS masuk daftar izin.
  Value: protects=server tidak pernah terbuka di jaringan tanpa enkripsi; fails_when=aturan bind dilonggarkan; why_new=aturan baru (D3); seam=none; no_claim=konfigurasi Tailscale pengguna
- backend/tests/test_symbols.py: usulan kanonik dan penolakan ambigu; konfirmasi tersimpan.
  Value: protects=simbol lintas akun dipasangkan benar; fails_when=aturan akhiran salah; why_new=modul baru; seam=none; no_claim=penamaan simbol broker yang belum pernah dilihat
- backend/tests/test_quotes.py: coalescing ≤ 4/dtk per simbol per klien, tick terakhir menang, bar tidak tertahan.
  Value: protects=koneksi HP tetap ringan tanpa kehilangan harga terakhir; fails_when=penggabungan dihapus atau membuang tick terakhir; why_new=perilaku baru; seam=none; no_claim=kualitas jaringan seluler
- backend/tests/test_registry_store.py: settings, sessions, symbol_map, watchlists; akses paralel dari beberapa thread tanpa error.
  Value: protects=data bertahan dan tidak rusak saat request paralel; fails_when=kunci dihapus; why_new=tabel baru (D2); seam=none; no_claim=none beyond protects
- backend/tests/test_api.py (diperbarui): semua tes 1a di bawah /api dengan sesi.
- frontend: Login.test.tsx, Watchlist.test.tsx, StatusPanel.test.tsx, SymbolMap.test.tsx (Vitest).
  Value: protects=alur login, kedip harga, tombol Coba lagi, konfirmasi peta; fails_when=komponen tidak memetakan status/respons; why_new=komponen baru; seam=none; no_claim=tata letak visual
- Uji nyata [→E2E, manual]: dua akun demo; buka dari PC dan dari HP lewat Tailscale dengan login.
Tests made obsolete: none (tes 1a diperbarui, bukan dihapus).
Dispositions: semua tes di atas wajib; tidak ada keputusan tes yang tertunda.

## Section 4 — Performance review
Findings:
- [P2] (confidence: 7/10) rencana:84 "Daftar simbol ... per akun" — `/api/symbols` mengembalikan ±313 simbol per akun (terukur pada akun Exness demo); hasilnya di-cache di supervisor per akun selama 10 menit agar dialog cari simbol dan layar peta tidak membebani worker. Implementasi wajib; tanpa pertanyaan.
- [P3] (confidence: 6/10) Medium confidence, verify this is actually an issue: watchlist 5 simbol × 2 akun × ≤ 4 quote/dtk ≈ 40 pesan/dtk ke satu klien [estimated]; aman, dan coalescing sudah membatasinya.
Dispositions: cache simbol dicatat; beban quote dicatat.

## Outside Voice
CODEX_MODE: disabled (pengguna mematikan codex_reviews). Tidak dijalankan; outside_status: disabled.

## NOT in scope
- Order, posisi, garis SL/TP (Tahap 2).
- Alat gambar dan multi-chart (Tahap 3); toolbar kiri hanya tampil nonaktif.
- Replay dan alert (Tahap 4).
- PWA, VPS, HTTPS sertifikat (Tahap 5).
- Akses lewat IP LAN tanpa enkripsi (ditolak, D3).

## What already exists
- Tahap 1a: worker, supervisor, registry, metrics, api (diperluas, bukan ditulis ulang).
- KLineChart v10: indikator VOL/MA/EMA/BOLL/RSI/MACD bawaan dan tipe chart lewat styles.
- argon2-cffi (keputusan desain), FastAPI StaticFiles untuk menyajikan frontend/dist.

## Failure modes
| Jalur baru | Kegagalan realistis | Penanganan | Tes | Terlihat pengguna? |
|---|---|---|---|---|
| login | Tebak password berulang | rate limit 5/5 menit → 429 | test_auth | Ya, pesan |
| sesi | Kedaluwarsa saat dipakai | 401 / WS 1008 → kembali ke login | test_auth + Login.test | Ya, halaman login |
| bind | Start dengan IP LAN / 0.0.0.0 | ditolak dengan pesan | test_bind | Ya, pesan terminal |
| bind | IP Tailscale berubah | start gagal dengan pesan jelas | test_bind | Ya, pesan terminal |
| WS | Akses lewat nama MagicDNS | PUBLIC_ORIGINS | test_bind | Ya bila salah set (403) |
| symbols | Nama ambigu | tidak diusulkan, tampil nama broker | test_symbols | Ya, layar peta |
| settings | JSON rusak di DB | kembali ke bawaan | test_registry_store | Tidak (aman) |
| quote | Klien lambat (HP) | antrian dibatasi + coalescing | test_quotes | Tidak |
Critical gaps: 0.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| Store + auth + bind | backend/tradedesk (registry, auth, config) | — |
| Symbols + worker | backend/tradedesk (symbols, worker) | — |
| API /api + coalescing | backend/tradedesk (api), backend/tests | Store + auth + bind, Symbols + worker |
| Frontend login + layout | frontend/src | bentuk JSON /api (kontrak di rencana) |
| Uji nyata PC + HP | — | semua di atas |

**Parallel lanes:** Lane A: store + auth + bind → API (backend/). Lane B: symbols + worker (backend/, file berbeda dari Lane A). Lane C: frontend (frontend/).
**Execution order:** Jalankan A, B, dan C paralel. Gabungkan B ke A sebelum langkah API. Terakhir uji nyata.
**Conflict flags:** Lane A dan B sama-sama di backend/tradedesk tetapi file berbeda; api.py hanya disentuh Lane A.

## Implementation Tasks
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship.

- [x] **T1 (P1, human: ~4h / CC: ~20min)** — backend — Perluas registry.py: tabel settings, sessions, symbol_map, watchlists; satu koneksi + threading.Lock
  - Surfaced by: Scope Challenge 3 + D2
  - Files: backend/tradedesk/registry.py, backend/tests/test_registry_store.py
  - Verify: `pytest backend/tests/test_registry_store.py`
- [x] **T2 (P1, human: ~6h / CC: ~30min)** — backend — Tulis auth.py: argon2, sesi 7 hari, rate limit, CLI set-password, dependensi require_session
  - Surfaced by: rencana:28-35; Section 1 sesi kedaluwarsa
  - Files: backend/tradedesk/auth.py, backend/pyproject.toml, backend/tests/test_auth.py
  - Verify: `pytest backend/tests/test_auth.py`
- [x] **T3 (P1, human: ~2h / CC: ~10min)** — backend — Aturan bind Tailscale-only + PUBLIC_ORIGINS di config.py
  - Surfaced by: R1 (D3); Section 1 MagicDNS
  - Files: backend/tradedesk/config.py, backend/tests/test_bind.py
  - Verify: `pytest backend/tests/test_bind.py`
- [x] **T4 (P1, human: ~4h / CC: ~20min)** — backend — Perluas GetSymbols + tulis symbols.py (usulan kanonik, ambigu ditolak) + cache simbol 10 menit
  - Surfaced by: rencana:52-60; Section 4 cache
  - Files: backend/tradedesk/worker.py, backend/tradedesk/symbols.py, backend/tradedesk/supervisor.py, backend/tests/test_symbols.py
  - Verify: `pytest backend/tests/test_symbols.py backend/tests/test_worker.py`
- [x] **T5 (P1, human: ~1d / CC: ~45min)** — backend — api.py: prefix /api, sesi di REST+WS, sajikan frontend/dist, coalescing quote, endpoint watchlist/settings/symbol-map; perbarui tes 1a
  - Surfaced by: Section 2 coalescing + tes 1a; rencana:121-136
  - Files: backend/tradedesk/api.py, backend/tests/test_api.py, backend/tests/test_quotes.py
  - Verify: `pytest -q` (semua tes backend)
- [x] **T6 (P1, human: ~6h / CC: ~30min)** — frontend — Login, store preferensi, api.ts ke /api, proxy Vite, kembali ke login saat 401/1008
  - Surfaced by: Section 1 sesi kedaluwarsa; rencana:28-35, :96-99
  - Files: frontend/src/{App,Login,api,store}.tsx/ts, frontend/vite.config.ts, frontend/src/Login.test.tsx
  - Verify: `npm test`
- [x] **T7 (P1, human: ~2d / CC: ~1.5h)** — frontend — Tampilan sesuai mockup: Topbar, LeftToolbar (nonaktif), Watchlist, StatusPanel, MobileNav, IndicatorDialog, SymbolSearch, SymbolMap, tipe chart
  - Surfaced by: rencana:63-92
  - Files: frontend/src/components/*.tsx + tes Vitest
  - Verify: `npm test`; buka di browser PC dan lebar 375 px
- [x] **T8 (P1, human: ~1h)** — manual — Pasang Tailscale di PC dan HP; uji login + chart + watchlist dari HP
  - Surfaced by: R1 (D3); Section 3 [→E2E]
  - Files: —
  - Verify: dari HP: login, chart live, watchlist berkedip, logout

JSONL artifact: not persisted (jq tidak terpasang).

## Unresolved decisions
None.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (D2: Smaller arrangement, tanpa pengurangan fitur)
- Reality rows: 7/7 applicable rows emitted (PLAN_REALITY: complete), 0 unverified premises
- Architecture Review: 3 issues found
- Code Quality Review: 3 issues found
- Test Review: diagram produced, 33 gaps identified
- Performance Review: 2 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 0 items proposed to user
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex, disabled (codex_reviews disabled oleh pengguna)
- Parallelization: 3 lanes, 3 parallel / 0 sequential
- Lake Score: 1/1 = answers picking a 10/10 option / answers scored for Completeness

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex via `/plan-eng-review` | Independent 2nd opinion | 2 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 2 | ISSUES OPEN | 41 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, phase plan-review, disabled (opt-out pengguna); tidak ada pengganti native.
- **VERDICT:** belum ada review yang CLEAR. Eng Review Tahap 1b mencatat 41 temuan, semuanya punya disposisi (1 keputusan disetujui, sisanya implementasi wajib atau gap tes yang menjadi tugas T1–T8); eng review required.
NO UNRESOLVED DECISIONS
