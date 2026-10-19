# Rencana Tahap 4 — Replay & alert

Status: REVIEWED (/plan-eng-review 2026-10-19, laporan di akhir file); menunggu persetujuan pengguna sebelum implementasi
Dasar:
- docs/designs/tradedesk-foundation.md: tabel tahapan ("Replay + replay trading simulasi, alert di backend + notifikasi"), Premis 3 (kedalaman riwayat "Max bars in chart"), keputusan waktu UTC ms;
- mockup `mockup/app.js` (`toggleReplay`…`renderRBar`, `openAlert`/`addAlert`/`checkTrading`) dan halaman Rencana `mockup/index.html` (fase 4a–4d, tabel `alerts`, `replay_sessions`, event WS `alert`);
- hasil Tahap 3 (gambar, D4 jam server, D6 latest-wins, D7 antrian simpan 35c5e84).

## Tujuan
1. **Bar replay** seperti TradingView: pilih bar awal (klik di chart atau tanggal), lalu putar bar demi bar tanpa pernah menampilkan bar masa depan.
2. **Replay trading simulasi**: BUY/SELL/Flat dengan P/L dan win rate, **tidak pernah** menyentuh MT5. Hasil sesi disimpan.
3. **Alert harga di backend**: dicek di server dari tick worker, tetap jalan saat browser tertutup, garis alert di chart bisa digeser, notifikasi saat terpicu.

**Selesai bila** (dari mockup fase 4): replay berjalan tanpa melihat bar masa depan; hasil replay tercatat; alert terpicu dan muncul notifikasi.

**Belum termasuk:**
- replay intrabar dari data M1/tick (mockup: "tahap lanjut");
- alert pada gambar (trendline/kanal) dan alert indikator;
- PWA penuh, VPS, risk cockpit (Tahap 5).

## Hasil tahap sebelumnya yang dipakai ulang
- `GET /api/candles?…&limit&to` (maks 5000 bar, lazy-load lewat `to`) untuk data replay.
- `LiveChart.tsx`: data loader, pola overlay `tdTradeLine` (garis bisa digeser + chip konfirmasi) untuk garis alert dan garis posisi replay.
- Event WS + `Client` latest-wins/resync (D7 Tahap 2, D6 Tahap 3).
- Event `Tick` dari worker (bid/ask, UTC ms) dan langganan berhitung (`Supervisor.subscribe/unsubscribe`).
- `require_session`, `require_csrf` (`X-TradeDesk`), pola store SQLite WAL (`drawings.py`, `orders.py`).
- Gating jam server (D4 Tahap 3): `offset_known`.

## Keputusan yang diusulkan

### 1. Replay di sisi klien
- `frontend/src/replay/controller.ts` (murni, dites tanpa kanvas): memegang array bar penuh, indeks kursor, kecepatan, status play. Chart hanya menerima `bars[0..idx]`. Bar sesudah kursor **tidak pernah** masuk ke KLineChart, jadi indikator dan skala harga tidak bisa "mengintip".
- Data: saat replay dimulai di waktu `t0`, ambil `limit` bar sebelum `t0` (konteks, bawaan 1000) dan sampai 5000 bar sesudahnya (`to` maju bertahap). Riwayat dibatasi "Max bars in chart" terminal; bila tanggal terlalu lama, tanggal awal dibatasi ke bar tertua dengan pesan.
- Kontrol (bar replay di bawah chart, mengikuti mockup): ✂ pilih bar, tanggal, ⏮ mundur 1, ▶/⏸, ⏭ maju 1, kecepatan 0,5–10 bar/dtk, ⏩ kembali ke realtime, ✕ keluar. Shortcut: Spasi, Shift+→/←, Esc.
- Saat replay: tick live dan bar live untuk chart itu diabaikan; ganti TF selama replay memuat ulang data TF baru pada waktu kursor yang sama; ganti simbol keluar dari replay (seperti mockup, posisi replay ditutup dulu).
- Gambar: tetap tampil dan bisa diedit (disimpan normal, per simbol). Garis order/posisi nyata disembunyikan selama replay agar tidak tertukar dengan posisi simulasi.
- Badge "REPLAY" jelas di chart dan topbar; panel order nyata dinonaktifkan untuk chart yang sedang replay.

### 2. Replay trading simulasi
- `frontend/src/replay/sim.ts` (murni): posisi simulasi {side, lot, open, sl, tp, t}. Harga isi = close bar saat ini; BUY di ask = close + spread, SELL di bid = close. Spread = spread simbol saat replay dimulai (dari `symbol-info`), tetap selama sesi.
- P/L dihitung dengan `tick_value/tick_size` dari `symbol-info` (sama dengan `/api/calc`), dalam mata uang akun.
- SL/TP opsional: dicek per bar baru terhadap high/low. Bila SL dan TP tersentuh di bar yang sama, dianggap **SL dulu** (konservatif), dicatat di trade.
- Ringkasan sesi: jumlah transaksi, hasil, win rate, profit factor, drawdown maks.
- **Tidak ada jalur ke `/api/commands`.** Modul replay tidak mengimpor `sendCommand`; tes memastikan itu.
- Penyimpanan: tabel `replay_sessions` dan `POST /api/replay-sessions` saat sesi keluar/kembali ke realtime (bila ada transaksi). Daftar sesi di tab "Jurnal" panel bawah.

```
replay_sessions(
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, symbol TEXT NOT NULL, tf TEXT NOT NULL,
  start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,   -- UTC ms, waktu pasar yang diputar
  trades TEXT NOT NULL,                                 -- JSON, maks 500 trade
  result REAL NOT NULL, win_rate REAL, created_at INTEGER NOT NULL)
```

### 3. Alert harga di backend
Tabel baru:

```
alerts(
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, symbol TEXT NOT NULL,   -- simbol broker (harga beda antar broker)
  cond TEXT NOT NULL,          -- 'cross' | 'up' | 'down'
  price REAL NOT NULL,
  ref_side INTEGER NOT NULL,   -- -1 harga di bawah level saat dibuat/digeser, +1 di atas
  message TEXT NOT NULL, status TEXT NOT NULL,  -- 'active' | 'fired' | 'cancelled'
  version INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  fired_at INTEGER, fired_price REAL)
INDEX (account_id, status)
```

- **Pemeriksa di supervisor (proses utama, tanpa panggilan MT5):** `alerts.py` menerima setiap `Tick`. Harga pemicu = bid. Terpicu bila sisi harga terhadap level berbeda dari `ref_side` dan sesuai `cond` (`up`: dari bawah ke atas, `down`: dari atas ke bawah, `cross`: keduanya).
- `ref_side` disimpan (bukan "harga terakhir" di memori), sehingga celah harga saat server mati atau akhir pekan tetap memicu alert pada tick pertama sesudahnya.
- Sekali terpicu → `fired` (seperti mockup). Mengaktifkan ulang lewat tombol.
- **Langganan tick milik server:** saat start dan saat alert dibuat, supervisor berlangganan tick-saja (`tf=None`) untuk tiap (akun, simbol) dengan alert aktif; dilepas saat tidak ada alert aktif.
- Hanya akun dengan offset jam diketahui yang menampilkan waktu terpicu; pemicu sendiri tidak bergantung pada jam.
- Batas: 200 alert aktif per akun; pesan maks 200 karakter.
- **API** (wajib sesi; yang mengubah wajib `X-TradeDesk`):

