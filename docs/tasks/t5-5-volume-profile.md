# Tugas: T5-5 Volume profile dari data tick (Tahap 5, gelombang 5B)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Alat "Volume profile rentang tetap": pengguna memilih rentang waktu di chart, server mengambil tick nyata dari MT5 untuk rentang itu dan mengembalikan histogram volume per level harga, lalu chart menggambar histogram + POC + value area 70%. Dasar: docs/designs/tahap-5-plan.md §5B.2, Section 4 P1, TODOS "Volume profile dengan data tick (Tahap 5)".

## Fakta kode saat ini (dicek Opus)
- Pola perintah worker: dataclass di `protocol.py` (mis. `GetCandles`, `GetHistory`), cabang `isinstance` di `worker.py:129-161`, dipanggil lewat `Supervisor.request` (`supervisor.py:334`) dengan pembungkus seperti `candles()` (:358). Protokol MT5 ada di `mt5gw.py` (belum ada `copy_ticks_range`); palsu di `tests/fake_mt5.py`.
- Supervisor me-restart worker setelah 5 dtk tanpa heartbeat; worker mengumumkan `busy_until` sebelum panggilan panjang (`worker.py:359-381`, learning "heartbeat-vs-blocking-order-send"). **Pengambilan tick wajib memakai pola yang sama.**
- Waktu MT5 = jam server broker; worker tahu offset (pembulatan 30 menit), API selalu UTC ms. Konversi UTC ms → waktu server sebelum `copy_ticks_range`, seperti `GetHistory`.

## Lingkup
- Boleh diubah: `backend/tradedesk/{protocol,worker,mt5gw,supervisor,api}.py` (hanya jalur tick profile), `backend/tests/fake_mt5.py` (+ `copy_ticks_range`), `backend/tests/test_volume_profile.py` (baru), `frontend/src/drawing/` (alat + overlay baru + tes), `frontend/src/api.ts`, `frontend/src/App.css`, `TODOS.md` (pindahkan item volume profile ke Completed), bagian "Laporan" file ini.
- TIDAK boleh disentuh: kode order/akun (`orders.py`, `ExecuteCommand`, `Reconcile`, jalur `order_send`), server pengguna di 8000, `tailscale serve`, DB/password pengguna.

## Langkah
1. **Protokol:** `GetTickProfile(rid, symbol, from_ms, to_ms, bins)`; balasan `Reply.data = {bins: [{lo, hi, vol}], poc_index, va_lo_index, va_hi_index, ticks, volume_kind: "real"|"tick_count", price_min, price_max, from_ms, to_ms}`.
2. **Batas (cek di API sebelum ke worker, 422 dengan pesan Indonesia):** `to_ms > from_ms`; rentang ≤ 7 hari; `bins` 24–200 (bawaan 70); akun harus sehat dan offset diketahui (bila tidak, 503 "jam server belum diketahui").
3. **Worker:** umumkan `busy_until` (anggaran misalnya 20 dtk), panggil `copy_ticks_range(symbol, from_server, to_server, COPY_TICKS_ALL)`; bila hasil > **3 000 000** tick → tolak dengan pesan "rentang terlalu besar, persempit"; kosong → balasan `ticks: 0` dan `bins: []`. Harga per tick: `last` bila > 0, selain itu `bid`. Volume: `volume_real` bila ada yang > 0 (`volume_kind: "real"`), selain itu hitung tick (`"tick_count"`). Agregasi **di worker** (numpy boleh bila sudah terpasang di venv; bila tidak, Python murni) ke `bins` ember sama lebar antara min dan max harga. Hanya ember yang dikirim lewat pipe, bukan tick mentah. Lepas `busy_until` di `finally`, lalu kirim heartbeat.
4. **POC & value area:** POC = ember volume terbesar (seri → yang paling dekat median harga). Value area 70%: mulai dari POC, perluas ke sisi yang ember tetangganya lebih besar sampai ≥ 70% total. Fungsi murni, dites.
5. **API:** `GET /api/volume-profile?account_id&symbol&from&to&bins` (wajib sesi). Simbol = simbol broker akun itu.
6. **Frontend:** alat "Volume profile (rentang)" di kategori yang sesuai di `catalog.ts`; pengguna klik titik awal dan akhir (dua titik waktu) → panggil API → overlay histogram horizontal di dalam rentang (lebar batang ∝ volume, POC ditandai, area VA berwarna lebih terang, label kecil "tick count" bila `volume_kind` tick_count). Saat memuat: indikator memuat; error API tampil sebagai toast. Gambar disimpan seperti gambar lain (titik + gaya); data profil diambil ulang saat dimuat, **tidak** disimpan di DB. Di HP: titik dipilih dengan ketukan seperti alat dua titik lain.
7. **Tes:**
   - pytest: agregasi (ember, `last` vs `bid`, real vs tick_count), POC + VA pada data kecil yang dihitung manual, batas 7 hari / bins / 3 juta tick, offset tidak diketahui → 503, `busy_until` diumumkan dan dilepas (juga saat error), konversi UTC→server memakai offset (fake MT5 mencatat argumen), 401 tanpa sesi;
   - Vitest: overlay menggambar POC/VA dari data contoh, label tick count, error → toast.
