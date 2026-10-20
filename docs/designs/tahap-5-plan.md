# Rencana Tahap 5 — HP (PWA), keamanan, backup, chart lanjutan, risk cockpit

Status: APPROVED oleh pengguna (2026-10-19); implementasi dimulai setelah gerbang G1 (5A) dan G2 (5C)
Dasar:
- docs/designs/tradedesk-foundation.md: tabel tahapan baris 5 ("PWA, pindah VPS, backup, risk cockpit (perbandingan risiko per akun; kirim order ke banyak akun hanya untuk demo sampai teruji, konfirmasi per akun)"), "Versi terkuat" risk cockpit (baris 37);
- mockup `mockup/index.html` fase 5 (5a PWA, 5b login + listen hanya LAN/Tailscale, 5c audit `/cso`, 5d VPS, 5e backup + rotasi log, 5f multi-akun);
- TODOS.md: prasyarat "sebelum Tahap 5" dan item yang ditunda ke Tahap 5;
- jawaban pengguna 2026-10-19 (sesi koordinator Tahap 5): 3 gelombang, VPS ditunda ke Tahap 6, cockpit "bandingkan + kirim demo", keempat item TODOS ikut.

## Tujuan
1. **HP kelas satu:** PWA yang bisa dipasang ("Add to Home Screen"), layout HP rapi (termasuk tab Alert 375 px), akses hanya lewat Tailscale.
2. **Keamanan dan ketahanan data:** audit `/cso`, pengerasan sesi untuk HTTPS, backup database terjadwal + rotasi log.
3. **Chart lanjutan:** template gambar, volume profile dari data tick, alert pada gambar dan indikator.
4. **Risk cockpit:** satu ide trade dihitung untuk semua akun berdampingan (lot, margin, risiko $), lalu dikirim ke akun demo yang dicentang dengan konfirmasi per akun.

**Selesai bila:** aplikasi terpasang sebagai PWA di HP pengguna dan dibuka lewat HTTPS Tailscale dari luar rumah; backup harian ada dan pernah dipulihkan di DB uji; template, volume profile, dan alert gambar/indikator lulus tes + uji nyata; cockpit mengirim satu ide ke 2 akun demo dari 2 broker berbeda dengan nama simbol masing-masing.

**Belum termasuk (keputusan pengguna):** pindah ke VPS dan autostart saat boot → Tahap 6 (lihat D2). Akibatnya alert server dan data hanya berjalan saat PC menyala.

## Gerbang (prasyarat nyata, tidak boleh dianggap lulus tanpa uji)
| Gerbang | Isi | Siapa | Memblokir |
|---|---|---|---|
| **G1 — Uji HP** | (a) bench HP fisik Tahap 3: `https://<magicdns>/?bench=500`, p95 ≤ 33 ms, tekan lama 500 ms, tombol "Selesai"; (b) uji HP Tahap 4: HTTPS Tailscale, "Aktifkan notifikasi", "Kirim uji", alert saat HP terkunci, ketuk bar replay, geser garis alert dengan jari. Instruksi: tahap-3-plan.md "Bench HP", tahap-4-plan.md "Instruksi uji di HP". | pengguna (HP Android + Tailscale) | mulai gelombang 5A |
| **G2 — Peta simbol lintas-broker** | akun demo di broker MT5 kedua (bukan Exness) + terminal portable; usul + konfirmasi peta (mis. EURUSDm ↔ EURUSD) dengan 2 broker nyata. | pengguna buka akun demo + pasang terminal; Sonnet menjalankan uji | mulai gelombang 5C |

Bila G1 gagal: hasil dicatat di dokumen asal, Opus menulis tugas perbaikan lebih dulu (urutan cadangan §1 tahap-3-plan untuk kinerja).

## Hasil tahap sebelumnya yang dipakai ulang
- `frontend/public/sw.js` (Web Push, belum ada cache), `run-tailscale.ps1` (`tailscale serve` HTTPS), allowlist origin `TRADEDESK_PUBLIC_ORIGINS`.
- `auth.py`: sesi 7 hari, batas percobaan login (429), cookie `HttpOnly; SameSite=Strict`; `require_csrf` (`X-TradeDesk`).
- `Supervisor.trade_block_reason` (blok akun non-demo, supervisor.py:286-290); `/api/calc` (lot dari risiko); `/api/commands` + rekonsiliasi Tahap 2.
- `symbol_map` (proposed/confirmed) di registry.py:53.
- `drawings.style` JSON; `alerts.py` (pemeriksa tick, `ref_side`, latest-wins, Web Push).
- Pola store SQLite WAL, `metrics.py` CSV per worker.

## Keputusan yang diusulkan

