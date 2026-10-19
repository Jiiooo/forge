# Tugas: T6 uji nyata Tahap 3 (alat gambar)

Status: SELESAI (bench HP: BELUM DIUJI, tugas pengguna)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Membuktikan di aplikasi nyata (browser PC, akun demo) bahwa gambar tersimpan dan konsisten saat reload, ganti TF, dan dibuka di tab/jendela lain; antrian simpan (D7) pulih setelah jaringan/server putus; dan Long/Short → order demo masih jalan. Hasil dicatat di `docs/designs/tahap-3-plan.md`. Bench HP disiapkan untuk pengguna, tidak diklaim.

## Lingkup
- File yang boleh diubah:
  - `docs/designs/tahap-3-plan.md` — hanya menambah bagian baru di akhir: `## Hasil uji nyata Tahap 3 (T6, <tanggal>)`
  - `docs/tasks/t6-uji-nyata-tahap3.md` — bagian "Laporan" dan baris Status
- File yang TIDAK boleh disentuh: semua kode di `backend/` dan `frontend/` (termasuk tes), CLAUDE.md, TODOS.md, database pengguna (`TRADEDESK_DB` default), password aplikasi pengguna.
- **Tidak memperbaiki bug.** Bila ada yang gagal, catat langkah reproduksi + bukti (pesan konsol/network, screenshot) lalu lapor. Perbaikan diputuskan Opus.

## Prasyarat (disiapkan pengguna)
- 2 terminal MT5 demo portable sudah login (seperti Tahap 2).
- Pengguna memberi tahu cara login aplikasi untuk uji. Ikuti CLAUDE.md: bila memakai DB uji, jalankan server dengan `TRADEDESK_DB=<file di scratchpad>` dan password uji buatan sendiri; jangan menimpa password pengguna. Bila DB uji tidak punya akun terdaftar dan tidak jelas cara mendaftarkannya, **berhenti dan tanya** (jangan menebak).

## Langkah
1. `git status` bersih, `git log --oneline -3` berisi 037af36. Jalankan `backend/.venv/Scripts/python -m pytest -q` (dari `backend/`) dan `npm test` + `npm run build` (dari `frontend/`). Catat jumlah tes.
2. Jalankan server (`cd backend && .venv\Scripts\python -m tradedesk.api`, background), buka http://127.0.0.1:8000 di browser bawaan, login. Pastikan badge akun HEALTHY dan mode akun demo.
3. **Persistensi:** di simbol live (EURUSD bila pasar buka, BTCUSD bila tidak), H1, gambar minimal 5 alat lintas grup: Trendline, Fib retracement, Pitchfork, Rectangle, Long position. Lalu:
   a. reload halaman → semua 5 ada, posisi/level sama;
   b. ganti TF ke M15 lalu kembali H1 → tetap ada dan menempel di waktu/harga yang sama;
   c. ganti simbol lalu kembali → tetap ada; simbol lain tidak ikut menampilkan gambar ini;
   d. buka tab kedua (atau jendela baru) di URL yang sama → gambar sama; geser Trendline di tab 1 → tab 2 ikut berubah tanpa reload (event WS, D6);
   e. ubah objek yang sama di tab 2 setelah tab 1 mengubahnya → tidak ada data tertimpa diam-diam (409 → muat ulang).
