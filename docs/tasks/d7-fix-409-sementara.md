# Tugas: Perbaikan D7, 409 sementara membuang antrian simpan gambar

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Setelah server restart, perubahan gambar yang tertunda tidak boleh hilang. Saat ini `PUT /api/drawings/{id}` menjawab **409** "Menunggu jam server broker terdeteksi" sebelum offset jam broker terdeteksi (`backend/tradedesk/api.py:543`). Klien (`frontend/src/drawing/store.ts:146`) menganggap semua 409 sebagai konflik versi, sehingga item dibuang dari antrian. Temuan dari T6 (lihat `docs/designs/tahap-3-plan.md`, bagian "Hasil uji nyata Tahap 3").

## Keputusan (Opus)
Kondisi sementara memakai **503** dengan header `Retry-After: 2`, bukan 409. Klien tidak perlu diubah logikanya, karena 5xx sudah masuk jalur ulang D7 (2→5→15→60 dtk). 409 tetap khusus untuk konflik versi.

## Lingkup
- File yang boleh diubah:
  - `backend/tradedesk/api.py`: hanya cek `offset_known` pada endpoint gambar (PUT, dan DELETE/endpoint gambar lain bila memakai pesan yang sama; cari dengan grep `Menunggu jam server`).
  - `backend/tests/test_drawings.py`: tes di sekitar baris 168 diubah agar mengharapkan 503.
  - `frontend/src/drawing/store.ts`: hanya komentar baris 6 bila perlu diperjelas (409 = konflik versi, 5xx/503 = ulang).
  - `frontend/src/drawing/store.test.ts`: tambah tes.
  - file tugas ini (Laporan, Status).
- File yang TIDAK boleh disentuh: kode order/akun, worker, mt5gw, file lain di frontend.

## Langkah
1. Grep `Menunggu jam server` di `backend/`; ganti setiap kemunculan di endpoint gambar menjadi `HTTPException(503, ..., headers={"Retry-After": "2"})`. Pesan tetap sama. Bila ada pemakaian di luar endpoint gambar (mis. order), **jangan diubah**; catat di Laporan.
2. Perbarui tes backend: harapkan 503 dan header `Retry-After`.
3. Tambah tes Vitest di `store.test.ts`: api.put pertama melempar `ApiError` status 503, lalu berhasil. Pastikan item tetap di antrian (pending count > 0, `onConflict` tidak dipanggil), lalu setelah timer maju item tersimpan dan antrian kosong. Ikuti pola fake timer/api yang sudah ada di file itu.
4. Tambah tes pelengkap: 409 tetap memanggil `onConflict` dan membuang item (bila belum ada tes seperti ini).
5. Jalankan pytest dan `npm test`, lalu `npm run build`.
6. Commit dengan pesan jelas. Isi Laporan dan ubah Status menjadi SELESAI.

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus (≥ 221)
- [ ] Tes frontend: `npm test` lulus (≥ 134, ada tes 503 baru), `npm run build` OK
- [ ] `git grep -n "409, \"Menunggu jam"` di backend tidak lagi menemukan endpoint gambar
- [ ] `git diff --stat` hanya menyentuh file dalam Lingkup
- [ ] Commit dengan pesan jelas

## Tidak termasuk
Uji ulang nyata langkah 4 T6 (server mati → geser → nyalakan) dikerjakan terpisah setelah review Opus, bersama terminal demo.

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Klien ternyata memperlakukan 503 berbeda dari 5xx lain (mis. 503 memicu logout/reload)
- Butuh keputusan pengguna atau menyentuh order/akun di luar lingkup

## Laporan (diisi pelaksana)
- `api.py`: satu-satunya kemunculan "Menunggu jam server" (PUT gambar, baris 543) kini `HTTPException(503, ..., headers={"Retry-After": "2"})`. Tidak ada pemakaian di DELETE/order.
- Backend: tes `test_offset_unknown_blocks_saving` mengharapkan 503 + header Retry-After. pytest: 221 lulus.
- Frontend: komentar `store.ts` diperjelas; tes baru 503 (tetap di antrian, onConflict tidak dipanggil, lalu tersimpan setelah RETRY_MS[0]). Tes 409 sudah ada, tidak ditambah. Vitest: 134 lulus; `npm run build` OK.
- `api.ts` tidak memperlakukan 503 khusus (hanya 401), jadi tidak ada syarat berhenti yang terpenuhi.

## Review (diisi perancang)
- 2026-10-18 (Opus): 35c5e84 diterima. Diff sesuai lingkup (5 file), hanya api.py:543 yang diubah ke 503 + Retry-After. Saya jalankan ulang: pytest 221 lulus, Vitest 134 lulus. Masih terbuka: uji nyata ulang langkah 4 T6 (server mati, geser, nyalakan) bersama terminal demo.