### 5A — HP, PWA, keamanan, backup (di PC)
1. **PWA:** `manifest.webmanifest` (nama, ikon 192/512 + maskable, `display: standalone`, `theme_color`), tag di `index.html`. `sw.js` ditambah cache **app shell saja** (aset build ber-hash: cache-first; `index.html`: network-first dengan cadangan cache). `/api/*` dan WS **tidak pernah** di-cache. Saat offline: layar "Server tidak terjangkau" dengan tombol coba lagi, bukan data basi.
2. **Layout HP:** tab Alert jadi kartu bertumpuk < 600 px (TODO 375 px); periksa ulang panel order, cockpit (5C) dan dialog di 375 px.
3. **Keamanan:** jalankan `/cso` di awal 5A; temuan P0/P1 masuk tugas. Akses jarak jauh lewat HTTPS (lihat D5). Cookie `Secure` saat permintaan datang lewat HTTPS.
4. **Backup:** `backup.py` memakai `sqlite3.Connection.backup` (aman saat WAL aktif) ke `TRADEDESK_BACKUP_DIR` (bawaan `backend/data/backups`), saat server start bila backup terakhir > 24 jam dan tiap 24 jam; simpan 14 terbaru. `python -m tradedesk.backup restore <file>` hanya saat server mati, dengan salinan DB lama dulu. Pengguna boleh mengarahkan folder ke drive lain/OneDrive lewat env.
5. **Rotasi log:** CSV `metrics/` dan log server: hapus file > 30 hari, saat start dan tiap 24 jam.

### 5B — Chart lanjutan
1. **Template gambar:** tabel `drawing_templates(id, tool, name, style JSON, updated_at)`, API GET/PUT/DELETE, menu "Template" di toolbar gaya (simpan sebagai…, terapkan, jadikan bawaan per alat). Gambar lama tidak dimigrasi.
2. **Volume profile (tick):** perintah worker baru `TickProfile(symbol, from_ms, to_ms, bins)` → worker memanggil `copy_ticks_range` dan mengagregasi **di worker** (volume tick per bin harga; bila `volume_real` 0 dipakai jumlah tick, diberi label). Batas: rentang ≤ 7 hari, ≤ 3 juta tick, 24–200 bin; lebih dari itu ditolak dengan pesan. `GET /api/volume-profile`. Alat "Volume profile rentang tetap" di frontend menggambar histogram + POC + value area 70%.
3. **Alert gambar dan indikator:** kolom baru di `alerts`: `kind` (`price` | `drawing` | `indicator`), `ref` JSON.
   - `drawing`: hline, ray horizontal, trendline, ray, kanal paralel. Harga level dihitung per waktu tick dari 2 titik gambar (interpolasi linear di sumbu waktu bar, bukan waktu kalender, agar akhir pekan tidak menggeser garis). Gambar diubah → `ref_side` dihitung ulang; gambar dihapus → alert `cancelled`.
   - `indicator`: RSI(n) dan MA(n, SMA/EMA) melewati nilai/harga, dicek saat **bar tutup** di TF yang dipilih, dari candle server (tanpa repaint).
   - Jalur Web Push, "Tidak dipantau", dan latest-wins tetap sama dengan alert harga.

### 5C — Risk cockpit (setelah G2)
1. Panel "Cockpit" (tab di panel order): satu ide = simbol kanonik, sisi, entry (market/limit), SL, TP, risiko % atau $. Untuk tiap akun sehat: nama simbol broker dari peta **confirmed**, lot (dibulatkan ke `volume_step`, dibatasi min/max), margin, risiko $ nyata setelah pembulatan, free margin sesudahnya, spread saat ini.
2. Akun tanpa peta confirmed, akun tidak sehat, atau akun non-demo: baris tampil abu-abu dengan alasan, tidak bisa dicentang.
3. **Kirim:** pengguna mencentang akun → layar konfirmasi berisi satu baris per akun (akun, simbol broker, lot, risiko $) → tiap akun = satu perintah `/api/commands` dengan `client_id` sendiri, lewat `trade_block_reason` yang sama. Tidak atomik: hasil per akun tampil sendiri (terisi/ditolak/tidak pasti), tanpa pembatalan otomatis akun lain.
4. **Bar risiko harian lintas akun:** jumlah risiko $ posisi + order terbuka (jarak ke SL × nilai tick) per akun dan total; posisi tanpa SL ditandai "tak terbatas".
5. Jurnal otomatis dengan snapshot chart: **tidak** di Tahap 5 (lihat NOT in scope).

## Struktur file
```
backend/tradedesk/
  backup.py          (baru: backup online, rotasi, restore CLI)
  templates_store.py (baru: drawing_templates)
  alerts.py          (+ kind drawing/indicator, evaluasi garis & indikator bar-tutup)
  indicators.py      (baru: RSI, SMA, EMA murni)
  worker.py, protocol.py, mt5gw.py (+ TickProfile)
  api.py             (+ template, volume-profile, cockpit/preview, Secure cookie, backup terjadwal)
backend/tests/ test_backup.py, test_templates.py, test_alerts_drawing.py, test_indicators.py, test_volume_profile.py, test_cockpit.py
frontend/public/  manifest.webmanifest, ikon, sw.js (+ cache shell)
frontend/src/
  cockpit/ CockpitPanel.tsx, cockpit.ts (+ tes)
  drawing/ templates.ts, VolumeProfile overlay (+ tes)
  alerts/  AlertsTab.tsx (kartu HP), AlertDialog.tsx (+ jenis gambar/indikator)
```

