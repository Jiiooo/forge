# Tugas: T6-4b ukuran order bot dari batas risiko bot + ubah params di UI

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Temuan uji nyata T6-4 langkah 3c (docs/tasks/t6-4-uji-nyata-bot.md): `sma_cross` mengirim intent dengan `risk_pct` dari **params** strategi (bawaan 0,5), sehingga menaikkan batas risiko bot (`limits.risk_pct`) di UI tidak mengubah ukuran order. Params juga tidak bisa diubah dari UI. Keputusan pengguna 2026-10-20: ukuran order memakai batas risiko bot.

## Rancangan yang mengikat
1. Ukuran order = `limits.risk_pct` bot. `sma_cross` tidak lagi punya param `risk_pct` dan mengirim intent tanpa `risk_pct`/`lot`. Di `_brake` langkah 5: intent tanpa `lot` dan tanpa `risk_pct` → lot dihitung dari `limits.risk_pct`. Intent yang masih membawa `risk_pct` (strategi lain kelak) memakai `min(intent.risk_pct, limits.risk_pct)`. Rem 6 (risiko $ ≤ batas) tetap seperti sekarang.
2. Bot lama di DB yang `params`-nya masih punya `risk_pct`: abaikan kunci itu saat memuat (jangan gagal), dan hapus saat params disimpan berikutnya. Tes untuk bot lama.
3. UI tab Bot: form "Parameter" per bot (fast, slow, atr, sl_atr, tp_atr) memakai validasi strategi yang sudah ada di server (`PUT /api/bots/{id}` menerima `params`); galat server ditampilkan. Bawaan terlihat saat membuat bot.
4. Bila lot hasil hitung < volume_min, pesan penolakan `lot_min` menyebut risiko $ yang dibutuhkan untuk lot minimum, agar pengguna tahu batas yang perlu dinaikkan.

## Lingkup
- Boleh: `backend/tradedesk/bots.py`, `backend/tradedesk/strategies/sma_cross.py` (+ `__init__.py` bila perlu), tes bot (menambah; tes lama bot boleh disesuaikan **hanya** untuk perubahan param `risk_pct` yang disengaja, sebutkan di Laporan), `frontend/src/bots/*`, `frontend/src/api.ts`, bagian "Laporan".
- Tidak boleh: `orders.py`, `supervisor.py`, `worker.py`, `mt5gw.py`, `alerts.py`, `api.py` kecuali bila route bots butuh penyesuaian kecil (sebutkan), tes non-bot.
- Kode order: `/careful`. Jangan sentuh server/DB pengguna (bot uji `wortlf` sedang berjalan), jangan kirim order nyata.

## Kriteria selesai
- [ ] Tes: intent tanpa risk_pct → lot dari limits.risk_pct (calc_risk dipanggil dengan nilai itu); intent dengan risk_pct lebih besar → dibatasi limits; bot lama dengan params.risk_pct tetap jalan; pesan lot_min memuat risiko $ minimum
- [ ] Vitest form parameter (tampil, simpan, galat)
- [ ] pytest, `npm test`, `npm run build` lulus; jumlah sebelum (510 / 257) dan sesudah dicatat
- [ ] Commit hanya file di lingkup, pesan diakhiri baris Co-Authored-By sesuai pengingat sistem

## Berhenti dan lapor bila
- Butuh perubahan di luar lingkup atau keputusan pengguna

## Laporan (diisi pelaksana)
- Ukuran order kini dari `limits.risk_pct` (bots.py `_brake` langkah 5); intent dengan `risk_pct` memakai `min(intent, limits)`. Intent tanpa lot/risk_pct tidak lagi ditolak `no_size`, tapi dihitung dari batas bot.
- `sma_cross`: param `risk_pct` dihapus (bawaan + validasi); kunci `risk_pct` lama diabaikan di `validate` dan dibuang saat memuat (`BotStore._bot`), jadi tersimpan bersih pada simpan params berikutnya. Intent tanpa risk_pct/lot.
- Pesan `lot_min` kini memuat risiko $ untuk lot minimum, % equity, dan batas risiko bot.
- UI: tombol "Parameter" per bot (form fast/slow/atr/sl_atr/tp_atr, galat server tampil) + bawaan parameter di teks "Bot baru". `api.ts` dan `api.py` tidak diubah.
- Tes lama disesuaikan (disengaja, param risk_pct dihapus): `tests/test_sma_cross.py` (P tanpa risk_pct; intent `risk_pct is None`; `{"risk_pct": 9}` dihapus dari daftar param tak valid). Tes baru: 4 di `test_bot_limits.py`, 3 vitest di `BotsTab.test.tsx`.
- Jumlah: pytest 510 → 513 (+4 baru, −1 kasus parametrize risk_pct:9); vitest 257 → 260; `npm run build` lulus. Server/DB pengguna tidak disentuh. Catatan: bot `wortlf` di server berjalan masih memakai kode lama sampai server di-restart.

## Review (diisi perancang)
Opus, 2026-10-20: **DITERIMA** (e1b0b5e). Lot dari `limits.risk_pct`, intent hanya bisa memperkecil; rem 6 tetap; pesan lot_min informatif; params lama `risk_pct` diabaikan. Penyesuaian tes sma_cross disengaja dan sesuai rancangan.
