# Tugas: T13B-2 Statistik jurnal + API + CSV + catatan/lampiran (backend)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Backend lengkap untuk jurnal: statistik, daftar trade, ekspor CSV, catatan+tag, dan lampiran gambar. Belum ada UI (T13B-3).

Acuan: `docs/designs/tahap-10-plan.md` Fitur B D10-10 (lampiran), D10-11 (statistik), API, E10-6. Jawaban Q3: folder lampiran ikut backup harian. Q4: sesi Asia 00–08, London 07–16, NY 12–21 UTC, tumpang tindih dihitung di keduanya. Hasil T13B-1: `backend/tradedesk/journal.py` (`JournalStore`, `journal_trades` PK `(account_id, position_id, seq)`).

## Lingkup
- Boleh diubah/dibuat: `backend/tradedesk/journal_stats.py` (fungsi murni), `journal.py`, `api.py` (endpoint jurnal), `account_admin.py` (hapus catatan+file), `backup.py` (salin folder lampiran), tes.
- TIDAK boleh disentuh: jalur kirim order, bulk, bot, worker/MT5 (tugas ini tidak butuh panggilan MT5 baru), frontend.

## Langkah
1. `journal_stats.py` (murni, atas trade **closed** hasil filter): jumlah, win rate (net > 0), profit factor (∞ → null), rata-rata menang/kalah, rata-rata R & expectancy R (hanya trade ber-R, sertakan jumlahnya), expectancy uang, net total, kurva equity (kumulatif net per trade, urut close_ms) + max drawdown uang dan % (pakai saldo awal dari deal BALANCE bila ada). Kelompok: simbol, jam buka & hari dalam minggu di zona `tz` (IANA, `zoneinfo`; tz tidak valid → 422), sesi UTC (Q4). Mata uang campuran: semua angka uang dipisah per mata uang akun (ambil dari registri/spec akun), tidak dijumlahkan lintas mata uang.
2. Filter bersama: `accounts` (koma; kosong = semua), `from`/`to` (UTC ms, atas close_ms), `symbol`, `source` (`manual`|`bot`|`lain`), `tag`.
3. Endpoint (auth, sesuai tabel API rencana):
   - `GET /api/journal/trades?…&cursor=` halaman 200, urut close_ms/open_ms menurun, sertakan catatan, tag, dan jumlah lampiran.
   - `GET /api/journal/stats?…&tz=`
   - `GET /api/journal/export.csv?…` satu baris per trade, pemisah `;`, escape formula (sel diawali `= + - @` atau tab/CR diberi awalan `'`), `Content-Disposition` attachment.
   - `PUT /api/journal/notes/{account}/{position}?seq=` (CSRF, versi optimistis, 409 `{current}`): `note` ≤ 5000 char, `tags` maks 10 × 24 char, dinormalisasi (trim, unik tanpa beda huruf).
   - `POST /api/journal/files/{account}/{position}?seq=` (CSRF): hanya PNG/JPEG dicek **magic bytes**, maks 2 MB (tolak sebelum baca penuh bila Content-Length lebih), maks 5 per trade. Simpan `<folder db>/journal-files/<id>.png|jpg`, id acak. `GET /api/journal/files/{id}` (auth, `Content-Type` dari tabel, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`). `DELETE` (CSRF).
   - Trade yang dirujuk harus ada di `journal_trades` (404 bila tidak).
4. Tabel `journal_notes` dan `journal_files` (kunci menyertakan `seq`).
5. E10-6: hapus akun → hapus `journal_notes`/`journal_files` + file di disk **setelah** commit DB; gagal hapus file hanya di-log.
6. Backup (Q3): `backup now`/backup harian menyalin `journal-files/` ke folder backup yang sama; `restore` memulihkannya. Ikuti pola `backup.py` yang ada.
7. pytest:
   - Statistik dengan data tetap (angka dihitung tangan): win rate, PF (termasuk tanpa kalah → null), R hanya trade ber-R, max DD uang+%, kelompok jam dengan `tz=Asia/Jakarta`, sesi tumpang tindih terhitung di dua sesi, mata uang campuran terpisah.
   - Filter source/tag/symbol/periode.
   - CSV: escape formula, pemisah, filter.
   - Catatan: versi/409, batas tag.
   - Lampiran: tolak non-PNG/JPEG meski ekstensi benar, tolak > 2 MB, tolak ke-6, header nosniff, tanpa auth → 401, hapus akun menghapus file, backup menyertakan folder.

## Kriteria selesai
- [ ] `pytest -q` lulus (`test_push.py::test_gone_deletes_other_errors_keep` kadang gagal acak, bukan regresi)
- [ ] `npm test` tetap lulus
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Perlu panggilan MT5 baru atau menyentuh jalur order
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