## Risiko
- Tanpa VPS, alert dan cockpit hanya hidup saat PC menyala (D2, diterima pengguna).
- Volume profile: `copy_ticks_range` lambat untuk rentang besar dan dibatasi riwayat tick broker.
- Cockpit mengirim banyak order: kesalahan peta simbol = order di instrumen salah. Mitigasi: hanya peta confirmed + G2 + akun demo.

### Hasil gerbang G1 (uji HP fisik, 2026-10-19)
HP Android (Chrome) lewat `https://pc.tailnet.ts.net`; server pengguna dijalankan di `127.0.0.1:8000` + `tailscale serve` HTTPS → 127.0.0.1 (lihat catatan T1). Bukti: screenshot pengguna + log server (permintaan dari 100.64.0.10).

| Langkah | Hasil | Bukti |
|---|---|---|
| Bench `?bench=500` | **LULUS** | 500 objek (2 di layar), 308 frame, p50 11,3 ms, **p95 22,9 ms**, maks 44,9 ms (target ≤ 33 ms). Catatan: hanya 2 objek tergambar; kasus banyak gambar terlihat di HP belum terukur. |
| Tekan lama / edit gambar | LULUS (dari log) | `PUT`/`DELETE /api/drawings/...` 200 dari HP; tombol "Selesai" alat bebas tidak dilaporkan terpisah |
| ✂ + ketuk bar replay | **LULUS** | jawaban pengguna "YA"; `POST /api/replay-sessions` 200 |
| Geser garis alert dengan jari | **LULUS** | jawaban pengguna "YA"; `PUT /api/alerts/{id}` 200 |
| Aktifkan notifikasi + Kirim uji | **LULUS** setelah bantuan | `GET /sw.js`, `GET /api/push/key`, `POST /api/push/subscriptions` 200, `POST /api/push/test` 200; pengguna: "sudah bisa dan berfungsi". Temuan: ketukan pertama "tidak terjadi apa apa" tanpa permintaan apa pun ke server; tidak ada umpan balik → T2 tambah status "Menunggu izin…" + panduan. |
| Alert saat Chrome tertutup + HP terkunci | **LULUS** | pengguna: notifikasi alert muncul di layar kunci; tidak ada `Push gagal` di log server |

**G1: LULUS** (catatan: bench hanya 2 objek tergambar). Gelombang 5A boleh dimulai.

Temuan HP lain: panel replay menutup ±separuh chart di 375 px (T2); DNS HP sempat NXDOMAIN untuk `.ts.net` sampai pengaturan DNS HP/Chrome diperbaiki (dokumentasikan di panduan HP).

### Hasil uji nyata Tahap 5 (T9a, PC, 2026-10-20)
Dikerjakan langsung oleh Opus (app menolak memulai sesi baru dari pesan sesi lain). Server pengguna dihentikan selama uji, lalu dijalankan lagi (HTTPS 200). Server uji 127.0.0.1:8026, DB + password uji di scratchpad, `accounts.json` pengguna (exness-demo-1 dan -2, keduanya `trade_mode: demo`, HEALTHY, 0 restart).

| # | Uji | Hasil | Bukti |
|---|---|---|---|
| 1 | Tes otomatis | LULUS (kode sama dengan acffea4) | pytest 365, Vitest 238, build OK; tidak ada perubahan kode sejak itu |
| 2 | Volume profile MT5 nyata | **LULUS** | BTCUSD 1 hari: 119.572 tick, 0,7 dtk; 3 hari: 315.774 tick, 0,5 dtk; `volume_kind: tick_count`; 8 hari → 422; state tetap HEALTHY, restarts 0 |
| 3 | Alert gambar | **LULUS** | hline (bid+4) `fired` 81429.04; ray miring M15 `fired` 81421.33 (keduanya dari server); ubah gambar → ref_side -1 → 1; hapus gambar → `cancelled` |
| 4 | Alert indikator | **GAGAL (perlu telusur)** | SMA(2) M1 dibuat 15:46:43, `fired` 15:47:56,1 (detik 56 dari menit, **bukan saat bar tutup** menurut jam PC). Dugaan: (a) jam broker lebih cepat ±4 dtk dari jam PC sehingga bar baru tiba di detik 56, atau (b) evaluasi lewat jalur `set_history`/muat ulang di tengah bar. RSI(14) M1 @49.82 tidak terpicu dalam ±11 menit (wajar bila RSI tidak menyeberang; tidak membuktikan apa pun). Jumlah muat ulang riwayat tidak bisa dihitung dari log (log server tanpa cap waktu/pesan muat ulang) → BELUM DIUKUR |
| 5 | Template gambar | **LULUS (API)** | simpan, 409 nama kembar, 403 tanpa `X-TradeDesk`, bawaan tunggal per alat; "gambar baru memakai bawaan" hanya teruji Vitest + uji T5-4 |
| 6 | Backup | **LULUS** | backup otomatis saat start (`tradedesk-20261020-084354.db`), `/api/backup/status` ok; restore ditolak saat server hidup; setelah server mati restore berhasil + `pre-restore-*`, isi = backup |
| 7 | PWA PC | BELUM DIUJI di sini | browser pane tidak mendukung SW; SW/manifest/cache sudah diuji di Chrome PC saat T5-2; layar offline belum dilihat |
| 8 | Layout 375 px dengan data nyata | **LULUS (tab Alert)** | emulasi 375×812: kartu Alert dengan ringkasan "Garis horizontal · M15", "Ray · M15", "RSI(14) M1 × 49.82", "SMA(2) M1 · harga crossing", status Terpicu/Dibatalkan/Aktif, tombol ↻/✕ terjangkau. Bilah replay dan menu template di 375 px: BELUM DILIHAT |
| 9 | Tanpa order | **LULUS** | posisi/order kedua akun `[]`; 0 `POST /api/commands` di log uji |

