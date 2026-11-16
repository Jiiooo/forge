# Tugas: T15-QA uji akhir Tahap 12 + dokumen

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-12-plan.md (baca §3 keputusan D1-D11 dan §9 ledger R1-R2, P1-P2)

## Tujuan
Tahap 12 teruji (DB uji + akun demo) dan terdokumentasi.

## Lingkup
- Boleh: `docs/panduan-pengguna.md` + PDF, `CLAUDE.md` (status), `TODOS.md`, `docs/tasks/t15-shots/`, laporan di file ini. Perbaikan kode hanya bug kecil dari t15*; lapor dulu bila besar.

## Langkah
1. DB uji: riwayat sintetis, filter, replay bertangga.
2. Akun DEMO: buka 0,01 lot; ubah SL dari panel TradeDesk dan dari terminal MT5 PC; (HP MT5 oleh pengguna bila tersedia); matikan server, ubah SL, nyalakan; tutup posisi; cek riwayat, sumber, exact, tanda, replay.
3. Panduan pengguna + PDF, CLAUDE.md status Tahap 12, TODOS sisa.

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
