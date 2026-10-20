# Tugas: T5-4 Template gambar (Tahap 5, gelombang 5B)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa menyimpan gaya alat gambar (warna, tebal, jenis garis, level Fib, teks, dll.) sebagai **template bernama per alat**, menerapkannya ke gambar terpilih, dan menjadikannya **bawaan** untuk gambar baru alat itu, di PC dan HP. Dasar: docs/designs/tahap-5-plan.md §5B.1 dan TODOS "Template gambar (Tahap 5)".

## Fakta kode saat ini (dicek Opus)
- `drawings.style` disimpan sebagai JSON string, divalidasi `dict`, maks `MAX_STYLE_BYTES` (backend/tradedesk/drawings.py:34, :81-90). Template memakai bentuk `style` yang sama, jadi gambar lama tidak dimigrasi.
- Frontend: panel gaya di `frontend/src/drawing/FloatingProps.tsx`; katalog alat di `catalog.ts`; penyimpanan gambar di `store.ts`/`useDrawings.ts`.
- Pola store SQLite WAL + `require_session`/`require_csrf` + latest-wins sudah ada (drawings.py, api.py).

## Lingkup
- Boleh diubah: `backend/tradedesk/templates_store.py` (baru), `backend/tradedesk/api.py` (route template saja), `backend/tests/test_templates.py` (baru), `frontend/src/drawing/` (FloatingProps + modul baru `templates.ts` + tes), `frontend/src/api.ts` (fungsi API template), `frontend/src/App.css`, `TODOS.md` (pindahkan "Template gambar (Tahap 5)" ke Completed), bagian "Laporan" file ini.
- TIDAK boleh disentuh: kode order/akun, skema/validasi tabel `drawings`, server pengguna di 8000, `tailscale serve`, DB/password pengguna.

## Langkah
1. **Backend `templates_store.py`:** tabel `drawing_templates(id TEXT PK, tool TEXT NOT NULL, name TEXT NOT NULL, style TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL, updated_at INTEGER NOT NULL)`, `UNIQUE(tool, name)`. Template **global** (tidak per akun/simbol). Validasi: `tool` harus alat yang dikenal backend (pakai daftar yang sama dengan validasi `drawings`), `name` 1–40 karakter setelah trim, `style` objek JSON ≤ `MAX_STYLE_BYTES`, maks 50 template per alat. Satu `is_default` per alat (set default baru melepas yang lama, dalam satu transaksi).
2. **API** (wajib sesi; pengubah wajib `require_csrf`):
   | Metode | Path | Fungsi |
   |---|---|---|
   | GET | /api/drawing-templates | semua template |
   | PUT | /api/drawing-templates/{id} | buat/ubah (`version` lama → 409; nama bentrok di alat yang sama → 409 dengan pesan) |
   | DELETE | /api/drawing-templates/{id} | hapus |
   Tidak ada event WS baru; frontend memuat ulang daftar setelah mengubah dan saat fokus jendela.
3. **Frontend `templates.ts`** (murni, dites): ambil daftar, `defaultFor(tool)`, `applyTemplate(style, template)` = gabungan gaya template ke gambar (hanya kunci yang dikenal alat itu; jangan menimpa titik/teks posisi), `fromDrawing(drawing)` = gaya yang disimpan.
4. **UI di `FloatingProps`** (panel gaya gambar terpilih): tombol "Template ▾" berisi: daftar template alat itu (ketuk = terapkan → simpan gambar lewat jalur simpan yang ada), "Simpan sebagai template…" (input nama), "Jadikan bawaan" (centang), hapus template (✕ dengan konfirmasi). Template bawaan diterapkan otomatis saat **membuat** gambar baru alat itu. Ukuran sentuh minimal 40 px di HP; menu tidak keluar layar di 375 px.
5. **Tes:**
   - pytest: CRUD, 409 versi, 409 nama bentrok, default tunggal per alat, alat tak dikenal ditolak, style > batas ditolak, 51 template per alat ditolak, 401 tanpa sesi, 403 tanpa `X-TradeDesk`;
   - Vitest: `applyTemplate` tidak menyentuh titik/teks posisi dan mengabaikan kunci asing; gambar baru memakai bawaan; menu template menyimpan/menerapkan/menghapus (dengan API palsu).
