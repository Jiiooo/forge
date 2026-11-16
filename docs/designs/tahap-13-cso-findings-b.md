# Tahap 13, lane B: temuan audit (A3 HTTPS/Tailscale/PWA/Push, A5 sandbox Pine, A6 backup/restore)

Audit baca-saja, 2026-11-16. Tidak ada kode diubah, tidak ada uji dinamis (pembacaan kode + `icacls` pada folder data). Keparahan dinilai terhadap model ancaman §3a rencana. Rahasia tidak disalin.

**Ringkasan: KRITIS 0, TINGGI 0, SEDANG 0, RENDAH 4, INFO 5.** Tidak ada temuan yang memblokir order real, dan tidak ada temuan SEDANG di jalur uang/auth masuk.

| id | area | keparahan | ringkas |
|---|---|---|---|
| F-B01 | A3 push | RENDAH | endpoint langganan push boleh URL https apa saja (SSRF buta) |
| F-B02 | A6 | RENDAH | `mirror_files(prune_extra=True)` mengosongkan cermin lampiran bila folder sumber hilang |
| F-B03 | A6 | RENDAH | `restore` menghidupkan lagi sesi lama, saklar real akun, dan hash password dari backup |
| F-B04 | A6/A3 | RENDAH | folder data (DB, backup, `vapid.pem`) mewarisi ACL "Authenticated Users: Modify" |
| F-B05 | A3 | INFO | service worker menyimpan respons navigasi apa pun sebagai shell offline |
| F-B06 | A3 | INFO | tidak ada header CSP/X-Frame-Options/Referrer-Policy di respons aplikasi |
| F-B07 | A5 | INFO | sandbox Pine: celah teoretis CSP, DoS loop sinkron |
| F-B08 | A6 | INFO | isi backup: apa yang ada dan tidak ada |
| F-B09 | A6 | INFO | `restore`: file sembarang, cek server hidup lemah, salin tidak atomik |

Hasil positif (diperiksa, tanpa temuan): `-AllowHttp` tidak aktif tanpa sengaja; bind 0.0.0.0/LAN ditolak; pesan postMessage divalidasi sumbernya; hasil iframe disanitasi; tidak ada `innerHTML` di frontend; SW tidak menyentuh `/api/*`; kunci VAPID tidak di repo; payload push tanpa saldo/posisi.

---

## F-B01 (A3, RENDAH, keyakinan 8/10): endpoint push = URL https sembarang
**File:** `backend/tradedesk/push.py:60-61`, `api.py:1719-1725`, `push.py:141-151`
```python
if not isinstance(endpoint, str) or not endpoint.startswith("https://") or len(endpoint) > 2048:
    raise PushError("endpoint harus URL https://")
```
**Skenario:** perangkat tailnet dengan sesi sah (model 1 dengan cookie) memanggil `POST /api/push/subscriptions` dengan `endpoint=https://host-internal/...` lalu `POST /api/push/test`. Server (pywebpush/requests, mengikuti redirect) mengirim POST terenkripsi ke host itu: SSRF buta, dan `last_ok_at` di DB menjadi oracle keterjangkauan host. Penyerang juga bisa mengarahkan isi alert ke endpoint miliknya, tetapi ia sudah punya sesi sehingga bisa membaca alert yang sama lewat API. Batas 20 langganan, isi POST tetap, dampak kecil.
**Saran:** (opsional) izinkan hanya host push-service dikenal (`fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`), tolak IP literal/`localhost`, dan nonaktifkan redirect.

## F-B02 (A6, RENDAH, keyakinan 8/10): cermin lampiran bisa terhapus total
**File:** `backend/tradedesk/backup.py:218-222`, dipanggil dari `:248`
```python
if prune_extra and dst.is_dir():
    have = {f.name for f in src.iterdir()} if src.is_dir() else set()
    for f in dst.iterdir():
        if f.is_file() and f.name not in have:
            f.unlink(missing_ok=True)
```
**Skenario:** bila `journal-files` di folder DB hilang (terhapus malware/ransomware, folder DB dipindah, `TRADEDESK_DB` menunjuk lokasi baru), backup berikutnya (≤24 jam) menghapus semua lampiran di `backups/journal-files`, satu-satunya salinan lain. Kehilangan data, bukan kebocoran.
**Saran:** bila `src` bukan folder, lewati prune; atau tolak prune bila menghapus >50% file; atau pindahkan dulu ke folder sampah.

