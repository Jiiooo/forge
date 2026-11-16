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
Sonnet, 2026-11-16. `npm test` 762 lulus, `npm run build` lulus.
- `frontend/src/trading/DraftLines.tsx` (baru): overlay `tdDraftLine`, grup `td-draft`, putus-putus, label "DRAF ...". Geser (onPressedMoveEnd) memanggil `onMove(kind, harga dibulatkan ke digits)`; tidak mengimpor `sendCommand`. `hidden` (replay) menghapus garis, `locked` (alat gambar aktif, F5) mengunci garis.
- `OrderPanel.tsx`: prop `onDraft` (melaporkan garis entry pending/SL/TP dari isian; label SL memuat risiko dan lot, mis. "DRAF SL · -12,40 USD · 0,23 lot") dan `draftMove` (geseran hanya mengisi kolom SL/TP/harga). Tombol "Tarik SL di chart": SL = 0,5% di bawah ask (market) atau harga pending.
- `App.tsx`: overlay dipasang hanya di `renderChart` slot aktif; garis hanya tampil bila akun dan simbol draf cocok dengan slot aktif.
- Tes baru: `DraftLines.test.tsx` (3), `OrderPanel.test.tsx` (+2: geser hanya mengisi kolom dan `createCommand` tidak terpanggil; tarik SL melaporkan garis). Hilang saat replay dan terkunci saat alat gambar diuji di `DraftLines.test.tsx`.
- Tidak menyentuh `tradeLines.ts`, backend, atau jalur order.
- **Belum ada screenshot**: instance uji tanpa MT5 tidak punya candle, jadi overlay tidak bisa dirender; saya tidak menyalakan terminal demo. `docs/tasks/t14-shots/` belum dibuat. Perlu uji visual di PC dengan akun demo (QA T14).
- Catatan: HP memakai pola sentuh yang sama dengan garis alert (overlay KLineChart), belum diuji fisik.

## Review (diisi perancang)

Review Opus (2026-11-16): **LULUS dengan sisa.** Overlay terpisah (`td-draft`), tidak mengimpor `sendCommand`, `tradeLines.ts` tidak disentuh, tersembunyi saat replay, terkunci saat alat gambar aktif (F5), hanya akun+simbol slot aktif; tes 762 lulus. Sisa: screenshot dan uji geser nyata (PC + HP) butuh candle dari terminal demo → dipindah ke T14-QA.
