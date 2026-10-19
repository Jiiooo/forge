# Tugas: Tahap 4 T2 — Web Push di backend + HTTPS Tailscale

Status: SELESAI (menunggu review)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Backend bisa mengirim Web Push ke perangkat yang berlangganan saat alert terpicu dan saat akun tidak/kembali dipantau (D3), dan aplikasi bisa dibuka lewat `https://<magicdns>` dari HP. Acuan: docs/designs/tahap-4-plan.md R1 (D2 = A), temuan A2, T2 di "Implementation Tasks". Titik sambung `notify(kind, payload)` sudah ada dari T1 (`create_app(..., notify=...)`, `backend/tradedesk/alerts.py`).

## Lingkup
- File yang boleh diubah: `backend/tradedesk/push.py` (baru), `backend/tradedesk/{api,config}.py`, `backend/pyproject.toml`, `backend/run-tailscale.ps1`, `backend/tests/test_push.py` (baru), `backend/tests/test_alerts.py` bila perlu.
- File yang TIDAK boleh disentuh: frontend (service worker dan tombol "Aktifkan notifikasi" adalah T5), `orders.py`, `drawings.py`, `worker.py`.

## Langkah
1. **Dependensi:** tambahkan `pywebpush` ke pyproject dan pasang di `.venv` (Python 3.14). Bila paket atau dependensinya (`cryptography`, `py-vapid`) gagal dipasang di 3.14, **berhenti dan lapor** (jangan ganti pustaka sendiri).
2. **Kunci VAPID:** dibuat sekali saat pertama dibutuhkan, disimpan sebagai file di folder data (di samping DB, mengikuti `Settings`; lokasi bisa ditimpa env `TRADEDESK_VAPID_FILE`), **tidak** di repo dan tidak di-log. Subjek VAPID `mailto:` dari env `TRADEDESK_VAPID_SUBJECT`, bawaan `mailto:tradedesk@localhost`.
3. **push.py:** `PushStore` (tabel `push_subscriptions(endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, label TEXT, created_at INTEGER, last_ok_at INTEGER)`, pola WAL seperti `drawings.py`) dan `Pusher` dengan pengirim yang bisa disuntik (bawaan: pywebpush `webpush`). `Pusher.notify(kind, payload)` membuat pesan teks Bahasa Indonesia (judul + isi, mis. "⏰ XAUUSD 4170.00" / pesan alert; "Alert akun X tidak dipantau"; "Alert akun X dipantau lagi") dan mengirim ke semua langganan.
4. **Tidak menahan loop (A2):** pengiriman lewat thread (`threading`/`asyncio.to_thread`), batas waktu 10 dtk per langganan; `notify` kembali segera. Respons 404/410 → langganan dihapus. Error lain → log, langganan tetap. Maksimal 20 langganan.
5. **API** (wajib sesi; yang mengubah wajib `require_csrf`):
   - `GET /api/push/key` → `{public_key}` (base64url, untuk `applicationServerKey`).
   - `POST /api/push/subscriptions` body = `PushSubscription.toJSON()` + `label` opsional → simpan/timpa per endpoint. Validasi 422: endpoint harus `https://`, keys p256dh/auth wajib.
   - `DELETE /api/push/subscriptions` body `{endpoint}`.
   - `POST /api/push/test` → kirim notifikasi uji ke semua langganan (untuk T6).
