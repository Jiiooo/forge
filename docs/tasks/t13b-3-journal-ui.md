# Tugas: T13B-3 Halaman Jurnal (UI) + lampiran dari snapshot

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Halaman **Jurnal** di aplikasi (PC dan HP) yang memakai API T13B-1/B2: filter, strip ringkasan, kurva equity, kelompok, tabel trade, detail trade (catatan, tag, lampiran, "Buka di chart"), ekspor CSV, status sinkron, dan item "Lampirkan ke trade…" di menu Snapshot. Hanya baca MT5; tidak ada tombol order di halaman ini.

Acuan: `docs/designs/tahap-10-plan.md` D10-12, G10-5 (keadaan), G10-6 (hierarki), G10-7 (HP), G10-9 (lampiran), `DESIGN.md` (token, `Button`, `Modal`, ikon lucide, bottom sheet T9). API: `GET /api/journal/trades|stats|export.csv|sync`, `PUT /api/journal/notes/...`, `POST/GET/DELETE /api/journal/files...`, `POST /api/journal/sync/{account}` (lihat `backend/tradedesk/api.py`, laporan `docs/tasks/t13b-1-*.md` dan `t13b-2-*.md`). Kunci trade = `(account_id, position_id, seq)`.

## Lingkup
- Boleh diubah/dibuat: `frontend/src/journal/*` (baru), `api.ts` (klien jurnal), `App.tsx`/`Topbar`/menu ⚙/`MobileNav` (pintu masuk), menu Snapshot (item lampirkan), CSS, tes. Backend hanya bila ditemukan bug kecil di API jurnal; selain itu lapor dulu (boleh: menambahkan `journal_synced` ke `TRADE_EVENTS` agar UI memuat ulang, catatan dari review T13B-1).
- TIDAK boleh disentuh: panel order, `validate.ts`, `realKeys.ts`, jalur kirim order, bulk, bot.

## Langkah
1. Pintu masuk: tombol/ikon "Jurnal" di topbar atau menu ⚙, dan item di `MobileNav` HP. Halaman/overlay penuh dengan tombol kembali ke chart.
2. Filter satu baris (G10-6): akun (multi, default semua), periode (7 hari, 30 hari, bulan ini, tahun ini, kustom), simbol, sumber (manual/bot/lain), tag. Disimpan per perangkat (localStorage, try/catch). `tz` dari `Intl.DateTimeFormat().resolvedOptions().timeZone`.
3. Strip ringkasan 6 angka `--fs-lg` tabular (Net, Win rate, PF, Avg R, Expectancy, Max DD), **bukan** kartu bertumpuk; net memakai `--up`/`--down`. Mata uang campuran → satu strip per mata uang. PF null → "—". Avg R menyebut "dari N trade ber-R".
4. Kurva equity SVG selebar penuh 200 px (HP 140 px), tanpa pustaka baru.
5. Tab kelompok Simbol / Jam / Hari / Sesi: tabel + batang sederhana; definisi sesi UTC ditampilkan kecil di tab Sesi.
6. Tabel trade (halaman 200, muat lagi via `cursor`; virtual scroll bila sederhana, bila tidak cukup "Muat lagi"). Kolom: waktu tutup, akun, simbol, sisi, volume, net, R ("—" + tooltip "Tanpa SL awal"), sumber, tag. HP: daftar baris 2 tingkat (simbol+net / waktu+R).
7. Detail trade (panel samping di PC, bottom sheet penuh di HP): catatan (simpan dengan versi; 409 → pesan "diubah di perangkat lain" + muat ulang), tag sebagai chip + saran dari tag yang ada, lampiran (thumbnail 96×64 `object-fit: cover`, klik → `Modal` ukuran penuh; unggah dengan progres dan galat "Maks 2 MB"/"bukan PNG/JPEG"/"maks 5"; hapus dengan konfirmasi), tombol "Buka di chart" (set slot aktif ke akun+simbol trade lalu scroll ke waktu buka; tidak mengubah apa pun selain chart).
8. Keadaan (G10-5): kosong "Belum ada trade tertutup di periode ini" + tombol "Ubah periode"; sinkron pertama → bar progres per akun dari `GET /api/journal/sync` (statistik yang ada tetap tampil); galat sinkron → banner `--warn` + "Coba lagi" (POST sync; 429 → pesan tunggu); akun mati → chip abu "terakhir sinkron HH:MM".
9. Ekspor CSV mengikuti filter (unduh lewat link ke endpoint).
10. Menu Snapshot di chart: item "Lampirkan ke trade…" → pilih dari trade terbuka/terakhir simbol+akun slot aktif → unggah PNG snapshot ke trade itu.
11. Tes Vitest:
    - Filter membentuk query yang benar (accounts, from/to, tz, source, tag).
    - Strip: PF null "—", mata uang campuran menghasilkan 2 strip, net bertanda warna.
    - Keadaan kosong, progres sinkron, banner galat + Coba lagi.
    - Catatan 409 menampilkan pesan dan tidak menimpa.
    - Unggah: galat 413/415/409 tampil sebagai pesan.
    - "Buka di chart" mengubah akun+simbol slot aktif, tidak memanggil API order.
    - Halaman Jurnal tidak me-render komponen order.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus; tes lama tidak diubah agar lulus
