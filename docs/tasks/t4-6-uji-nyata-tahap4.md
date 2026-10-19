# Tugas: Tahap 4 T6 — uji nyata replay & alert

Status: SELESAI (uji HP: BELUM DIUJI, tugas pengguna)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Membuktikan di aplikasi nyata (browser PC, akun demo) bahwa replay tidak bocor masa depan, sesi replay tersimpan tanpa order nyata, alert terpicu dari server walau tab tertutup, dan tanda "tidak dipantau" muncul saat akun putus. Bagian yang butuh HP pengguna (HTTPS Tailscale + Web Push) disiapkan sebagai instruksi, tidak diklaim. Hasil dicatat di `docs/designs/tahap-4-plan.md`.

## Lingkup
- File yang boleh diubah:
  - `docs/designs/tahap-4-plan.md`: hanya menambah bagian baru di akhir, `## Hasil uji nyata Tahap 4 (T6, <tanggal>)`, setelah `NO UNRESOLVED DECISIONS` (pola yang sama dengan hasil uji di tahap-3-plan.md).
  - `docs/tasks/t4-6-uji-nyata-tahap4.md`: bagian "Laporan" dan baris Status.
- File yang TIDAK boleh disentuh: semua kode `backend/` dan `frontend/` (termasuk tes), CLAUDE.md, TODOS.md, database dan password aplikasi pengguna, terminal MT5 milik pengguna (jangan menutup/mengubahnya), pengaturan Tailscale/firewall.
- **Tidak memperbaiki bug.** Catat langkah reproduksi + bukti (network/konsol/screenshot) lalu lapor.

## Prasyarat
- Terminal MT5 demo portable sudah login (seperti T3–T5).
- Server uji: `TRADEDESK_DB=<file di scratchpad>` dan password uji buatan sendiri, port lain bila 8000 terpakai (pola T3–T5, port 8011).

## Langkah
1. `git status` bersih. Jalankan `pytest -q` (backend), `npm test` + `npm run build` (frontend). Catat jumlah tes. Jalankan `npx vitest run` 3× dan catat apakah `drawing/PositionOrder.test.tsx` goyah.
2. **Replay tanpa bocor:** BTCUSD M15, mulai replay dari klik bar. Maju beberapa bar, ganti ke H1: bar H1 terakhir parsial (high/low/close sama dengan agregasi M15 sampai kursor, bandingkan lewat `GET /api/candles` M15). Ganti ke M5: waktu kursor tetap. Catat juga bila bar H4/D1 parsial berbeda dari bar broker karena batas UTC vs jam server (catatan review T3), dengan contoh angka.
3. **Replay trading:** BUY, SELL dengan SL, Flat, keluar → sesi di Jurnal setelah reload. Selama langkah ini `GET /api/commands` tetap kosong dan tidak ada posisi/order baru di akun demo. Tutup tab di tengah sesi yang punya trade tertutup → sesi tetap tersimpan (keepalive).
4. **Alert dengan tab tertutup:** buat alert Crossing dekat harga BTCUSD, lalu **tutup semua tab aplikasi**. Tunggu sampai harga menyilang (cek dengan `GET /api/alerts` lewat curl ber-cookie, atau log server). Buka aplikasi lagi → status "Terpicu" dengan waktu dan harga. Bila harga tidak menyilang dalam 15 menit, pindahkan level lebih dekat dan ulangi; catat.
5. **Geser garis alert:** pilih garis, geser, konfirmasi chip → harga di `GET /api/alerts` berubah dan versi naik. Bila drag sintetis tidak menggerakkan overlay (seperti di T5), catat BELUM DIUJI beserta alasannya, jangan mengakali.
6. **Tidak dipantau (D3):** jalankan server uji kedua kalinya dengan akun yang tidak bisa sehat tanpa menyentuh terminal pengguna (mis. file akun uji yang menunjuk path terminal yang tidak ada, sehingga state FAILED/NEEDS_LOGIN), buat alert di akun itu lewat DB uji bila perlu. Cek: tab Alert berlabel "Tidak dipantau", garis abu-abu putus-putus, dan setelah > 60 dtk log server menunjukkan notify "unmonitored" sekali (push tanpa langganan boleh 0 terkirim). Bila tidak bisa disiapkan tanpa menyentuh terminal pengguna, catat BELUM DIUJI dan alasannya.
7. **Tab Alert di 375 px:** emulasi HP, tab Alert dan dialog terbaca; screenshot.
8. **HP + Web Push (tidak dikerjakan pelaksana):** tulis instruksi untuk pengguna di bagian hasil:
   1. Aktifkan "HTTPS Certificates" di admin console Tailscale (DNS) bila belum.
   2. `powershell -ExecutionPolicy Bypass -File backend\run-tailscale.ps1` (pertama kali `tailscale serve` bisa meminta konfirmasi).
   3. Di Chrome Android buka `https://<magicdns>`, login, tab Alert → "Aktifkan notifikasi" → izinkan → "Kirim uji" → notifikasi muncul walau Chrome ditutup.
   4. Buat alert dekat harga, kunci HP → notifikasi alert muncul.
   5. Cek juga klik bar replay dengan ketukan dan geser garis alert dengan jari.
   Tandai **BELUM DIUJI**.
