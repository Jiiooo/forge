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

**Update (setelah shell pulih):** pytest 1063 lulus; `npm test` 78 file / 779 tes lulus; `npm run build` lulus; `docs/pdf/panduan-pengguna.pdf` dibangun ulang (make-pdf, A4, 5941 kata, 1068 KB). Uji nyata demo, screenshot, dan uji HP BELUM dijalankan (butuh terminal demo; tidak dinyalakan tanpa izin pengguna) dan tercatat di TODOS "Tahap 11 (sisa)". `instalasi-laptop-baru.md` tidak berubah (tak ada dependensi/skrip baru).

**Catatan awal (SEBAGIAN, 2026-11-16, Sonnet).** Shell sempat gagal terus. Edit file:
- `docs/panduan-pengguna.md`: bagian "Kalkulator risiko", "Garis draf di chart" (bab 7), TP awal dan "Replay trade ini" (bab 15).
- `TODOS.md`: bagian "Tahap 11 (sisa)". `CLAUDE.md`: baris status dan tabel Tahap 11.

Belum dikerjakan: pytest/npm test/build, uji DB uji, uji nyata demo (kalkulator vs hitungan manual, 1 order demo, replay 2 trade), screenshot, uji HP 375 px, `docs/instalasi-laptop-baru.md` (tidak perlu bila tak ada perubahan), PDF panduan (`docs/pdf/`), commit + push. Uji demo butuh terminal menyala: perlu izin pengguna.

## Review (diisi perancang)
