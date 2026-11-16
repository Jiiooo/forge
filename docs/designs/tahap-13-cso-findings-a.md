# Tahap 13: temuan audit lane A (A1 kunci real, A2 auth/sesi)

Tanggal: 2026-11-16. Auditor: sesi Opus lane A, baca-saja (tidak ada kode diubah, tidak ada env/saklar real disentuh).
Acuan: `docs/designs/tahap-13-cso-plan.md` §3, §3a (model ancaman), §5.

## Status baseline `/cso --code`
- Run helper `1794835689281-1275aa11751ee565`, snapshot 627 file, 166 transformasi redaksi. Status: **partial**.
  Budget 10 menit habis untuk penelusuran manual A1+A2, jadi tidak ada temuan yang dikirim ke helper. Domain di luar A1/A2 tercatat **not assessed** di run ini. Domain itu dicakup lane B (A3/A5/A6) dan lane C (A4/A7/A8).
- Penelusuran manual A1+A2 di bawah dibaca lewat `gstack-cso read` pada snapshot itu. Tinjauan ini **berurutan; agen independen tidak tersedia**.

## Ringkasan
| Keparahan | Jumlah |
|---|---|
| KRITIS | 0 |
| TINGGI | 0 |
| SEDANG | 1 (F-A01) |
| RENDAH | 2 (F-A02, F-A03) |
| INFO | 5 (F-A04..F-A08) |

Kesimpulan A1: **tidak ditemukan jalur yang melewati kunci tiga lapis.** Semua order mencapai `order_send` lewat satu titik, yaitu `worker.py:489` di `Worker.execute`. Titik itu selalu didahului `_account_block` (`worker.py:466`), yang membaca `account_info()` langsung dari terminal, memeriksa env, dan memeriksa kunci DB yang terikat login/server.

Di sisi server, semua jalur masuk lewat `submit_command` → `_submit_command`, yang memanggil `trade_block_reason` (`api.py:1164`):
- REST `/commands` untuk semua kind: open, modify, close, close_by, dan pending.
- Bulk: `bulk.py:260` cek awal, dan setiap tiket di `bulk.py:351` lewat `submit`.
- Bot: `api.py:278`, rem di `bots.py:440`.

Jalur yang terbukti tidak mencapai `submit`/`order_send`:
- `/calc` memakai `order_calc_profit` saja (`worker.py:356-372`).
- Replay hanya disimpan lewat `replay_store` (`api.py:1686-1712`).
- `/bots/preview` dideklarasikan baca-saja (`api.py:1625`).
- WS hanya menerima `subscribe`, `unsubscribe`, dan `latency` (`api.py:1779-1796`).

## Peta `tests/test_real_keys.py` (26 tes) ke jalur order
| Jalur | Tes yang ada | Status |
|---|---|---|
| env persis "1" | `:85`, `:90` | TESTED |
| `trade_block_reason` mode × kunci, `contest` = real, fail-closed | `:98`, `:116` | TESTED |
| REST `/commands` kind=`open` × env × saklar × identitas × matikan | `:127` (`post_cmd` default `kind="open"`, `test_trade_api.py:82`) | TESTED |
| REST kind `modify` (drag SL/TP), `close`, `close_by`, pending | — | **GAP** (secara struktur lewat jalur yang sama, tanpa tes) |
| Bulk close/cancel di akun real | — | **GAP** |
| Cockpit/open risk mengikuti kunci | `:173` | TESTED |
| Reauth 401/429, validasi, CSRF route saklar | `:190`, `:201` | TESTED |
| Saklar nyala tanpa env tetap terkunci + terikat identitas | `:221` | TESTED |
| Bot rem real, matikan saat running, restart → PAUSED, resume, unblock, start, allow_real, create, route E2E | `:267`–`:400` | TESTED |
| Worker matriks mode × env × kunci, login terminal berubah, tabel hilang, demo | `:453`–`:473` | TESTED (berlaku untuk semua kind karena cek ada di `execute`) |
| `/calc` tidak pernah `order_send` | — | **GAP** (tes negatif) |
| Replay trading tidak menyentuh worker | — | **GAP** (tes negatif) |
| WS tidak punya perintah trading | — | GAP kecil (tes negatif opsional) |
| Bot close-positions di akun real | lewat rem `:284` sebagian | GAP kecil |