Tindak lanjut #4: diselesaikan di T5-10 (2026-10-20). Jam broker ±4,7 dtk lebih cepat dari PC, dan jalur `set_history` yang memicu di tengah bar diperbaiki (4a523fa). Uji ulang LULUS: SMA M1 terpicu ±0,6 dtk setelah bar tutup menurut jam broker. Detail ada di docs/tasks/t5-10-alert-indikator-bar-tutup.md.

### Keputusan pengguna 2026-10-20: G2 dan T7 dilewati
Kutipan pengguna: "untuk test akun demo di broker MT5 kedua selain exness sepertinya tidak usah di test, lanjut ke tahap selanjutnya saja".
- Gerbang G2 dan tugas T7 (uji peta simbol lintas-broker) **dilewati atas pilihan pengguna**, bukan lulus. Pemetaan simbol lintas-broker tetap **belum teruji**; dicatat di TODOS sebagai sisa risiko.
- T8 (cockpit) dibangun dan diuji dengan 2 akun demo Exness yang ada (nama simbol sama, jadi jalur peta lintas-broker tidak terlatih nyata; hanya lewat tes otomatis).
- Kriteria "Selesai bila" bagian cockpit menjadi: satu ide dikirim ke 2 akun demo Exness dengan konfirmasi per akun.
- Uji HP (bagian T9) tetap tugas pengguna.

---

# Eng Review — Tahap 5 (/plan-eng-review, 2026-10-19)

Target: docs/designs/tahap-5-plan.md (rencana di atas; keputusan di bawah).

## Scope record
- feature answers (2026-10-19, sebelum review, sesi koordinator): D1 susunan = "3 gelombang"; D2 VPS = "Tunda VPS ke Tahap 6"; D3 cockpit = "Bandingkan + kirim demo"; D4 TODOS = template gambar, tab Alert 375 px, volume profile tick, alert gambar/indikator (keempatnya).
- structure: D1 = 3 gelombang (5A HP/PWA/keamanan/backup, 5B chart lanjutan, 5C cockpit), masing-masing dengan gerbang uji.
- accepted scope: rencana di atas.
- pending remedies: R1 (D5), R2 (D6).

## Scope Challenge findings
- **S1** [P1] (confidence: 9/10) TODOS.md, bagian `## Completed`:
  ```
  ### Bench HP fisik Tahap 3 (sebelum Tahap 5)
  ```
  - docs/designs/tahap-3-plan.md:780 menulis `| 7 bench HP | **BELUM DIUJI** |` dan :805 "Bench HP fisik juga tetap BELUM DIUJI". Item ini salah tempat di Completed sejak 197f0b8. Koreksi fakta tanpa pertanyaan: pindahkan kembali ke bagian terbuka; rencana menjadikannya G1(a).
- **S2** [P1] (confidence: 9/10) docs/designs/tradedesk-foundation.md:137:
  ```
  | 5 | HP, keamanan, VPS, multi-akun lanjutan | PWA, pindah VPS, backup, risk cockpit ...
  ```
  - D2 memindahkan VPS ke Tahap 6. Tabel otoritatif (dan CLAUDE.md) harus diubah saat rencana disetujui, kalau tidak sesi berikutnya akan membangun VPS lagi. Implementasi jawaban D2, tanpa pertanyaan. Mockup DoD fase 5 ("berjalan 24/7 di VPS") tidak lagi berlaku untuk Tahap 5.
- **S3** [P2] (confidence: 8/10) backend/tradedesk/supervisor.py:289-290:
  ```
  if mode != "demo":
      return f"Order diblokir untuk akun {mode.upper()}"
  ```
  - CLAUDE.md menyebut `TRADEDESK_ALLOW_REAL=1` + flag per akun, tetapi kode memblokir semua non-demo tanpa jalan keluar. Untuk cockpit ini justru aman. Tidak ada perubahan di Tahap 5; catat bahwa pembukaan akun real tetap di luar lingkup.

