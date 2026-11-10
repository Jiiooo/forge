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
**Selesai (Sonnet).** `npm test` 54 file / 565 tes lulus (561 lama tanpa diubah + 4 tes baru `Topbar.test.tsx`), `npm run build` lulus, hex baru di file lingkup: 0 (`grep` bersih).

Yang dikerjakan:
- **Topbar**: menu ⚙ (`role="menu"`, tombol `aria-label="Pengaturan"`) berisi Tema (Sistem/Gelap/Terang, `menuitemradio`), Peta simbol, Keluar. Keyboard: panah/Home/End, Esc menutup dan mengembalikan fokus, klik di luar menutup. Menu `position: fixed` (topbar `overflow-x` memotong anak absolut). Toggle tema sementara T9-1 dihapus. TF jadi kontrol segmen (`aria-pressed`), Indikator/Alert/Replay/Simbol memakai `.btn--ghost`. Di HP ⚙ menempel (`sticky`) di kanan topbar sehingga selalu terjangkau di 390 px.
- **Toolbar gambar + flyout**: emoji diganti ikon lucide (kursor, grup alat via peta `GROUP_ICON`, ukur, zoom, magnet, kunci, mata, tong sampah, undo/redo, bintang, `›`). `.tool` punya state hover/aktif/`aria-pressed`. Tombol alat Ikon tetap menampilkan emoji pilihan pengguna (tes lama mengunci ini, dan itu isi gambar, bukan ikon UI). Glyph katalog (`catalog.ts`) di dalam flyout tidak diubah (di luar lingkup file).
- **Kolom kanan**: tab Watchlist/Bot segmen; watchlist mono + `tabular-nums`, hover baris, state kosong ("Watchlist kosong" + tombol "Tambah simbol" yang memfokuskan input), skeleton `.skel` pada harga sebelum tick pertama.
- **Panel order**: BUY/SELL `.btn--buy/--sell` (harga mono), Market/Limit/Stop segmen, stepper ikon Minus/Plus, "Lot dari %" `.btn--secondary`. Logika, label, aria tidak berubah.
- **Panel bawah**: tab garis bawah aktif (`role="tab"`), `.tt` angka mono rata kanan + header sticky + hover, tombol ✕ ikon X, state kosong lama dipertahankan.
- **HealthBadge**: warna status dan DEMO/REAL ke token; `MobileNav`: ikon lucide, target ≥40 px, `aria-current`.
- Banner galat atas dan FAB ✎ HP memakai ikon.
- Perubahan kecil di luar daftar langkah: `IconButton` menerima prop `ref` (`Button.tsx`); di HP view Chart tab Watchlist/Bot disembunyikan karena isinya memang tersembunyi di tampilan itu.

Screenshot: `docs/tasks/t9-2a-shots/` (PC dan HP, gelap dan terang, menu ⚙ terbuka di PC gelap dan HP terang). Server uji port 8765, DB di scratchpad, password uji sendiri, akun palsu tanpa terminal MT5; server dimatikan, server pengguna (8000) tidak disentuh.

Belum terverifikasi / catatan:
- Karena tanpa terminal MT5: chart tanpa data, watchlist kosong, tabel posisi kosong. Tampilan baris watchlist/tabel berisi data, flyout alat gambar terbuka, dan BUY/SELL berharga hanya diverifikasi lewat tes unit dan CSS, bukan foto.
- State error watchlist dan skeleton baris tabel (D9-11) belum dibuat: tidak ada sumber error/loading di komponennya tanpa menyentuh logika data; ajukan ke T9-2b bila diperlukan.
- Item "Timer candle" di menu ⚙ menyusul di T9-4. `DESIGN.md` bagian tombol tema sementara belum diperbarui.

## Review (diisi perancang)
**LULUS (Opus, 2026-11-10).** db32274: 20 file +314/−109. `npx vitest run` 54/565 lulus, build lulus. OrderPanel hanya berubah ikon/kelas (teks "Tutup panel order"/"Order" tetap). Screenshot menu ⚙ PC gelap dan HP terang dicek: rapi, bisa dijangkau di 390 px. Catatan ke depan: (1) di HP tombol ⚙ sticky menutupi nama akun yang tergulir, rapikan di T9-3/T9-5; (2) state error watchlist + skeleton tabel dan glyph emoji `catalog.ts` dibawa ke T9-2b; (3) `DESIGN.md` bagian tema diperbarui di T9-2b.
