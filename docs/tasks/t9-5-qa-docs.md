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
- [x] `npm test` lulus (tes lama tidak diubah maknanya)
- [x] `npm run build` lulus
- [x] Daftar periksa langkah 3 terisi (lulus/diperbaiki/dicatat)
- [x] Panduan + PDF diperbarui
- [x] Commit dengan pesan jelas, lalu `git push origin main`

## Berhenti dan lapor bila
- Butuh keputusan pengguna, atau perubahan menyentuh logika order/akun/bot
- Tes lama gagal dan perbaikannya mengubah makna tes

## Laporan (diisi pelaksana)
Selesai (dua sesi; yang pertama terhenti batas penggunaan). `npm test` 58 berkas / 589 lulus, `npm run build` lulus. Server uji (port 8769, DB scratchpad, password uji sendiri, akun demo, tanpa order) dimatikan; port 8000 tidak disentuh.

**Daftar periksa**
| Butir | Hasil |
|---|---|
| Kerangka 1440/1280/1024 gelap+terang | **Diperbaiki:** topbar meluap di 1280/1024 (⚙/Replay/Alert keluar layar). Label tombol disingkat 821-1400 px, logo dan status bot disembunyikan <=1100 px, ⚙ sticky. Lulus setelahnya (foto `pc*`). |
| Panel resize, lipat, pulih setelah reload | Lulus (kolom kanan 300->412, bawah 240->331 tersimpan; lipat tersimpan; dobel-klik reset) |
| Seret di atas iframe | Lulus (iframe uji buatan, bukan Pine nyata): 300->476 |
| Dialog besar | Indikator sudah resizable; **SymbolMap diberi `resizable`**; dialog lain kecil/konfirmasi, dibiarkan |
| Timer saat replay / opsi mati | Lulus: hilang saat replay (`pc-replay-timer-hilang.jpg`) dan saat opsi mati; hidup lagi tersimpan `true`. Kondisi pasar tutup tidak teruji (pasar buka). |
| Warna label harga/timer vs arah candle | Lulus tanpa perubahan: `compareRule` bawaan KLineChart = `current_open`, timer pakai callback close<open; M15 merah/hijau cocok |
| HP 390x844 | Tab Chart/Watchlist/Akun dan sheet order tahap 2/3, menu ⚙ terang, dialog indikator sebagai sheet: lulus. **Diperbaiki:** tombol "Matikan semua bot" memakan 138 px dari topbar (hanya 252 px tersisa) -> 76 px dua baris; select akun/tipe chart 26 px -> 40 px (target sentuh). |
| Kontras | `--text-muted` >=5,2 di kedua tema. **Diperbaiki:** `--text-subtle` 3,8-4,2 -> `#8a8e9a` (gelap) / `#6b6e79` (terang) >=4,5. Dicatat, tidak diubah: teks `--up`/`--down` di tema terang 3,4/3,7 (warna kandel standar), `--accent` sebagai teks di gelap 3,2. |
| Fokus keyboard | Cincin fokus terlihat di item menu, tombol dialog, tombol topbar. |

**Catatan:** setelah build baru, PWA/browser bisa menyajikan CSS lama; muat ulang sekali lagi (terlihat saat uji). Tab Trade HP dan bottom sheet tahap 1 saja yang tidak difoto terpisah; foto HP terang hanya menu ⚙.

**Panduan:** `docs/panduan-pengguna.md` diperbarui (bilah atas baru, menu Pengaturan: tema dan timer candle, resize/lipat panel dengan dobel-klik/Home/panah, sheet order HP, rujukan "⚙ Simbol" dan emoji Replay diganti). PDF dibuat ulang dengan make-pdf (sampul + daftar isi). `docs/instalasi-laptop-baru.md` tidak berubah (perintah tetap).

**Foto:** `docs/tasks/t9-5-shots/` (pc1440/1280/1024 gelap+terang, replay, hp-*).

## Review (diisi perancang)
**LULUS (Opus, 2026-11-11).** 6723e00 + ce0d858. `npx vitest run` 58/589 lulus, build lulus. Hanya CSS/token + `resizable` SymbolMap + dokumen; tidak ada logika tersentuh. Daftar periksa terisi. Sisa terbuka (TODOS): uji HP fisik, timer saat pasar tutup, kontras teks `--up/--down` di tema terang (3,4/3,7) dan `--accent` sebagai teks di gelap (3,2).