9. Bersihkan: hapus alert dan sesi replay uji, hentikan server uji, pastikan tidak ada posisi/order demo dari uji ini.
10. Tulis bagian hasil (LULUS/GAGAL/BELUM DIUJI per langkah 1–8 dengan bukti singkat), isi "Laporan", Status = SELESAI (atau BUTUH KEPUTUSAN bila ada gagal). Commit hanya dua file dokumen itu.

## Kriteria selesai
- [ ] Langkah 1–7 tercatat LULUS/GAGAL/BELUM DIUJI dengan bukti; langkah 8 berupa instruksi
- [ ] Tidak ada order/posisi nyata dari uji ini; DB dan password pengguna tidak disentuh
- [ ] Commit hanya dua file dokumen

## Berhenti dan lapor bila
- Ada langkah gagal yang butuh perbaikan kode
- Menyiapkan langkah 6 butuh menyentuh terminal MT5 atau pengaturan pengguna
- Butuh keputusan pengguna

## Laporan (diisi pelaksana)
Hasil lengkap dan bukti ada di `docs/designs/tahap-4-plan.md` bagian "Hasil uji nyata Tahap 4 (T6, 2026-10-19)". Ringkas: langkah 1 LULUS (302 pytest, 205 vitest x3 hijau, build OK, PositionOrder tidak goyah); 2 LULUS (bar H1 parsial sama persis dengan agregasi M15; waktu kursor tetap saat ganti TF); 3 LULUS (sesi tersimpan lewat pagehide, `/api/commands` kosong, tanpa posisi/order); 4 LULUS (alert terpicu server saat semua tab tertutup, fired_price 82733.61); 5 BELUM DIUJI di UI (drag sintetis tidak menggerakkan overlay; PUT API versi 3->4 dan 409 teruji); 6 LULUS sebagian (monitored=false, label "Tidak dipantau", tepat satu notify "unmonitored"; garis abu-abu dan notify "monitored" belum teruji nyata); 7 LULUS sebagian dengan temuan (di 375 px tabel Alert terpotong, kolom Status/Dibuat dan tombol aksi harus digeser horizontal); 8 BELUM DIUJI (izin notifikasi ditolak di browser pane; instruksi HP ditulis).
Tidak ada langkah GAGAL yang butuh perbaikan kode; satu temuan UI kecil (langkah 7) untuk dicatat ke TODOS oleh perancang. Tidak ada order/posisi/perintah baru di akun demo, DB dan password pengguna tidak disentuh, server uji dihentikan.

## Review (diisi perancang)
Diterima (Opus, 2026-10-19). Hasil di tahap-4-plan.md dibaca: replay tanpa bocor terbukti dengan angka (bar H1 parsial = agregasi M15, beda dari bar broker penuh), replay trading tanpa perintah nyata, alert terpicu dari server tanpa klien, D3 mengirim notify sekali. Sisa: geser garis alert dengan drag nyata, notify "monitored" saat pulih (hanya pytest), garis abu-abu di chart (hanya Vitest), tabel Alert melebar di 375 px, dan seluruh uji HP/Web Push (tugas pengguna). Dicatat di TODOS.
