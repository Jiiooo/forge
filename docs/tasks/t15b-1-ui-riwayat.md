# Tugas: T15B-1 UI riwayat SL/TP + filter disiplin

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-12-plan.md (baca §3 keputusan D1-D11 dan §9 ledger R1-R2, P1-P2)

## Tujuan
Detail trade menampilkan Riwayat SL/TP; Jurnal punya filter dan angka tanda disiplin.

## Lingkup
- Boleh: `frontend/src/journal/*`, `frontend/src/api.ts`, CSS, tes Vitest.
- Tidak boleh: backend, panel order, replay.

## Langkah
1. TradeDetail: bagian "Riwayat SL/TP" (waktu lokal, SL lama -> baru, TP lama -> baru, sumber: TradeDesk/Bot/Luar/Awal/Terdeteksi saat start). `exact=0` -> label "waktu tidak pasti (server mati)". `compacted` -> "riwayat dipadatkan". Kosong -> "Belum ada riwayat (posisi dibuka sebelum Tahap 12 atau saat server mati)".
2. Badge "SL dilebarkan" / "SL ke impas" di baris trade dan detail.
3. Filter di JournalPage + angka di statistik. Teks fakta saja, tanpa saran.
4. Tes Vitest butir 1-3; HP 375 px tanpa overflow.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)
- Status: SELESAI. `npm test` 783 lulus (78 file), `npm run build` lulus.
- api.ts: `api.journal.sltp`, filter `slWidened/slToBe` (query `sl_widened/sl_to_be=true`), tipe `discipline` di statistik.
- TradeDetail: `SltpHistory` (waktu lokal, SL/TP lama -> baru, sumber, label "waktu tidak pasti (server mati)", "riwayat dipadatkan", pesan kosong) dan `DisciplineBadges` (baris trade tabel/HP dan detail).
- JournalPage: 2 kotak centang filter + baris angka "Tanda disiplin". Teks fakta saja.
- Tes baru 3 di journal.test.tsx. CSS: wrap `overflow-wrap:anywhere` untuk 375 px; tidak diuji di HP fisik/browser.

## Review (diisi perancang)

**Review Opus (2026-11-16): LULUS.** Riwayat, badge, filter, dan query sesuai kontrak backend; teks hanya fakta. Catatan: baseline awal yang terlambat (exact=0) juga berlabel "waktu tidak pasti (server mati)", dapat diterima karena server memang belum melihat posisi saat dibuka.
