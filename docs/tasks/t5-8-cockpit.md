# Tugas: T5-8 Risk cockpit multi-akun (Tahap 5, gelombang 5C)

Status: SELESAI (menunggu review Opus)
Perancang: Opus · Pelaksana: Sonnet · **Kode order: Opus wajib `/review` sebelum diterima**

## Tujuan
Satu ide trade dihitung berdampingan untuk semua akun (lot, margin, risiko $, free margin sesudahnya, spread), lalu dikirim ke akun **demo** yang dicentang, dengan konfirmasi per akun. Tiap akun = satu perintah `/api/commands` sendiri. Plus bar risiko terbuka lintas akun. Dasar: docs/designs/tahap-5-plan.md §5C, Section 1 A4, Section 2 Q3, dan "Keputusan pengguna 2026-10-20" (G2/T7 dilewati; uji dengan 2 akun demo Exness).

## Fakta kode saat ini (dicek Opus)
- `POST /api/calc` (api.py) → `sup.calc_risk(acc, symbol, side, price, sl, volume|risk_pct)` → worker `CalcRisk` memakai `order_calc_profit` akun itu sendiri: rumus lot/risiko **sudah ada di worker**, jangan disalin ke frontend (Q3).
- `POST /api/commands` (wajib `require_csrf`): `client_id` idempoten (isi beda → 409), `trade_block_reason` memblokir akun non-demo/tidak sehat (supervisor.py:280-290), validasi `validate(...)` dengan `max_lot`, lalu `sup.submit`. **Jalur ini tidak boleh diubah**; cockpit hanya memanggilnya N kali.
- `symbol_map` (proposed/confirmed) per akun (registry.py:53); `GET /api/symbol-map`. `PUT /api/symbol-map/{account_id}` saat ini **tanpa** `require_csrf` (catatan /cso di t5-1).
- Posisi/order per akun lewat `GET /api/positions`, `/api/orders`, snapshot akun lewat `/api/account-snapshot`.

## Lingkup
- Boleh diubah: `backend/tradedesk/api.py` (route `POST /api/cockpit/preview` + `require_csrf` pada route pengubah yang belum memakainya: `PUT /symbol-map`, `PUT /watchlist`, `PUT /settings/ui`, `POST /accounts/{id}/retry`; `POST /calc` boleh tetap tanpa karena tidak mengubah data), tes backend baru `test_cockpit.py` + penyesuaian tes yang memanggil route di atas tanpa header (hanya menambah header, bukan mengubah perilaku yang diuji), frontend `src/cockpit/` (baru), `src/trading/` hanya untuk menambah tab "Cockpit" di panel order, `src/api.ts` (pastikan fungsi route di atas mengirim `X-TradeDesk`), `App.css`, bagian "Laporan" file ini.
- TIDAK boleh disentuh: `orders.py`, `validate`, `trade_block_reason`, `POST /api/commands`, worker/mt5gw jalur order, server pengguna (lihat langkah 7), DB/password pengguna, `tailscale serve`.

## Langkah
1. **`POST /api/cockpit/preview`** (wajib sesi + `require_csrf`, tidak mengubah data): body `{canonical, side, entry_type: "market"|"limit", entry?, sl, tp?, risk: {pct}|{usd}}`. Untuk tiap akun di `specs`:
   - status akun (sehat? `trade_mode`); simbol broker dari `symbol_map` **confirmed** untuk `canonical` (atau simbol itu sendiri bila nama broker = canonical dan baris confirmed); tidak ada → baris `blocked: "peta simbol belum dikonfirmasi"`;
   - non-demo → `blocked: "akun REAL/CONTEST diblokir"`; tidak sehat → `blocked: "akun tidak siap (<state>)"`;
   - entry: market → harga akun itu sendiri (ask untuk buy, bid untuk sell) dari `symbol-info` segar; limit → `entry` yang diberikan;
   - SL harus di sisi yang benar terhadap entry tiap akun; salah → `blocked` dengan pesan;
   - `risk.usd` diubah ke % dari balance akun itu, lalu `calc_risk(... risk_pct)` → lot. Bulatkan **ke bawah** ke `volume_step`, batasi `volume_min`/`volume_max`/`max_lot` trade-settings; di bawah `volume_min` → `blocked: "risiko terlalu kecil untuk lot minimum"`. Hitung ulang risiko $ nyata untuk lot hasil pembulatan (`calc_risk` dengan `volume`) dan margin (`order_calc_margin` bila tersedia lewat jalur yang sudah ada; bila tidak, kolom margin `null` + catat di Laporan, jangan menambah perintah worker baru tanpa lapor).
   - balasan per akun: `{account_id, label, broker_symbol, entry, lot, risk_usd, risk_pct_real, margin, free_margin_after, spread_points, blocked?}`. Panggilan per akun berjalan paralel (`asyncio.gather`) dengan batas waktu; satu akun lambat tidak menahan yang lain.
