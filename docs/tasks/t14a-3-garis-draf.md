# Tugas: T14A-3 garis draf entry/SL/TP di chart

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-11-plan.md (baca §3 keputusan dan §10 ledger R1-R4)

## Tujuan
Pengguna bisa menarik garis SL (dan TP, harga pending) di chart; menggeser hanya mengubah isian panel order.

## Lingkup
- Boleh: file baru `frontend/src/trading/DraftLines.tsx` (+ tes), `OrderPanel.tsx` (state SL/TP/harga terkontrol seperlunya), `frontend/src/App.tsx` (pasang overlay di chart aktif), CSS.
- Tidak boleh: `frontend/src/chart/tradeLines.ts` (garis posisi nyata), `sendCommand`, backend.

## Langkah
1. Overlay `tdDraftLine` grup `td-draft` (pola registerOverlay seperti `replay/ReplayLines.tsx`), garis putus-putus warna draf, label "DRAF SL · -12,40 USD · 0,23 lot" / "DRAF TP" / "DRAF entry".
2. Muncul hanya di slot aktif, mode live (tidak saat replay), saat isian terisi atau setelah tombol "Tarik SL di chart" (SL awal 0,5% di bawah harga entry acuan).
3. Geser -> isian panel diperbarui, dibulatkan ke `digits`. Tidak pernah memanggil `sendCommand`.
4. Nonaktif saat mode alat gambar aktif (F5). HP: bisa digeser dengan sentuhan (lihat pola garis alert).
5. Tes: geser -> isian berubah; spy `sendCommand` tidak terpanggil; hilang saat replay; tidak muncul di slot non-aktif.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus
- [ ] Screenshot instance uji (TRADEDESK_DB terpisah) di `docs/tasks/t14-shots/`
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)

## Review (diisi perancang)