- [ ] `pytest -q` tetap lulus (`test_push.py::test_gone_deletes_other_errors_keep` kadang gagal acak)
- [ ] Uji manual di server uji terpisah (`TRADEDESK_DB=<scratchpad>`, password uji sendiri, port lain, **tanpa order**; isi `journal_deals`/`journal_trades` dengan data contoh langsung ke DB uji bila tidak ada MT5): halaman tampil di PC dan lebar HP (375 px), unggah lampiran, catatan, ekspor CSV. Screenshot di Laporan.
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- API jurnal kurang/bug besar dan perlu perubahan backend selain catatan di Lingkup
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

Selesai (Sonnet). `npm test`: 751 lulus (16 tes baru di `frontend/src/journal/journal.test.tsx`), `npm run build` lulus, `pytest -q`: 1022 lulus. Tes lama tidak diubah.

**Dibuat/diubah**
- `frontend/src/journal/`: `JournalPage.tsx` (overlay penuh: filter satu baris, strip ringkasan per mata uang, kurva equity SVG 200/140 px, tab Simbol/Jam/Hari/Sesi, tabel trade PC + daftar 2 tingkat HP, "Muat lagi" via cursor, keadaan kosong/progres sinkron/banner galat+Coba lagi/chip akun mati), `TradeDetail.tsx` (catatan versi optimistis + 409, tag + saran, lampiran thumbnail/modal/unggah berprogres/hapus konfirmasi, "Buka di chart"; panel samping PC, layar penuh HP), `Summary.tsx`, `AttachDialog.tsx`, `filters.ts` (localStorage), `format.ts`, `openChart.ts`, `journal.css`.
- `api.ts`: `api.journal.*`, `journalQuery`, unggah XHR berprogres, `live.onJournalSynced`. Backend: hanya `journal_synced` ditambahkan ke `TRADE_EVENTS` (`api.py`), sesuai izin.
- Pintu masuk: tombol "Jurnal" di topbar (`Topbar`), item "Jurnal" di `MobileNav`. Menu Snapshot: item "Lampirkan ke trade…" (`SnapshotMenu` → `AttachDialog`, trade akun+simbol slot aktif, maks 20 terbaru).
- "Buka di chart": `openInChartPrefs` (akun + simbol slot aktif), lalu `chart.scrollToTimestamp(open_ms)` ~0,8 dtk setelah chart siap (upaya terbaik). Tidak menyentuh order/posisi.

**Bug lama di luar lingkup, diperbaiki (perlu diketahui)**: `App.tsx` di HEAD (sebelum tugas ini) menampilkan layar KOSONG dengan React error #310: dua `useEffect` (sinkron grid/crosshair/simbol) berada setelah `return` awal `if (!accounts || !prefs)`, jadi jumlah hook berubah antar-render. Terbukti dengan build HEAD murni di server uji. Dua efek itu dipindah ke atas return awal (perilaku sama). Tanpa ini halaman tidak bisa diuji. Mohon dicek di T13-QA.

**Keputusan kecil**: tabel memakai "Muat lagi" (bukan virtual scroll). Filter akun = deretan chip (multi). Kelompok (Simbol/Jam/Hari/Sesi) menampilkan mata uang pertama bila campuran (ada catatan di UI); strip dan kurva per mata uang. Saran tag diambil dari tag trade yang sudah dimuat.

**Uji manual** (server uji `TRADEDESK_DB` terpisah di scratchpad, port 8791, password uji sendiri, 60 trade contoh disuntik ke DB uji, tanpa MT5/order): halaman tampil di PC dan 375 px (tanpa scroll horizontal); catatan tersimpan (versi), unggah PNG 1 lampiran tampil sebagai thumbnail, ekspor CSV 200 (61 baris, `attachment; jurnal.csv`), bottom sheet HP, chip "terakhir sinkron" untuk akun mati. Screenshot diambil di sesi (PC: strip+kurva+tabel+detail; HP: daftar dan sheet). Belum diuji: uji HP fisik, dan "Lampirkan ke trade…" dari chart hidup (butuh terminal MT5; hanya diuji lewat tes unit sisi API) → T13-QA.

## Review (Opus, 2026-11-16)
LULUS. Commit 65fcce3: backend hanya menambah `journal_synced` ke `TRADE_EVENTS` (diizinkan di Lingkup). Panel order, validasi, jalur kirim tidak tersentuh; `frontend/src/journal` tidak memakai `createCommand`/`OrderPanel`. Vitest 751, pytest 1022, build lulus; uji manual PC + 375 px lulus menurut laporan. Masuk T13-QA: "Lampirkan ke trade…" dari chart live, uji HP fisik, sinkron jurnal terhadap MT5 demo nyata.
