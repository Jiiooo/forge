# Tugas: T9-5 QA visual, perbaikan temuan, panduan + PDF

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Seluruh tampilan Tahap 9 dicek di PC (1440, 1280, 1024) dan HP (390×844) dalam tema gelap dan terang. Temuan tampilan diperbaiki. `docs/panduan-pengguna.md` dan PDF-nya diperbarui sehingga pengguna bisa memakai tema, resize panel, dan timer candle.

## Acuan wajib dibaca dulu
- `docs/designs/tahap-9-plan.md`: T9-5, risiko "diff CSS memecah HP G1", D9-6..D9-11.
- Bagian Review di `docs/tasks/t9-1..t9-4*.md`. Semua catatan "dibawa ke T9-5" adalah daftar periksa wajib.
- `DESIGN.md` dan `CLAUDE.md`.

## Lingkup
- Boleh diubah:
  - perbaikan tampilan di `frontend/src/**` (CSS/JSX/kelas, `resizable` pada dialog besar lain);
  - `DESIGN.md`;
  - `docs/panduan-pengguna.md` dan `docs/pdf/*`;
  - `docs/instalasi-laptop-baru.md` hanya bila perintahnya berubah;
  - tes baru.
- TIDAK boleh disentuh: backend, `api.ts`, logika order/akun/bot/alert/replay.

## Langkah
1. Jalankan server uji: `TRADEDESK_DB` uji di scratchpad, password uji sendiri, akun DEMO. Jangan menimpa password pengguna, jangan kirim order, jangan setel `TRADEDESK_ALLOW_REAL`. Jangan sentuh server port 8000. Matikan server uji di akhir.
2. Bila pane browser terlalu kecil untuk emulasi 1440/1280/1024, pakai `resize_window` dengan ukuran custom dan pastikan pane tampil (`tabs_context`). Bila tetap gagal, catat di laporan dan ambil yang bisa.
3. Daftar periksa (foto gelap dan terang, kecuali ada catatan):
   - kerangka di 1440, 1280, 1024;
   - panel diubah ukuran dan dilipat, lalu pulih setelah reload;
   - seret pembatas di atas chart dan di atas iframe Pine yang terbuka;
   - dialog indikator dan dialog besar lain (beri `resizable` bila wajar);
   - timer saat replay (harus hilang) dan saat opsi mati;
   - warna label harga/timer dibanding arah candle terakhir. Bila bisa diatur lewat styles KLineChart agar mengikuti arah candle (close ≥ open), perbaiki; bila tidak, catat;
   - HP 390×844: tab Chart/Watchlist/Trade/Akun, bottom sheet 3 tahap, menu ⚙, dialog sebagai sheet, target sentuh;
   - kontras teks redup di kedua tema;
   - fokus keyboard terlihat.
4. Perbaiki temuan tampilan. Temuan besar atau yang butuh keputusan dicatat, jangan dikerjakan.
5. Panduan pengguna: tambah atau perbarui bagian
   - tema (menu ⚙);
   - mengubah ukuran dan melipat panel (seret, dobel-klik = ukuran awal, Home/panah di keyboard);
   - timer candle (arti, kapan tersembunyi, cara mematikan);
   - sheet order di HP;
   - tampilan topbar baru.
   Ganti screenshot atau rujukan emoji lama bila ada.
6. Buat ulang PDF panduan dengan skill `make-pdf`, gaya yang sama dengan PDF lama di `docs/pdf/` (sampul, daftar isi klik).
7. Simpan semua screenshot di `docs/tasks/t9-5-shots/`.

## Kriteria selesai
- [ ] `npm test` lulus (tes lama tidak diubah maknanya)
- [ ] `npm run build` lulus
- [ ] Daftar periksa langkah 3 terisi (lulus/diperbaiki/dicatat)
- [ ] Panduan + PDF diperbarui
- [ ] Commit dengan pesan jelas, lalu `git push origin main`

## Berhenti dan lapor bila
- Butuh keputusan pengguna, atau perubahan menyentuh logika order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)
**PARSIAL — dihentikan karena batas penggunaan. T9-5 BELUM selesai.**
Server uji (port 8769, DB scratchpad, password uji sendiri) sudah dimatikan.

Selesai:
- Kerangka PC 1440/1280/1024 gelap+terang diperiksa; foto di `docs/tasks/t9-5-shots/`.
- **Temuan diperbaiki:** topbar meluap di 1280 dan 1024 (⚙, Replay, Alert terdorong keluar). Perbaikan di `App.css`: label tombol topbar disingkat di 821-1400 px, di <=1100 px status bot dan logo disembunyikan, ⚙ sticky di kanan; `aria-label` ditambah pada tombol Indikator/Alert. `SymbolMap` diberi `resizable`.
- Resize panel (seret kolom kanan dan panel bawah), simpan, pulih setelah reload, lipat+pulih, dobel-klik = ukuran awal: lulus. Seret di atas iframe: lulus (300 -> 476). 
- Warna label harga/timer: sudah ikut arah candle (compareRule `current_open` bawaan + callback timer); tidak perlu perubahan.

Belum dikerjakan: replay dan opsi-mati di PC, HP 390x844 (tab, bottom sheet, dialog), kontras dan fokus keyboard, panduan pengguna + PDF (make-pdf). Tes frontend sempat dijalankan, hasil ringkas tidak terbaca; jalankan ulang `npm test` dan `npm run build` sebelum review.

## Review (diisi perancang)
