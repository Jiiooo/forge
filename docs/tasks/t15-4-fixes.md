# Tugas: T15-4 Perbaikan temuan T15-QA (B1–B3)

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet
Sumber: [t15-qa.md](t15-qa.md) bagian "Daftar bug", TODOS "T15-QA temuan".

## Lingkup
- Boleh: `frontend/src/App.tsx` (+ tes Vitest di `frontend/src/accounts/accounts.test.tsx` atau berkas tes App yang sudah ada), `backend/tradedesk/auth.py` (teks pesan saja) + tes pytest terkait, `docs/panduan-pengguna.md` §17, `docs/instalasi-laptop-baru.md` §13, `TODOS.md` (hapus 3 butir bila selesai), file tugas ini.
- TIDAK: logika tambah akun di backend, kunci real, installer/Rust, DB/server/shortcut pengguna.

## Kerjakan
1. **B1:** `App.tsx:333-336` saat `accounts.length === 0`: ganti teks lama (`accounts.example.json`) dengan layar kosong yang berisi penjelasan singkat ("Belum ada akun. Tambahkan akun MT5 demo atau real dari terminal yang sudah login.") + tombol **Tambah akun** yang membuka `AddAccountDialog` yang sudah ada (sama seperti dipakai di `App.tsx:363`). Setelah `onAdded`, daftar akun dimuat ulang sehingga layar utama tampil tanpa reload manual (periksa bagaimana alur tambah akun biasa memuat ulang akun dan pakai cara yang sama). Jangan mengubah aturan keamanan dialog (deteksi `trade_mode`, akun real tetap terkunci).
2. **B2:** `auth.py:75` pesan 503 menjadi netral untuk kedua mode, mis. "Password aplikasi belum diset. Lihat panduan §17 (aplikasi terpasang) atau jalankan `python -m tradedesk.auth set-password` dari folder backend (repo)." Perbarui tes yang memeriksa teks itu bila ada.
3. **B3:** panduan §17 bagian Update: "Tutup aplikasi TradeDesk sebelum menjalankan installer versi baru; bila masih terbuka, installer menutupnya otomatis (server dan terminal MT5 ikut mati)". Selaraskan instalasi-laptop-baru §13 dengan alur B1 (Mulai kosong → setel password → login → Tambah akun).
4. **Tes:** Vitest: daftar akun kosong menampilkan tombol Tambah akun dan klik membuka dialog; teks `accounts.example.json` tidak muncul lagi. `npm test`, `pytest -q` lulus; `npm run build` sukses.
5. **Uji nyata singkat (port 8782, DB uji kosong + password uji, `TRADEDESK_PORT=8782`):** login → layar kosong + tombol → dialog tambah akun terbuka (boleh tambah 1 akun demo dengan terminal portable uji bila tersedia, lalu layar utama muncul; bila tidak ada terminal uji bebas, cukup buktikan dialog terbuka dan catat). **Tanpa order**, jangan setel `TRADEDESK_ALLOW_REAL`, jangan sentuh terminal/DB/server pengguna.

## Kriteria selesai
- [ ] 1–5 + bukti di Laporan
- [ ] Commit, `git push origin main` (installer tidak perlu dibangun ulang; perancang yang memutuskan)

## Laporan (diisi pelaksana)
- B1: komponen baru `frontend/src/accounts/EmptyAccounts.tsx` (teks baru + tombol Tambah akun membuka `AddAccountDialog`; `onAdded` memuat ulang akun, WS `accounts_changed` juga memuat ulang) dipakai di `App.tsx`. Tes Vitest baru di `accounts.test.tsx` (tombol, dialog terbuka, tanpa `accounts.example.json`).
- B2: pesan 503 `auth.py:75` netral (panduan §17 atau CLI dari folder backend repo). Tidak ada tes lama yang memeriksa teksnya.
- B3: panduan §17 Update dan instalasi-laptop-baru §13 diselaraskan; TODOS: 3 butir T15-QA dihapus.
- Tes: `npm test` 795 lulus (79 berkas), `npm run build` sukses, `pytest -q` 1120 lulus.
- Uji nyata port 8782, DB uji di scratch + `TRADEDESK_ACCOUNTS` ke berkas tak ada: login memberi 503 dengan pesan baru (sebelum password diset); setelah password uji, layar kosong + tombol, klik membuka dialog "Tambah akun" (Nama akun/Label/Mulai). Akun tidak ditambahkan (tanpa terminal uji bebas), tanpa order.
- Insiden: uji pertama lupa menyetel `TRADEDESK_ACCOUNTS`, sehingga server uji memuat `backend/accounts.json` dan menyalakan 2 terminal MT5 demo (hanya baca, tanpa order, DB uji di scratch). Keduanya (mulai 17:04:34, sama dengan server uji) saya tutup; DB asli/port 8000 tidak tersentuh. Pelajaran: selalu setel `TRADEDESK_ACCOUNTS` saat uji.

## Review (diisi perancang)

Opus, 2026-11-20: **LULUS.** Perubahan kecil dan di dalam maksud Lingkup (komponen baru `EmptyAccounts.tsx` memakai `AddAccountDialog` apa adanya, tanpa mengubah aturan tambah akun/kunci real). Pesan 503 dan dokumen benar. Tambah akun demo nyata dari layar kosong belum diuji (jalur dialog sama dengan T7 yang sudah teruji). Installer 0.15.0 dibangun ulang oleh Opus.
