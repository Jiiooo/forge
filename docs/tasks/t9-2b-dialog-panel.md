# Tugas: T9-2b Terapkan sistem desain ke dialog dan isi panel

Status: SIAP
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

## Review (diisi perancang)
