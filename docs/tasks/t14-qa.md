# Tugas: T14-QA Uji penuh aplikasi desktop

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-14-plan.md](../designs/tahap-14-plan.md) (T14-QA). Sebelumnya: t14-0 sampai t14-3 (lihat Review masing-masing).

## Tujuan
Membuktikan aplikasi desktop hasil build **rilis** (exe di `desktop/src-tauri/target/release/`, atau installer yang dipasang lalu di-uninstall lagi) bekerja untuk alur harian pengguna, tanpa proses yatim. Ini tugas uji saja: **jangan mengubah kode**. Bug yang ditemukan dicatat, tidak diperbaiki.

## Lingkup
- Boleh diubah: file tugas ini (Laporan) dan aset bukti kecil di `docs/tasks/t14-qa-assets/` (PNG, opsional).
- TIDAK boleh: kode apa pun; DB, password, dan server port 8000 milik pengguna; shortcut milik pengguna (bila memasang installer, cadangkan lalu pulihkan dan cocokkan hash seperti T14-3).

## Aturan keamanan (wajib)
- Port 8782 (**selalu `TRADEDESK_PORT=8782`**), dengan DB, password, dan `desktop.json` uji di scratch (`TRADEDESK_DESKTOP_CONFIG`), dan hanya akun demo.
- **Tidak ada order apa pun**, termasuk demo. Kalkulator dan garis draf boleh dipakai karena tidak mengirim order. Jangan menyetel `TRADEDESK_ALLOW_REAL`.
- Jangan menyentuh terminal MT5 yang bukan milik uji. Bila ada yang menghalangi, berhenti dan minta pengguna menutupnya langsung di sesi ini.
- Hapus file uji yang dibuat di `~/Downloads` setelah selesai.

## Skenario (catat hasil + bukti singkat per baris)
1. Buka dari exe rilis → splash → login uji → chart live bergerak (bila pasar buka; bila tutup, catat).
2. Multi-chart 2 dan 4 grid, ganti simbol dan TF, simpan layout, buka ulang aplikasi → layout kembali.
3. Replay: putar, maju bar, keluar.
4. Indikator: tambah 2 indikator MT5 + 1 Pine contoh (garis Pine tampil: screenshot).
5. Alat gambar: gambar trendline + Fib, buka ulang aplikasi → masih ada.
6. Alert harga uji terpicu → toast di dalam aplikasi + notifikasi Windows (satu kali).
7. Jurnal: buka, ekspor CSV (tersimpan di Downloads tanpa prompt), lampiran gambar lewat **pemilih file native** (klik sungguhan; lihat T14-0 R7).
8. Snapshot: unduh PNG dan salin ke clipboard. Menu "tab baru" tidak ada.
9. Layar penuh: tombol Layar penuh / Shift+F / F11, lalu keluar dengan Esc.
10. Kalkulator risiko + garis draf (tanpa kirim order).
11. Tutup/buka berulang **5 kali** → setelah setiap tutup tidak ada `tradedesk-desktop`, launcher `powershell`, `python`, atau `terminal64` milik uji yang tersisa; port 8782 bebas. Catat lama tutup (dtk).
12. Kill paksa exe (`taskkill /F`) → semuanya ikut mati.
13. Mode pinjam: server uji sudah jalan → aplikasi meminjam → tutup → server tetap hidup.
14. Instance kedua → fokus ke jendela yang ada, tetap 1 launcher.
15. Ukuran/posisi jendela diingat; maximized diingat.
16. Galat: port 8782 diduduki proses lain → halaman galat dengan petunjuk → bebaskan port → Coba lagi berhasil.
17. Keamanan: dari halaman 127.0.0.1 (CDP pada build debug boleh untuk butir ini), `invoke('retry')` dan `plugin:opener|open_url` ditolak; link luar terbuka di browser default.

## Kriteria selesai
- [ ] Tabel 1–17 terisi: LULUS / GAGAL / TIDAK DIUJI (dengan alasan)
- [ ] Daftar bug (bila ada) dengan langkah reproduksi dan tingkat (KRITIS/TINGGI/SEDANG/RENDAH)
- [ ] Tidak ada perubahan kode; commit file tugas (+aset) lalu `git push origin main`

## Berhenti dan lapor bila
- Ada terminal MT5 milik pengguna yang menghalangi.
- Ada perilaku yang mengancam data atau proses pengguna.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