## F-B03 (A6, RENDAH, keyakinan 7/10): restore menghidupkan kembali state auth/real lama
**File:** `backend/tradedesk/backup.py:307-327`; skema `registry.py:54-55` (sessions), `registry.py:90,261-272` (kolom `real_enabled_at/real_login/real_server`)
```python
shutil.copy2(src, db)
```
**Skenario:** DB dikembalikan utuh dari backup lama, sehingga tabel `sessions` dan kolom saklar real ikut pulih. (a) Pengguna ganti password karena perangkat dicuri (`auth.py:55` menghapus semua sesi), lalu merestore backup dari sebelum itu: sesi perangkat curian hidup lagi sampai `expires`, dan hash password lama kembali. (b) Saklar real akun yang sudah dimatikan menyala lagi tanpa reauth. Untuk (b) tetap butuh `TRADEDESK_ALLOW_REAL=1` dan kecocokan login+server, jadi kunci tiga lapis tidak runtuh. Perlu tindakan pengguna (restore).
**Saran:** setelah `restore`, jalankan `DELETE FROM sessions` dan `UPDATE accounts SET real_enabled_at=NULL, real_login=NULL, real_server=NULL` pada DB hasil restore, cetak peringatan, tambah tes. Diteruskan ke lane A (A1/A2) karena menyangkut saklar real dan sesi.

