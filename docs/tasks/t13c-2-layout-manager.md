# Tugas: T13C-2 Manajer layout (menu, simpan/ganti nama/hapus, konflik)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Pengguna bisa mengelola layout bernama dari topbar: pilih, simpan, simpan sebagai, ganti nama, jadikan default, autosave on/off, hapus. Konflik versi (409) dan perubahan dari perangkat lain tampil sebagai banner, bukan timpa diam-diam.

Acuan: `docs/designs/tahap-10-plan.md` D10-1..D10-5, E10-3, E10-4, G10-3 (`Ctrl+S`), G10-8. Backend `/api/layouts` dan `useLayout` sudah ada dari T13C-1 (`backend/tradedesk/layouts.py`, `frontend/src/layout/useLayout.ts`).

## Lingkup
- Boleh diubah: `frontend/src/layout/*`, `Topbar.tsx`, `App.tsx` (pemasangan), `api.ts` (bila klien layout belum lengkap), CSS, tes. Backend hanya bila endpoint T13C-1 ternyata kurang (lapor dulu sebelum mengubah).
- TIDAK boleh disentuh: order, `validate.ts`, `realKeys.ts`, bulk, bot, gambar.

## Langkah
1. `LayoutMenu` di zona kiri topbar: tombol `NamaLayout ▾` (dipotong 24 karakter + ellipsis + `title`), titik 6 px `--warn` bila ada perubahan belum disimpan (autosave mati). Menu: daftar layout (★ default, ✓ aktif), lalu Simpan (Ctrl+S), Simpan sebagai…, Ganti nama…, Jadikan default, Autosave ✓, Hapus…. Di HP (< 768 px) menu menjadi bottom sheet (pakai pola bottom sheet T9).
2. Pilih layout: ganti layout aktif per perangkat (localStorage, E10-3; tidak menulis server). Bila ada perubahan belum tersimpan (autosave mati), tanya dulu lewat `ConfirmDialog`.
3. Simpan sebagai: POST nama baru (1..60 karakter, 409 nama dipakai → pesan di dialog), lalu jadikan aktif. Ganti nama: PUT `{name, version}`. Jadikan default: `defaultLayoutId` di ui settings. Hapus: `ConfirmDialog`; layout terakhir tidak bisa dihapus (tombol nonaktif + tooltip, 422 dari server tetap ditangani); bila yang dihapus aktif, pindah ke default/pertama. Batas 50 layout: tombol Simpan sebagai nonaktif dengan alasan.
4. Autosave: flag `autosave` di `LayoutDoc` (default true). Mati → perubahan hanya di memori + titik warn; `Ctrl+S`/Simpan menulis PUT. `Ctrl+S` mencegah dialog simpan browser.
5. Konflik: 409 saat simpan → banner (pola banner yang ada, bukan modal): "Layout diubah di perangkat lain" + "Muat ulang" / "Timpa". Timpa = PUT ulang dengan versi `current`. Event WS `layouts_changed` untuk layout aktif saat tidak ada perubahan lokal tertunda → muat versi baru diam-diam; bila ada → banner yang sama.
6. Tes Vitest:
   - Simpan sebagai dengan nama duplikat menampilkan galat, tidak mengganti layout aktif.
   - Hapus layout aktif berpindah ke default; hapus layout terakhir tidak mungkin.
   - Autosave mati: perubahan slot tidak memicu PUT; `Ctrl+S` memicu tepat satu PUT.
   - 409 → banner; Timpa mengirim PUT dengan versi terbaru; Muat ulang memakai doc server.
   - Ganti layout aktif tidak memicu PUT.
   - Nama panjang dipotong dengan `title` penuh.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus; tes lama tidak diubah agar lulus
- [ ] `pytest -q` tetap lulus
- [ ] Uji manual di server uji terpisah (`TRADEDESK_DB=<scratchpad>`, password uji sendiri, port lain, tanpa order): buat 2 layout, ganti, ganti nama, hapus, konflik dengan dua tab. Screenshot di laporan.
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Endpoint T13C-1 kurang dan perlu mengubah backend
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)