2. **Frontend `src/cockpit/CockpitPanel.tsx`** (tab "Cockpit" di panel order): input ide (simbol kanonik dari watchlist/peta, BUY/SELL, market/limit, entry, SL, TP, risiko % atau $), tombol "Hitung" → tabel/kartu per akun; baris `blocked` abu-abu + alasan, tidak bisa dicentang. Centang akun → "Kirim ke N akun" → **layar konfirmasi** satu baris per akun (akun, simbol broker, sisi, lot, entry, SL, TP, risiko $) + satu tombol konfirmasi per baris **dan** "Konfirmasi semua yang dicentang". Pengiriman: tiap akun `POST /api/commands` dengan `client_id` baru sendiri (format yang sudah dipakai panel order, termasuk `td:<client_id>` di comment lewat jalur yang ada), berurutan, hasil per akun tampil sendiri (terkirim/ditolak + pesan/tidak pasti). **Tidak ada retry otomatis** dan tidak ada pembatalan akun lain bila satu gagal. Tombol dikunci selama mengirim (cegah kirim ganda; `client_id` sama bila ditekan ulang untuk baris yang sama).
3. **Bar risiko terbuka lintas akun:** per akun dan total: jumlah risiko $ posisi + pending order = jarak ke SL × nilai per titik (pakai `calc_risk` dengan `volume` untuk tiap posisi, atau data P/L di SL bila sudah tersedia; jangan menyalin rumus). Posisi tanpa SL → ditandai "tanpa SL (risiko tak terbatas)" dan tidak dijumlah. Diperbarui saat event posisi/order.
4. **CSRF:** pasang `require_csrf` pada route pengubah yang disebut di Lingkup, dan pastikan frontend mengirim header (`api.ts`). Tes: tanpa header → 403.
5. **Tes:**
   - pytest `test_cockpit.py`: peta confirmed dipakai, proposed → blocked; akun non-demo blocked; akun tidak sehat blocked; pembulatan ke bawah `volume_step` + min/max/max_lot; risiko $ → % per balance akun; risiko di bawah lot minimum → blocked; SL sisi salah → blocked; satu akun timeout tidak menahan akun lain; preview tidak membuat perintah apa pun (`/api/commands` tetap kosong); 403 tanpa `X-TradeDesk`; route pengubah lain tanpa header → 403;
   - Vitest: baris blocked tidak bisa dicentang; konfirmasi menampilkan satu baris per akun; kirim memanggil `/api/commands` sekali per akun dengan `client_id` berbeda; satu akun gagal → akun lain tetap tampil hasilnya, tanpa retry; tombol terkunci saat mengirim; posisi tanpa SL ditandai.
6. **Regresi:** semua tes order Tahap 2 tetap lulus tanpa perubahan perilaku.
7. **Uji nyata (2 akun demo Exness):** sama seperti T5-9a: hentikan server pengguna dulu (terminal tidak boleh dipakai 2 proses), server uji `TRADEDESK_DB` scratchpad + password uji, port 8027, `accounts.json` pengguna. Kirim **satu** ide kecil BUY market BTCUSD (lot minimum, SL dan TP dekat) ke kedua akun demo lewat cockpit, catat `client_id` + tiket per akun, lalu **tutup kedua posisi** lewat panel posisi yang ada. Pastikan `trade_mode` keduanya demo sebelum mengirim. Di akhir jalankan lagi server pengguna (`backend\run-tailscale.ps1`) dan pastikan HTTPS 200.

## Kriteria selesai
- [ ] `pytest -q`, `npm test`, `npm run build` lulus (sebutkan jumlah); tes order Tahap 2 tidak diubah
- [ ] Tes baru langkah 5 lulus
- [ ] Uji nyata langkah 7 tercatat (client_id, tiket, posisi ditutup) dan server pengguna jalan lagi
- [ ] Commit hanya file dalam lingkup

## Berhenti dan lapor bila
- Butuh mengubah `POST /api/commands`, `validate`, `trade_block_reason`, atau menambah perintah worker baru
- Ada akun yang `trade_mode`-nya bukan demo
- Posisi uji tidak bisa ditutup

## Laporan (diisi pelaksana)
Commit kode: 15d546a. Dikerjakan Sonnet, 2026-10-20.