## F-B04 (A6/A3, RENDAH, keyakinan 8/10): ACL folder data longgar
**Bukti:** `icacls backend\data`, `data\backups`, `data\vapid.pem` menunjukkan `NT AUTHORITY\Authenticated Users:(M)` dan `BUILTIN\Users:(RX)` (diwarisi dari akar `D:\`). Kode tidak mengatur izin: `push.py:46-51` (`vapid.save_key`), `backup.py:227,233`.
**Skenario:** akun Windows lain di PC (atau proses dengan hak pengguna biasa) bisa membaca DB (hash argon2, hash token sesi, rahasia langganan push, jurnal) dan `vapid.pem` (kirim push palsu ke perangkat pengguna), atau mengubah `real_enabled_at`. Untuk malware di akun yang sama (model 2) tidak ada tambahan; dampak tambahan hanya untuk akun lokal lain/tamu. PC pribadi, jadi RENDAH.
**Saran:** atur ACL folder `data` ke pengguna saat ini + SYSTEM (`icacls data /inheritance:r /grant:r "%USERNAME%:(OI)(CI)F" "SYSTEM:(OI)(CI)F"`), atau pindahkan data ke `%LOCALAPPDATA%`. Cukup masuk checklist pengguna bila tak ingin kode baru.

## F-B05 (A3, INFO, keyakinan 6/10): SW menyimpan respons navigasi apa pun
**File:** `frontend/public/sw.js:190-208`
```js
if (url.pathname.startsWith('/api/')) return
if (req.mode === 'navigate') { event.respondWith(navigate(req)); return }
...
if (res && res.ok) await cache.put(INDEX, res.clone())
```
**Skenario:** setiap navigasi same-origin selain `/api/…` yang menjawab 200 menimpa `/index.html` di cache. Jalur tak dikenal menjawab 404 (StaticFiles), jadi belum ditemukan respons berautentikasi yang tersimpan; `/api` tanpa garis miring bukan awalan `/api/` tetapi tidak terbukti menjawab 200. Cache hanya berisi shell publik, tidak ada kebocoran data; kerapuhan kecil.
**Saran:** simpan hanya bila `pathname` `/` atau `/index.html`; cek `pathname === '/api' || startsWith('/api/')`.

## F-B06 (A3, INFO, keyakinan 7/10): header keamanan respons tidak ada
**File:** `backend/tradedesk/api.py:1808-1809` (StaticFiles tanpa middleware header); hanya CSV dan lampiran memberi `nosniff` (`:555`, `:656`).
**Skenario:** halaman bisa dibingkai situs lain dan tanpa CSP. Dampak nyata kecil: cookie `SameSite=Strict` (`api.py:439`) tidak terkirim dari iframe lintas situs, tidak ada `innerHTML`, Origin diperiksa.
**Saran:** middleware `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, dan CSP (sesuaikan dengan iframe srcdoc Pine).

## F-B07 (A5, INFO, keyakinan 7/10): catatan sandbox Pine
**File:** `frontend/src/pine/host.ts:6,62,95-108,123,160`, `runner-src.ts:60-63`
Baik: `sandbox="allow-scripts"` tanpa same-origin/popups/forms/top-navigation; CSP `default-src 'none'`; `onMessage` menolak bila `ev.source !== frame.contentWindow` atau id tak dikenal (`host.ts:96-102`); `sanitizeResult` membatasi jenis, panjang, warna (regex hex), dan jumlah plot (`:29-57`); pelari di iframe hanya menerima pesan dari `parent` (`runner-src.ts:63`); tak ada `innerHTML` di frontend sehingga teks dari skrip tampil sebagai teks. `postMessage(..., '*')` tak terhindarkan untuk iframe origin `null`; data yang dikirim hanya bar pasar dan sumber skrip.
Celah teoretis: (1) `default-src` tidak meliputi `form-action` dan tidak memblokir WebRTC di semua browser; iframe tak punya data sensitif dan form diblokir sandbox, dampak nihil. (2) Loop sinkron: timer 3 dtk (`:154-158`) berjalan di thread induk; bila browser menaruh iframe origin-opak di proses yang sama (Safari iOS), tab induk ikut beku. Sudah tercatat RENDAH di TODOS (Web Worker). (3) `'unsafe-eval'` diperlukan PineTS.
**Saran:** tidak ada tindakan sebelum real. Murah: tambah `form-action 'none'; base-uri 'none'` di CSP srcdoc.

## F-B08 (A6, INFO, keyakinan 9/10): isi backup
Backup = salinan penuh `tradedesk.db` (`backup.py:231-236`) plus cermin lampiran jurnal. Berisi: hash argon2 password aplikasi (`auth.py:54`), SHA-256 token sesi aktif (`registry.py:54-55`; token mentah tidak ada sehingga tak bisa dipakai login), rahasia langganan push (`push.py:22-28`: `p256dh`, `auth`, endpoint), kolom saklar real akun, jurnal, layout. **Tidak berisi** password broker (tak pernah disimpan) maupun kunci VAPID (`vapid.pem` terpisah, tidak ikut backup). Backup tidak dienkripsi; perlindungan hanya ACL (F-B04), jadi backup yang disalin ke flashdisk/cloud membawa hash password dan rahasia push. Catat di checklist pengguna.

## F-B09 (A6, INFO, keyakinan 8/10): perilaku `restore`
**File:** `backup.py:299-327,351-353`
- Sumber boleh file mana saja yang lolos `integrity_check`; skema TradeDesk tidak diperiksa (`:312`). Aksi lokal pengguna, bukan jalur remote.
- Cek server hidup hanya `connect(settings.host, settings.port)` (`:299-304`); server di port/bind lain tak terdeteksi dan DB ditimpa saat dipakai. Salinan `pre-restore-*` ada (`:316-321`).
- `shutil.copy2(src, db)` tidak atomik: crash di tengah menghasilkan DB rusak (salinan lama aman).
**Saran:** salin ke `db.tmp` lalu `replace`; deteksi server lewat file kunci atau `/api/health`.

---

## Tidak ada temuan (bukti ringkas)
- **Bind/HTTP:** default `TRADEDESK_HOST=127.0.0.1` (`config.py:25`); `check_bind` menolak 0.0.0.0, non-Tailscale, tanpa password, tanpa `ALLOW_REMOTE=1` (`config.py:69-86`). `-AllowHttp` hanya lewat argumen eksplisit (`run-tailscale.ps1:113-116`); tak dipakai skrip `.ps1` lain (grep: hanya dokumen `instalasi-laptop-baru.md:216`). Mode HTTPS menghapus `ALLOW_REMOTE` (`:133`) dan gagal-tertutup bila `tailscale serve` gagal (`:140-148`). Cookie `Secure` hanya bila Origin https terdaftar (`api.py:441-447`).
- **PWA:** SW tidak menyentuh `/api/*`, non-GET, atau origin lain (`sw.js:204-207`); cache hanya `/assets/*`, ikon, shell. `notificationclick` hanya fokus/buka `/`.
- **Push:** VAPID di `data/vapid.pem` (diabaikan git lewat `backend/data/`), dibuat sekali, tidak di-log (`push.py:3,201`). Payload (`push.py:120-138`): simbol, harga, pesan alert, id akun; tanpa saldo, posisi, token. Rute push memakai `require_csrf` dan router bersesi; `/push/key` hanya kunci publik.
