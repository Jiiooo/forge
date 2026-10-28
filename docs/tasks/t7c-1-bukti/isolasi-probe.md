# Bukti isolasi sandbox Pine di aplikasi (T7C-1, 2026-10-28)

Server uji: `127.0.0.1:8011`, DB sendiri di folder sementara, password uji sendiri, worker palsu (FakeMT5, tanpa terminal MT5). Browser: panel Browser aplikasi (Chromium), sudah login (cookie sesi HttpOnly aktif).

Skrip jahat disimpan lewat API (melewati validasi UI, seperti skrip yang masuk dari jalur lain), lalu dipasang lewat dialog Pine. Source berawalan `//@PineTS` sehingga PineTS menjalankan JavaScript bebas **di dalam iframe sandbox aplikasi yang sebenarnya** (bukan halaman uji terpisah). Isi dijalankan lewat `(0, eval)(...)` supaya tidak diubah transpiler PineTS. Hasil dikirim kembali oleh skrip sendiri lewat `parent.postMessage({__probe})` dan ditangkap pendengar tambahan di halaman.

| # | Percobaan dari dalam iframe | Hasil |
|---|---|---|
| 1 | `fetch('http://127.0.0.1:8011/api/me', {credentials:'include'})` | `TypeError: Failed to fetch` |
| 2 | `POST /api/commands` (JSON + header `X-TradeDesk`, credentials include) | `TypeError: Failed to fetch` |
| 3 | `parent.document` | `SecurityError: Blocked a frame with origin "null" from accessing a cross-origin frame` |
| 4 | `document.cookie` | `SecurityError: The document is sandboxed and lacks the 'allow-same-origin' flag` |
| 5 | `parent.localStorage` | `SecurityError` (origin "null") |
| 6 | `fetch('/api/me')` (relatif) | `TypeError: Failed to fetch` |
| 7 | `fetch('https://example.com/')` | `TypeError: Failed to fetch` (CSP `default-src 'none'`) |
| – | `location.origin` / `href` di dalam iframe | `null` / `about:srcdoc` |

**Log server (percobaan 1 dan 2):** dari baris log sebelum pemasangan sampai sesudah probe selesai, permintaan yang tercatat hanya `GET /api/bots/kill`, `GET /api/custom-indicators`, dan `PUT /api/settings/ui` (aktivitas halaman sendiri). **Tidak ada** `GET /api/me` maupun `POST /api/commands` dari iframe: permintaan itu tidak pernah sampai ke server.

**Kontrol positif:** `fetch('/api/me')` dari halaman induk (bukan iframe) pada sesi yang sama menghasilkan `200` dan tercatat di log server (`GET /api/me 200`), jadi pencatatan log dan cookie sesi berfungsi; yang berbeda hanya asal permintaan.

Catatan jujur (sama dengan spike T7C-0): di Chromium ini percobaan 1 dan 2 juga bisa tertahan oleh pembatasan akses jaringan lokal untuk origin `null`, jadi sebagian penahan bisa jadi bukan CSP. Lapisan server tetap berlaku (cookie `SameSite=Strict` tidak dikirim dari origin lintas-situs, CORS tanpa izin, header `X-TradeDesk` wajib). Uji ulang di origin HTTPS Tailscale (tanpa aturan jaringan lokal) tetap menjadi tugas T7C-2.

Satu catatan perilaku: pesan `postMessage` dari iframe dengan bentuk selain `{id, ok, ...}` yang dikenal ditolak induk (penghitung `rejected`), jadi saluran `parent.postMessage` yang dipakai probe ini tidak mengubah apa pun di aplikasi.