## Temuan A1/A2

### F-A01: sesi curian bisa order real selama kunci menyala, tanpa password per-order, dan sesi tidak punya batas mutlak (SEDANG)
- **Area:** A1+A2. **Keyakinan:** tinggi (8/10).
- **Lokasi:** `auth.py:20-21,109-111` (sesi 7 hari, diperpanjang otomatis tanpa batas mutlak); `api.py:1189-1196` (order real hanya butuh sesi + CSRF); `api.py:694-725` (reauth hanya saat menyalakan saklar).
- **Skenario (ancaman §3a-1):** HP tailnet yang sudah login dicuri atau terinfeksi. Selama pengguna membiarkan `TRADEDESK_ALLOW_REAL=1` dan saklar akun menyala, penyerang bisa mengirim order real, bulk close, atau menyalakan saklar bot real (kunci 3 hanya butuh mengetik id bot, `bots.py:875`) tanpa password. Karena sesi diperpanjang setiap hari dipakai, cookie yang terus dipakai tidak pernah kedaluwarsa.
- **Bukan bypass:** ketiga kunci tetap berlaku. Ini batas desain yang menyentuh uang, jadi menurut §5 wajib ditutup atau diterima tertulis.
- **Saran:** (a) batas umur mutlak sesi, misalnya 7–30 hari sejak login; (b) "jendela real": setelah reauth, order real dan `bots/allow-real` hanya boleh selama N menit (misalnya 30), lalu wajib reauth lagi, disimpan di server per token; (c) saklar bot real ikut wajib reauth; (d) checklist pengguna: matikan saklar akun bila tidak sedang trading.

### F-A02: penghitung gagal login/reauth satu bucket 127.0.0.1 (RENDAH, diterima D1)
- = F-01 rencana. `auth.py:67-97`, `api.py:430,717`. Dampaknya pengguncian 5 menit oleh perangkat tailnet. Sudah **diterima RENDAH** oleh pengguna (D1, 2026-11-16). Tidak perlu tindakan.

### F-A03: tidak ada tes jalur real untuk modify/close/bulk/`/calc`/replay (RENDAH)
- **Area:** A1. **Keyakinan:** tinggi. **Lokasi:** `tests/test_real_keys.py` (lihat peta di atas).
- **Skenario:** refaktor di masa depan memindahkan modify, close, atau bulk ke jalur yang tidak lewat `_submit_command`, dan tidak ada tes yang gagal. Kode saat ini aman, karena cek worker di `execute` tetap jadi pengaman terakhir.
- **Saran (gerbang §5/D3):** tambahkan tes berikut:
  1. Parametrisasi `test_matriks_http` atas kind `modify`, `close`, dan `close_by`.
  2. `POST /api/bulk` di akun real/contest dengan kunci mati → 403 dan `sent == 0`; dengan kunci menyala tetapi identitas berubah → ditolak.
  3. `/api/calc` di akun real dengan fake yang men-raise di `order_send` → tetap 200.
  4. `POST /replay-sessions` → `sent == 0` dan tidak ada baris `commands`.
  5. Opsional: pesan WS `{"type":"open",...}` diabaikan.

