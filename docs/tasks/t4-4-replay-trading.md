# Tugas: Tahap 4 T4 — Batch 4b: replay trading simulasi + sesi tersimpan

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
BUY/SELL/Flat dengan SL/TP opsional di bar replay, P/L dan ringkasan sesi, **tidak pernah** menyentuh MT5. Hasil sesi tersimpan di server dan tampil di tab "Jurnal". Acuan: docs/designs/tahap-4-plan.md §2, Q2, Q3, T4 di "Implementation Tasks"; mockup `mockup/app.js` (`replayOpen`, `replayClose`, `replayFlat`, `exitReplay`, ringkasan di `renderRBar`).

## Lingkup
- File yang boleh diubah: `frontend/src/replay/{sim.ts, sim.test.ts}` (baru), `frontend/src/replay/{ReplayBar.tsx, useReplay.ts}` (slot trading dari T3), komponen tab Jurnal baru di `frontend/src/replay/JournalTab.tsx` + pendaftarannya di panel bawah, `frontend/src/api.ts` (fungsi replay-sessions), `backend/tradedesk/{replay_store.py (baru), api.py}`, `backend/tests/test_replay_sessions.py` (baru).
- File yang TIDAK boleh disentuh: `orders.py`, `worker.py`, `alerts.py`, `push.py`, `frontend/src/trading/*` (kecuali mendaftarkan tab Jurnal bila tab ada di sana), `frontend/src/drawing/*`.

## Langkah
1. **sim.ts (murni):** posisi `{id, side, lot, open, sl?, tp?, t}`.
   - Isi di close bar kursor: BUY di `close + spread`, SELL di `close`. `spread` = spread simbol saat replay dimulai (`api.symbolInfo`, dalam harga), tetap sepanjang sesi.
   - P/L = selisih harga × lot × `tick_value / tick_size` dari `symbolInfo` (sama dengan `/api/calc`), mata uang akun. BUY ditutup di bid (close), SELL di ask (close + spread).
   - SL/TP dicek mulai bar **berikutnya** setelah entry terhadap high/low (bar entry tidak dicek). Keduanya tersentuh di bar yang sama → **SL dulu**, trade diberi tanda `ambiguous: true`. Gap melewati SL/TP → isi di open bar itu.
   - Mundur 1 bar (⏮) dinonaktifkan selama ada posisi terbuka (dengan pesan singkat), agar posisi tidak pernah berada sebelum waktu entry-nya. Trade yang sudah tertutup tetap tercatat.
   - Ringkasan: jumlah trade, hasil, win rate, profit factor, drawdown maks (dari kurva ekuitas trade tertutup).
2. **ReplayBar:** input lot (bawaan 0,10, validasi volume_min/step dari symbolInfo), SL/TP opsional (harga), SELL, BUY, Flat, "Terbuka $X · Hasil $Y · n trx, WR z%". Garis posisi simulasi di chart dengan label "REPLAY BUY 0.10 +12.30 USD" (warna seperti mockup) dan tombol ✕ tutup; jangan pakai jalur garis order nyata yang bisa mengirim perintah.
3. **Pengaman:** modul `replay/*` tidak mengimpor `sendCommand` atau apa pun dari `trading/` yang mengirim perintah. Tes statis membaca sumber `replay/*.ts(x)` dan gagal bila ada impor itu.
4. **Simpan sesi (Q3):** id sesi = uuid dari browser saat replay dimulai. Saat keluar / ⏩ realtime / ganti simbol (posisi terbuka di-Flat dulu) dan ada ≥ 1 trade: `POST /api/replay-sessions`. Saat `pagehide` dengan sesi berisi trade: kirim yang sama lewat `fetch(..., {keepalive: true})`. POST dengan id sama **menimpa** (idempoten).
5. **Backend replay_store.py** (pola WAL `drawings.py`): tabel `replay_sessions` persis rencana §2 (+ kolom `summary TEXT` JSON untuk PF/DD/jumlah). API (sesi wajib; POST/DELETE wajib `require_csrf`, body JSON):
   - `POST /api/replay-sessions` {id, account_id, symbol, tf, start_ms, end_ms, trades[], result, win_rate, summary} → upsert per id; validasi 422 (maks 500 trade, ukuran body ≤ 256 KB, field wajib).
   - `GET /api/replay-sessions?account_id&limit=50` → terbaru dulu, tanpa `trades` (ringan); `GET /api/replay-sessions/{id}` → lengkap.
   - `DELETE /api/replay-sessions/{id}`.
6. **Tab Jurnal:** daftar sesi (simbol, TF, rentang waktu pasar, trade, hasil, WR, tanggal dibuat), klik → detail trade, hapus dengan konfirmasi. Toast saat sesi selesai: "Sesi replay selesai: n transaksi, hasil $X (dicatat di Jurnal)".
7. **Tes:**
   - `sim.test.ts`: P/L buy/sell dengan spread, SL/TP mulai bar berikutnya, SL dulu + ambiguous, gap → open bar, Flat menutup semua, ringkasan (PF, DD, WR), lot divalidasi.
   - tes impor statis (Langkah 3).
   - Vitest ReplayBar/JournalTab: BUY → posisi tampil, ✕ menutup, keluar dengan trade → POST sekali, pagehide → keepalive.
   - `test_replay_sessions.py`: upsert id sama tidak menggandakan, daftar per akun terbaru dulu tanpa trades, detail, hapus, sesi + CSRF, 422 batas.

## Kriteria selesai
- [ ] `npm test`, `npx tsc -b`, `npm run build` OK; `pytest -q` lulus
- [ ] Uji browser PC dengan server uji (TRADEDESK_DB di scratchpad + password uji sendiri): replay BTCUSD, BUY lalu SELL dengan SL, Flat, keluar → sesi muncul di Jurnal setelah reload. Pastikan tidak ada perintah di `/api/commands` dan tidak ada order/posisi baru di akun demo.
- [ ] Commit dengan pesan jelas ("Tahap 4 T4: ...")

## Berhenti dan lapor bila
- Slot trading dari T3 tidak ada atau berbeda jauh dari rencana
- Rencana tidak cocok dengan kode yang ada, atau butuh keputusan pengguna

## Laporan (diisi pelaksana)

## Review (diisi perancang)