6. **Sambungkan:** `main()`/lifespan memakai `Pusher.notify` sebagai `notify` untuk AlertChecker. Tes yang membuat `create_app` tanpa notify tetap jalan.
7. **HTTPS Tailscale:** di `run-tailscale.ps1` tambahkan `tailscale serve --bg --https=443 http://${ip}:8000` (cek sintaks dengan `tailscale serve --help` di PC ini; jangan menebak). Tambahkan `https://${dns}` ke `TRADEDESK_PUBLIC_ORIGINS` (http tetap). Cetak kedua alamat. Bila `tailscale serve` menolak karena sertifikat HTTPS belum diaktifkan di tailnet, skrip menampilkan pesan jelas (aktifkan "HTTPS Certificates" di admin console Tailscale) dan tetap menjalankan server lewat http. **Jangan** mengubah aturan firewall atau pengaturan Tailscale di luar perintah `serve` ini; bila ternyata perlu, berhenti dan lapor.
8. **Cookie/Origin:** pastikan login + CSRF + WS tetap jalan bila Origin `https://<magicdns>` dan request datang dari proxy Tailscale (Host = magicdns). Tes dengan TestClient memakai header Origin/Host tersebut.
9. **Tes `test_push.py`:** pengirim palsu; notify fired/unmonitored/monitored mengirim teks yang benar ke semua langganan; 410/404 menghapus; error lain tidak menghapus; pengirim lambat tidak menahan `notify` (selesai < 0,5 dtk); kunci VAPID dibuat sekali dan dipakai ulang; route key/subscribe/unsubscribe/test dengan sesi + CSRF + 422; Origin https magicdns diterima saat `TRADEDESK_PUBLIC_ORIGINS` berisi itu.

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus (dari folder backend)
- [ ] Tes frontend: `npm test` tetap lulus
- [ ] Langkah 1–9 punya tes (kecuali Langkah 7, cukup diperiksa dengan `tailscale serve --help` dan dicatat di Laporan; jangan jalankan skrip terhadap database pengguna)
- [ ] File kunci VAPID tidak masuk git (cek `.gitignore`)
- [ ] Commit dengan pesan jelas ("Tahap 4 T2: ...")

## Berhenti dan lapor bila
- pywebpush tidak bisa dipasang di Python 3.14
- Sintaks `tailscale serve` di PC ini berbeda jauh dari rencana atau butuh mengubah pengaturan sistem/Tailscale
- Rencana tidak cocok dengan kode yang ada, atau butuh keputusan pengguna

## Laporan (diisi pelaksana)
Selesai. Backend 283 tes lulus, frontend 134 lulus (frontend tidak disentuh). Langkah 1-6, 8, 9 punya tes.

- pywebpush 2.5.0 (+ cryptography 50, py-vapid 1.9.6) terpasang normal di Python 3.14; ditambahkan ke pyproject.
- `push.py` baru: `PushStore`, `Pusher` (thread pool, sender bisa disuntik, 404/410 -> hapus, error lain -> log saja, maks 20 langganan), kunci VAPID PEM dibuat sekali. Lokasi bawaan `backend/data/vapid.pem` (di samping DB; sudah ter-ignore lewat `backend/data/`, ada tesnya via `git check-ignore`), bisa ditimpa `TRADEDESK_VAPID_FILE`; subjek `TRADEDESK_VAPID_SUBJECT`.
- `config.py`: `vapid_file`, `vapid_subject`. `api.py`: `create_app(notify=None)` -> bawaan `Pusher.notify`; route `GET /api/push/key`, `POST/DELETE /api/push/subscriptions`, `POST /api/push/test`.
- Catatan untuk T5/T6: `POST /api/push/test` dan POST lain wajib body JSON (`{}` cukup) + header X-TradeDesk, karena `require_csrf` mewajibkan content-type JSON.
- Origin https magicdns: REST tidak memeriksa Origin; WS diterima bila ada di `TRADEDESK_PUBLIC_ORIGINS`, ditolak bila tidak (dua tes).
- Langkah 7 (`run-tailscale.ps1`): `tailscale serve --help` di PC ini mengonfirmasi flag `--bg` dan `--https <port>`, jadi perintah `tailscale serve --bg --https=443 http://<ip>:8000` sesuai. Skrip menambah `https://<dns>` ke PUBLIC_ORIGINS, mencetak kedua alamat, dan bila serve gagal menampilkan peringatan (aktifkan "HTTPS Certificates" di admin console) lalu tetap jalan lewat http. Skrip TIDAK dijalankan; perintah serve belum diuji nyata. Tidak ada `--yes`, jadi serve bisa meminta konfirmasi interaktif saat pertama kali.

## Review (diisi perancang)
Diterima (Opus, 2026-10-19). `pytest -q` dijalankan ulang: 283 lulus. Diff 0dc5d54 dibaca: pengiriman di ThreadPoolExecutor dengan timeout (A2), 404/410 menghapus, kunci VAPID di backend/data (ter-ignore). `run-tailscale.ps1` belum dijalankan: perintah `tailscale serve` (bisa meminta konfirmasi pertama kali dan butuh "HTTPS Certificates" aktif di tailnet) diuji di T6.