| Metode | Path | Fungsi |
|---|---|---|
| GET | /api/alerts?account_id | daftar alert akun |
| POST | /api/alerts | buat (server menghitung `ref_side` dari bid terakhir; tanpa tick → 503) |
| PUT | /api/alerts/{id} | ubah harga/kondisi/pesan atau aktifkan ulang (body `version`, versi lama → 409; `ref_side` dihitung ulang) |
| DELETE | /api/alerts/{id} | hapus |

- **Event WS** `alert_fired {id, account_id, symbol, price, message, fired_at}` dan `alerts_changed {account_id}`. `alert_fired` tidak boleh hilang: ikut jalur latest-wins per id + resync (pola D6).

### 4. UI alert dan notifikasi
- Tombol ⏰ Alert di topbar (Alt+A), item "Tambah alert @ harga" di menu klik kanan, dialog: harga, kondisi, pesan.
- Garis alert oranye di chart, bisa digeser (overlay seperti garis order, dengan konfirmasi chip) → PUT.
- Tab "Alert" di panel bawah: simbol, kondisi, harga, pesan, status, waktu dibuat/terpicu, hapus, aktifkan ulang. Badge jumlah aktif.
- Saat terpicu: toast + suara pendek di semua tab yang terbuka; `Notification` browser bila izin diberikan dan konteksnya aman.
- **Notifikasi saat browser tertutup:** lihat "Pertanyaan terbuka" N1 (butuh keputusan pengguna).

### 5. Batch implementasi
| Batch | Isi | Selesai bila |
|---|---|---|
| 4a | `replay/controller.ts` + bar replay + shortcut + integrasi LiveChart | replay maju/mundur/play di PC dan HP, tidak ada bar masa depan di chart (tes + uji browser) |
| 4b | `replay/sim.ts` + BUY/SELL/Flat/SL/TP + ringkasan + `replay_sessions` + tab Jurnal | sesi tersimpan dan tampil setelah reload |
| 4c | backend `alerts.py` + API + pemeriksa + langganan tick server + event WS | pytest: pemicu cross/up/down, celah harga, restart |
| 4d | UI alert (dialog, garis, tab, klik kanan, toast) + notifikasi | alert terpicu di akun demo dan notifikasi muncul |

## Pertanyaan terbuka (untuk review)
- **N1 — saluran notifikasi saat browser/HP tertutup.** `Notification` dan Web Push hanya berjalan di konteks aman (HTTPS atau localhost). Akses HP saat ini `http://<magicdns>:8000` (bukan aman).
- **N2 — alert per akun atau per simbol kanonik.** Harga tiap broker berbeda, jadi rencana memilih per akun + simbol broker.

## Struktur file
```
backend/tradedesk/
  alerts.py         (baru: tabel, CRUD, pemeriksa, ref_side)
  replay_store.py   (baru: replay_sessions)
  api.py            (+ route alert & replay, event WS, langganan tick server)
  supervisor.py     (+ teruskan Tick ke pemeriksa alert)
backend/tests/test_alerts.py, test_replay_sessions.py
frontend/src/replay/  controller.ts, sim.ts, ReplayBar.tsx, useReplay.ts (+ *.test.ts)
frontend/src/alerts/  AlertDialog.tsx, AlertsTab.tsx, alertLines.ts, useAlerts.ts, notify.ts (+ tes)
frontend/src/components/LiveChart.tsx (+ mode replay, garis alert)
```

## Tes yang direncanakan
- controller: data chart tidak pernah berisi bar dengan waktu > kursor; maju/mundur; kecepatan; ganti TF mempertahankan waktu; batas awal riwayat.
- sim: P/L buy/sell dengan spread, SL/TP, SL dulu bila keduanya tersentuh, ringkasan; modul replay tidak mengimpor `sendCommand`.
- backend alert: CRUD, sesi + CSRF, versi 409, `ref_side`, pemicu cross/up/down, celah harga (tick pertama sesudah restart), sekali terpicu, langganan tick server dibuat/dilepas, event WS tidak hilang.
- replay_sessions: simpan, daftar, batas ukuran.
- Uji nyata: replay BTCUSD di akun demo; alert dekat harga di akun demo terpicu, tab tertutup lalu dibuka (status terpicu tercatat), notifikasi muncul.

## Risiko
- Riwayat terbatas "Max bars in chart" terminal: replay jauh ke belakang di TF kecil tidak mungkin.
- Tick dipolling 100–250 ms: lonjakan singkat di antara poll bisa terlewat oleh alert (lihat review).
- Notifikasi HP bergantung pada HTTPS (N1).

---

# Eng Review — Tahap 4 (/plan-eng-review, 2026-10-19)

Target: docs/designs/tahap-4-plan.md (rencana di atas, tidak diubah; keputusan di bawah).

## Scope record
- feature answers: tidak ada usulan pemotongan fitur (rencana sudah menunda intrabar, alert gambar/indikator, PWA).
- structure: D1 = A "Original arrangement" (jawaban D1, 2026-10-19).
- accepted scope: rencana di atas dengan susunan asli:
  - backend: tradedesk/alerts.py, tradedesk/replay_store.py, api.py, supervisor.py; tes test_alerts.py, test_replay_sessions.py;
  - frontend: replay/{controller, sim, ReplayBar, useReplay}, alerts/{AlertDialog, AlertsTab, alertLines, useAlerts, notify}, LiveChart.tsx.
- pending remedies: S2 (notifikasi) dan temuan Section 1–4.

## Scope Challenge findings
- **S1** [P1] (confidence: 9/10) backend/tradedesk/worker.py:136-141:
  ```
  elif isinstance(cmd, Unsubscribe):
      if cmd.tf:
          self.bar_subs.discard((cmd.symbol, cmd.tf))
          ...
      if not any(s == cmd.symbol for s, _ in self.bar_subs):
          self.tick_symbols.discard(cmd.symbol)
  ```
  - Rencana §3 "Langganan tick milik server: supervisor berlangganan tick-saja (`tf=None`)". Supervisor menghitung (simbol, None) dan (simbol, tf) sebagai kunci terpisah (supervisor.py:313-331), tetapi worker tidak tahu ada langganan tick-saja. Begitu chart terakhir untuk simbol itu ditutup, worker membuang simbol dari `tick_symbols`, dan pemeriksa alert berhenti menerima tick tanpa tanda. Alert tidak pernah terpicu.
  - Koreksi (implementasi wajib dari scope yang disetujui D1, tanpa pertanyaan): worker mencatat langganan tick-saja (`tick_only: set[str]`), dan `tick_symbols` dilepas hanya bila tidak ada bar_subs **dan** tidak ada tick-only. Tes regresi di test_worker: chart ditutup, alert tetap menerima tick. Bug yang sama kemungkinan memengaruhi kutipan watchlist hari ini (watchlist juga tick-saja).
  - Reviewer: plan-eng-review (Claude).
