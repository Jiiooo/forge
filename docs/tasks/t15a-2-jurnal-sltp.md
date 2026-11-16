# Tugas: T15A-2 jurnal: SL awal dari baseline, tanda disiplin, endpoint

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-12-plan.md (baca §3 keputusan D1-D11 dan §9 ledger R1-R2, P1-P2)

## Tujuan
Jurnal memakai riwayat SL/TP: SL/TP awal dari baseline pasti, tanda `sl_widened`/`sl_to_be`, filter, dan endpoint riwayat per trade.

## Lingkup
- Boleh: `journal.py`, `api.py` (route baru + filter + statistik), tes jurnal, `frontend/src/api.ts` (tipe saja).
- Tidak boleh: tracker (`sltp.py`) kecuali fungsi baca, jalur order.

## Langkah
1. R1: urutan sumber `initial_sl/tp` = commands > history order > baseline `journal_sltp` `source="awal"` dengan `exact=1` (sumber `snapshot`) > null. Baseline exact=0 tidak pernah dipakai.
2. D7: `sltp_for_trade(acc, pid, seq)` = baris pid itu dengan `open_ms <= time_ms <= close_ms` (close null = sekarang).
3. D8/F4: `sl_widened` = ada perubahan nilai->nilai yang menjauh dari open (BUY turun, SELL naik) atau nilai->null; null->nilai TIDAK dihitung. `sl_to_be` = SL pernah >= open (BUY) / <= open (SELL). Dihitung saat rebuild, disimpan di kolom trade (migrasi idempoten) agar bisa difilter.
4. `GET /api/journal/trades/{account_id}/{position_id}/sltp?seq=` baca-saja (pola `_journal_trade`, 404), mengembalikan baris + `compacted`.
5. Filter `sl_widened`, `sl_to_be` di `/journal/trades` dan statistik (jumlah). CSV ikut kolomnya.
6. Tes: R1 exact vs tidak, prioritas sumber, tanda BUY/SELL + F4 + null, netting rentang, 404, filter, regresi R trade lama tidak berubah.

## Kriteria selesai
- [ ] pytest lulus
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)

## Review (diisi perancang)
