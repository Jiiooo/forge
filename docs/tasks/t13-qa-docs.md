# Tugas: T13-QA Uji akhir Tahap 10 + panduan + PDF

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Uji fitur Tahap 10 (multi-chart, layout, jurnal) di aplikasi nyata dengan DB uji, catat hasilnya, perbaiki bug kecil yang ditemukan, lalu perbarui panduan pengguna, panduan instalasi, PDF-nya, `CLAUDE.md` (status) dan `TODOS.md`.

Acuan: `docs/designs/tahap-10-plan.md` (Rencana tes), bagian Review di `docs/tasks/t13*.md` (daftar "masuk T13-QA"), `docs/panduan-pengguna.md`, `docs/instalasi-laptop-baru.md`, `docs/pdf/`.

## Aturan keselamatan (wajib)
- Server uji: `TRADEDESK_DB=<scratchpad>/qa.db`, password uji sendiri, port lain (mis. 8781). **Jangan** menimpa password atau DB pengguna.
- **Tidak ada order sama sekali** dan jangan menyentuh posisi pengguna (pernah ada insiden Bulk). Tombol order/bulk/close tidak diklik.
- Jangan memasang supervisor kedua ke terminal MT5 yang sedang dipakai server pengguna. Bila terminal demo tidak bebas, uji yang butuh MT5 live ditandai "tugas pengguna" dan tidak dipaksakan.
- Tidak menyetel `TRADEDESK_ALLOW_REAL`.

## Langkah
1. Daftar uji (catat LULUS/GAGAL/BELUM + bukti di Laporan):
   - Layout (T13C-1/2): migrasi dari prefs pertama kali, ganti simbol/TF lalu reload, tab kedua menerima perubahan, konflik dua tab (Muat ulang/Timpa), simpan sebagai/ganti nama/hapus, autosave mati + Ctrl+S.
   - Multi-chart (T13A-1/2/3): 6 grid, klik/Alt+1..4 ganti aktif, judul panel order mengikuti slot aktif (tanpa mengirim), grid 4→2→4 memulihkan slot, 4 sakelar sinkron, lebar 375 px hanya 1 chart + tab.
   - Bila terminal demo bebas: 4 chart live (frame, sinkron waktu saat tick, CPU worker, latensi tick) dan sinkron jurnal terhadap riwayat deal demo (jumlah trade cocok dengan riwayat di terminal, tidak ada order tertunda).
   - Jurnal (T13B-1/2/3): data contoh di DB uji bila tanpa MT5; filter, strip, kurva, kelompok, tabel, detail, catatan 409, lampiran (tolak non-gambar/>2 MB/ke-6), ekspor CSV dibuka di teks (escape formula), "Lampirkan ke trade…", "Buka di chart", keadaan kosong/progres/galat, 375 px.
   - Backup: `python -m tradedesk.backup now` di DB uji menyertakan `journal-files/`.
2. Bug kecil yang ditemukan: perbaiki dengan tes. Bug di jalur order/akun atau perubahan besar: **berhenti dan lapor**, jangan perbaiki.
3. `docs/panduan-pengguna.md`: bagian baru Multi-chart (grid, chart aktif, sinkron, HP), Layout (menu, autosave, konflik), Jurnal (filter, statistik, sesi UTC, R dan "Tanpa SL awal", catatan, lampiran, CSV, sinkron); pemecahan masalah singkat. Bahasa Indonesia, gaya bagian yang ada.
4. `docs/instalasi-laptop-baru.md`: dependensi baru `tzdata` (pasang ulang dependensi backend dengan `pip install -e .` di venv saat update), dan folder `journal-files/` ikut dipindah bersama DB.
5. Bangun ulang `docs/pdf/panduan-pengguna.pdf` dan `docs/pdf/instalasi-laptop-baru.pdf` dengan cara yang sama seperti sebelumnya (lihat riwayat commit fc52aac / skill `make-pdf`); periksa PDF terbuka dan berisi bagian baru.
6. `CLAUDE.md`: tambahkan baris status Tahap 10 dan baris tabel tahapan (ringkas, gaya baris yang ada). `TODOS.md`: semua yang BELUM (uji HP fisik, uji live bila dilewati, pembersihan field prefs lama dari D10-4, test_push flaky).

## Kriteria selesai
- [ ] Laporan uji lengkap dengan status tiap butir
- [ ] `npm test`, `npm run build`, `pytest -q` lulus
- [ ] Panduan, instalasi, kedua PDF, `CLAUDE.md`, `TODOS.md` diperbarui
- [ ] Server uji dimatikan, file uji tetap di scratchpad
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- Ditemukan bug di jalur order/akun atau bug besar
- Uji butuh menyentuh terminal/DB pengguna

## Laporan (diisi pelaksana)