Reality rows:
REALITY: premise-table finding 7 klaim; 6 terverifikasi (sw.js tanpa cache [frontend/public/sw.js:1], tailscale serve [run-tailscale.ps1:19], cookie tanpa Secure [api.py:245-246], blok non-demo [supervisor.py:289], symbol_map confirmed [registry.py:55], 429 login [auth.py:78]); unverified=1 (riwayat tick broker cukup untuk 7 hari) docs/designs/tahap-5-plan.md:76
REALITY: already-done pass belum ada manifest, backup, template, copy_ticks, cockpit (grep `copy_ticks` di backend/tradedesk kosong) backend/tradedesk/worker.py:1
REALITY: surface-check finding route yang dipakai ada (`/api/calc` api.py:422, `/api/commands` api.py:468, `/api/alerts` api.py:610); tidak ada `ALLOW_REAL` (S3) backend/tradedesk/supervisor.py:289
REALITY: binding-decisions finding keputusan D2 (VPS → Tahap 6) bertentangan dengan tabel otoritatif (S2); keputusan Tahap 1b "akses jarak jauh hanya Tailscale" dipertahankan docs/designs/tradedesk-foundation.md:137
REALITY: numbers pass semua angka [estimated]: 14 backup, 30 hari log, 7 hari/3 juta tick, 24–200 bin, 600 px; tidak ada angka terukur yang dikutip docs/designs/tahap-5-plan.md:66
REALITY: deferred-asks finding mockup 5d (VPS/NSSM) ditunda D2; "jurnal otomatis dengan snapshot chart" (foundation:37) belum masuk, dicatat NOT in scope mockup/index.html:341
REALITY: pr-count pass tidak ada .gstack/ship-policy.json; 1 commit per tugas, 3 gelombang docs/designs/tahap-5-plan.md:1

Search: tidak dijalankan (Aside tidak dipakai di proyek ini). Pola yang dipakai standar [Layer 1]: Web App Manifest + cache app shell, `sqlite3.Connection.backup`, cookie `Secure` di HTTPS.

## Section 1 — Architecture review

```
HP (PWA, https://<magicdns>) ──► tailscale serve (TLS) ──http──► FastAPI 100.x:8000
        │ sw.js: cache shell saja, /api & WS selalu ke jaringan          │
        └─ Web Push ◄──── pywebpush ◄── alerts.py ◄── Tick / bar tutup ◄─┤
                                         ├ kind=price | drawing(ref titik) | indicator(RSI/MA)
Cockpit: ide ─► POST /api/cockpit/preview ─► per akun: peta confirmed → symbol-info → lot/margin/risiko
         centang + konfirmasi ─► N × POST /api/commands (client_id sendiri) ─► trade_block_reason ─► worker akun
backup.py: timer 24 jam ─► sqlite3.backup ─► BACKUP_DIR (14 file); rotasi metrics/log 30 hari
VolumeProfile: GET ─► worker TickProfile ─► copy_ticks_range + agregasi di worker ─► bins saja lewat pipe
```

- **A1** [P1] (confidence: 9/10) backend/tradedesk/api.py:245-246:
  ```
  # Secure tidak bisa dipasang di HTTP; akses jarak jauh hanya lewat Tailscale yang terenkripsi (D3).
  response.set_cookie(COOKIE, token, max_age=SESSION_S, httponly=True, samesite="strict", path="/")
  ```
  dan run-tailscale.ps1:14 `"https://${dns},http://${dns}:8000,http://${short}:8000"`. Dengan HTTPS tersedia, HP masih bisa login lewat http dan cookie sesi tanpa `Secure`. Lihat R1.
- **A2** [P2] (confidence: 6/10, medium confidence, verify) auth.py:78 membatasi percobaan login per IP; di belakang `tailscale serve` semua klien HTTPS tampil sebagai satu alamat proxy. Untuk satu pengguna ini membuat batas lebih ketat, bukan lebih longgar. Koreksi: catat perilaku ini, jangan percaya `X-Forwarded-For` kecuali dari alamat PC sendiri. Tidak ada pertanyaan.
- **A3** [P1] (confidence: 8/10) frontend/public/sw.js:1 "tidak menyimpan cache apa pun". Cache PWA yang salah di aplikasi trading bisa menampilkan harga/posisi basi. Lihat R2.
- **A4** [P2] (confidence: 8/10) cockpit mengirim N perintah terpisah; tidak ada transaksi lintas akun. Rencana §5C.3 sudah memilih "tidak atomik, hasil per akun". Kegagalan realistis: akun 1 terisi, akun 2 ditolak (market closed/requote). Penanganan: baris hasil per akun + tidak ada retry otomatis. Tidak ada pertanyaan (sudah di D3 "konfirmasi per akun").

Section 1 dispositions: A1 → R1 (D5); A2 koreksi teks; A3 → R2 (D6); A4 info.

## Decision ledger