### F-A04: heartbeat `trade_mode` lama setelah restart atau ganti login (INFO, terverifikasi aman)
- `supervisor.py:67` mengosongkan `last_heartbeat` di setiap `start()`, termasuk restart dan retry. Selama RESTARTING/STARTING, `trade_block_reason` sudah menolak lewat state (`supervisor.py:324`). Ganti login di terminal yang sama menghasilkan login/server berbeda, yang ditangkap `_account_block` (`worker.py:422-425`) sebelum `order_send` dan memicu IDENTITY_MISMATCH yang menghentikan worker. Login yang sama tidak bisa berganti `trade_mode`.
- Celah tersisa hanya kosmetik: selama worker sehat, badge mode di UI baru diperbarui saat ada order atau reconnect. Tidak perlu tindakan.

### F-A05: `/api/logout` tanpa `require_csrf` (INFO)
- `api.py:669-673`. Situs lain bisa memaksa logout, tetapi cookie `SameSite=Strict` (`api.py:436`) membuat permintaan lintas situs tidak membawa cookie. Dampaknya nol. Saran opsional: tambahkan `require_csrf` demi konsistensi.

### F-A06: `/api/login` tanpa cek Origin (INFO)
- `api.py:425-438`. Body `dict` mewajibkan JSON. Permintaan lintas situs ber-`Content-Type: application/json` memicu preflight dan tidak ada CORS, sedangkan `text/plain` gagal validasi (422) sehingga tidak menambah counter gagal. Situs jahat tidak bisa memicu pengguncian F-A02. Tidak perlu tindakan.

### F-A07: urutan idempotensi `client_id` sebelum cek kunci (INFO, aman)
- `api.py:1157-1163`. Kirim ulang `client_id` yang sudah ada mengembalikan baris lama **tanpa** `submit`, jadi tidak ada order baru yang lolos walau kunci kini mati. `bulk.py:255-259` berpola sama dan juga aman.

### F-A08: kontrol yang dicek dan lulus (INFO)
- **Hash dan sesi:** argon2 (`auth.py:14,27`). Token 256-bit hanya disimpan sebagai hash SHA-256 (`auth.py:30,84`). Logout menghapus sesi di server (`auth.py:113`). Ganti password mengeluarkan semua sesi (`auth.py:55`).
- **Cookie:** `HttpOnly`, `SameSite=Strict`, dan `Secure` bila Origin https terdaftar; header `X-Forwarded-*` tidak dipercaya (`api.py:418-437`).
- **CSRF:** semua route POST/PUT/DELETE yang mengubah data memakai `require_csrf` atau `_csrf_upload` (header `X-TradeDesk: 1` + JSON). Pengecualian: `/login` (publik) dan `/logout` (F-A05).
- **WS:** handshake memeriksa allowlist Origin dan sesi (`api.py:1744`), sesi dicek ulang berkala (`:1765`), dan tidak ada perintah trading.
- **Kunci real:**
  - `contest` diperlakukan sebagai real di supervisor (`supervisor.py:331`), worker (`worker.py:430`), dan route saklar (`api.py:709`).
  - Mode yang tidak dikenal atau `None` ditolak (fail-closed).
  - Saklar akun terikat login+server, di server (`api.py:228`) dan di worker terhadap terminal langsung (`worker.py:438`).
  - Mematikan saklar saat ada perintah QUEUED: worker membaca kunci DB lagi di `execute`, jadi perintah itu ditolak (tidak ada race uang).
  - Bot real tidak lanjut otomatis setelah restart (`bots.py:656,696`).
- `/health` publik hanya untuk loopback langsung tanpa header proxy (`api.py:444-449`).

## Temuan baseline `/cso` di luar A1/A2
Tidak ada temuan yang didukung di run baseline. Domain di luar A1/A2 **not assessed** di lane ini (budget habis) dan menjadi tanggung jawab lane B dan C. Catatan sampingan dari pembacaan:
- `/commands/{client_id}/resolve` (`api.py:1222`) tidak menerima `account_id`. Route ini hanya mengubah status perintah UNKNOWN milik pengguna tunggal, tanpa dampak lintas akun pada model satu pengguna. INFO, tanpa tindakan.