8. **Uji nyata kecil** (server uji sendiri: `TRADEDESK_DB=<scratchpad>`, port 8024, akun demo lewat `accounts.json` uji yang menunjuk terminal demo pengguna; server pengguna **sedang jalan** di 8000 memakai terminal yang sama, jadi **jangan** jalankan worker kedua ke terminal yang sama: gunakan hanya fake MT5 dan tulis "uji nyata MT5: BELUM, dibawa ke T9" bila tidak ada terminal bebas). Bila memungkinkan tanpa mengganggu server pengguna, ukur waktu 1 hari BTCUSD dan catat jumlah tick + durasi.

## Kriteria selesai
- [ ] `pytest -q` dan `npm test` lulus (sebutkan jumlah), `npm run build` sukses
- [ ] Tes baru langkah 7 lulus
- [ ] Laporan memuat hasil uji langkah 8 (atau BELUM + alasan)
- [ ] TODOS diperbarui; commit hanya file dalam lingkup

## Berhenti dan lapor bila
- `copy_ticks_range` memblokir lebih lama dari anggaran `busy_until` pada data nyata
- Perlu mengubah jalur order atau server/terminal pengguna
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

- Backend: `GetTickProfile` (protocol), `Gateway.copy_ticks_range` (numpy bila ada, harga = last>0 else bid, hanya list harga/volume keluar dari gateway), `WorkerCore.tick_profile` (busy_until 20 dtk diumumkan + dilepas di `finally` + heartbeat, tolak > 3 juta tick, agregasi `aggregate_profile` + `poc_value_area` murni di worker), `Supervisor.tick_profile`, `GET /api/volume-profile` (422 rentang/bins, 503 jam server belum diketahui; bawaan bins 70).
- Frontend: alat `tickprofile` ("Volume profile (rentang, tick)") di VOLUME-BASED (alat `volprofile` lama berbasis bar dibiarkan). `tickProfile.ts` = cache memori + fetch (tidak disimpan di DB), `tickProfile()` di geometry/forecast.ts menggambar histogram, VA lebih terang, garis POC, label "tick count"; memuat/error/kosong punya label; error API masuk `setMessage` useDrawings (kotak `chart-error` yang sudah ada, dipakai sebagai toast).
- Tes: pytest 348 lulus (13 baru di tests/test_volume_profile.py); Vitest 228 lulus (3 baru di tickProfile.test.ts); `npm run build` sukses.
- Ukur agregasi Python murni: 3 juta tick = 2,2 dtk (jauh di bawah anggaran 20 dtk). Waktu `copy_ticks_range` nyata belum diukur.
- Uji nyata langkah 8 (1 hari BTCUSD, jumlah tick + durasi): BELUM. Tidak ada terminal bebas (server pengguna di 8000 memakai terminal demo), jadi tidak ada worker kedua dijalankan. Dibawa ke T9. Syarat berhenti "copy_ticks_range memblokir lebih lama dari busy_until" belum teruji pada data nyata.
- Catatan: `Gateway.copy_ticks_range` mengirim datetime UTC-naif-dari-epoch (jam server dipetakan apa adanya, sama seperti `copy_rates_from`); perlu dikonfirmasi pada terminal nyata di T9.
- Perbaikan review: `Supervisor.request` kini punya `timeout_s` opsional; `tick_profile` memakai `TICK_BUSY_S + 5` (konstanta diimpor dari worker.py), panggilan lain tetap 10 dtk. Tes baru: tick_profile menerima balasan yang datang setelah batas lama, candles tetap timeout (pytest 349 lulus).
- Batasan: selama pengambilan tick (sampai ~20 dtk), akun itu tidak mengirim tick/quote/snapshot karena worker satu thread; heartbeat diumumkan lewat busy_until sehingga worker tidak di-restart.

## Review (diisi perancang)
**Diterima (Opus, 2026-10-20) setelah satu perbaikan.** Review awal b62fc74: `Supervisor.request` 10 dtk < `TICK_BUSY_S` 20 dtk → rentang besar gagal "Worker tidak menjawab". Diperbaiki di 45d17fc (`timeout_s` per permintaan, `tick_profile` = TICK_BUSY_S + 5, tes baru). Diperiksa ulang: `pytest -q` 349 lulus. Agregasi di worker, `busy_until` diumumkan + dilepas, batas 7 hari/3 juta tick/24–200 bin. Catatan diterima: selama pengambilan tick, akun itu tidak mengirim quote/tick (worker satu thread), dan pemeriksa alert akun itu tertunda sampai selesai. **Belum diuji dengan MT5 nyata** (durasi `copy_ticks_range` 1 hari BTCUSD) → T9.
