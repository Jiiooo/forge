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
- [ ] Butir 1-10 tercatat; bug yang ditemukan diperbaiki (dengan tes) atau dicatat di TODOS bila besar
- [ ] pytest, Vitest, `tsc -b` lulus
- [ ] Installer 0.18.0 terbangun (laporkan path + ukuran)
- [ ] `CLAUDE.md` status Tahap 17 diperbarui; commit + `git push origin main`

## Berhenti dan lapor bila
Bug butuh perubahan besar/keputusan pengguna, atau menyentuh kode order.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
