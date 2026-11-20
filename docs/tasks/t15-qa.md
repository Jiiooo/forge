# Tugas: T15-QA Uji penuh aplikasi desktop mandiri

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-15-plan.md](../designs/tahap-15-plan.md). Sebelumnya: t15-0..t15-3 (lihat Review), pola uji [t14-qa.md](t14-qa.md).

## Tujuan
Membuktikan installer `TradeDesk_0.15.0_x64-setup.exe` (build `desktop/build-bundle.ps1`) bekerja untuk alur harian dari **aplikasi terpasang** (mode bundel), termasuk worker MT5 dan chart yang belum diuji di T15-3. Tugas uji saja: **jangan mengubah kode**; bug dicatat.

## Lingkup
- Boleh: file tugas ini + aset bukti kecil di `docs/tasks/t15-qa-assets/`.
- TIDAK: kode apa pun; DB/password/server port 8000, `%APPDATA%\TradeDesk\data`, dan shortcut milik pengguna (cadangkan + pulihkan, cocokkan hash seperti T15-3). Pasang ke folder scratch (`/S /D=<scratch>`).

## Aturan keamanan (wajib)
- Port 8782 (`TRADEDESK_PORT=8782` / `desktop.json` uji lewat `TRADEDESK_DESKTOP_CONFIG`), data uji di scratch, hanya akun demo dengan terminal portable uji (bukan terminal yang sedang dipakai pengguna; bila tidak ada yang bebas, berhenti dan tanya).
- **Tidak ada order apa pun**, termasuk demo. Jangan setel `TRADEDESK_ALLOW_REAL`.
- Hapus file uji di `~/Downloads` setelah selesai.

## Skenario (hasil + bukti per baris)
1. Pasang `/S` ke scratch; buka exe terpasang → mode bundel (splash "Data: <scratch>"), tanpa dialog folder.
2. Salin data dari "repo palsu" (DB uji berisi 1 akun demo + password uji) → login → akun demo HEALTHY (worker spawn dari `runtime\python.exe`) → chart live bergerak (bila pasar tutup, catat).
3. Ulang singkat inti T14-QA dari aplikasi terpasang: multi-chart 2 grid + simpan layout + buka ulang; replay maju bar; 1 indikator MT5 + 1 Pine; trendline tersimpan setelah buka ulang; alert harga uji → toast + notifikasi Windows; ekspor CSV jurnal; kalkulator risiko + garis draf (tanpa order).
4. Alert indikator MT5 (memakai `shared/mt5_specs.json` di bundel) bisa dibuat dan dievaluasi (status di daftar alert).
5. Tutup/buka 3 kali → tidak ada `tradedesk-desktop`, `powershell` launcher, `python` dari `runtime`, `terminal64` uji tersisa; port 8782 bebas; catat lama tutup.
6. Kill paksa exe → semuanya ikut mati.
7. Instance kedua → fokus ke jendela yang ada.
8. "Mulai kosong" (config uji baru) → pesan login belum ada password jelas; setel password lewat perintah di panduan §17 → login berhasil.
9. Update: pasang ulang installer di atasnya saat aplikasi tertutup → data dan layout tetap; bila aplikasi sedang terbuka, catat perilaku installer.
10. Uninstall → folder program + shortcut hilang, data uji tetap. Pulihkan shortcut pengguna (hash identik).
11. Ikuti panduan §17 sebagai pengguna baru: catat langkah yang membingungkan/salah.

## Kriteria selesai
- [ ] Tabel 1–11: LULUS / GAGAL / TIDAK DIUJI (alasan)
- [ ] Daftar bug (langkah reproduksi + tingkat)
- [ ] Tidak ada perubahan kode; commit file tugas (+aset), `git push origin main`

## Berhenti dan lapor bila
- Terminal MT5 milik pengguna menghalangi, atau ada perilaku yang mengancam data/proses pengguna.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