- **S2** [P1] (confidence: 9/10) backend/run-tailscale.ps1:14:
  ```
  $env:TRADEDESK_PUBLIC_ORIGINS = "http://${dns}:8000,http://${short}:8000"
  ```
  - Rencana §4 "`Notification` browser bila izin diberikan dan konteksnya aman" + desain "alert di backend + notifikasi". Akses HP memakai HTTP biasa, jadi di HP `Notification` dan Web Push tidak tersedia (keduanya wajib konteks aman). Di PC (`127.0.0.1`) bisa. Tanpa keputusan, notifikasi HP tidak pernah muncul. Lihat R1.

Reality rows:
REALITY: premise-table finding 6 klaim; 4 terverifikasi (Tick bid/ask UTC ms [protocol.py:123-129], langganan berhitung [supervisor.py:313-331], tick diteruskan ke hub [supervisor.py:241-242], candles limit/to maks 5000 [api.py:322-330]); unverified=2 (Max bars terminal cukup untuk replay, notifikasi HP) docs/designs/tahap-4-plan.md:23
REALITY: already-done pass belum ada kode replay/alert (grep replay/Notification di frontend/src kosong); tidak ada tabel alerts/replay_sessions backend/tradedesk/api.py:40
REALITY: surface-check finding route /api/candles, symbol-info, commands ada; tick-only unsubscribe worker salah (S1); Notification butuh konteks aman (S2) backend/tradedesk/worker.py:136
REALITY: binding-decisions pass keputusan Tahap 1b "akses jarak jauh hanya lewat Tailscale" dipertahankan; D4 Tahap 3 (jam server) dipakai ulang; D6/D7 latest-wins dipakai untuk alert_fired docs/designs/tahap-3-plan.md:283
REALITY: numbers finding semua angka [estimated]: konteks 1000 bar docs/designs/tahap-4-plan.md:39; 5000 bar maju [dari MAX_CANDLES, measured: api.py:323]; 200 alert aktif/akun docs/designs/tahap-4-plan.md:89; pesan 200 karakter; 500 trade/sesi; kecepatan 0,5–10 bar/dtk (mockup app.js:893)
REALITY: deferred-asks finding mockup fase 4 meminta 4a–4d, semuanya tercakup; "replay intrabar M1" (mockup index.html:254) ditunda ke TODO; journal umum (/api/journal) hanya sebagian (sesi replay + riwayat alert) mockup/index.html:206
REALITY: pr-count pass tidak ada .gstack/ship-policy.json; bawaan 1 PR per gelombang, commit per batch docs/designs/tahap-4-plan.md:1

Search: tidak dijalankan (Aside tidak dipakai di proyek ini); perilaku konteks aman untuk Notification/Push adalah spesifikasi web standar [Layer 1].

## Decision ledger

### R1: Saluran notifikasi alert saat HP/browser tertutup
Finding: S2, P1, confidence 9/10, backend/run-tailscale.ps1:14, reviewer: plan-eng-review (Claude)
Plan baseline: rencana §4 "Notification browser bila izin diberikan dan konteksnya aman"; N1 terbuka.
Runtime evidence: akses HP lewat `http://<magicdns>:8000` (run-tailscale.ps1:14); tidak ada service worker di frontend/src.
Comparison grid:
| Pilihan | Sekarang | A | B | C |
|---|---|---|---|---|
| Notifikasi saat app terbuka | belum ada | toast + suara + Notification | sama | sama |
| HP/browser tertutup | tidak ada | Web Push lewat HTTPS `tailscale serve` (service worker, VAPID, pywebpush) | pesan Telegram dari bot milik pengguna (token di env, bukan DB) | tidak ada; Web Push ke Tahap 5 (PWA) |
| Pihak ketiga | — | layanan push browser (Google FCM) hanya membawa teks alert terenkripsi | Telegram menerima teks alert | tidak ada |
| Origin/akses HP | http | https://<magicdns> ditambahkan ke allowlist, http tetap | tetap | tetap |
| S1 tick-only | koreksi wajib | tetap | tetap | tetap |
Question D2:
D2 — Bagaimana notifikasi alert sampai ke HP saat aplikasi tertutup?
Project/branch/task: main, review rencana docs/designs/tahap-4-plan.md.
ELI10: Alert dicek di server, jadi tetap terpicu walau browser tertutup. Masalahnya pengiriman kabar ke HP. Notifikasi browser hanya diizinkan di alamat aman (HTTPS), sedangkan HP Anda membuka aplikasi lewat http://...:8000. Jadi di HP notifikasi tidak akan muncul kecuali kita menambah HTTPS atau memakai saluran lain.
Stakes if we pick wrong: harga menyentuh level Anda saat HP di saku, dan Anda baru tahu setelah membuka aplikasi.
Recommendation: A because Tailscale sudah dipakai dan bisa memberi HTTPS gratis untuk nama PC Anda, sehingga notifikasi asli Android jalan tanpa layanan pihak ketiga yang membaca isi alert.
Completeness: A=10/10, B=9/10, C=6/10
Pros / cons:
A) HTTPS Tailscale + Web Push (recommended)
  ✅ Notifikasi Android asli muncul walau Chrome tertutup, seperti aplikasi biasa
  ✅ Tetap hanya lewat Tailscale; isi notifikasi terenkripsi ujung ke ujung
  ❌ Tambah `tailscale serve`, service worker, kunci VAPID, paket pywebpush (human: ~1,5 hari / CC: ~1 jam)
B) Bot Telegram milik Anda
  ✅ Paling sederhana dan andal; jalan di HP mana pun tanpa izin browser
  ✅ Riwayat alert tersimpan di chat Telegram
  ❌ Teks alert (simbol, harga) melewati server Telegram; perlu buat bot dan simpan token di env
C) Hanya saat aplikasi terbuka
  ✅ Tanpa infrastruktur baru; toast + suara + Notification di PC
  ✅ Web Push dikerjakan bersama PWA di Tahap 5
  ❌ Di HP tidak ada kabar sampai aplikasi dibuka; alert terlewat saat pasar bergerak
