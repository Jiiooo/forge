# Tugas: T15-4 Perbaikan temuan T15-QA (B1–B3)

Status: SIAP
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

## Review (diisi perancang)
