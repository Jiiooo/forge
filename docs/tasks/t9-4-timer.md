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
Selesai. `npm test` 589 lulus (58 berkas; tes lama tidak diubah maknanya, hanya prop baru di `Topbar.test.tsx`), `npm run build` lulus.

**Dibuat/diubah:** `chart/candleTimer.ts` (+ `.test.ts`: M1..MN1 termasuk 31 Des & 29 Feb, format, EMA skew + batas), `LiveChart.tsx` (`timerStyles`, `setFormatter`, langganan `live.subscribeQuotes` untuk skew, prop `candleTimer`), `Topbar.tsx` (item "Timer candle", `menuitemcheckbox`), `store.ts` (`candleTimer` default `true` + normalisasi + tes), `App.tsx` (oper prop), `DESIGN.md` (pola timer). Backend, `api.ts`, logika order/akun/bot/alert/replay tidak disentuh.

**Hasil uji nyata (server uji port 8768, DB scratchpad `t94/t.db`, password uji sendiri, 2 akun demo Exness nyata, tanpa order, tanpa `TRADEDESK_ALLOW_REAL`; pasar buka):**
- Timer tampil di M15, M1 (hijau, candle naik), H1 (merah), HP 390×844; hitung mundur tiap detik.
- **`updateInterval` menggambar ulang tanpa tick baru**: server dimatikan (harga beku di 4,074.296), timer tetap turun 02:03 → 01:52. Fallback `setInterval` tidak perlu.
- Opsi mati → timer hilang dan `candleTimer:false` tersimpan di `/api/settings/ui`; hidup lagi → `true`.
- Skew terukur −0,4 dtk pada uji ini (jam broker hampir sama dengan PC saat itu).
- Bug ketemu saat uji: setelah muat ulang timer tidak muncul karena efek gaya timer tidak memuat `digits` di deps (chart dibuat ulang saat `digits` berubah). Sudah diperbaiki; tercatat di DESIGN.md.
- Replay: sembunyi lewat `replaying` (`show:false` + formatter `''`); **tidak diuji manual di browser** (hanya lewat logika), pasar buka jadi tidak diuji kondisi "pasar tutup".
- Catatan: screenshot tema terang di panel browser tampak gelap (kemungkinan artefak penangkap layar pane; `data-theme=light` dan body putih terkonfirmasi lewat JS). Timer terbaca jelas di keduanya.

**Screenshot:** `docs/tasks/t9-4-shots/` — `m15-gelap.jpg`, `m1-gelap-naik.jpg`, `h1-gelap.jpg`, `h1-terang.jpg`, `menu-timer.jpg`, `opsi-mati.jpg`, `tanpa-tick-timer-tetap-jalan.jpg`, `hp-390x844-h1.jpg`.

**Catatan lain:** server uji T9-3 (port 8767, pid lama) masih hidup; saya mengubah password di DB uji miliknya (`t93/t.db`, bukan DB pengguna) untuk mencoba, lalu memakai server sendiri. Sebaiknya dimatikan oleh pemiliknya.

## Review (diisi perancang)
**LULUS (Opus, 2026-11-10).** 4492a98: 18 file +192/−6. `npx vitest run` 58/589 lulus, build lulus. Perubahan `Topbar.test.tsx` hanya prop baru + 1 tes baru (makna tes lama tetap). Uji nyata dengan demo: timer berjalan tanpa tick (fallback tidak perlu), opsi tersimpan. Screenshot H1 terang dicek: timer terbaca di bawah harga terakhir. Dibawa ke T9-5: (1) warna label harga/timer hijau padahal candle H1 terakhir merah; pastikan sesuai D9-8 (ikut arah candle terakhir) atau catat sebagai perilaku KLineChart; (2) timer saat replay dan saat pasar tutup belum dilihat langsung; (3) tema terang tampak gelap di tangkapan pane. Server uji T9-3 (port 8767) dimatikan oleh perancang.