Net: notifikasi HP asli dengan kerja HTTPS, saluran Telegram yang mudah, atau tunda ke Tahap 5.
Header: Notifikasi
Options:
A) HTTPS Tailscale + Web Push
(recommended) `tailscale serve` memberi https://<magicdns> ke port 8000; origin https ditambah ke allowlist. Service worker + VAPID (kunci dibuat sekali, disimpan di file data), langganan push per perangkat di tabel push_subscriptions, backend kirim lewat pywebpush saat alert terpicu. Tes backend dengan pengirim palsu; uji nyata di HP.
B) Bot Telegram
Token bot dan chat id dari env (TRADEDESK_TELEGRAM_TOKEN/CHAT), bukan DB. Saat alert terpicu, backend kirim pesan lewat Bot API dengan antrian ulang. Tes dengan HTTP palsu.
C) Hanya saat aplikasi terbuka
Toast + suara + Notification (PC localhost) saja. Web Push dicatat ke TODOS untuk Tahap 5.

State: approved
Actual answer: A) HTTPS Tailscale + Web Push (recommended), jawaban D2, 2026-10-19
Accepted scope:
- `tailscale serve` memberi https://<magicdns> ke port 8000 (run-tailscale.ps1); origin https ditambah ke allowlist, http tetap.
- Service worker + kunci VAPID (dibuat sekali, disimpan di file data, bukan di repo); tabel push_subscriptions per perangkat; tombol "Aktifkan notifikasi" di pengaturan.
- Backend mengirim Web Push lewat pywebpush saat alert terpicu; langganan kedaluwarsa (404/410) dihapus.
- Tes backend dengan pengirim palsu; uji nyata di HP.
History: none

Scope Challenge result: scope accepted as-is (S1 koreksi wajib; S2 → D2 = A menambah Web Push ke batch 4d).

## Section 1 — Architecture review

```
Worker (poll 200 ms) ─Tick(bid,ask,UTC ms)─► Supervisor.on_event ─► api.on_sup_event
                                                   │                     ├─► Hub (quote ke browser)
                                                   │                     └─► AlertChecker.on_tick ──► alerts (SQLite WAL)
                                                   │                                │ terpicu: status=fired (CAS versi)
                                                   │                                ├─► Hub: alert_fired (latest-wins per id) + alerts_changed
                                                   │                                └─► Web Push (pywebpush, thread) ─► HP (D2)
 Supervisor.subscribe(akun, simbol, None) ◄── AlertChecker.sync_subscriptions (start + CRUD)   [S1: worker tick_only]
Browser: ReplayController (bars[0..idx] saja) → KLineChart; sim.ts lokal → POST /api/replay-sessions (tanpa /api/commands)
```

Temuan:
- **A1** [P2] (confidence: 8/10) backend/tradedesk/supervisor.py:241-242 (`elif isinstance(evt, Tick): self.on_event({"type": "tick", ...})`): tick hanya datang dari akun HEALTHY. Saat worker DEGRADED/RESTARTING/FAILED/IDENTITY_MISMATCH, alert akun itu diam. Rencana §3 tidak menyebutnya, jadi pengguna mengira alert terjaga padahal tidak. Lihat R2.
- **A2** [P2] (confidence: 8/10) rencana §3 "Harga pemicu = bid" + "Web Push" (D2): pengiriman push memanggil jaringan; bila dipanggil di loop event FastAPI secara sinkron, tick dan WS ikut tertahan. Koreksi tanpa ubah perilaku: kirim push lewat `asyncio.to_thread` dengan batas waktu 10 dtk dan tanpa menahan pemeriksa. Dicatat sebagai bagian implementasi D2.
- **A3** (info) keamanan: route alert/replay/push memakai `require_session` + `require_csrf` seperti drawings; pesan alert dirender sebagai teks (React meng-escape; payload push teks biasa).

### R2: Alert saat akun tidak sehat (tidak ada tick)
Finding: A1, P2, confidence 8/10, backend/tradedesk/supervisor.py:241-242, reviewer: plan-eng-review (Claude)
Plan baseline: rencana §3 tidak mengatur; D2 = A (Web Push) disetujui.
Runtime evidence: tick hanya dipancarkan worker yang sedang polling; state akun di supervisor (STARTING/HEALTHY/DEGRADED/RESTARTING/IDENTITY_MISMATCH/NEEDS_LOGIN/FAILED).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Tanda di UI (tab Alert, garis alert) | tidak ada | "Tidak dipantau" + garis abu-abu putus-putus selama akun tidak HEALTHY | sama |
| Kabar ke HP | tidak ada | satu Web Push "Alert akun X tidak dipantau" bila tidak HEALTHY > 60 dtk dan ada alert aktif; satu lagi saat pulih | tidak ada |
| Celah harga saat pulih | ref_side (rencana §3) | tetap memicu pada tick pertama | sama |
| D2 Web Push | approved A | tetap | tetap |
Question D3:
D3 — Beri tahu bila alert sedang tidak dipantau (akun putus)?
Project/branch/task: main, review rencana docs/designs/tahap-4-plan.md.
ELI10: Alert hanya bisa dicek kalau terminal MT5 akun itu tersambung dan mengirim harga. Kalau terminal putus, login hilang, atau sedang restart, alert diam saja. Rencana belum memberi tanda, jadi Anda bisa mengira alert berjaga padahal tidak.
Stakes if we pick wrong: terminal mati malam hari, harga lewat level Anda, dan tidak ada kabar apa pun sampai pagi.
Recommendation: A because diam tanpa tanda adalah kegagalan paling buruk untuk alert, dan Web Push dari D2 sudah tersedia sehingga tambahannya kecil.
Completeness: A=10/10, B=7/10
Pros / cons:
A) Tanda di UI + kabar ke HP (recommended)
  ✅ Tab Alert dan garis di chart jelas menunjukkan "Tidak dipantau" selama akun putus
  ✅ HP menerima satu kabar saat putus lebih dari 60 detik dan satu saat pulih
  ❌ Tambah pelacak status akun di pemeriksa alert dan tesnya (human: ~3 jam / CC: ~15 menit)
B) Tanda di UI saja
  ✅ Tidak ada notifikasi tambahan yang bisa mengganggu
  ✅ Kode paling kecil: status akun sudah dikirim ke browser
  ❌ Saat aplikasi tertutup Anda tidak tahu alert berhenti dipantau
Net: satu kabar tambahan agar alert tidak pernah diam tanpa tanda.
Header: Tak dipantau
Options:
A) Tanda di UI + kabar ke HP
(recommended) Selama akun tidak HEALTHY: baris tab Alert berlabel "Tidak dipantau", garis alert abu-abu putus-putus. Bila tidak HEALTHY > 60 dtk dan ada alert aktif: satu Web Push; satu lagi saat pulih. Tes pytest dengan jam palsu.
B) Tanda di UI saja
Label "Tidak dipantau" dan garis abu-abu selama akun tidak HEALTHY; tidak ada notifikasi tambahan.