### R1: Akses jarak jauh HTTP vs HTTPS
Finding: A1, P1, confidence 9/10, backend/tradedesk/api.py:245, reviewer: plan-eng-review (Claude)
Plan baseline: Tahap 4 D2 = A menambah HTTPS lewat `tailscale serve`, http tetap.
Runtime evidence: cookie tanpa Secure (api.py:246); origin http dan https sama-sama diizinkan (run-tailscale.ps1:14). HTTPS belum pernah diuji di HP (G1).
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Alamat HP | http :8000 dan https | hanya https://<magicdns> setelah G1 lulus; http jarak jauh ditolak | keduanya tetap |
| Cookie | HttpOnly, SameSite=Strict | + Secure untuk sesi HTTPS | tetap |
| PC lokal 127.0.0.1 | http | tetap http (localhost konteks aman) | tetap |
| Cadangan bila HTTPS rusak | — | `run-tailscale.ps1 -AllowHttp` sementara | tidak perlu |
Question D5:
D5 — Setelah HTTPS lolos uji di HP, apakah akses dari HP hanya lewat HTTPS?
ELI10: Sekarang HP bisa membuka aplikasi lewat dua alamat: http biasa dan https. Tailscale sudah mengenkripsi jalurnya, tapi cookie login di http tidak bisa diberi tanda "hanya untuk HTTPS", dan PWA serta notifikasi hanya jalan di https.
Stakes if we pick wrong: dua alamat berarti dua origin dengan sesi terpisah dan PWA yang bingung; terlalu ketat tanpa cadangan berarti HP terkunci kalau sertifikat Tailscale bermasalah.
Recommendation: A because PWA dan Web Push memang wajib HTTPS, jadi satu alamat lebih sederhana, dan saklar cadangan menghindari terkunci.
Completeness: A=10/10, B=7/10
Header: HTTPS
Options:
A) Hanya HTTPS (recommended)
Setelah G1 lulus, run-tailscale.ps1 hanya mengizinkan https://<magicdns>; cookie diberi Secure untuk sesi HTTPS; saklar -AllowHttp untuk darurat. Tes origin dan cookie. (human: ~3 jam / CC: ~15 menit)
B) Tetap dua alamat
http :8000 tetap diizinkan dari HP selain https; cookie tanpa Secure. Tanpa kerja tambahan.

State: approved
Actual answer: A) Hanya HTTPS (recommended), jawaban D5, 2026-10-19
Accepted scope: setelah G1 lulus, akses HP hanya https://<magicdns>; cookie Secure untuk sesi HTTPS; saklar -AllowHttp darurat di run-tailscale.ps1; tes origin + cookie (T1).
History: none

### R2: Cache service worker untuk PWA
Finding: A3, P1, confidence 8/10, frontend/public/sw.js:1, reviewer: plan-eng-review (Claude)
Plan baseline: rencana §5A.1 (cache shell, /api tidak pernah).
Runtime evidence: sw.js hanya push + notificationclick; tanpa manifest.
Comparison grid:
| Pilihan | Sekarang | A | B |
|---|---|---|---|
| Bisa dipasang | tidak | ya (manifest + ikon) | ya |
| Aset build | jaringan | cache-first (nama ber-hash) | jaringan |
| index.html | jaringan | network-first, cadangan cache | jaringan |
| /api, WS | jaringan | selalu jaringan | selalu jaringan |
| Offline | error browser | layar "Server tidak terjangkau" | error browser / layar sederhana |
Question D6:
D6 — Seberapa banyak yang disimpan PWA di HP?
ELI10: PWA bisa menyimpan file aplikasi di HP supaya terbuka cepat. Data harga dan posisi tidak boleh disimpan karena bisa basi. Pilihannya: simpan kerangka aplikasi saja, atau tidak simpan apa pun (hanya bisa dipasang).
Stakes if we pick wrong: cache keliru membuat versi lama aplikasi tetap tampil setelah update, atau harga basi terlihat seperti harga sekarang.
Recommendation: A because aset ber-hash aman di-cache dan index.html network-first selalu mengambil versi baru saat online.
Completeness: A=10/10, B=8/10
Header: Cache PWA
Options:
A) Cache kerangka saja (recommended)
Aset build cache-first, index.html network-first, /api dan WS tidak pernah di-cache, layar offline jelas. Tes sw dengan Vitest + uji HP. (human: ~4 jam / CC: ~20 menit)
B) Tanpa cache
Hanya manifest agar bisa dipasang; sw.js tetap push saja. Lebih sedikit kode, buka aplikasi selalu butuh jaringan.

State: approved
Actual answer: A) Cache kerangka saja (recommended), jawaban D6, 2026-10-19
Accepted scope: manifest + ikon; sw.js cache aset build cache-first, index.html network-first, /api dan WS tidak pernah di-cache, layar offline; tes Vitest + uji HP (T2).
History: none

## Section 2 — Code quality review
- **Q1** [P2] (confidence: 8/10) backend/tradedesk/alerts.py: menambah dua jenis kondisi ke pemeriksa tick bisa menumpuk percabangan. Koreksi: satu fungsi `level_at(alert, t_ms) -> float | None` per jenis (price konstan, drawing interpolasi), pemeriksa tetap memakai `ref_side`; indikator dievaluasi di jalur bar tutup terpisah. Implementasi rencana, tanpa pertanyaan.
- **Q2** [P2] (confidence: 7/10) interpolasi garis harus memakai indeks bar, bukan waktu kalender (§5B.3). Butuh daftar waktu bar dari candle server untuk TF gambar; kasus tepi: titik gambar di masa depan (ray) dan gap akhir pekan. Tes wajib.
- **Q3** [P3] (confidence: 7/10) cockpit menghitung lot di server (`/api/cockpit/preview`) memakai rumus yang sama dengan `/api/calc` (api.py:422); jangan menyalin rumus ke frontend. Ekstrak fungsi kecil dari `/api/calc` bila belum terpisah (pemanggil: calc + cockpit).

Section 2 dispositions: Q1–Q3 koreksi implementasi.

## Section 3 — Test review
Framework: pytest (backend), Vitest (frontend), dari CLAUDE.md.

