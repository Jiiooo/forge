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

## Review (diisi perancang)
