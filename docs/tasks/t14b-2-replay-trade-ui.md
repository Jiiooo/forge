# Tugas: T14B-2 tombol Replay trade ini + penanda

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-11-plan.md (baca §3 keputusan dan §10 ledger R1-R4)

## Tujuan
Dari detail trade Jurnal, satu tombol membuka replay di akun+simbol trade itu dengan penanda entry, exit, SL, TP.

## Lingkup
- Boleh: `frontend/src/journal/TradeDetail.tsx`, `JournalPage.tsx`, `App.tsx`, `frontend/src/replay/useReplay.ts` (ekspos `cursorTime`), file baru `frontend/src/replay/ReplayTradeMarks.tsx` + `replayTrade.ts` (logika murni) + tes.
- Tidak boleh: backend, panel order, `controller.ts` kecuali mengekspos waktu kursor.

## Langkah
1. `replayTrade.ts`: `tfForDuration(ms)` (<2 jam M1, <12 jam M5, <3 hari M15, <2 minggu H1, selain itu H4; P3 default), `startMs(open_ms, tf)` = floor(open_ms ke TF) - 100 bar.
2. Tombol "Replay trade ini" di TradeDetail; nonaktif dengan alasan bila akun tidak terdaftar lagi.
3. App: bila replay aktif -> konfirmasi dulu; lalu `openInChartPrefs` + set TF slot aktif, tutup Jurnal, `replay.startAt(startMs)` (riwayat kurang: perilaku controller yang ada + pesan), ambil deals (T14B-1).
4. `ReplayTradeMarks`: overlay terkunci `tdReplayTrade`: panah entry, tanda x tiap exit, segmen SL/TP dari entry ke exit terakhir; exit disembunyikan sampai `cursorTime >= waktu exit` (P2). TP null -> tanpa garis + teks "TP tidak diketahui". Penanda hilang saat replay ditutup.
5. Tes: tabel TF, startMs, exit tersembunyi/terlihat, tombol nonaktif, konfirmasi saat replay aktif.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus
- [ ] Screenshot instance uji di `docs/tasks/t14-shots/`
- [ ] Commit + push

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)
Selesai (Sonnet, 2026-11-16). `npm test` 779 lulus, `npm run build` lulus.
- Baru: `replay/replayTrade.ts` (tfForDuration, startMs, exitDeals, visibleExits), `replay/ReplayTradeMarks.tsx` (overlay terkunci `tdReplayTrade`: panah entry, x exit, segmen SL/TP; "TP tidak diketahui" bila TP null), `replay/replayTrade.test.tsx`.
- Diubah: `TradeDetail.tsx` (tombol + alasan nonaktif), `JournalPage.tsx` (akun tak terdaftar → "Akun tidak aktif"), `App.tsx` (konfirmasi Modal bila replay aktif, set akun/simbol/TF lewat `openInChartPrefs`, effect menunggu prefs berlaku lalu mulai, ambil deals, penanda hilang saat replay ditutup).
- Penyimpangan dari Lingkup: (1) `api.ts` ditambah `api.journal.deals` (T14B-1 hanya menambah tipe). (2) `useReplay.ts` TIDAK diubah: `cursorTime` sudah ada di `replay.state.cursorTime`; mulai replay memakai `replay.pickBar` (= startAt) yang sudah diekspos.
- Exit tampil bila `cursorTime >= time_ms` (kursor = awal bar, jadi tak pernah bocor lebih awal). Segmen SL/TP hanya memanjang ke exit terakhir setelah exit itu terlihat.
- Riwayat bar kurang: perilaku controller (mulai dari bar tertua) + pesan umum; pesan spesifik "Riwayat M1 hanya sampai …" belum ada.
- Tidak diuji otomatis: alur konfirmasi di App (integrasi berat; dicakup T14-QA). Screenshot ditunda ke T14-QA (instance uji tanpa candle).

## Review (diisi perancang)
## Review (diisi perancang)

Review Opus (2026-11-16): **LULUS dengan sisa.** Logika murni teruji (tabel TF, startMs, exit tersembunyi), tanpa jalur order. Catatan: kursor = awal bar, jadi exit di tengah bar baru tampil di bar berikutnya (konservatif, tidak membocorkan). 100 bar dihitung dari waktu, jadi akhir pekan mengurangi bar konteks (dapat diterima). Sisa ke T14-QA: screenshot dengan candle demo, konfirmasi saat replay aktif (belum ada tes otomatis di App).