**Dibangun**
- `POST /api/cockpit/preview` (sesi + `require_csrf`, tidak mengubah data): per akun paralel (`asyncio.gather`, batas `COCKPIT_ACCOUNT_TIMEOUT_S`=8 dtk per akun, modul-level agar bisa di-patch tes). Blokir: akun non-demo/tidak siap (memakai `trade_block_reason` apa adanya), peta bukan `confirmed`, SL/TP sisi salah, balance tidak ada, lot di bawah minimum. Lot: `calc_risk(risk_pct)` di worker → dibatasi `volume_max` dan `max_lot` akun lalu dibulatkan ke bawah `volume_step` → `calc_risk(volume)` untuk risiko $ nyata + margin. `risk.usd` diubah ke % per balance akun itu.
- `GET /api/cockpit/open-risk` (tambahan kecil di luar daftar langkah, baca saja): risiko $ posisi + pending order sampai SL per akun dan total, lewat `calc_risk(volume)` per item. Posisi tanpa SL: ditandai `no_sl`, tidak dijumlah. SL sudah di sisi untung/break-even: risiko 0.
- `require_csrf` kini juga di `PUT /symbol-map`, `PUT /watchlist`, `PUT /settings/ui`, `POST /accounts/{id}/retry`; definisinya dipindah ke atas router (urutan definisi). `api.ts` mengirim `X-TradeDesk` untuk keempatnya. `app.state.sup` ditambahkan (untuk tes).
- Frontend: tab "Cockpit" (`src/cockpit/CockpitPanel.tsx`, `OpenRiskBar`), layar konfirmasi satu baris per akun + tombol per baris + "Konfirmasi semua yang dicentang"; pengiriman berurutan lewat `sendCommand(..., attempts=1)` (tanpa retry otomatis), `client_id` per akun tetap sama bila baris ditekan ulang, semua tombol terkunci saat mengirim. `TradeTabs.tsx` hanya menambah tab; `App.tsx` tidak disentuh.
- Tes lama yang mengubah data lewat 4 route di atas hanya ditambah header (`test_api.py`, `test_drawings.py`); `orders.py`, `validate`, `trade_block_reason`, `POST /api/commands`, worker tidak disentuh.

**Hasil tes**: pytest 388 lulus (23 baru di `test_cockpit.py`), npm test 244 lulus (6 baru), `npm run build` sukses, tsc bersih.

**Uji nyata (2 akun demo Exness, server uji port 8027, DB/password uji di scratchpad)**
- `trade_mode` keduanya `demo` (cek sebelum kirim). Preview tanpa header → 403. Preview BUY market BTCUSD, SL/TP ±400, risiko $5: kedua akun lot 0.01 (minimum), risiko $4.00 dan $4.02 (0.8% vs 0.4% karena balance 499,47 vs 999,87), spread 95 vs 448 poin. `/api/commands` kosong sesudah preview.
- Kirim via `/api/commands` (satu `client_id` per akun): exness-demo-1 `20eb9fbe` → FILLED, order 4900761781, deal 4318909365, posisi 4900761781; exness-demo-2 `1ae2f57a` → FILLED, order 5286109554, deal 4562143570, posisi 5286109554. Comment `td:<client_id>` benar. Open-risk sesudah: $4.01 + $3.99 = $8.00.
- Tutup: `be2ada5b` (demo-1) dan `748c468c` (demo-2) FILLED; posisi dan order kedua akun kosong, open-risk $0.
- Server uji dihentikan; server pengguna dijalankan lagi dengan `run-tailscale.ps1`: http://127.0.0.1:8000 200 dan https://pc.tailnet.ts.net/ 200.

**Catatan/temuan**
- **Margin BTCUSD = 0.0** dari `order_calc_margin` di kedua akun Exness (kemungkinan leverage tak terbatas untuk kripto); `free_margin_after` jadi sama dengan free margin sekarang. Bukan bug kode; perlu diketahui bila margin dipakai sebagai peringatan.
- UI cockpit diuji lewat Vitest dan API nyata; tidak ada uji visual di browser pane (server pengguna dipakai kembali). Belum ada uji layout HP untuk tab ini.
- Open-risk memakai `price_current` posisi dan menghitung ulang tiap permintaan (1 `calc_risk` per posisi/order); klien memuat ulang tiap 15 dtk dan 1,5 dtk setelah event posisi/order.
- Risiko total menjumlahkan angka lintas mata uang apa adanya (kedua akun USD).


## Review (diisi perancang)
**Diterima (Opus `/review` kode order, 2026-10-20) setelah 2 perbaikan.** Diperiksa: `POST /api/commands`, `orders.py`, `validate`, `trade_block_reason`, dan worker tidak berubah. Preview hanya membaca (tes: `/api/commands` tetap kosong). Akun non-demo/tidak siap diblokir lewat `trade_block_reason` yang sama dengan jalur order. Hanya peta `confirmed` dipakai. Lot dibulatkan ke bawah dan dibatasi `volume_max`/`max_lot`, dan risiko $ dihitung ulang untuk lot akhir. Pengiriman memakai satu `client_id` per akun tanpa retry, dengan tombol terkunci. Uji nyata 2 akun demo: FILLED lalu ditutup, posisi kosong.
Perbaikan dari review (9e0ced7): (1) tidak ada akun yang tercentang otomatis setelah "Hitung"; (2) preview yang lebih tua dari 60 dtk mengunci tombol kirim/konfirmasi. Vitest cockpit 8 lulus.
Catatan diterima: margin BTCUSD Exness = 0 (dari broker); total risiko lintas akun dijumlah tanpa konversi mata uang (kedua akun USD); open-risk dimuat ulang tiap 15 dtk. **Belum:** uji visual tab Cockpit di browser dan di HP → uji HP pengguna.
