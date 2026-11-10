# Tugas: T9-2b Terapkan sistem desain ke dialog dan isi panel

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Semua dialog dan isi panel lain memakai token + primitif T9-1 (konsisten dengan kerangka T9-2a) di tema gelap dan terang; emoji UI tersisa diganti ikon lucide.

## Acuan wajib dibaca dulu
- `docs/designs/tahap-9-plan.md` (D9-4, D9-5, D9-11 tabel state, kontrak regresi review eng #2), `DESIGN.md`, Laporan + Review di `docs/tasks/t9-1-token-tema.md` dan `docs/tasks/t9-2a-kerangka.md`.

## Lingkup
- Boleh diubah: sisa `frontend/src/**` untuk tampilan saja (JSX kelas/ikon, CSS), `Modal` bersama (baru bila perlu), `DESIGN.md`, tes baru.
- TIDAK boleh disentuh: backend, `api.ts`, logika order/akun/bot/alert/replay (handler, validasi, konfirmasi, re-auth, saklar real), isi data gambar pengguna (palet `COLORS`, emoji alat Ikon pilihan pengguna).

## Langkah
1. `Modal` bersama: overlay token, panel surface + bayangan, header (judul + tombol tutup ikon X `aria-label` tetap), footer tombol primitif, Esc/klik luar menutup bila perilaku lama begitu, fokus terperangkap di dalam. Terapkan ke dialog indikator, alert, akun (tambah/hapus), simbol, peta simbol, dan dialog lain yang ada. Ukuran dialog dapat diubah (640×560) DITUNDA ke T9-3.
2. Isi panel: Alert, Bot (termasuk pratinjau), Cockpit, Status/Akun, Jurnal, Gambar → primitif, tabel `.tt`, badge token.
3. Replay bar, chip garis (alert/replay/order lines di DOM), float-props, halaman Login → primitif dan token.
4. State D9-11 yang tertunda: error watchlist (teks merah kecil di bawah judul) dan skeleton baris tabel, HANYA bila sumber loading/error sudah ada di komponen tanpa mengubah logika data; kalau tidak ada, catat di laporan.
5. Glyph emoji UI di `drawing/catalog.ts` dan sisa komponen → ikon lucide (kecuali emoji alat Ikon pilihan pengguna).
6. `DESIGN.md`: perbarui bagian tema (menu ⚙) dan tambahkan pola Modal.
7. `grep` warna heksa: tidak ada heksa baru; catat sisa yang disengaja.
8. Screenshot server uji (`TRADEDESK_DB` uji di scratchpad, password uji sendiri; jangan menimpa password pengguna, jangan kirim order real, jangan setel `TRADEDESK_ALLOW_REAL`): login, 3 dialog (indikator, alert, tambah akun), panel Bot dan Cockpit; PC 1440×900 gelap+terang, HP 390×844 minimal 2 dialog. Simpan di `docs/tasks/t9-2b-shots/`.

## Kriteria selesai
- [ ] `npm test` lulus (tes lama tidak diubah maknanya)
- [ ] `npm run build` lulus
- [ ] Semua dialog memakai Modal/primitif, rapi di tema gelap dan terang
- [ ] Emoji UI tidak tersisa (kecuali data pengguna)
- [ ] Screenshot lengkap
- [ ] Commit dengan pesan jelas + `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode
- Butuh keputusan pengguna atau perubahan menyentuh logika order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)
Status: SELESAI. `npm test` 55 file / 567 tes lulus (tes lama tidak diubah), `tsc -p tsconfig.app.json` bersih, `npm run build` lulus.

**Dikerjakan**
- `Modal` bersama ditulis ulang (`components/Modal.tsx`): overlay token, panel `--surface-1` + `--shadow-pop`, header dengan `IconButton` X (`aria-label="Tutup dialog"` tetap), prop `footer` opsional, Esc/klik overlay menutup (perilaku lama), fokus masuk ke kontrol pertama badan, Tab/Shift+Tab terperangkap, fokus kembali ke pemicu saat tutup. Tes baru `Modal.test.tsx`. Semua 12 dialog sudah memakai Modal; tombol aksinya kini `Button` primitif (varian primary/secondary/danger/buy).
- Isi panel: Bot (+ pratinjau), Cockpit, Status/Akun, Jurnal, Alert, Replay bar, float-props, template menu, Login (kartu token, tombol primary lg, logo lucide), chip garis (X/Check lucide), ObjectTree, FavBar, TradeSettingsForm (fallback heksa dibuang) → primitif + ikon lucide. Segmen BUY/SELL, Market/Limit, Risiko di Cockpit tetap `<button>` biasa di dalam `.seg-ctl` (aria/label tak berubah).
- Emoji UI → lucide: tombol ikon, notifikasi ✕, panah ▴▾ replay, play/pause, ⏰ di chip alert. Ikon katalog alat: `drawing/ToolGlyph.tsx` memetakan 13 alat yang glyph-nya emoji (avwap, brush, highlighter, arrow, anchoredtext, note, pricenote, callout, comment, pricelabel, signpost, flag, icon) ke lucide untuk FavBar, ToolFlyout, ObjectTree. String di `catalog.ts` sengaja tidak diubah (dipakai tes dan sebagai fallback glyph geometri teks).
- `DESIGN.md`: bagian tema (menu ⚙) diperbarui, ditambah baris komponen Modal/ToolGlyph dan bagian "Pola Modal".

**Disengaja tidak diubah / sisa**
- State D9-11: `Watchlist` tidak punya sumber loading/error (data dari store, tanpa flag), jadi error watchlist dan skeleton tabel tidak ditambah (tidak mengubah logika data). Catat untuk T9-3 bila diinginkan.
- Teks tipografi yang dipakai tes tetap: "← Kembali", "← Batal", "＋ Skrip baru", "Template ▾", "Biru ★" (tes `getByText`). Ini bukan emoji.
- Emoji di kanvas chart dan data pengguna tetap: label ⏰ overlay alert (`AlertChartLines`, dicek tes), 🔒 label garis order (`tradeLines.ts`), 📌/⭐ teks gambar, `EMOJI` alat Ikon, `COLORS`.
- Heksa tersisa (grep): kanvas KLineChart di `LiveChart.tsx` (`chartStyles`), `#fff` teks overlay kanvas (`AlertChartLines`, `ReplayLines`), `SIM_COLORS` replay, `COLORS` gambar pengguna. Tidak ada heksa baru.
- Dialog yang tombolnya masih di badan (bukan `footer`) tetap begitu agar tata letak lama aman; `footer` tersedia untuk kode baru.
- Ukuran dialog dapat diubah tetap ditunda ke T9-3.
- Catatan T9-2a tentang ⚙ menu mobile yang menutupi nama akun belum disentuh (bukan lingkup).

**Uji nyata / screenshot** (`docs/tasks/t9-2b-shots/`, server uji port 8766, `TRADEDESK_DB` di scratchpad, password uji sendiri, tanpa order, tanpa `TRADEDESK_ALLOW_REAL`; server sudah dimatikan): login gelap+terang; dialog indikator, alert, tambah akun di PC gelap dan terang; panel Bot dan Cockpit gelap (terang gabungan dalam satu file); HP 390×844: dialog indikator dan alert (bottom sheet, terang). Browser tab uji terhubung data demo.

## Review (diisi perancang)
**LULUS (Opus, 2026-11-10).** 602255e: 48 file +294/−150. `npx vitest run` 55/567 lulus, build lulus. File akun/trading/bot dicek baris per baris: hanya `<button>` → `Button` dengan handler dan kondisi `disabled` identik; tombol submit di 5 form tetap `type="submit"` (`Button` default `type="button"`). Screenshot dialog alert PC terang dengan data demo rapi. Server uji memakai DB terpisah + akun demo. Dibawa ke T9-3: dialog bisa diubah ukuran, ⚙ HP menutupi nama akun. State error/skeleton watchlist: tidak dibuat (tak ada sumber state), diterima.
