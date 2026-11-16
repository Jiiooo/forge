# Tugas: T15-QA uji akhir Tahap 12 + dokumen

Status: SELESAI (menunggu review)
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

**Hasil (2026-11-16, Sonnet).** Server uji port 8782, `TRADEDESK_DB` di scratchpad, password uji sendiri, `accounts.json` asli (2 akun Exness demo, `trade_mode=demo`), tanpa `TRADEDESK_ALLOW_REAL`. Server uji dimatikan; server pengguna (port 8000) dan terminal MT5 tidak disentuh. Hanya 1 posisi XAUUSD 0,01 lot (tiket 5059401875, exness-demo-1), sudah ditutup.

| Butir | Status | Angka |
|---|---|---|
| Baseline "Awal" | LULUS (setelah perbaikan) | terlihat 224 ms sebelum `open_ms` deal (jam PC vs broker), exact=1, SL 3836,103 / TP 3926,103; `initial_sl` sumber `commands` |
| Ubah SL dari panel TradeDesk | LULUS | 3836,103→3830 dan 3830→3860, sumber `tradedesk`, exact=1, client_id tercatat |
| Ubah SL dari luar (paket MetaTrader5 ke terminal PC, setara terminal) | LULUS | 3860→3855, sumber `luar`, exact=1 |
| Server mati, ubah SL, nyalakan | LULUS | 3855→3850, sumber `terdeteksi saat start`, exact=0, UI: "waktu tidak pasti (server mati)" |
| Tutup posisi | LULUS | close FILLED, net +1,85 USD, R +0,06 |
| Tanda disiplin | LULUS | `sl_widened=1` (SL 3836→3830 menjauh), badge "SL dilebarkan", filter mengembalikan hanya trade itu, statistik "SL dilebarkan 1 trade · SL ke impas 0 trade". `sl_to_be` BELUM teruji nyata (harga di bawah entry, SL tidak bisa di atas entry) |
| Riwayat SL/TP di UI | LULUS | 5 baris (Awal, TradeDesk x2, Luar, Terdeteksi saat start). Screenshot `docs/tasks/t15-shots/riwayat-jurnal.jpg` |
| Replay trade, SL/TP bertangga | SEBAGIAN | replay jalan (M1, mulai 100 bar sebelum entry), sebelum entry tidak ada garis (`replay-sebelum-entry-tanpa-garis.jpg`), setelah lewat exit label SL 3850,000 dan TP 3926,103 tampil (`replay-akhir-sl-tp.jpg`, `replay-akhir-entry-exit.jpg`). Langkah SL 3836→3830→3860→3855→3850 tidak terlihat jelas karena skala harga (selisih 30 USD vs candle ~5 USD) dan panel replay; cek visual langkah jadi tugas pengguna (TODOS). Logika tangga sudah dicakup 72 tes replay |
| Ubah SL dari MT5 HP | TUGAS PENGGUNA | sumbernya tetap "Luar" |

**Bug kecil ditemukan dan diperbaiki:** baris baseline "awal" dicatat memakai jam PC, sedangkan `open_ms` memakai jam broker (Exness ±4,7 dtk lebih cepat), jadi baseline bisa jatuh sebelum `open_ms` dan terbuang dari `sltp_for_trade` (riwayat tanpa baris "Awal", replay tanpa titik awal). Perbaikan di `journal.py` (`BASELINE_SKEW_MS` 10 dtk, hanya untuk seq 0) + tes `test_baseline_slightly_before_open_ms_still_listed`. Tidak menyentuh jalur order.

**Tes otomatis:** `npm test` 789 lulus, `npm run build` lulus, pytest penuh sebelum perbaikan 1092 lulus (3:51); setelah perbaikan 1093 lulus (3:38). Panduan dan `docs/pdf/panduan-pengguna.pdf` diperbarui (6116 kata, 1326 KB); `CLAUDE.md` dan `TODOS.md` diperbarui. Catatan kosmetik: harga buka di detail trade tampil "3866.7720000000004" (TODOS).

## Review (diisi perancang)

**Review Opus (2026-11-16): LULUS dengan sisa. Tahap 12 selesai di PC.**
- Perbaikan skew jam broker (`BASELINE_SKEW_MS`, hanya baris `awal`, hanya seq 0) benar dan teruji; tidak menyentuh jalur order.
- Sisa (TODOS): cek visual langkah tangga SL di replay (skala harga), `sl_to_be` nyata, ubah SL dari MT5 HP, harga buka tampil tanpa pembulatan di detail trade.