State: approved
Actual answer: A) Tanda di UI + kabar ke HP (recommended), jawaban D3, 2026-10-19
Accepted scope:
- Selama akun tidak HEALTHY: baris tab Alert berlabel "Tidak dipantau", garis alert abu-abu putus-putus.
- Bila tidak HEALTHY > 60 dtk dan ada alert aktif: satu Web Push; satu lagi saat pulih.
- Tes pytest dengan jam palsu.
History: none

Section 1 dispositions: A1 accepted (D3 = A); A2 koreksi implementasi D2 (push di thread, batas 10 dtk); A3 info.

## Section 2 — Code quality review

Temuan:
- **Q1** [P1] (confidence: 9/10) rencana §1 "ganti TF selama replay memuat ulang data TF baru pada waktu kursor yang sama". Bar TF besar yang memuat kursor sudah berisi masa depan: kursor M15 di 10:15, bar H1 10:00 dari MT5 punya high/low/close sampai 10:59. Tujuan "tanpa pernah menampilkan bar masa depan" dilanggar diam-diam. Lihat R3.
- **Q2** [P2] (confidence: 8/10) rencana §2 "Harga isi = close bar saat ini": entry di close bar yang sudah tampil adalah harga yang memang sudah terlihat; tidak ada lookahead. SL/TP dicek mulai bar **berikutnya** (bar entry tidak dicek), aturan "SL dulu" bila keduanya tersentuh. Koreksi teks rencana tanpa ubah perilaku: ditulis eksplisit di sim.ts dan tesnya.
- **Q3** [P2] (confidence: 7/10) rencana §2 "POST /api/replay-sessions saat sesi keluar": tab ditutup di tengah sesi membuang hasilnya. Koreksi kecil dengan pola yang sudah ada (D7 Tahap 3): kirim dengan `fetch keepalive` saat `pagehide`, id sesi dari browser sehingga POST ulang idempoten (PUT-like, id sama → ditimpa).

### R3: Ganti timeframe saat replay
Finding: Q1, P1, confidence 9/10, docs/designs/tahap-4-plan.md §1 ("memuat ulang data TF baru pada waktu kursor yang sama"), reviewer: plan-eng-review (Claude)
Plan baseline: rencana §1 seperti di atas; D1–D3 disetujui.
Runtime evidence: `/api/candles` mengembalikan bar MT5 lengkap (copy_rates), termasuk bar TF besar yang belum selesai pada waktu kursor (worker.py candles).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Bar TF besar yang memuat kursor | tampil lengkap (bocor) | dibangun dari bar TF kecil sampai kursor (bar parsial) | tidak ditampilkan; kursor mundur ke bar terakhir yang sudah tutup di TF baru |
| Langkah replay di TF besar | 1 bar TF besar | maju per bar TF dasar (bar terakhir tumbuh) | 1 bar TF besar |
| Data tambahan | — | candles TF dasar untuk rentang yang sama | tidak ada |
| D1–D3 | approved | tetap | tetap |
Question D4:
D4 — Saat ganti timeframe di tengah replay, bagaimana bar yang belum selesai?
Project/branch/task: main, review rencana docs/designs/tahap-4-plan.md.
ELI10: Misalnya Anda replay di M15 sampai jam 10:15 lalu pindah ke H1. Candle H1 jam 10:00 dari MT5 sudah berisi harga sampai 10:59, artinya Anda melihat 45 menit masa depan. Kita harus memilih: membangun candle H1 "setengah jadi" dari data M15, atau mundur ke candle H1 terakhir yang sudah tutup.
Stakes if we pick wrong: latihan replay Anda curang tanpa sadar, dan win rate hasil replay terlalu bagus.
Recommendation: A because perilakunya sama dengan TradingView dan waktu replay tidak mundur, sementara kerja tambahannya hanya agregasi bar murni yang mudah dites.
Completeness: A=10/10, B=8/10
Pros / cons:
A) Bangun bar parsial dari TF kecil (recommended)
  ✅ Waktu replay tetap 10:15 di semua TF; candle H1 terakhir tumbuh mengikuti M15
  ✅ Mesin replay selalu melangkah per TF dasar, jadi tidak ada TF yang bisa bocor
  ❌ Perlu agregasi OHLCV dan unduhan data TF dasar (human: ~1 hari / CC: ~30 menit)
B) Mundur ke bar yang sudah tutup
  ✅ Sangat sederhana: potong data di bar tutup terakhir
  ✅ Tidak ada data tambahan yang diunduh
  ❌ Waktu replay meloncat mundur (bisa sampai 1 hari di D1) setiap ganti ke TF besar
Net: replay yang mulus lintas TF dengan agregasi kecil, atau potong sederhana dengan waktu meloncat.
Header: Ganti TF
Options:
A) Bangun bar parsial dari TF kecil
(recommended) Replay menyimpan TF dasar (TF saat mulai). Chart di TF lebih besar dibangun dari bar TF dasar sampai kursor (bar terakhir parsial). Ganti ke TF lebih kecil dari dasar: TF dasar berganti dan data dimuat ulang sampai waktu kursor. Tes agregasi di controller.test.ts.
B) Mundur ke bar yang sudah tutup
Saat ganti TF, kursor dipindah ke bar terakhir TF baru yang sudah tutup sebelum waktu kursor, dengan pesan. Tes di controller.test.ts.

State: approved
Actual answer: A) Bangun bar parsial dari TF kecil (recommended), jawaban D4, 2026-10-19
Accepted scope:
- Replay menyimpan TF dasar (TF saat mulai); chart TF lebih besar dibangun dari bar TF dasar sampai kursor (bar terakhir parsial).
- Ganti ke TF lebih kecil dari dasar: TF dasar berganti dan data dimuat ulang sampai waktu kursor.
- Tes agregasi di controller.test.ts.
History: none

Section 2 dispositions: Q1 accepted (D4 = A); Q2 koreksi teks (SL/TP mulai bar berikutnya, SL dulu); Q3 koreksi (keepalive + id sesi dari browser, idempoten).

## Section 3 — Test review

Framework (CLAUDE.md "Testing"): pytest + fake_mt5 (backend), Vitest + Testing Library (frontend, jsdom).