```
CODE PATHS                                           USER FLOWS
[+] backup.py                                        [+] Pasang PWA di HP
  ├─ [GAP] backup saat WAL aktif, isi utuh             ├─ [GAP][→E2E] install + buka offline → layar offline (G1/uji HP)
  ├─ [GAP] rotasi simpan 14                            └─ [GAP][→E2E] update build → versi baru tampil
  ├─ [GAP] start: lewati bila < 24 jam               [+] Login HTTPS
  └─ [GAP] restore: tolak saat server jalan            ├─ [GAP] cookie Secure hanya di HTTPS
[+] sw.js                                              └─ [GAP] origin http jarak jauh ditolak (D5)
  ├─ [GAP] /api tidak pernah di-cache                [+] Template
  └─ [GAP] index.html network-first                    └─ [GAP] simpan → terapkan → reload tetap
[+] alerts.py kind drawing/indicator                 [+] Cockpit
  ├─ [GAP] trendline lewat gap akhir pekan             ├─ [GAP] akun tanpa peta confirmed tidak bisa dicentang
  ├─ [GAP] gambar diubah → ref_side ulang              ├─ [GAP] akun non-demo diblokir server
  ├─ [GAP] gambar dihapus → cancelled                  ├─ [GAP][→E2E] kirim 2 akun 2 broker (G2)
  └─ [GAP] RSI/MA hanya bar tutup                      └─ [GAP] satu akun gagal, lain tetap tampil hasilnya
[+] worker TickProfile                               [+] Alert tab 375 px
  ├─ [GAP] rentang > 7 hari / > 3 jt tick ditolak      └─ [GAP] kartu tampil, tombol terjangkau
  └─ [GAP] volume_real 0 → jumlah tick + label
[+] cockpit preview
  ├─ [GAP] pembulatan volume_step, min/max
  └─ [GAP] risiko $ setelah pembulatan
COVERAGE: 0/27 (kode baru) | GAPS: 27 (4 E2E) — semuanya masuk tugas di bawah
```

Regresi yang dilindungi (CRITICAL): alert harga Tahap 4 tetap lulus tanpa perubahan (`test_alerts.py`) setelah kolom `kind` ditambah (bawaan `price`); `trade_block_reason` tetap memblokir non-demo untuk perintah dari cockpit.

Test Plan Artifact: ditulis ke `~/.gstack/projects/<slug>/` (lihat Completion summary).

## Section 4 — Performance review
- **P1** [P1] (confidence: 8/10) `copy_ticks_range` untuk 7 hari BTCUSD bisa jutaan tick [estimated]; mengirim tick mentah lewat pipe worker akan memblokir loop heartbeat (learning: heartbeat-vs-blocking-order-send). Koreksi: agregasi di worker, umumkan `busy_until` sebelum panggilan, hanya bin yang dikirim. Implementasi rencana.
- **P2** [P2] (confidence: 7/10) alert gambar: hitung `level_at` per tick O(1) setelah titik dan indeks bar di-cache per alert; muat ulang saat gambar berubah.
- **P3** [P3] (confidence: 7/10) backup DB beberapa MB [estimated] di thread terpisah agar loop event tidak tertahan.

Section 4 dispositions: P1–P3 koreksi implementasi.

## Outside Voice
outside_status: disabled (`codex_reviews` dimatikan atas pilihan pengguna).

## Final planning decisions
TODOS.md: 1 item ditanyakan:
- D7 = A "Tambah ke TODOS": VPS Windows + autostart saat boot (Tahap 6).

Approval readiness: PASS — scope record D1–D4; R1 (D5 = A), R2 (D6 = A); TODO D7 = A. Koreksi tanpa pertanyaan: S1, S2 (implementasi D2), A2, Q1–Q3, P1–P3.

## NOT in scope
- VPS dan autostart saat boot: Tahap 6 (D2).
- Jurnal otomatis dengan snapshot chart (foundation:37): bukan bagian tabel tahap 5; tetap ide.
- Membuka akun real (`TRADEDESK_ALLOW_REAL`): tetap diblokir (S3).
- Replay intrabar M1: tetap di TODOS (P3).
- Notifikasi selain Web Push (Telegram): ditolak di Tahap 4 D2.

## What already exists
- `tailscale serve` + origin https (Tahap 4 T2) → dasar D5.
- `sw.js` push → ditambah cache shell (D6).
- `/api/calc` → rumus lot cockpit (Q3).
- `/api/commands` + rekonsiliasi + `trade_block_reason` → pengiriman cockpit tanpa jalur order baru.
- `symbol_map` confirmed → syarat baris cockpit.
- `alerts.py` + Web Push + latest-wins → alert gambar/indikator.

