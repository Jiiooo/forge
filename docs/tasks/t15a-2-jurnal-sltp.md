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
- `journal.py`: `rebuild_positions` seq 0 memakai urutan commands > history > baseline `journal_sltp` (`source='awal'`, `exact=1`, ditandai `sl_source/tp_source="snapshot"`) > nilai tersimpan > null; baseline exact=0 dan baris "terdeteksi saat start" tidak pernah dipakai. `sltp_for_trade` (D7), fungsi murni `sltp_flags` (D8/F4), kolom `sl_widened`/`sl_to_be` (migrasi idempoten + backfill bila kolom baru), dihitung saat rebuild, filter di `_where`.
- `api.py`: `GET /api/journal/trades/{acc}/{pos}/sltp?seq=` (404 akun/trade; `{changes, compacted}`), query `sl_widened`/`sl_to_be` di `/journal/trades`, `/journal/stats`, `/journal/export.csv`; statistik menambah `discipline: {sl_widened, sl_to_be}` (hitungan atas trade tersaring); CSV +2 kolom di akhir.
- `frontend/src/api.ts`: tipe saja (`sl_widened`, `sl_to_be`, `SltpChange`).
- Tes: `backend/tests/test_journal_sltp.py` (12 tes: R1 exact/tidak, prioritas, R tak berubah, BUY/SELL, F4, netting, trade terbuka, migrasi, 404, filter, CSV, statistik).
- Pilihan kecil: rebuild tidak menyalin tanda dari trade lama; selalu dihitung ulang dari `journal_sltp`. Tidak menyentuh jalur order ataupun `sltp.py`.

## Review (diisi perancang)

**Review Opus (2026-11-16): LULUS dengan perbaikan kecil.**
- Diperbaiki Opus: baseline snapshot hanya dipakai untuk trade `seq=0` (pembukaan pertama posisi); trade INOUT/netting berikutnya tidak lagi mewarisi SL awal pembukaan pertama.
- Catatan: tanda `sl_widened`/`sl_to_be` dihitung saat rebuild trade (sinkron deal), jadi untuk posisi masih terbuka tanda bisa tertinggal sampai sinkron berikutnya (penutupan memicu sinkron). Diterima untuk Tahap 12.