```
CODE PATHS                                                   USER FLOWS
[+] worker.py Subscribe/Unsubscribe (S1)                     [+] Replay (PC/HP)
  ├── [★★ TESTED] bar sub + tick — tests/test_worker.py        ├── [GAP] Klik bar / pilih tanggal → replay mulai [→E2E uji nyata]
  └── [GAP] CRITICAL tick-only bertahan saat chart ditutup     ├── [GAP] Play/pause/maju/mundur, Spasi/Shift+→
[+] alerts.py                                                  ├── [GAP] Ganti TF → bar parsial, waktu sama (D4)
  ├── [GAP] CRUD, sesi + CSRF, versi 409, batas 200/200 char   ├── [GAP] Ganti simbol → keluar replay, posisi ditutup
  ├── [GAP] ref_side dihitung dari bid; tanpa tick → 503       └── [GAP] Tanggal lebih tua dari riwayat → dibatasi + pesan
  ├── [GAP] cross/up/down, sisi sama → tidak terpicu          [+] Replay trading
  ├── [GAP] celah harga: tick pertama sesudah restart memicu   ├── [GAP] BUY/SELL/Flat, P/L dengan spread
  ├── [GAP] sekali terpicu (dua tick cepat → satu event)       ├── [GAP] SL/TP mulai bar berikutnya, SL dulu (Q2)
  ├── [GAP] langganan tick server dibuat/dilepas               ├── [GAP] Keluar/tab ditutup → sesi tersimpan (Q3)
  ├── [GAP] "tidak dipantau" + push > 60 dtk + pulih (D3)      └── [GAP] Tidak ada jalur ke /api/commands
  └── [GAP] alert_fired latest-wins per id + resync          [+] Alert
[+] push (D2)                                                  ├── [GAP] Buat dari tombol/Alt+A/klik kanan → garis oranye
  ├── [GAP] kirim saat terpicu (pengirim palsu)                ├── [GAP] Geser garis → PUT, ref_side baru
  ├── [GAP] 404/410 → langganan dihapus                        ├── [GAP] Terpicu: toast + suara di semua tab
  └── [GAP] gagal/timeout tidak menahan pemeriksa (A2)         ├── [GAP] [→E2E] HP terkunci → Web Push muncul (D2)
[+] replay_store.py                                            └── [GAP] Akun putus → "Tidak dipantau" (D3)
  └── [GAP] simpan (id sama ditimpa), daftar, batas 500 trade
[+] replay/controller.ts, sim.ts (murni)
  ├── [GAP] chart tidak pernah berisi bar > kursor
  ├── [GAP] agregasi bar parsial TF besar (D4)
  └── [GAP] sim P/L, SL/TP, ringkasan (PF, DD maks)
[+] regresi
  ├── [★★★ TESTED] latest-wins + resync — tests/test_quotes.py
  └── [★★★ TESTED] tradeLines geser + chip — tradeLines.test.tsx

COVERAGE: 3/33 jalur dites (regresi yang ada) | GAPS: 30, semuanya masuk rencana tes; 2 [→E2E]
```

Legend: ★★★ perilaku + edge + error | ★★ jalur utama | [GAP] belum ada tes | [→E2E] uji nyata

**Kontrak regresi (CRITICAL, dari S1):** langganan bar+tick chart tetap seperti sekarang (test_worker yang ada); tambahan asersi: setelah Unsubscribe bar terakhir, simbol dengan langganan tick-saja tetap di `tick_symbols`; tanpa tick-saja tetap dilepas (perilaku lama). Ini implementasi wajib scope D1, tanpa pertanyaan baru.

**Tes yang ditambahkan:**
- `backend/tests/test_worker.py` (perluas): tick-only bertahan/lepas.
  - Value: protects=alert tetap menerima tick saat chart ditutup; fails_when=Unsubscribe membuang simbol tick-only; why_new=tes lama tidak punya tick-only; seam=none; no_claim=MT5 nyata (fake_mt5)
- `backend/tests/test_alerts.py`: CRUD, CSRF, 409, ref_side, cross/up/down, celah harga, sekali terpicu, langganan, D3 dengan jam palsu, latest-wins, push palsu (kirim, 410 hapus, timeout).
  - Value: protects=alert terpicu tepat sekali dan tidak pernah diam tanpa tanda; fails_when=aturan sisi, CAS status, atau langganan rusak; why_new=modul baru; seam=pengirim push disuntik (dipakai juga oleh produksi untuk pywebpush); no_claim=pengiriman FCM nyata
- `backend/tests/test_replay_sessions.py`: simpan idempoten, daftar, batas.
  - Value: protects=hasil replay tidak hilang atau ganda; fails_when=id sama membuat baris baru; why_new=tabel baru; seam=none; no_claim=none beyond protects
- `frontend/src/replay/controller.test.ts`, `sim.test.ts`: tanpa bar masa depan, agregasi D4, P/L, SL/TP, ringkasan, modul tidak mengimpor sendCommand.
  - Value: protects=replay jujur dan hasil benar; fails_when=bar sesudah kursor bocor ke chart; why_new=modul baru; seam=none; no_claim=render KLineChart (jsdom)
- `frontend/src/alerts/*.test.tsx`: dialog, garis geser → PUT, toast saat alert_fired, label "Tidak dipantau".
  - Value: protects=alert yang dibuat/digeser sesuai yang dikirim; fails_when=harga garis tidak sama dengan PUT; why_new=UI baru; seam=none; no_claim=izin Notification nyata
- [→E2E] uji nyata: replay BTCUSD akun demo (ganti TF, keluar → sesi tersimpan), alert dekat harga terpicu dengan tab tertutup, Web Push di HP lewat https Tailscale, worker dimatikan → "Tidak dipantau" + push.

Tests made obsolete: tidak ada.

Section 3 dispositions: tidak ada pilihan baru; tes di atas adalah bukti wajib untuk scope D1–D4.

## Section 4 — Performance review
- P1 [P3] (confidence: 8/10) pemeriksa alert dipanggil per tick di loop event: indeks dict (akun, simbol) → daftar alert aktif (≤ 200/akun), skala ≈ 5 tick/dtk × jumlah simbol beralert [estimated]. Tulis DB hanya saat terpicu/D3. Tidak ada perubahan.
- P2 [P2] (confidence: 7/10) replay di 10 bar/dtk menghabiskan 5000 bar maju dalam ±8 menit. Koreksi tanpa ubah perilaku: controller memuat blok berikutnya (`to` maju) saat sisa < 500 bar, tanpa menjeda play.
- P3 [P3] (confidence: 7/10) agregasi D4 di setiap langkah: hitung ulang hanya bar terakhir (inkremental), bukan seluruh array.

Section 4 dispositions: P1 info; P2 dan P3 koreksi implementasi.

## Outside Voice
outside_status: disabled (`codex_reviews` dimatikan atas pilihan pengguna).

## Final planning decisions
TODOS.md: 2 item, masing-masing ditanyakan:
- D5 = A "Tambah ke TODOS.md": replay intrabar dari data M1 (P3).
- D6 = A "Tambah ke TODOS.md": alert pada gambar dan indikator (P2).

Approval readiness: PASS — scope record D1 = A; R1 (D2 = A), R2 (D3 = A), R3 (D4 = A); TODO D5 = A, D6 = A. Koreksi wajib tanpa pertanyaan: S1 (implementasi scope D1), A2/P2/P3 (implementasi D2/batch 4a), Q2/Q3 (koreksi teks dan pola D7 Tahap 3 yang sudah ada).

