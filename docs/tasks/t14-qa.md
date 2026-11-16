# Tugas: T14-QA uji akhir Tahap 11 + dokumen

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-11-plan.md (baca §3 keputusan dan §10 ledger R1-R4)

## Tujuan
Tahap 11 teruji (DB uji + akun demo) dan terdokumentasi.

## Lingkup
- Boleh: `docs/panduan-pengguna.md`, `docs/instalasi-laptop-baru.md` (bila perlu), PDF keduanya, `CLAUDE.md` (status), `TODOS.md`, `docs/tasks/t14-shots/`, laporan di file ini. Perbaikan kode hanya bug kecil dari t14*; lapor dulu bila besar.

## Langkah
1. Instance uji `TRADEDESK_DB` terpisah: panel risiko, garis draf, replay trade (data jurnal sintetis seperti T13-QA).
2. Akun DEMO: bandingkan lot kalkulator dengan hitungan manual dari symbol_info untuk XAUUSD, EURJPY, satu indeks; buka 1 order demo kecil dari lot otomatis dan cek rugi di SL; replay 2 trade nyata dari jurnal demo.
3. HP 375 px: geser garis draf, tombol replay.
4. Panduan pengguna + PDF, CLAUDE.md status Tahap 11, TODOS (perubahan SL/TP selama posisi terbuka belum dilacak).

## Kriteria selesai
- [ ] pytest, npm test, build lulus
- [ ] Laporan hasil uji dengan angka
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)

**Hasil uji nyata akun demo (2026-11-16, setelah izin pengguna).** Server uji port 8781, `TRADEDESK_DB`=scratchpad `qa14/qa.db`, password uji sendiri, `accounts.json` asli (2 akun Exness demo, `trade_mode=demo`); tanpa `TRADEDESK_ALLOW_REAL`. Server uji dimatikan; terminal MT5 demo dibiarkan menyala.

| Butir | Status | Angka |
|---|---|---|
| Lot kalkulator vs manual (`order_calc_profit` vs symbol_info tick_value/tick_size), target risiko $20 | LULUS | XAUUSD: rugi/lot 500,00 vs 500,00, lot 0,04 vs 0,04. EURJPY (JPY, konversi): 188,20 vs 188,196, lot 0,10 vs 0,10; target $7,3: lot 0,03 vs 0,03 (risiko aktual $5,65 ≤ 7,3). US30: 100,0 vs 100,0, lot 0,20 vs 0,20; $7,3: 0,07 vs 0,07 (risiko $7,00) |
| 1 order demo kecil dari lot otomatis | LULUS | XAUUSD buy 0,01 lot (target risiko $5, SL 5,0 poin dari ask), terisi 3855,506, SL 3851,364 → rugi di SL = 4,142×100×0,01 = **$4,14** ≤ $5 (harga bergeser sedikit antara hitung dan isi). Hanya tiket QA 5057659574 yang ditutup (deal jurnal: net −1,51); 3 posisi demo lama pengguna tidak disentuh |
| Garis draf (PC) | LULUS | label "DRAF SL −24,00 USD 0,05 lot" dan "DRAF TP" tampil di chart aktif; geser garis SL mengisi kolom SL (3843,241, dibulatkan digits), lot dihitung ulang, **tidak ada perintah baru terkirim** (daftar perintah hanya 2 perintah QA). Screenshot: `docs/tasks/t14-shots/garis-draf-pc.jpg` |
| Replay trade 1 (BTCUSD 5004246156, 1 posisi in/out) | LULUS (logika) | TF M1 (durasi 40 dtk), mulai 100 bar sebelum bucket entry (17:57→entry 19:37 UTC+7), overlay `entry` (bucket 12:37 UTC, 76083,47) dan `exit-…` (bucket 12:38, 76099,69) ada di instance chart; teks "TP tidak diketahui". Screenshot awal: `replay-trade-awal.jpg` |
| Replay trade 2 (XAUUSD 5057659574, ada SL) | LULUS (logika) | overlay `entry` + `sl`; kursor awal = bucket entry − 100 bar tepat (6000 dtk) |
| Konfirmasi saat replay aktif | LULUS | dialog "Ganti replay? … posisi simulasinya di-Flat" muncul, "Ganti replay" mengganti ke trade lain |
| Partial close | BELUM | trade BTCUSD 4889331483/4889331406 (2 deal out) ada di jurnal demo-1 tetapi tidak diputar ulang |
| 375 px | SEBAGIAN | tanpa overflow horizontal (scrollWidth 375), tab Chart/Trade/Jurnal ada; geser sentuh dan tombol replay di HP tidak teruji otomatis → tugas pengguna |
| Lot otomatis saat note | TEMUAN | risiko 1% ($5,14) dengan SL 5,4 poin < lot min: panel menulis "Risiko 0,00 USD (0%)" + catatan "terlalu kecil untuk lot minimum", lot tetap 0,01 (risiko sebenarnya ≈ $5,4), dan label garis draf ikut "−0,00 USD". Menyesatkan; usul: tampilkan risiko lot minimum atau sembunyikan angka bila note |

**Keterbatasan:** panel browser dalam keadaan tersembunyi, jadi canvas chart tidak repaint di screenshot; posisi/rupa penanda replay tidak bisa diverifikasi visual. Dari instance chart: viewport tampak di bar 601–699 dari 1108 (kursor di luar layar) sampai `scrollToRealTime()` dipanggil; belum jelas apakah ini efek panel tersembunyi atau replay trade tidak mengikuti kursor. Perlu dilihat pengguna di PC (masuk TODOS).

**Update (setelah shell pulih):** pytest 1063 lulus; `npm test` 78 file / 779 tes lulus; `npm run build` lulus; `docs/pdf/panduan-pengguna.pdf` dibangun ulang (make-pdf, A4, 5941 kata, 1068 KB). Uji nyata demo, screenshot, dan uji HP BELUM dijalankan (butuh terminal demo; tidak dinyalakan tanpa izin pengguna) dan tercatat di TODOS "Tahap 11 (sisa)". `instalasi-laptop-baru.md` tidak berubah (tak ada dependensi/skrip baru).

**Catatan awal (SEBAGIAN, 2026-11-16, Sonnet).** Shell sempat gagal terus. Edit file:
- `docs/panduan-pengguna.md`: bagian "Kalkulator risiko", "Garis draf di chart" (bab 7), TP awal dan "Replay trade ini" (bab 15).
- `TODOS.md`: bagian "Tahap 11 (sisa)". `CLAUDE.md`: baris status dan tabel Tahap 11.

Belum dikerjakan: pytest/npm test/build, uji DB uji, uji nyata demo (kalkulator vs hitungan manual, 1 order demo, replay 2 trade), screenshot, uji HP 375 px, `docs/instalasi-laptop-baru.md` (tidak perlu bila tak ada perubahan), PDF panduan (`docs/pdf/`), commit + push. Uji demo butuh terminal menyala: perlu izin pengguna.

## Review (diisi perancang)

Review Opus (2026-11-16): **LULUS dengan sisa. Tahap 11 selesai di PC.** Kalkulator cocok dengan hitungan manual di 3 simbol (termasuk konversi JPY), risiko aktual ≤ target; order demo $4,14 ≤ $5; geser garis draf tidak mengirim perintah; replay trade dan konfirmasi ganti replay lulus. Sisa: (1) temuan lot otomatis saat note menampilkan "0,00 USD" padahal lot lama tetap (perbaikan kecil, menunggu persetujuan); (2) replay partial close, uji sentuh HP, dan apakah viewport replay mengikuti kursor: tugas pengguna (TODOS).