## Failure modes
| Jalur | Kegagalan nyata | Tes / penanganan | Terlihat? |
|---|---|---|---|
| PWA | versi lama tersangkut di cache | index network-first + tes | ya, versi baru saat online |
| PWA | offline | layar offline, tanpa data basi | ya |
| Backup | disk penuh | log error + toast di topbar status | ya |
| Backup | restore saat server jalan | ditolak + tes | ya |
| Alert gambar | gambar dihapus | alert cancelled + tes | ya |
| Volume profile | rentang terlalu besar | ditolak dengan pesan | ya |
| Volume profile | worker tertahan | agregasi di worker + busy_until | (dicegah) |
| Cockpit | peta simbol salah | hanya confirmed + G2 | ya, baris abu-abu |
| Cockpit | satu akun gagal | hasil per akun | ya |
| HTTPS | sertifikat Tailscale gagal | saklar -AllowHttp (D5) | ya |

Critical gaps: 0.

## Worktree parallelization strategy
| Step | Modules touched | Depends on |
|------|----------------|------------|
| 5A PWA/HP/keamanan/backup | frontend/public, frontend/src/alerts, backend/tradedesk (api, auth, backup) | G1 |
| 5B chart lanjutan | backend/tradedesk (alerts, worker, templates), frontend/src/drawing, alerts | 5A (api.py, alerts) |
| 5C cockpit | backend/tradedesk (api), frontend/src/cockpit | G2, 5B |

Sequential implementation (aturan proyek: satu penulis kode; api.py dan alerts disentuh semua gelombang).

## Implementation Tasks
Asumsi effort: fitur ~30x, tes ~50x (human ÷ CC).

- [ ] **T0 (P1, human: ~1 jam)** — pengguna — G1 uji HP (bench + Web Push) dan siapkan akun demo broker kedua untuk G2
- [ ] **T1 (P1, human: ~3 jam / CC: ~20 menit)** — keamanan — `/cso` + HTTPS sesuai D5 (Secure cookie, origin, -AllowHttp)
  - Files: backend/tradedesk/{api,auth,config}.py, backend/run-tailscale.ps1, tes
  - Temuan persiapan G1 (2026-10-19, terukur): `tailscale serve` → `http://<ip-tailscale>:8000` memberi **502** (permintaan tidak sampai ke uvicorn); → `http://127.0.0.1:8000` memberi 200 (probe + server nyata). Saat Serve belum aktif di tailnet, `run-tailscale.ps1` menunggu tanpa batas alih-alih jatuh ke http. Aturan firewall "TradeDesk (Tailscale)" yang disebut CLAUDE.md tidak ditemukan. Arah T1 (sesuai D5): server bind 127.0.0.1, serve HTTPS → 127.0.0.1, http jarak jauh hanya lewat -AllowHttp; serve diberi batas waktu.
- [ ] **T2 (P1, human: ~1 hari / CC: ~40 menit)** — PWA — manifest, ikon, sw.js sesuai D6, layar offline, tab Alert kartu < 600 px
  - Files: frontend/public/*, frontend/src/alerts/AlertsTab.tsx, App.css, tes
- [ ] **T3 (P1, human: ~4 jam / CC: ~20 menit)** — backup.py + rotasi log + restore CLI
  - Files: backend/tradedesk/{backup,api}.py, backend/tests/test_backup.py
- [ ] **T4 (P2, human: ~4 jam / CC: ~20 menit)** — template gambar
- [ ] **T5 (P2, human: ~1 hari / CC: ~40 menit)** — volume profile tick (P1 kinerja)
- [ ] **T6 (P2, human: ~1,5 hari / CC: ~1 jam)** — alert gambar + indikator (Q1, Q2, P2)
- [ ] **T7 (P1, human: ~1 hari / CC: ~30 menit)** — uji peta simbol lintas-broker (G2), dicatat di dokumen ini
- [ ] **T8 (P1, human: ~2 hari / CC: ~1 jam)** — cockpit preview + kirim + bar risiko harian (Q3)
- [ ] **T9 (P1, human: ~3 jam / CC: ~20 menit)** — uji nyata Tahap 5: PWA di HP, restore backup di DB uji, cockpit 2 broker demo
- Setelah disetujui: ubah tabel tahapan (foundation:137, CLAUDE.md) sesuai D2 dan pindahkan TODO bench HP (S1).

## Unresolved decisions
Tidak ada.

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (D1–D4 dari pengguna; S1, S2 koreksi)
- Reality rows: 7/7 applicable rows emitted, 1 unverified premise
- Architecture Review: 4 issues found
- Code Quality Review: 3 issues found
- Test Review: diagram produced, 27 gaps identified
- Performance Review: 3 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed to user (D7)
- Failure modes: 0 critical gaps flagged
- Outside voice: codex, disabled
- Parallelization: 3 gelombang, berurutan
- Unresolved decisions: 0 in this review
- Lake Score: 2/2

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (`codex-plan-review`, otomatis setelah eng review) | Independent 2nd opinion | 6 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 6 | ISSUES OPEN (PLAN) | 37 issues, 0 critical gaps (semua sudah diputuskan; 27 celah tes masuk tugas) |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled (`codex_reviews` dimatikan pengguna); tidak ada reviewer pengganti.
- **VERDICT:** belum ada review yang CLEAR; eng review required (issues_open = temuan dipetakan ke T0–T9, bukan keputusan terbuka). Implementasi menunggu persetujuan pengguna dan gerbang G1/G2. Saran: `/plan-design-review` untuk PWA/cockpit sebelum T2/T8.

NO UNRESOLVED DECISIONS
