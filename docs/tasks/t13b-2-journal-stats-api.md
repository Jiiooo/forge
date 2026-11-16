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

Selesai (Sonnet). `pytest -q`: 1022 lulus (16 tes baru di `tests/test_journal_stats.py`). `npm test`: 75 file lulus.

**Dibuat/diubah**
- `backend/tradedesk/journal_stats.py` (baru, murni): ringkasan, kurva equity, max DD uang+%, kelompok simbol/jam/hari/sesi, per mata uang.
- `journal.py`: tabel `journal_notes` & `journal_files` (kunci dengan `seq`), filter SQL bersama, `list_trades` (halaman 200, cursor = offset), `put_note` (versi optimistis, `NoteConflict`), CRUD lampiran, `delete_for_account` kini juga hapus catatan/lampiran + file di disk setelah DB.
- `api.py`: `GET /api/journal/trades|stats|export.csv`, `PUT /api/journal/notes/{acc}/{pos}?seq=`, `GET|POST /api/journal/files/{acc}/{pos}`, `GET|DELETE /api/journal/files/{id}`.
- `backup.py`: `make_backup` mencerminkan `journal-files/` ke `<backup>/journal-files/` (ikut hapus yang sudah hilang di sumber); `restore` menyalin balik file yang belum ada.
- `pyproject.toml`: tambah `tzdata` (win32). Windows tidak punya basis zona IANA; tanpa ini `tz=Asia/Jakarta` gagal. Sudah dipasang di venv. **Di laptop lain jalankan `pip install -e .` ulang.**

**Keputusan kecil**
- Unggah lampiran = badan mentah (bukan JSON); CSRF khusus: header `X-TradeDesk` + `Content-Type` image/png|jpeg. Isi tetap dicek magic bytes (415), >2 MB → 413 (Content-Length dicek dulu, lalu aliran dipotong), ke-6 → 409.
- Saldo awal = Σ deal BALANCE (type 2) sampai open trade pertama yang terhitung per akun; tanpa deal itu = 0 (DD% pakai puncak kumulatif).
- Mata uang dari snapshot akun (`currency`); belum ada snapshot → kunci `""`.
- Versi catatan di body JSON (`version`, kosong = baris baru), seperti layouts. CSV memakai BOM UTF-8 + CRLF; hanya sel teks yang diberi awalan `'`.
- Trade open tampil di daftar/CSV, tidak masuk statistik. Filter periode atas `COALESCE(close_ms, open_ms)`.
- Tidak ada panggilan MT5 baru, jalur order tidak disentuh.

## Review (Opus, 2026-11-16)
LULUS. Commit d3894d5 tidak menyentuh jalur order, worker, atau frontend. Unggahan: batas 2 MB dicek dari Content-Length dan saat streaming, isi dicek magic bytes (415), maks 5 (409), id file divalidasi regex 32 hex, header nosniff. CSV memakai nosniff + attachment. Tes angka tetap, tz, sesi tumpang tindih, mata uang campuran, auth, hapus akun, backup ada. Catatan: dependensi baru `tzdata` (Windows) di `pyproject.toml`; panduan instalasi laptop baru perlu menyebut `pip install -e .` ulang saat update (masuk pembaruan dokumen T13-QA).
