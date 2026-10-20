# Tugas: T5-8 Risk cockpit multi-akun (Tahap 5, gelombang 5C)

Status: SIAP (jalankan **setelah** T5-9a selesai; keduanya memakai terminal demo yang sama)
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

## Review (diisi perancang)