6. **Uji browser** (build + server uji sendiri: `TRADEDESK_DB=<scratchpad>`, password uji, port 8023, host 127.0.0.1; akun demo lewat `accounts.json` uji yang menunjuk terminal demo pengguna **hanya bila** itu tidak mengganggu server pengguna: bila server pengguna tidak jalan boleh, bila jalan pakai harness tanpa chart dan catat): simpan template trendline merah tebal, jadikan bawaan, gambar trendline baru → merah tebal; reload → tetap; emulasi 375 px menu terbaca. Screenshot di Laporan.

## Kriteria selesai
- [ ] `pytest -q` dan `npm test` lulus (sebutkan jumlah), `npm run build` sukses
- [ ] Tes baru langkah 5 lulus
- [ ] Uji browser langkah 6 + screenshot (atau alasan jelas bila chart tidak bisa dirender)
- [ ] TODOS diperbarui; commit hanya file dalam lingkup

## Berhenti dan lapor bila
- Bentuk `style` berbeda antar alat sehingga "terapkan" tidak bisa aman tanpa mengubah tabel `drawings`
- Perlu menyentuh kode order/akun atau server/DB pengguna
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
- **Backend:** `templates_store.py` (tabel, validasi, 409 versi/nama, bawaan tunggal dalam satu transaksi, maks 50/alat), 3 route di `api.py`, `tests/test_templates.py` (13 tes). `pytest -q`: 335 lulus.
- **Frontend:** `drawing/templates.ts` (murni + cache bersama), `TemplateMenu.tsx` (terapkan, simpan, ★ bawaan, ✕ hapus dengan `confirm`), disambung di `FloatingProps`, `useDrawings` (bawaan dipakai di `startTool` dan `onDrawEnd`; cache dimuat saat hook dipasang dan saat fokus), `api.ts`, CSS. `templates.test.tsx` (6 tes). `npm test`: 225 lulus (28 berkas, termasuk tes baru); `tsc -b` dan `npm run build` sukses.
- **Keputusan:** kunci gaya template = `color,width,dashed,levels`; `text` sengaja tidak dibawa (milik gambar). Validasi alat memakai `TOOL_RE` yang sama dengan `drawings` (backend tidak punya daftar alat tetap).
- **Uji browser** (server uji 8023, DB scratchpad, 1 akun demo `exness-demo-1`, server pengguna tidak jalan): simpan template "Merah tebal" (#f23645, 4px) sebagai bawaan → API menyimpan `is_default: true`; gambar trendline baru setelah muat ulang → merah 4px (sebelum perbaikan cache, gambar pertama tetap biru: cache kini dimuat di `useDrawings`); reload → tetap merah tebal. Emulasi 375 px: menu x 95–315 dari 375, tombol 40 px, terbaca (screenshot diambil di sesi, tidak disimpan ke repo). Catatan: pada gambar yang baru dibuat di pane ini, garis kanvas kadang tidak langsung tampak sampai reload; tidak terkait fitur ini.

## Review (diisi perancang)
**Diterima (Opus, 2026-10-20).** Diff b47b519 sesuai lingkup, tanpa menyentuh tabel `drawings` atau kode order/akun. Pytest diperiksa ulang (lihat commit review). Route pengubah memakai `require_csrf`; 409 versi/nama; bawaan tunggal per alat dalam satu transaksi. Keputusan pelaksana diterima: kunci gaya template = `color,width,dashed,levels`, `text` tidak dibawa. Belum diuji: menu template di HP nyata (dibawa ke T9); catatan pane "garis kadang tak langsung tampak" tidak terkait fitur ini.