## NOT in scope
- Replay intrabar dari data M1: TODOS (D5); aturan "SL dulu" dipakai sementara.
- Alert pada gambar dan indikator: TODOS (D6).
- Pending order di replay trading: mockup hanya BUY/SELL/Flat.
- Jurnal umum `/api/journal` (order, perubahan): hanya sesi replay dan riwayat alert di Tahap 4.
- PWA penuh (manifest, install, offline), VPS, backup: Tahap 5. D2 hanya menambah service worker untuk push.

## What already exists
- `/api/candles` (limit/to, maks 5000): sumber data replay.
- Pola overlay garis geser + chip (`chart/tradeLines.ts`, T5 Tahap 2): garis alert.
- `Client.pending_trade` latest-wins + resync (D7 Tahap 2, D6 Tahap 3): ditambah `alert_fired` per id dan `alerts_changed` per akun.
- `Supervisor.subscribe` berhitung: dipakai pemeriksa alert dengan `tf=None` (setelah koreksi S1 di worker).
- `require_session`/`require_csrf`, pola store SQLite WAL (`drawings.py`): alerts, replay_sessions, push_subscriptions.
- Antrian simpan + keepalive (D7 Tahap 3, `drawing/store.ts`): pola untuk simpan sesi replay saat tab ditutup (Q3). Tidak diekstraksi jadi helper: kontraknya beda (antrian per objek berversi vs satu POST idempoten).

## Failure modes
| Jalur | Kegagalan nyata | Tes / penanganan | Terlihat pengguna? |
|---|---|---|---|
| Alert | chart terakhir ditutup, tick berhenti | koreksi S1 + tes regresi | (dicegah) |
| Alert | terminal putus / login hilang | "Tidak dipantau" + push > 60 dtk (D3) | ya |
| Alert | server mati saat harga lewat level | ref_side memicu di tick pertama sesudahnya | ya, terlambat tapi terpicu |
| Alert | dua tick cepat | CAS status active→fired, satu event | ya, sekali |
| Push | langganan HP kedaluwarsa (410) | hapus langganan, tes | tidak (toast tetap di tab terbuka) |
| Push | FCM lambat | thread + timeout 10 dtk (A2) | tidak, pemeriksa tetap jalan |
| Replay | ganti TF memperlihatkan masa depan | bar parsial (D4) + tes | (dicegah) |
| Replay | tab ditutup di tengah sesi | keepalive + id idempoten (Q3) | sesi tetap tersimpan |
| Replay | tanggal lebih tua dari riwayat terminal | dibatasi + pesan | ya |
| Replay trading | tertukar dengan order nyata | tanpa impor sendCommand + tes; panel order nonaktif | ya, badge REPLAY |

Critical gaps: 0.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| 4a+4b Replay | frontend/src/replay, frontend/src/components (LiveChart), backend replay_store + api route | — |
| 4c Alert backend + push | backend/tradedesk (alerts, worker, supervisor, api, push), backend/tests | — |
| 4d Alert UI + notifikasi | frontend/src/alerts, frontend service worker, LiveChart | 4c |

- Lane A: 4a → 4b (replay, frontend-dominan).
- Lane B: 4c → 4d (alert).
- Conflict flags: `api.py` disentuh 4b (satu route) dan 4c; `LiveChart.tsx` disentuh 4a dan 4d. Sesuai aturan proyek (satu penulis kode dalam satu waktu), jalankan berurutan: 4c → 4a → 4b → 4d.

## Implementation Tasks
Asumsi effort: fitur ~30x, tes ~50x (human ÷ CC).

- [ ] **T1 (P1, human: ~1 hari / CC: ~40 menit)** — backend — tick-only di worker (S1), alerts.py + API + pemeriksa ref_side + langganan server + alert_fired/alerts_changed latest-wins, "tidak dipantau" (D3)
  - Surfaced by: S1; rencana §3; R2 (D3)
  - Files: backend/tradedesk/{worker,supervisor,alerts,api}.py, backend/tests/{test_worker,test_alerts,test_quotes}.py
  - Verify: `pytest -q`
- [ ] **T2 (P1, human: ~1,5 hari / CC: ~1 jam)** — backend+infra — Web Push: tailscale serve HTTPS, origin https, VAPID, push_subscriptions, pywebpush di thread (A2), 404/410
  - Surfaced by: R1 (D2); A2
  - Files: backend/run-tailscale.ps1, backend/tradedesk/{push,api,config}.py, backend/pyproject.toml, backend/tests/test_alerts.py
  - Verify: `pytest -q` (pengirim palsu)
- [ ] **T3 (P1, human: ~2 hari / CC: ~1 jam)** — frontend — Batch 4a: controller (tanpa bar masa depan, bar parsial D4, muat blok maju P2/P3), ReplayBar, shortcut, LiveChart mode replay
  - Surfaced by: rencana §1; R3 (D4); P2; P3
  - Files: frontend/src/replay/{controller,ReplayBar,useReplay}.ts(x), frontend/src/components/LiveChart.tsx
  - Verify: `npm test` + uji browser
- [ ] **T4 (P1, human: ~1 hari / CC: ~40 menit)** — fullstack — Batch 4b: sim.ts (SL/TP mulai bar berikutnya, SL dulu), ringkasan, replay_store + POST idempoten + keepalive, tab Jurnal
  - Surfaced by: rencana §2; Q2; Q3
  - Files: frontend/src/replay/sim.ts, backend/tradedesk/{replay_store,api}.py, backend/tests/test_replay_sessions.py
  - Verify: `npm test`, `pytest -q`
