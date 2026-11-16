# Tugas: T15A-1 pelacak perubahan SL/TP (backend)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-12-plan.md (baca §3 keputusan D1-D11 dan §9 ledger R1-R2, P1-P2)

## Tujuan
Server mencatat setiap perubahan SL/TP posisi terbuka ke tabel `journal_sltp`, dari selisih snapshot posisi.

## Lingkup
- Boleh: file baru `backend/tradedesk/sltp.py`, `journal.py` (tabel + migrasi + hapus akun saja), `worker.py` `_position` (field `identifier`), `api.py` (pasang tracker di `on_event`, sekitar :192), `tests/fake_mt5.py`, tes baru `tests/test_sltp.py`.
- Tidak boleh: `orders.py`, jalur submit/commands, kunci real, frontend, logika `rebuild_positions` (itu T15A-2).

## Langkah
1. R2: `_position` menambah `"identifier": int(getattr(p, "identifier", 0) or p.ticket)`; fake_mt5 mendukung identifier.
2. Tabel `journal_sltp` (D2) + indeks `(account_id, position_id, time_ms)`, migrasi idempoten. `delete_for_account` ikut menghapus.
3. `SltpTracker(store, now_ms, command_lookup)`: `on_positions(account_id, items)`. Di memori simpan `{(acc, pid): (sl, tp)}`; 0 -> None. Posisi baru: baris `source="awal"`, `exact=1` bila `now - time_ms <= 10000`, selain itu 0 (D3/R1). Berubah: baris baru dengan prev_sl/prev_tp. Sama: tidak menulis.
4. Restart (D4): saat posisi pertama kali dilihat setelah start, muat baris terakhir dari DB; bila ada dan berbeda -> baris `source="terdeteksi saat start"`, `exact=0`; bila sama -> tidak menulis; bila tidak ada -> baseline seperti langkah 3.
5. Posisi hilang dari snapshot: hapus dari memori saja (tidak menulis). Muncul lagi dengan nilai sama (snapshot kosong sementara) -> tidak menulis (bandingkan ke baris terakhir DB).
6. Atribusi (D5): cari di `commands` kind `modify_sltp`, account sama, request.ticket = ticket/identifier, status sukses, `finished_at` dalam 10 dtk sebelum now, sl/tp cocok (toleransi setengah point bila tersedia, selain itu 1e-6 relatif) -> `tradedesk` atau `bot` (via `bot_of`) + client_id; selain itu `luar`. Baseline dari command open boleh diberi sumber yang sama.
7. Batas 500 baris per posisi (D6/P2): baris ke-501 dst menimpa baris terakhir; simpan penanda `compacted` agar UI bisa menulis "riwayat dipadatkan".
8. Pasang di `api.on_event` untuk `t == "positions"` (setelah snapshot); bungkus try/except + log agar kegagalan tracker tidak memutus broadcast.
9. Tes pytest: baseline exact/tidak, ubah SL saja/TP saja/keduanya, 0->NULL, 1000 event tanpa perubahan = 0 tulis (F3), restart beda/sama, hilang lalu muncul sama, batas 500, atribusi tradedesk/bot/luar, identifier != ticket, hapus akun, exception tracker tidak memutus event.

## Kriteria selesai
- [ ] `backend/.venv/Scripts/python -m pytest -q` lulus
- [ ] Semua butir Langkah 9 punya tes
- [ ] Commit + `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)
Selesai. `pytest -q` penuh: 1080 lulus (17 tes baru di `tests/test_sltp.py`, tiap butir Langkah 9 punya tes).
- `sltp.py` baru: `SltpTracker` + `command_lookup_from_db` (baca `commands` kind `modify_sltp` sukses FILLED/PLACED/DONE, `bot_of` dari `JournalStore`). Tabel `journal_sltp` (+ kolom `compacted`) dan indeksnya ada di `SCHEMA` `journal.py` (CREATE IF NOT EXISTS = migrasi idempoten); `delete_for_account` ikut menghapus.
- `worker._position` + `fake_mt5` membawa `identifier` (fallback ticket). `api.on_sup_event` memanggil tracker untuk `positions` dalam try/except + log.
- Catatan keputusan kecil: toleransi atribusi memakai relatif 1e-6 (snapshot posisi tidak membawa `point`); baseline dari command open tidak diberi sumber khusus (opsional di langkah 6, tidak dibangun). Baris "terdeteksi saat start" juga muncul bila posisi hilang dari memori lalu muncul dengan nilai berbeda dari baris DB terakhir.
- Tidak menyentuh `orders.py`, jalur order, kunci real, atau frontend. Tanpa order real.

## Review (diisi perancang)

**Review Opus (2026-11-16): LULUS dengan perbaikan kecil.**
- Diperbaiki Opus: perubahan yang terpantau langsung kini `exact=1` (sebelumnya 0, sehingga UI akan menandai semua perubahan "waktu tidak pasti"); `exact=0` hanya untuk baseline terlambat dan "terdeteksi saat start". Tes diperbarui.
- Diperbaiki Opus: baris `delete_for_account` yang tergabung satu baris dirapikan.
- Catatan (tidak diubah): posisi yang hilang sementara dari snapshot lalu muncul dengan nilai berbeda dilabeli "terdeteksi saat start" (exact=0). Itu aman tetapi labelnya kurang tepat; jarang terjadi.
- Atribusi memakai toleransi relatif 1e-6, bukan setengah point. Cukup untuk nilai yang dikirim panel.
