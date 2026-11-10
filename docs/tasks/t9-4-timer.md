# Tugas: T9-4 Timer candle seperti TradingView

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Hitung mundur sampai bar saat ini tutup tampil di bawah label harga terakhir pada sumbu harga (warna ikut candle naik/turun), memakai jam server broker, tersembunyi saat replay/pasar tutup/opsi mati, dan bisa dimatikan dari menu ⚙.

## Acuan wajib dibaca dulu
- `docs/designs/tahap-9-plan.md`: D9-8 (lengkap), D9-9 (item "Timer candle" di menu ⚙), review eng #1, diagram alur, rencana tes `candleTimer.test.ts`.
- `node_modules/klinecharts/dist/index.d.ts` baris ±395-409 (`extendTexts`) dan ±896-905 (`formatExtendText`).
- `DESIGN.md`; Review di `docs/tasks/t9-3-resize.md`.

## Lingkup
- Boleh diubah/dibuat: `frontend/src/chart/candleTimer.ts` (+ `candleTimer.test.ts`), `frontend/src/components/LiveChart.tsx` (styles/formatter timer + langganan quote untuk skew, tanpa mengubah logika data bar), `frontend/src/components/Topbar.tsx` (item menu ⚙ "Timer candle", `menuitemcheckbox`), `frontend/src/store.ts` (`candleTimer: boolean` default `true` + normalisasi), `frontend/src/App.tsx` (oper prop), `DESIGN.md`, tes baru.
- TIDAK boleh disentuh: backend, `api.ts` (pakai `live.subscribeQuotes` yang ada), logika order/akun/bot/alert/replay.

## Langkah
1. `chart/candleTimer.ts` fungsi murni: `barCloseMs(barStart, tf)` (M1..H4 = +tfMs; D1 = +86400000; W1 = +7 hari; MN1 = awal bulan berikutnya UTC), `formatCountdown(ms, tf)` (`mm:ss`, `hh:mm:ss` bila ≥1 jam, `Nd hh:mm` untuk D1 ke atas; ≤0 atau negatif → `null`), `updateSkew(prev, sample)` EMA 0.9/0.1 dengan batas ±60 dtk (sampel di luar batas diabaikan).
2. Tes unit: M1..MN1 termasuk 31 Des dan 29 Feb; format 0/59 dtk/1 j/1 h/negatif; skew EMA + batas.
3. LiveChart: `candle.priceMark.last.extendTexts[0]` (`position: 'below_price'`, `updateInterval: 1000`, warna ikut naik/turun dari token tema) + `setFormatter({ formatExtendText })` → `formatCountdown(barCloseMs(bar.timestamp, tf) − serverNow(), tf)`. Sembunyikan (`show:false`/`''`) bila opsi mati, replay, belum ada bar, atau `serverNow > barClose + 2 menit`. Ganti TF/simbol/opsi/tema → `setStyles` ulang.
4. Skew: dari quote live akun/simbol aktif, sampel `quote.time_ms − Date.now()`; `serverNow = Date.now() + skew`.
5. Uji nyata bahwa `updateInterval` menggambar ulang tanpa tick baru (pasar sepi / akhir pekan: amati angka berubah tiap detik). Bila tidak, fallback `setInterval` 1 s yang memanggil `setStyles` yang sama, dibersihkan saat unmount. Catat hasilnya di laporan.
6. Menu ⚙: item "Timer candle" (`role="menuitemcheckbox"`, `aria-checked`) menulis `prefs.candleTimer`.
7. Screenshot server uji dengan data akun DEMO (`TRADEDESK_DB` uji di scratchpad, password uji sendiri; jangan menimpa password pengguna, jangan kirim order, jangan setel `TRADEDESK_ALLOW_REAL`): timer di M1 dan H1, gelap dan terang, menu ⚙ dengan item timer; HP 390×844 satu foto. Simpan di `docs/tasks/t9-4-shots/`. Bila pasar tutup saat uji, catat dan tunjukkan bahwa timer tersembunyi.

## Kriteria selesai
- [ ] `npm test` lulus (tes lama tidak diubah maknanya)
- [ ] `npm run build` lulus
- [ ] Timer tampil dan berjalan tiap detik, warna ikut candle, hilang saat replay/opsi mati/pasar tutup
- [ ] Item menu ⚙ bekerja dan tersimpan
- [ ] Screenshot lengkap
- [ ] Commit dengan pesan jelas + `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode atau API KLineChart berbeda dari `index.d.ts`
- Butuh keputusan pengguna atau perubahan menyentuh logika order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)

## Review (diisi perancang)
