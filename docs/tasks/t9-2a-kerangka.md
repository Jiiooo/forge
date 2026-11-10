# Tugas: T9-2a Terapkan sistem desain ke kerangka

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Kerangka utama memakai token dan primitif dari T9-1 sehingga tampil elegan dan konsisten di tema gelap dan terang. Kerangka meliputi topbar, toolbar gambar + flyout, kolom kanan, watchlist, panel order, tab panel bawah + tabel, dan nav HP. Resize panel (T9-3) dan timer (T9-4) bukan bagian tugas ini.

## Acuan wajib dibaca dulu
- `docs/designs/tahap-9-plan.md`: D9-4, D9-5, D9-7 (target sentuh), D9-9 (topbar 3 zona + menu ⚙), D9-11 (tabel state, baris kerangka), dan kontrak regresi (review eng #2).
- `DESIGN.md` dan `docs/tasks/t9-1-token-tema.md` (Laporan + Review).
- `mockup/index.html` sebagai acuan visual.

## Lingkup
- Boleh diubah: `frontend/src/components/*` (Topbar, MobileNav, Watchlist, HealthBadge, KillSwitch, dll.), `frontend/src/drawing/DrawingToolbar.tsx`, `frontend/src/drawing/ToolFlyout.tsx`, `frontend/src/trading/OrderPanel.tsx`, `frontend/src/trading/TradeTabs.tsx`, `frontend/src/App.css`, `frontend/src/styles/*`, `frontend/src/App.tsx` (hanya susunan JSX/kelas dan oper prop menu ⚙), serta tes baru.
- Tidak boleh disentuh: backend, `api.ts`, logika order/akun/bot/alert (handler, validasi, konfirmasi, kalkulasi lot/risiko), dan dialog-dialog (bagian T9-2b).

## Langkah
1. Topbar 3 zona sesuai D9-9.
   - Pindahkan toggle tema T9-1, Peta simbol, dan Keluar ke menu ⚙.
   - Isi menu ⚙: Tema (Sistem/Gelap/Terang), Peta simbol, Keluar. Item "Timer candle" baru ditambahkan di T9-4.
   - Menu bisa dibuka dengan keyboard, ditutup dengan Esc atau klik di luar, dan memakai `role="menu"`.
   - Label dan `aria-label` tombol lama tetap sama. Bila tes mencari tombol "Keluar" atau "Simbol", tombol itu tetap harus bisa ditemukan (lewat menu).
2. Kontrol segmen untuk pilihan TF. Dropdown tipe chart dan tombol Indikator memakai primitif.
3. Toolbar gambar + flyout:
   - Ganti emoji dengan ikon lucide.
   - Gunakan `.icon-btn` dengan state aktif dan tooltip `title`.
   - Flyout memakai token surface dan bayangan.
4. Kolom kanan:
   - Tab Watchlist/Bot memakai gaya segmen/tab.
   - Tabel watchlist rapi dengan angka Mono `tabular-nums`, sel naik/turun memakai token up/down, dan hover baris.
   - Buat state kosong/memuat/error sesuai D9-11.
5. Panel order:
   - BUY/SELL memakai `.btn--buy/--sell` dengan harga terbaca jelas.
   - Tab Market/Limit/Stop memakai segmen. Stepper lot dan input memakai primitif.
   - Logika tidak boleh diubah.
6. Panel bawah:
   - Tab memakai garis bawah aktif. `table.tt` memakai header sticky, angka Mono rata kanan, dan hover baris.
   - Buat state kosong sesuai D9-11.
7. `HealthBadge`: peta warna status dan DEMO/REAL dipindah ke token.
8. `MobileNav`: emoji diganti ikon lucide dengan target sentuh ≥40 px. Kelas `.view-*` di ≤820 tetap bekerja.
9. Cek `grep` warna heksa: tidak boleh ada heksa baru di file dalam lingkup.
10. Screenshot dengan server uji (`TRADEDESK_DB` uji di scratchpad, password uji sendiri; jangan pernah menimpa password pengguna, jangan kirim order real):
    - PC 1440×900 dan HP 390×844, masing-masing gelap dan terang;
    - satu foto menu ⚙ terbuka;
    - simpan di `docs/tasks/t9-2a-shots/`.

## Kriteria selesai
- [ ] `npm test` lulus, dengan tes lama tidak diubah maknanya
- [ ] `npm run build` lulus
- [ ] Topbar 3 zona + menu ⚙ bekerja (mouse + keyboard), dan toggle tema tidak lagi terpotong di 390 px
- [ ] Emoji tidak tersisa di kerangka (dialog menyusul di T9-2b)
- [ ] Screenshot lengkap
- [ ] Commit dengan pesan jelas, lalu `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode
- Butuh keputusan pengguna, atau perubahan menyentuh logika order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)

## Review (diisi perancang)
