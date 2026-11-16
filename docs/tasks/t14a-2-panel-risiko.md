# Tugas: T14A-2 panel order: risiko % / uang + lot otomatis

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-11-plan.md (baca §3 keputusan dan §10 ledger R1-R4)

## Tujuan
Panel order menghitung lot dari risiko (% atau uang, basis balance/equity) dengan sakelar lot otomatis, tanpa jalur order baru.

## Lingkup
- Boleh: `frontend/src/trading/OrderPanel.tsx`, `OrderPanel.test.tsx`, `frontend/src/api.ts` (tipe CalcResult/calc), penyimpanan pilihan per perangkat (pola yang ada), CSS panel.
- Tidak boleh: `sendCommand`, `validateDraft`, realKeys, backend.

## Langkah
1. `api.calc` menerima `risk_money`, `basis`; `CalcResult` tambah `loss_per_lot`, `basis`, `basis_value`, `capped_by`.
2. UI: mode `%` / jumlah (label mata uang akun), basis Balance/Equity (default balance, P1), tombol "Lot dari risiko".
3. Sakelar "Lot otomatis" (default MATI, P4; diingat per perangkat, akses storage dalam try/catch). Saat aktif: hitung ulang (debounce 400 ms) hanya saat SL, risiko, mode, basis, tipe, atau harga pending berubah; kolom lot hanya-baca berlabel "dari risiko"; mengetik lot atau +/- mematikan sakelar.
4. Harga entry market: ask bila SL di bawah harga (BUY), bid bila SL di atas (SELL) (D5).
5. Tampilkan risiko aktual, `capped_by` ("dibatasi Lot maks 0,50" / "dibatasi volume maks simbol"), note lot minimum. Gagal -> "Risiko: tidak bisa dihitung", lot tidak diubah.
6. D7: saat membuka konfirmasi, panggil calc sekali (mode volume, harga sisi saat itu) dan tampilkan risiko di dialog; lot tidak diubah.
7. Tes Vitest butir 2-6, termasuk: quote/tick baru TIDAK memicu calc saat otomatis.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus
- [ ] Tes OrderPanel lama tetap lulus
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)

## Review (diisi perancang)
