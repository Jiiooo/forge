# Tugas: T13C-2 Manajer layout (menu, simpan/ganti nama/hapus, konflik)

Status: SELESAI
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
- [x] `npm test` dan `npm run build` lulus; tes lama tidak diubah agar lulus
- [x] `pytest -q` tetap lulus
- [x] Uji manual di server uji terpisah (`TRADEDESK_DB=<scratchpad>`, password uji sendiri, port lain, tanpa order): buat 2 layout, ganti, ganti nama, hapus, konflik dengan dua tab. Screenshot di laporan.
- [x] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Endpoint T13C-1 kurang dan perlu mengubah backend
- Rencana bertentangan dengan kode

## Laporan (diisi pelaksana)

**Ringkasan.** `useLayout` diperluas (`layouts`, `dirty`, `switchTo`, `saveAs`, `rename`, `remove`, `saveNow`, `overwrite`, `reloadFromServer`; autosave hormat flag `doc.autosave`, `save(force)` untuk Ctrl+S). Komponen baru `frontend/src/layout/LayoutMenu.tsx` (menu, dialog nama, ConfirmDialog ganti/hapus, `LayoutConflictBanner`), dipasang di `Topbar` (prop `layoutMenu`) dan `App.tsx` (Ctrl+S, banner, default via `defaultLayoutId`). CSS di akhir `App.css`; di < 768 px menu menjadi sheet bawah. Backend tidak diubah.

**Keputusan.** Event `layouts_changed` untuk layout aktif saat ada perubahan lokal tertunda → banner (tidak menimpa); tanpa perubahan → muat diam-diam (sudah ada). Rename memakai flag `saving` agar event WS miliknya sendiri tidak dianggap konflik.

**Tes.** Vitest 74 file / 728 tes lulus (`layout/layoutManager.test.tsx`: 11 tes baru), `npm run build` lulus, `pytest -q` selesai exit 0. Tes lama tidak diubah.

**Uji manual** (server uji port 8783, DB/akun/password uji di scratchpad, akun palsu, tanpa order): Simpan sebagai "Scalping" (aktif berpindah, 2 layout di server) → autosave dimatikan: titik warn muncul, tidak ada PUT → ubah dari "perangkat lain" (PUT lewat JS) → banner "Layout diubah di perangkat lain" + Muat ulang/Timpa → Timpa menulis versi baru, banner hilang → Ganti nama "Swing" → Hapus layout aktif: pindah ke "Utama"; dengan 1 layout, "Hapus…" nonaktif. Screenshot menu: `C:\Users\HP\.claude\projects\D--Project-Program-trading-app\ce2f4631-3f54-4487-b8fb-c283616efae9\tool-results\mcp-Claude_Browser-blob-1794475766077-ceg3ac.jpg`. Temuan: menu sempat tertutup toolbar gambar di kiri; diperbaiki (left ≥ 48 px).

**Belum teruji:** sheet bawah di HP fisik; dua tab nyata (konflik disimulasikan lewat PUT dari JS); batas 50 layout hanya lewat logika tombol. Perubahan TF di akun palsu tanpa slot.account tidak masuk `slots[0].tf` (perilaku lama, bukan dari tugas ini).

## Review (Opus, 2026-11-12)
LULUS. Commit 451cc52 hanya frontend layout/topbar/App; backend dan kode trading tidak tersentuh. Tes manajer layout (duplikat, hapus, autosave mati + Ctrl+S, 409 Timpa/Muat ulang) ada. Vitest 728 + build lulus menurut laporan. Uji HP fisik (bottom sheet) masuk T13-QA.