- [ ] **T5 (P1, human: ~2 hari / CC: ~1 jam)** — frontend — Batch 4d: dialog, garis alert geser, tab Alert, klik kanan, toast + suara, service worker + tombol aktifkan notifikasi, label "Tidak dipantau"
  - Surfaced by: rencana §4; D2; D3
  - Files: frontend/src/alerts/*, frontend/public/sw.js, frontend/src/components/LiveChart.tsx
  - Verify: `npm test` + uji browser
- [ ] **T6 (P1, human: ~3 jam / CC: ~20 menit)** — uji nyata — replay BTCUSD demo (ganti TF, sesi tersimpan), alert terpicu dengan tab tertutup, Web Push di HP, worker dimatikan → tidak dipantau
  - Surfaced by: Section 3 [→E2E]
  - Verify: hasil dicatat di dokumen ini

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (S1 koreksi wajib, S2 → D2)
- Reality rows: 7/7 applicable rows emitted, 2 unverified premises
- Architecture Review: 2 issues found (+1 info)
- Code Quality Review: 3 issues found
- Test Review: diagram produced, 30 gaps identified (semuanya masuk rencana tes)
- Performance Review: 2 issues found (+1 info)
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 2 items proposed to user (D5, D6; keduanya ditambahkan)
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex, disabled (codex_reviews dimatikan)
- Parallelization: 2 lanes, dijalankan berurutan (satu penulis kode)
- Lake Score: 3/3 = answers picking a 10/10 option / answers scored for Completeness

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (`codex-plan-review`, otomatis setelah eng review) | Independent 2nd opinion | 5 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 5 | ISSUES OPEN (PLAN) | 37 issues, 0 critical gaps (semua temuan sudah diputuskan; 30 adalah celah tes yang masuk rencana tes) |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (`codex_reviews` dimatikan pengguna); tidak ada reviewer pengganti.
- **VERDICT:** belum ada review yang CLEAR; eng review required (status issues_open karena temuan dicatat sebagai pekerjaan T1–T6, bukan karena keputusan terbuka). Rencana siap diimplementasikan setelah pengguna menyetujui.

NO UNRESOLVED DECISIONS

## Hasil uji nyata Tahap 4 (T6, 2026-10-19)

Server uji `127.0.0.1:8011` (DB + password uji di scratchpad, bukan milik pengguna), akun demo `exness-demo-1`, BTCUSD. Server uji kedua `:8012` untuk D3. Tidak ada kode yang diubah. Terminal MT5 pengguna tidak disentuh.

| Langkah | Hasil | Bukti |
|---|---|---|
| 1. Tes otomatis | **LULUS** | `pytest -q` 302 lulus; `npm test` 205 lulus (24 berkas); `npm run build` OK; `npx vitest run` 3x berturut-turut semuanya hijau, `drawing/PositionOrder.test.tsx` tidak goyah. `git status` bersih di awal. |
| 2. Replay tanpa bocor | **LULUS** | Kursor 02:15 UTC (M15). Bar H1 02:00 di chart replay: O 82352.07 H 82515.58 L 82255.24 C 82270.04 Vol 2134 = agregasi 2 bar M15 (02:00, 02:15) dari `GET /api/candles` (sama persis). Bar H1 penuh milik broker: H 82722.90, C 82609.93, Vol 4717 (tidak terlihat di replay). Ganti ke M5 lalu H4 lalu M15: waktu kursor tetap 09:15 (waktu lokal UTC+7). Catatan: bar M15 yang masih berjalan saat replay dimulai berisi data pada saat dimuat (bukan kebocoran, tetapi beda dari `/api/candles` yang dipanggil kemudian). H4/D1: bar broker akun ini jatuh di 00:00 UTC (server broker UTC+0), jadi batas UTC pada agregasi sama; selisih karena offset server TIDAK teramati di akun ini, risiko tetap ada untuk broker ber-offset. |
| 3. Replay trading | **LULUS** | BUY, SELL dengan SL, Flat -> 2 trx (-2.72 USD). Tab dipindahkan tanpa keluar (pagehide) -> `POST /api/replay-sessions` 200 dan sesi 23a66875 (2 trx) ada di daftar. `GET /api/commands` = `[]`, `/api/positions` = `[]`, `/api/orders` = `[]`, log server 0x `POST /api/commands`. Sesi T4 juga tampil di Jurnal setelah reload. Catatan: pagehide diuji dengan navigasi tab, bukan menutup jendela. |
| 4. Alert tab tertutup | **LULUS** | Alert Crossing @ 82726.56 (bid 82701.56) dibuat 11:48:04; seluruh tab ditutup (pane browser ditutup). Polling `GET /api/alerts`: status `fired`, fired_price 82733.61, fired_at 1792385305089 (11:48:25). Dipicu server sendiri tanpa klien WS. Alert dibuat lewat API dengan cookie sesi (ref_side dihitung server), bukan lewat dialog (dialog sudah teruji di T5). |
| 5. Geser garis alert | **BELUM DIUJI (UI)** | Klik pilih + `left_click_drag` pada garis tidak memunculkan chip (drag sintetis tidak menggerakkan overlay, sama seperti T5); harga di server tetap 82726.56 versi 3. Sebagai pengganti hanya endpoint: `PUT version=3 price=82900` -> versi 4, ref_side dihitung ulang (-1); PUT dengan versi lama -> 409. Jalur geser->chip->PUT hanya diuji Vitest. |
| 6. Tidak dipantau (D3) | **LULUS sebagian** | DB uji terpisah + `accounts.json` dengan terminal `D:\tidak-ada\terminal64.exe` (akun `ghost-1`, state RESTARTING, tanpa menyentuh terminal pengguna), alert aktif dimasukkan lewat DB uji, plus 1 langganan push palsu. `GET /api/alerts` -> `monitored: false`; tab Alert menampilkan peringatan "Akun tidak dipantau..." dan status "Tidak dipantau" (screenshot). Setelah ±75 dtk log memuat tepat satu `Push gagal (WebPushException): Invalid p256dh key specified` (langganan palsu), dan tetap 1 setelah 2,5 menit: notify "unmonitored" dikirim sekali. **BELUM DIUJI**: garis abu-abu putus-putus di chart (akun tidak sehat tidak punya chart, hanya Vitest) dan notify "monitored" saat pulih (akun uji tidak bisa pulih; hanya pytest). |
| 7. Tab Alert 375 px | **LULUS sebagian** | Emulasi 375 px: tab Alert, badge, peringatan, tombol "Aktifkan notifikasi" terbaca. **Temuan:** tabel melebar; kolom Status terpotong dan kolom Dibuat serta tombol ↻/✕ berada di luar layar (harus geser horizontal). Dialog lembar bawah sudah teruji di T5. Bukan perbaikan T6; usul perbaikan ke TODOS. |
| 8. HP + Web Push | **BELUM DIUJI** | Di browser pane izin notifikasi "denied" (pesan tampil rapi), jadi pendaftaran push/"Kirim uji"/`sw.js` belum pernah jalan nyata. Instruksi untuk pengguna di bawah. |

### Instruksi uji di HP (untuk pengguna)
1. Aktifkan "HTTPS Certificates" di admin console Tailscale (DNS) bila belum.
2. `powershell -ExecutionPolicy Bypass -File backend\run-tailscale.ps1` (pertama kali `tailscale serve` bisa meminta konfirmasi; bila gagal skrip tetap jalan lewat http).
3. Di Chrome Android buka `https://<magicdns>`, login, tab Alert -> "Aktifkan notifikasi" -> izinkan -> "Kirim uji" -> notifikasi muncul walau Chrome ditutup.
4. Buat alert dekat harga, kunci HP -> notifikasi alert muncul.
5. Cek juga klik bar replay dengan ketukan dan geser garis alert dengan jari (belum pernah diuji di layar sentuh/drag nyata).

### Pembersihan
Alert dan 2 sesi replay uji dihapus, kedua server uji dihentikan. Tidak ada perintah, posisi, atau order baru di akun demo dari uji ini (`/api/commands`, `/api/positions`, `/api/orders` kosong; 0 `POST /api/commands` di log). DB dan password pengguna tidak disentuh.
