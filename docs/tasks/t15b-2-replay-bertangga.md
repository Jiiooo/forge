# Tugas: T15B-2 garis SL/TP bertangga di replay trade

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-12-plan.md (baca §3 keputusan D1-D11 dan §9 ledger R1-R2, P1-P2)

## Tujuan
Replay trade menggambar SL/TP sesuai riwayat perubahan, tanpa membocorkan perubahan setelah kursor.

## Lingkup
- Boleh: `frontend/src/replay/ReplayTradeMarks.tsx`, `replayTrade.ts`, `App.tsx` (ambil data sltp saat mulai replay trade), tes.
- Tidak boleh: backend, controller kecuali yang sudah diekspos.

## Langkah
1. `replayTrade.ts`: `sltpSegments(rows, open_ms, end_ms, cursor)` -> segmen {from,to,price,kind}; perubahan dengan time_ms > cursor tidak ditampilkan; segmen terakhir berakhir di min(cursor, end). Fallback ke `initial_sl/tp` datar bila riwayat kosong.
2. Overlay menggambar tiap segmen + tanda kecil di titik perubahan; `exact=0` digambar putus-putus.
3. Tes: segmen dari riwayat, masa depan tersembunyi, fallback, null SL (segmen putus).

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus
- [ ] Screenshot instance uji di `docs/tasks/t15-shots/`
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)
- `replayTrade.ts`: `sltpSegments(rows, open_ms, end_ms, cursor, initial)` (perubahan > kursor disembunyikan, ujung = min(kursor, end), riwayat kosong = datar dari initial, null = putus, baris baseline prev null/null bukan perubahan).
- `ReplayTradeMarks.tsx`: gambar tiap segmen, titik kecil di perubahan, `exact=0` (atau tanpa riwayat) putus-putus, label hanya di segmen terakhir. `App.tsx`: ambil `api.journal.sltp` bersama deals (gagal -> fallback datar).
- 5 tes baru; `npm test` 788 lulus, `npm run build` lulus.
- Screenshot TIDAK dibuat: replay butuh candle dari terminal MT5 dan instance uji tanpa MT5 tidak punya candle. Perlu cek visual oleh pengguna/perancang.

## Review (diisi perancang)

**Review Opus (2026-11-16): LULUS dengan perbaikan kecil.**
- Diperbaiki Opus: baris dengan prev_sl/prev_tp null dikira baseline, sehingga SL yang dipasang belakangan (posisi dibuka tanpa SL) digambar sejak entry. Kini baseline = `source === 'awal'`; tes ditambah.
- Sisa: cek visual di chart dengan terminal demo (screenshot belum ada, instance uji tanpa MT5 tidak punya candle); masuk T15-QA.
