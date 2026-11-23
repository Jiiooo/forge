# Tugas: T17-QA Uji Tahap 17 + installer 0.18.0

Status: SIAP (pengguna setuju 2026-11-23)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Uji menyeluruh Tahap 17 (21 TF resmi, TF kustom di chart/replay/gambar/alert/bot) di server uji 8782, perbaiki bug kecil yang ditemukan, lalu bangun installer `Forge_0.18.0_x64-setup.exe`. Baca `docs/designs/tahap-17-plan.md` dan Laporan T17-1/2/3 di `docs/tasks/`.

## Butir uji (catat LULUS/GAGAL tiap butir di Laporan)
1. Pemilih TF: favorit, ▾ daftar bergrup, ☆, pintasan (`2` `h`, `4` `5` `m`), "Buat timeframe sendiri…" (pratinjau, pesan ramah di luar batas: M0, M1440, H24, D8, M60).
2. Chart M45, H5, M7, D2 tampil dan bergerak live; indikator MT5 dan timer candle jalan.
3. Multi-chart 2 chart dengan sinkron TF memakai TF kustom; layout tersimpan berisi TF kustom dimuat ulang benar.
4. Replay di M45 dan H4 (H4 kini sejajar jam broker); ganti TF saat replay.
5. Gambar dengan visibilitas hanya H5 tampil di H5, tidak di M7; gambar lama tetap seperti tersimpan.
6. Form alert (garis, indikator MT5) di browser dengan TF kustom: tampil benar, tersimpan, muncul di daftar alert.
7. Bot preview di M7 lewat UI.
8. Tampilan lebar HP (resize ke mobile): lembar TF dan form buat TF bisa dipakai.
9. Data lama: DB uji salinan struktur lama (layout/alert/bot TF lama) tetap sah.
10. Ukuran bundel frontend dibanding sebelum Tahap 17 (laporkan).
11. Bangun installer: naikkan versi ke 0.18.0 di `desktop/src-tauri/tauri.conf.json` dan `Cargo.toml`, jalankan `powershell -ExecutionPolicy Bypass -File desktop\build-bundle.ps1` (di latar belakang, lama). Pastikan `shared/timeframes.json` ikut dalam bundel. Jangan memasang installer ke laptop pengguna (Opus yang memasang).

## Lingkup larangan
Tanpa kode order, tanpa data/instalasi pengguna (`%APPDATA%\Forge`, `%LOCALAPPDATA%\Forge`), `D:\MT5` hanya baca/salin ke scratch, port 8000 tidak disentuh, jangan matikan proses yang bukan milik sesi ini. Uji di 8782 dengan DB uji dan akun demo. Matikan server dan terminal uji milik sendiri setelah selesai.

## Kriteria selesai
- [x] Butir 1-10 tercatat; bug yang ditemukan diperbaiki (dengan tes) atau dicatat di TODOS bila besar
- [x] pytest, Vitest, `tsc -b` lulus
- [x] Installer 0.18.0 terbangun (laporkan path + ukuran)
- [x] `CLAUDE.md` status Tahap 17 diperbarui; commit + `git push origin main`

## Berhenti dan lapor bila
Bug butuh perubahan besar/keputusan pengguna, atau menyentuh kode order.

## Laporan (diisi pelaksana)
Dikerjakan 2026-11-23 (Sonnet). Server uji 8782 (DB uji, salinan terminal demo di scratch, akun demo 10000002), tanpa kode order, tanpa data pengguna, port 8000 tidak disentuh; server dan terminal uji dimatikan.

**Butir 1-10: semua LULUS**
1. Pemilih TF: daftar bergrup, pintasan `2 h`=H2 dan `4 5 m`=M45, pesan ramah M0/M1440/H24/D8/M60 (☆ lulus di T17-1).
2. M45/H5/M7/D2 tampil di UI; bar live lewat WS di keempatnya (7-9 pesan/8 dtk); indikator MA + timer jalan.
3. 2 chart + sinkron Interval memakai M45; layout tersimpan dan dimuat ulang benar.
4. Replay M45 (langkah 45 mnt) dan H4 (sejajar hari broker); ganti TF saat replay membulatkan benar.
5. Gambar hanya H5 tampil di H5 dan tidak di H1; gambar lama H1/M15 tetap; daftar Gambar menampilkan visibilitas.
6. Alert indikator RSI di H5 dan alert garis M45 dibuat lewat UI; muncul di daftar; pesan ramah "garis tidak mencakup waktu sekarang" bila garis sudah lewat.
7. Bot preview M7 lewat UI: 200, entri berjarak 7 menit.
8. HP 375 px: lembar TF dan form buat TF bisa dipakai setelah perbaikan di bawah.
9. Alert M15, bot H1, gambar H1/M15, layout slot M15 lama tetap sah (dibuat lewat API di DB uji).
10. Bundel aset: 1.906.116 -> 1.915.547 byte (+9,4 KB, +0,5%).

**Bug diperbaiki (`frontend/src/App.css`)**: (a) strip favorit TF tidak tersembunyi di HP karena `.seg-ctl{display:inline-flex}` menimpa `.tf-favs` (regresi T17-1) -> `.tfs.tf-favs`; (b) target sentuh form buat TF 29 px -> min 40 px di `pointer: coarse` (tidak teruji di sentuhan nyata).
**Dicatat di TODOS**: topbar HP sempit (lama), slot 1 layout tanpa akun di DB baru, uji HP fisik.
**Tes**: pytest 1181 lulus, Vitest 829 lulus, `tsc -b` bersih.
**Installer**: `desktop/src-tauri/target/release/bundle/nsis/Forge_0.18.0_x64-setup.exe`, 30.734.735 byte (±29,3 MB), versi 0.18.0 di tauri.conf.json/Cargo.toml/Cargo.lock; `shared/timeframes.json` ada di `desktop/bundle/shared`. Tidak dipasang.

## Review (diisi perancang)

Opus, 2026-11-23: **LULUS.** 10 butir lulus, regresi CSS strip favorit di HP diperbaiki, bundel +9,4 KB, installer 0.18.0 terbangun dengan `timeframes.json`. Sisa: uji HP fisik (TODOS). Installer dipasang Opus di laptop pengguna.
