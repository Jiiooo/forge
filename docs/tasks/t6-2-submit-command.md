# Tugas: T6-2 ekstraksi `submit_command` (jalur order bersama untuk bot)

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Semua pengaman order di `POST /api/commands` (api.py `create_command`, ±baris 683–713) pindah ke satu fungsi `submit_command(...)` di dalam `create_app`. Fungsi ini disimpan di `st["submit_command"]` agar bot (T6-3) memakai jalur yang persis sama. **Perilaku HTTP tidak berubah sama sekali.** Acuan: docs/designs/tahap-6-plan.md A2, Q1, T6-2, tes CRITICAL regresi di Section 3.

## Lingkup
- File yang boleh diubah: `backend/tradedesk/api.py` (hanya `create_command` dan fungsi baru + kelas exception kecil bila perlu), `backend/tests/test_submit_command.py` (baru), bagian "Laporan" file ini.
- File yang TIDAK boleh disentuh: `orders.py`, `supervisor.py`, `worker.py`, `mt5gw.py`, `backend/tests/test_trade_api.py` dan tes lama lain (**tidak boleh diubah satu baris pun**), frontend, skrip .ps1.
- Kode order: jalankan `/careful` sebelum mengedit. Jangan menjalankan server terhadap DB pengguna atau mengirim order ke terminal nyata; semua uji lewat `fake_mt5`.

## Langkah
1. Baca `create_command` dan helper di sekitarnya (`account`, `trade_settings`, `clean_request`, `fresh_symbol_info`, `validate`, `on_sup_event`, `sup.trade_block_reason`, `sup.submit`).
2. Buat `async def submit_command(account_id: str, client_id: str, kind: str, request: dict) -> tuple[dict, bool]` dengan urutan langkah **identik** dengan sekarang: cek akun → trade_settings → clean_request → idempoten/409 berdasarkan client_id → `trade_block_reason` → `fresh_symbol_info` → `validate` (+ max_lot) → `store.create` → bila created: `sup.submit` + `on_sup_event`. Hasil: `(row, created)`.
3. Error bertipe, bukan HTTPException, di dalam fungsi: mis. `class CommandRejected(Exception)` dengan atribut `status` (403/404/409/422) dan pesan, atau pakai ulang `ValidationError`/`ConflictError` yang sudah ada. Handler HTTP memetakan ke `HTTPException` dengan **kode dan pesan sama** seperti sekarang (termasuk 404 akun tidak dikenal dari `account()` dan 422 dari `clean_request`).
4. `create_command` menjadi pembungkus tipis: ambil field dari body (konversi `str(...)` seperti sekarang), panggil `submit_command`, kembalikan `{"command": row, "created": created}`.
5. `st["submit_command"] = submit_command`.
6. `test_submit_command.py` (fake_mt5, pola fixture dari test_trade_api.py): memanggil `st["submit_command"]` langsung (lewat app state / akses yang sudah dipakai tes lain; jangan menambah seam produksi baru selain `st`) untuk: sukses + perintah tersimpan dan diserahkan ke worker; akun non-demo → exception status 403, **0 perintah tersimpan**; akun tidak siap → 403; validasi gagal (lot > max_lot) → 422, 0 tersimpan; client_id sama isi sama → `created=False`; client_id sama isi beda → 409; akun tidak dikenal → 404.

## Kriteria selesai
- [ ] `backend/.venv/Scripts/python -m pytest -q` lulus; jumlah tes sebelum (403) dan sesudah dicatat
- [ ] `git diff` menunjukkan **tidak ada perubahan** di `backend/tests/test_trade_api.py` maupun tes lama lain
- [ ] `npm test` lulus (tanpa perubahan frontend, cukup konfirmasi)
- [ ] Laporan memuat ringkasan diff `create_command` sebelum/sesudah
- [ ] Commit hanya file di lingkup, pesan jelas, diakhiri baris Co-Authored-By sesuai pengingat sistem

## Berhenti dan lapor bila
- Ekstraksi butuh perubahan perilaku HTTP (kode status, pesan, urutan cek) atau perubahan tes lama
- Rencana tidak cocok dengan kode
- Butuh keputusan pengguna atau menyentuh order/akun di luar lingkup

## Laporan (diisi pelaksana)
- Hasil: pytest 403 → 410 lulus (+7 tes baru di `test_submit_command.py`); `npm test` 246 lulus (frontend tak diubah). Tes lama tidak diubah (`git diff` hanya `api.py`).
- Diff `create_command`: SEBELUM = seluruh logika (account → trade_settings → clean_request → idempoten/409 → trade_block_reason → fresh_symbol_info → validate+store.create → sup.submit + on_sup_event) inline di handler. SESUDAH = logika itu dipindah apa adanya (urutan identik) ke `_submit_command`; `submit_command(account_id, client_id, kind, request) -> (row, created)` membungkusnya dan menerjemahkan `HTTPException` helper (404/422/403/409/503) menjadi `CommandRejected(status, message)`. Handler HTTP kini hanya `str(...)` field body, memanggil `submit_command`, memetakan `CommandRejected` kembali ke `HTTPException(status, message)` (kode dan pesan sama), lalu mengembalikan `{"command", "created"}`.
- `st["submit_command"]` terpasang; juga `app.state.submit_command` (pola sama dengan `app.state.alerts/sup`) karena `st` lokal dalam `create_app` dan tidak terjangkau tes.
- Catatan: `client_id` harus 8 karakter [a-z0-9] (validasi store, tak berubah). Tes memanggil lewat `client.portal.call` agar jalan di event loop app.
- Tak ada perubahan perilaku HTTP, tak ada keputusan pengguna tertunda.

## Review (diisi perancang)
Opus, 2026-10-20: **DITERIMA.** Diff e2b7b84 dibaca baris per baris: urutan pengaman identik, handler HTTP hanya membungkus, tes lama tidak berubah, pytest 410 lulus (diulang sendiri). `HTTPException` dari helper diterjemahkan ke `CommandRejected` dengan kode + pesan sama.
Catatan:
1. (kosmetik, perbaiki di T6-3) baris kondisi 409 kehilangan `\` lanjutan baris dan menjadi satu baris dengan spasi panjang; sah secara Python, tapi kembalikan ke dua baris.
2. **Penting untuk T6-3:** `client_id` wajib 8 karakter `[a-z0-9]` (validasi CommandStore). Rencana 6B.2 `bot-<id>-<uuid8>` tidak bisa dipakai. T6-3 memakai `client_id` acak 8 karakter biasa dan mencatat kepemilikan di tabel `bot_commands(client_id PK, bot_id)`; posisi bot dikenali lewat tabel itu.
