# Tugas: T5-1 Keamanan + akses HTTPS-only (Tahap 5, gelombang 5A)

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Akses dari HP hanya lewat `https://<magicdns>` (keputusan D5 = A di docs/designs/tahap-5-plan.md): server bind `127.0.0.1`, `tailscale serve` HTTPS meneruskan ke `127.0.0.1:8000`, cookie sesi diberi `Secure` untuk sesi HTTPS, http jarak jauh hanya lewat saklar darurat `-AllowHttp`. Lalu audit `/cso` dan catat temuannya.

Baca dulu di docs/designs/tahap-5-plan.md: R1 (D5), "Hasil gerbang G1", dan "Temuan persiapan G1" di bawah T1. Fakta terukur 2026-10-19: serve → `http://<ip-tailscale>:8000` = **502**; serve → `http://127.0.0.1:8000` = 200. Saat Serve belum aktif di tailnet, `tailscale serve --bg` menunggu tanpa batas.

## Lingkup
- Boleh diubah: `backend/run-tailscale.ps1`, `backend/tradedesk/{api,auth,config}.py`, `backend/tests/test_auth.py` (+ tes baru `backend/tests/test_https.py` bila perlu), CLAUDE.md bagian "Menjalankan aplikasi" langkah 5 (sesuaikan dengan cara baru), bagian "Laporan" file ini.
- TIDAK boleh disentuh: kode order/akun (`orders.py`, `supervisor.py`, `worker.py`, `mt5gw.py`), frontend, DB dan password pengguna (`backend/data/`), aturan firewall Windows, **konfigurasi `tailscale serve` yang sedang jalan** dan server pengguna di port 8000 (sedang dipakai pengguna). Uji hanya dengan `TRADEDESK_DB=<file di scratchpad>`, password uji sendiri, port lain (mis. 8021).

## Langkah
1. **Cookie Secure.** Di `/login` (api.py:245-246) pasang `secure=True` bila permintaan datang lewat HTTPS. Penentu: header `Origin` permintaan login diawali `https://` **dan** origin itu ada di `settings.allowed_origins`. Jangan percaya `X-Forwarded-Proto` atau `X-Forwarded-For` mentah. Perbarui komentar di api.py:245. Logout dan hapus cookie memakai atribut yang sama.
2. **Config.** Tidak ada perubahan perilaku bind (127.0.0.1 sudah bawaan dan diterima). Pastikan `allowed_origins` menerima origin https dari `TRADEDESK_PUBLIC_ORIGINS` saat host 127.0.0.1 (cek config.py:43). Bila sudah, cukup tes.
3. **run-tailscale.ps1** ditulis ulang:
   - bawaan: `TRADEDESK_HOST=127.0.0.1`, tanpa `TRADEDESK_ALLOW_REMOTE`, `TRADEDESK_PUBLIC_ORIGINS=https://<dns>`, `tailscale serve --bg --https=443 http://127.0.0.1:8000`;
   - `tailscale serve` dijalankan sebagai job/proses dengan **batas waktu 20 dtk**; bila gagal atau lewat batas: hentikan prosesnya, tulis pesan jelas (aktifkan Serve/HTTPS Certificates di admin console Tailscale, beri URL yang dicetak tailscale bila ada) dan **keluar dengan kode ≠ 0** (jangan diam-diam jatuh ke http);
   - saklar `-AllowHttp`: perilaku lama (bind IP Tailscale + `TRADEDESK_ALLOW_REMOTE=1` + origin http) dengan peringatan "mode darurat, tanpa HTTPS";
   - saklar `-DryRun`: cetak perintah dan env yang akan dipakai tanpa menjalankan apa pun (untuk uji tanpa mengganggu serve pengguna).
4. **Tes (pytest, tanpa MT5):**
   - login dengan `Origin: https://<origin terdaftar>` → `Set-Cookie` berisi `Secure`; dengan `Origin: http://127.0.0.1:8000` → tanpa `Secure`; origin https tak terdaftar → tidak dianggap HTTPS (dan tetap ditolak sesuai aturan origin yang ada);
   - logout menghapus cookie dengan atribut yang sama;
   - config: host 127.0.0.1 + `TRADEDESK_PUBLIC_ORIGINS=https://x.ts.net` → origin itu ada di `allowed_origins`; perilaku tolak 0.0.0.0/IP LAN tetap (tes yang ada tetap lulus).
5. **Uji skrip:** `powershell -ExecutionPolicy Bypass -File backend\run-tailscale.ps1 -DryRun` dan `-DryRun -AllowHttp`; tempel keluarannya di Laporan. Jangan jalankan tanpa `-DryRun`.
6. **Audit `/cso`** (skill gstack) atas backend + frontend, mode laporan saja (jangan memperbaiki apa pun). Bila `/cso` tidak bisa jalan (butuh VS 2022 Build Tools C++), tulis error persisnya di Laporan dan lanjut. Ringkas temuan P0/P1/P2 dengan file:line di Laporan; Opus yang memutuskan tugas perbaikannya.
7. Perbarui CLAUDE.md langkah 5 "Menjalankan aplikasi": cara baru (HTTPS, 127.0.0.1, `-AllowHttp` darurat), dan hapus klaim aturan firewall "TradeDesk (Tailscale)" (aturan itu tidak ada di PC dan tidak lagi diperlukan).

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus (sebutkan jumlah)
- [ ] Tes frontend: `npm test` lulus (tidak ada perubahan frontend; cukup pastikan tetap hijau)
- [ ] Tes baru Secure cookie + origin https lulus
- [ ] Keluaran `-DryRun` dan `-DryRun -AllowHttp` di Laporan
- [ ] Ringkasan `/cso` (atau error persisnya) di Laporan
- [ ] Commit dengan pesan jelas (hanya file di lingkup)

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada (mis. aturan origin menolak https saat host 127.0.0.1 dan perbaikannya menyentuh banyak file)
- `/cso` menemukan P0 (kebocoran kredensial, akses tanpa login, jalur order tanpa blok demo)
- Butuh menyentuh order/akun, server/serve pengguna, atau keputusan pengguna

## Laporan (diisi pelaksana)

## Review (diisi perancang)
