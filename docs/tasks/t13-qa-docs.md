# Tugas: T13-QA Uji akhir Tahap 10 + panduan + PDF

Status: SELESAI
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

**Ringkas (2026-11-16, Sonnet).** Server uji `TRADEDESK_DB=<scratchpad>/qa/qa.db`, port 8781, password uji sendiri, `TRADEDESK_ACCOUNTS` = 1 akun palsu (path terminal tidak ada), jadi tidak ada MT5 yang disentuh. 40 trade contoh disuntik. Tidak ada order, tidak menyentuh DB/posisi/password pengguna, `TRADEDESK_ALLOW_REAL` tidak disetel. Server uji dimatikan; file uji ada di scratchpad (`.../scratchpad/qa`).

| Butir | Status | Bukti |
|---|---|---|
| Layout: migrasi/muat saat buka pertama | LULUS | App tampil normal (bug React #310 dari T13B-3 tidak muncul), layout "QA A" dibuat dan dimuat dari server |
| Layout: ganti TF lalu reload | LULUS | slot 3 M5, aktif slot 3 pulih setelah reload; versi layout naik (autosave) |
| Layout: tab kedua menerima perubahan | BELUM | butuh dua tab/WS; event `layouts_changed` hanya dicek ada di API, tes Vitest/pytest menutupnya |
| Layout: konflik 409 (Muat ulang/Timpa) | LULUS (API) | PUT versi basi -> 409 `{message,current}`; tombol banner diuji di Vitest (T13C-2) |
| Layout: simpan sebagai/ganti nama/hapus | LULUS (API) | create, rename (versi 2), delete 200; hapus layout terakhir 422; nama duplikat 409 |
| Layout: autosave mati + Ctrl+S | BELUM (UI) | hanya tes Vitest T13C-2 |
| Multi-chart: grid 2x2, Alt+3, judul order | LULUS | 4 pane; Alt+3 -> `aria-current` slot 3; judul "Order · XAUUSD · QA 1" mengikuti slot aktif, tanpa kirim |
| Grid 4->2->4 pulihkan slot | LULUS | slot 3 tetap M5 setelah kembali ke 2x2 |
| 4 sakelar sinkron | LULUS (tampil) | Crosshair/Simbol/Interval/Waktu ada di popover; perilaku sinkron tidak diuji tanpa data live |
| 375 px: 1 chart + tab | LULUS | 1 pane, 4 tab slot, tanpa scroll horizontal |
| 4 chart live + sinkron jurnal vs terminal | BELUM (tugas pengguna) | tanpa terminal demo bebas; masuk TODOS |
| Jurnal: filter, strip, kurva, kelompok, tabel | LULUS | halaman tampil: Net +192.86, WR 55.2%, PF 1.95, kurva, tab Simbol/Jam/Hari/Sesi |
| Catatan 409 | LULUS | PUT versi basi -> 409 |
| Lampiran | LULUS | PNG 201; isi bukan gambar 415; >2 MB 413; Content-Type text/plain 403; lampiran ke-6 (setelah 5) 409 |
| CSV (escape formula) | LULUS | sel `=cmd|…` diawali `'`; separator `;`; waktu UTC (layar UTC+7) |
| "Buka di chart" | LULUS | slot aktif jadi EURUSDm |
| "Lampirkan ke trade…" | BELUM (UI) | item menu ada (SnapshotMenu); unggah diuji lewat API |
| Keadaan kosong/progres/galat | SEBAGIAN | progres "Sinkron pertama QA 1 0%" terlihat; kosong/galat hanya Vitest |
| 375 px Jurnal | LULUS (sesi T13B-3: tanpa overflow) | tidak diulang |
| Backup menyertakan `journal-files/` | LULUS | `backup now` -> `bk2/journal-files/*.png` (5 file) |

Bug: tidak ada bug baru ditemukan, tidak ada perubahan kode. Dokumen: panduan (bab 14 Multi-chart dan layout, bab 15 Jurnal, pemecahan masalah; pemecahan masalah jadi bab 16), instalasi (tzdata, journal-files), dua PDF dibangun ulang dengan `make-pdf` (A4, nomor halaman; berisi bagian baru), `CLAUDE.md`, `TODOS.md`.

Tes penuh: pytest 1022 lulus, npm test lulus, npm run build lulus.

## Review (Opus, 2026-11-16)
LULUS dengan sisa. Commit 5c381e2 hanya dokumen/PDF/CLAUDE.md/TODOS.md, tanpa kode. Uji dilakukan tanpa MT5 dan tanpa order. Sisa (di TODOS, tugas pengguna): 4 chart live + sinkron waktu, sinkron jurnal terhadap terminal demo, uji HP fisik, "Lampirkan ke trade…" dari UI, sinkron tab kedua dan autosave mati di UI. Tahap 10 selesai di PC.