4. **Jaringan putus (D7):** hentikan proses server; di browser buat 1 gambar baru dan geser 1 gambar lama → ikon "Belum tersimpan (n)" muncul dengan n yang benar dan gambar tetap di layar. Nyalakan server lagi → dalam ≤ 60 dtk ikon hilang; reload → kedua perubahan ada.
5. **Long/Short → order demo:** sebelum kirim, pastikan akun yang dipilih `trade_mode` demo. Dari gambar Long position kirim order (ConfirmDialog harus muncul walau one-click aktif), volume minimum, lalu tutup posisi/batalkan order. Catat ticket.
6. **Bench PC:** buka `?bench=500` dan catat p95 + fps (bandingkan dengan p95 7,0 ms di spike 3a).
7. **Bench HP (tidak dikerjakan pelaksana):** tulis di bagian hasil langkah yang harus dilakukan pengguna: `powershell -ExecutionPolicy Bypass -File backend\run-tailscale.ps1`, buka `http://<magicdns>:8000/?bench=500` di Chrome Android, target p95 ≤ 33 ms; plus cek tekan lama 500 ms dan tombol "Selesai" untuk alat bertitik bebas. Tandai **BELUM DIUJI**.
8. Bersihkan: hapus semua gambar uji, hentikan server, pastikan tidak ada posisi/order demo terbuka dari uji ini.
9. Tulis bagian hasil di `tahap-3-plan.md` (lulus/gagal per langkah 3a–6, angka, ticket), isi "Laporan" di file ini, Status = SELESAI (atau BUTUH KEPUTUSAN bila ada gagal). Commit hanya dua file dokumen itu.

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus
- [ ] Tes frontend: `npm test` lulus (133), `npm run build` OK
- [ ] Langkah 3a–3e, 4, 5, 6 masing-masing tercatat LULUS/GAGAL dengan bukti singkat
- [ ] Order hanya ke akun demo; posisi/order uji sudah ditutup (ticket dicatat)
- [ ] Bench HP tercatat sebagai BELUM DIUJI + instruksi untuk pengguna
- [ ] `git diff --stat` hanya menyentuh `docs/designs/tahap-3-plan.md` dan file tugas ini
- [ ] Commit dengan pesan jelas

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna atau menyentuh order/akun di luar lingkup
- Terminal MT5 demo tidak tersedia / akun bukan demo
- Ada langkah GAGAL yang menghalangi langkah berikutnya

## Laporan (diisi pelaksana)
Rincian lengkap: bagian "Hasil uji nyata Tahap 3 (T6, 2026-10-18)" di `docs/designs/tahap-3-plan.md`.
- Tes: backend 221 lulus, frontend 133 lulus, build OK.
- LULUS: 3a, 3b, 3c, 3d, 5 (tiket demo 1000000000, dibatalkan), 6 (p95 14,1 ms). 3e: 409 server terbukti, jalur UI tidak bisa dipicu.
- GAGAL sebagian: 4 (D7). Setelah restart server, PUT geseran Rectangle dijawab 409 "Menunggu jam server broker terdeteksi"; klien menganggapnya konflik versi dan membuang antrian, jadi geseran hilang. Ikon "Belum tersimpan" benar dan pulih dalam 27 dtk; gambar baru tersimpan.
- Bench HP: BELUM DIUJI (instruksi untuk pengguna ada di dokumen hasil).
- Server uji di port 8010 (DB scratchpad); port 8000 dipakai proses lain yang tidak disentuh. Server uji sudah dimatikan, gambar uji dihapus, tidak ada order/posisi tersisa.

**Uji ulang langkah 4 (setelah 35c5e84), 2026-10-19: LULUS.** Server mati → buat Hline + geser Rectangle → "Belum tersimpan (2)" → server hidup: PUT 503 (offset belum terdeteksi) lalu PUT 200 untuk keduanya; Rectangle v2 titik baru, Hline v1; ikon hilang, reload menampilkan keduanya. Gambar uji dihapus, server dimatikan. Rincian di tahap-3-plan.md.

**Bench HP emulasi (2026-10-19): BELUM DIUJI.** Preset mobile + `/?bench=500` dua kali, selalu "frame 0" (rAF tidak berjalan di pane meski visible dan sesi sudah split view). Tidak ada angka p95/fps, throttling, tekan lama, atau Selesai. Server uji dimatikan, emulasi dikembalikan ke desktop. Bench HP fisik tetap tugas pengguna.

## Review (diisi perancang)
- 2026-10-18 (Opus): diff 608b107 hanya menyentuh dua file dokumen, sesuai lingkup. Langkah 3a–3d, 5, 6 diterima LULUS. 3e diterima sebagian: respons 409 di server terbukti, jalur UI-nya belum.
- Temuan D7 terkonfirmasi di kode: `backend/tradedesk/api.py:543` memakai 409 untuk kondisi sementara (offset jam broker belum terdeteksi), sedangkan `frontend/src/drawing/store.ts:146` menganggap semua 409 sebagai konflik versi lalu membuang item dari antrian. Perbaikan butuh tugas baru: status sementara (mis. 503) atau kode error yang bisa dibedakan, ditambah tes store "antrian tetap diulang".
- Tahap 3 belum selesai: perbaikan D7 dan bench HP (oleh pengguna) masih terbuka.
- 2026-10-19 (Opus): uji ulang langkah 4 setelah 35c5e84 diterima LULUS (33eea27, hanya dokumen). T6 dianggap selesai di PC. Satu-satunya sisa Tahap 3: bench HP oleh pengguna.
