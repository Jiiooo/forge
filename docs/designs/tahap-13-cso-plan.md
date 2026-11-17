# Tahap 13: Audit keamanan `/cso --code` sebelum order real pertama

Status: **DISETUJUI rencananya (2026-11-16); audit belum dijalankan.** Keputusan pengguna ada di GSTACK REVIEW REPORT.
Sumber: TODOS "Tahap 7: sebelum order real pertama" (review T7A-5 hanya `/cso --paths` parsial). Aturan CLAUDE.md berlaku penuh.

## 1. Tujuan
Sebelum pengguna menyetel `TRADEDESK_ALLOW_REAL=1` dan menyalakan saklar akun, kita perlu tahu tiga hal:
1. Tidak ada temuan **KRITIS/TINGGI** yang terbuka.
2. Kunci tiga lapis tidak bisa dilewati dari jalur mana pun: REST, WS, bot, replay, alert, bulk, maupun restart.
3. Pengguna punya checklist yang bisa dijalankan sendiri.

Di luar lingkup tahap ini: fitur baru, VPS, broker kedua, dan perombakan arsitektur. Temuan besar yang tidak memblokir dicatat ke TODOS.

## 2. Aturan selama audit
- Audit hanya **membaca**. Tidak ada perubahan kode di sesi audit. Perbaikan dikerjakan lewat tugas `t16*`.
- Uji dinamis (bila perlu memastikan temuan) memakai `TRADEDESK_DB=<scratch>`, password uji sendiri, port lain (misalnya 8790), dan **akun demo saja**. AI tidak pernah menyetel `TRADEDESK_ALLOW_REAL`, tidak menyalakan saklar real, dan tidak menyentuh posisi pengguna.
- Uji bypass kunci real dilakukan dengan **fake_mt5 / pytest** (`trade_mode` real disimulasikan), bukan terminal real.
- Rahasia yang ditemukan (token, password, path pribadi) tidak disalin ke laporan; cukup lokasi file:baris.

## 3. Area audit dan prioritas
Total ±4.300 baris pada modul inti backend, ditambah frontend. Keparahan memakai skala `/cso`: KRITIS / TINGGI / SEDANG / RENDAH / INFO.

| # | Area | Prioritas | File utama | Pertanyaan kunci |
|---|---|---|---|---|
| A1 | Kunci tiga lapis real | P0 | `config.py:36`, `supervisor.py` (`trade_block_reason`), `worker.py:433`, `api.py:222,692-724,1662`, `bots.py:423,656,696,870`, `orders.py`, `bulk.py`, `account_admin.py` | Adakah jalur order yang tidak lewat `trade_block_reason` atau cek worker? Apakah `contest` = real di semua tempat? Apakah `trade_mode` dibaca ulang setelah reconnect atau saat ganti login di terminal yang sama? Apakah saklar akun terikat ke login+server, bukan hanya id? Apakah bot real tetap mati setelah restart? Bagaimana dengan race saat saklar dimatikan ketika order sedang berjalan? |
| A2 | Auth, sesi, cookie, CSRF, Origin | P0 | `auth.py`, `api.py:410-460,600-630,672,1744` | Hash password, rate-limit login dan reauth. **Temuan diketahui: counter per IP jadi satu bucket 127.0.0.1 di belakang `tailscale serve`.** Perlu dicek juga: masa berlaku sesi dan rotasi token setelah reauth, `Secure`/`SameSite=Strict`, header CSRF di semua route yang mengubah data (ada route tanpa dependency?), Origin WS, dan logout yang membatalkan token di server. |
| A3 | HTTPS Tailscale, bind, PWA, Web Push | P1 | `run-tailscale.ps1`, `config.py` (`ALLOW_REMOTE`, `PUBLIC_ORIGINS`), `push.py`, service worker frontend | Apakah fallback `-AllowHttp` bisa aktif tanpa sengaja? Bagaimana penolakan 0.0.0.0/LAN? Di mana kunci VAPID disimpan? Apakah isi push membocorkan data? Apakah cache SW pernah menyimpan respons `/api` yang memerlukan auth? |
| A4 | Endpoint Tahap 10–12 | P1 | `layouts.py`, `journal.py`, `journal_stats.py`, `sltp.py`, `api.py:540-640` (`/calc`, CSV, lampiran) | Unggahan lampiran: batas ukuran, tipe MIME/magic, nama file (path traversal), `Content-Disposition` dan `nosniff` saat diunduh, kuota disk. CSV: injeksi formula (`=`,`+`,`-`,`@`). Layout/catatan: XSS tersimpan saat dirender. `/calc`: validasi input dan panggilan ke worker. Akses lintas akun: apakah `account_id`/`position_id` divalidasi? |
| A5 | Sandbox Pine | P1 | `frontend/src/pine/host.ts`, srcdoc CSP | `sandbox="allow-scripts"` tanpa same-origin sudah terbukti di T7C. Yang dicek ulang: validasi `postMessage` (origin `null` dan sumber `frame.contentWindow`), CSP srcdoc, data dari iframe yang masuk ke DOM induk, dan DoS (loop) sebagai risiko RENDAH yang sudah tercatat. |
| A6 | Backup dan restore | P2 | `backup.py` | Izin file backup, path `restore <file>` (file sembarang?), cek integritas, isi backup (hash password, token sesi aktif?), retensi. |
| A7 | Dependensi | P1 | `backend/pyproject.toml`, `frontend/package-lock.json` | `pip-audit` dan `npm audit --omit=dev`, lisensi (PineTS AGPL sudah tercatat). Hanya laporan; upgrade dikerjakan lewat tugas t16. |
| A8 | Lain-lain sapuan `/cso` | P2 | seluruh repo | Rahasia di git history, log (apakah password/token tercatat?), `subprocess`/PowerShell injection di `terminals.py`/`account_admin.py`, deserialisasi, SQL string-format, dan skrip MQL5 baca-saja. |

## 3a. Model ancaman (D2)
Aplikasi tidak bisa dijangkau dari internet publik: server bind ke 127.0.0.1 dan hanya diakses lewat `tailscale serve`. Keparahan temuan dinilai terhadap penyerang realistis berikut:
1. Perangkat tailnet yang dicuri atau terinfeksi, dengan atau tanpa cookie sesi.
2. Malware lokal di PC (akses ke DB, backup, env `TRADEDESK_ALLOW_REAL`, dan terminal MT5).
3. Skrip Pine pihak ketiga yang ditempel pengguna.
4. Paket npm/pip yang disusupi.
5. Situs web lain yang dibuka di browser yang sama (CSRF, Origin).

Untuk area 2, aplikasi tidak bisa membela diri sepenuhnya. Temuan di area ini dinilai dari **dampak tambahan** yang ditimbulkan aplikasi, misalnya rahasia yang tersimpan polos.

## 4. Cara menjalankan
**Fase 1, audit (sesi Opus terpisah, baca-saja).**
1. Jalankan satu `/cso --code` penuh atas seluruh repo supaya ada baseline.
2. Lanjutkan dengan penelusuran manual mendalam A1 dan A2 di sesi yang sama. Keduanya saling terkait lewat reauth, jadi tidak dipecah.
3. A3–A8 boleh dibagi ke maksimal 2 sesi baca-saja paralel (Sonnet, `use_worktree: false`, tanpa edit): (A3+A5+A6) dan (A4+A7+A8).

Keluaran fase ini adalah `docs/designs/tahap-13-cso-findings.md`. Untuk setiap temuan dicatat: id `F-nn`, area, keparahan, keyakinan, file:baris, skenario serangan konkret, saran perbaikan, dan status. Temuan diketahui (reauth bucket 127.0.0.1) dimasukkan sebagai F-01.

**Fase 2, triase (Opus + pengguna).** Temuan dikelompokkan menjadi tugas `docs/tasks/t16<x>-*.md` dari `_template.md`, satu tugas per kelompok file supaya satu penulis per file. Urutannya: semua KRITIS/TINGGI dulu, A1/A2 di depan. Pengguna menyetujui daftar tugas sebelum ada perbaikan.

**Fase 3, perbaikan (Sonnet, satu per satu).** Setiap tugas menyertakan tes regresi pytest/vitest yang membuktikan serangan gagal. Untuk tugas yang menyentuh order/akun/auth: `/careful`, lalu **`/review` oleh Opus wajib** sebelum dianggap selesai. Commit, lalu push.

**Fase 4, verifikasi ulang.** Jalankan `/cso --code --diff` (atau penuh bila perubahan luas) atas hasil perbaikan, ditambah pytest dan vitest penuh. Uji nyata demo `scripts/tahap2_check.py` dijalankan untuk memastikan trading demo tidak rusak.

## 5. Kriteria "siap order real"
**Gerbang wajib (semua harus benar):**
- [ ] 0 temuan KRITIS/TINGGI berstatus terbuka. Temuan SEDANG di A1/A2 ditutup atau diterima pengguna secara tertulis di findings.
- [ ] Ada tes otomatis yang membuktikan order ke akun `real`/`contest` ditolak bila salah satu dari tiga lapis mati, untuk setiap jalur: order manual, ubah/tutup, bulk close, drag SL/TP, bot (termasuk setelah restart), dan WS (bila ada perintah trading).
- [ ] Ada tes yang membuktikan saklar akun gugur bila login/server terminal berubah (identitas).
- [x] ~~F-01 tertutup~~: pengguna menerimanya sebagai RENDAH (D1, 2026-11-16).
- [ ] Tes celah dari pemetaan `tests/test_real_keys.py` ditambahkan untuk bulk close, ubah SL/TP, replay trading, dan `/calc` (D3).
- [ ] `pip-audit` dan `npm audit --omit=dev` tanpa TINGGI/KRITIS, atau ada pengecualian beralasan.
- [ ] Verifikasi ulang fase 4 lulus, dan `/review` Opus atas kode order/akun tercatat.

**Checklist pengguna (dijalankan sendiri, bukan AI):**
1. Ganti password aplikasi dengan yang kuat dan unik. Pastikan perangkat Tailscale yang terdaftar hanya milik sendiri, dan cek ACL Tailscale.
2. Pastikan launcher atau `run-tailscale.ps1` tidak memakai `-AllowHttp`. Buka dari HP lewat `https://` dan pastikan gembok tampil.
3. Buat backup manual: `python -m tradedesk.backup now`.
4. Di terminal MT5 akun real: login sendiri, lalu pastikan "Algo Trading" sesuai keinginan.
5. Setel `TRADEDESK_ALLOW_REAL=1` **hanya** di sesi peluncuran yang dipakai, lalu restart server.
6. Nyalakan saklar akun real (minta reauth). Di panel, pastikan badge mode menampilkan REAL dan login/server benar.
7. Order pertama: lot minimum, dengan SL. Ubah SL sekali, lalu tutup. Cek jurnal mencatatnya.
8. Matikan saklar akun dan pastikan order berikutnya ditolak. Bot real tetap **mati** kecuali memang disengaja.
9. Bila selesai, hapus `TRADEDESK_ALLOW_REAL` dari environment.

## 6. Risiko dan keputusan terbuka
- **Q1:** Audit dijalankan sebagai 1 sesi Opus penuh, atau dibagi (Opus untuk A1+A2, ditambah 2 sesi Sonnet baca-saja untuk A3–A8)? Rekomendasi: dibagi, karena lebih cepat dan A1/A2 tetap di Opus.
- **Q2:** Temuan SEDANG di luar A1/A2: wajib ditutup sebelum real, atau cukup masuk TODOS? Rekomendasi: masuk TODOS kecuali menyentuh uang atau auth.
- **Q3:** Upgrade dependensi yang hanya punya kerentanan dev-only (Vite/Vitest): ikut t16 atau ditunda? Rekomendasi: ditunda, karena tidak disajikan ke browser.
- Risiko: `/cso` bisa menghasilkan positif palsu. Karena itu setiap temuan TINGGI/KRITIS wajib punya skenario konkret dan diverifikasi Opus sebelum jadi tugas.

## 7. Review `/plan-eng-review`
Lihat bagian 8 dan "GSTACK REVIEW REPORT" di bawah.

## 8. Hasil `/plan-eng-review` (2026-11-16)
Target: dokumen ini. Mode: FULL_REVIEW, lingkup diterima apa adanya. Rencana ini berisi **proses audit**, bukan kode baru: ada 0 file produk yang diubah dan 0 kelas baru, jadi gerbang kompleksitas tidak terpicu. Outside voice (Codex) **dimatikan** sesuai pengaturan proyek.

### Premis yang dicek ke kode
| Premis rencana | Status | Bukti |
|---|---|---|
| Kunci real berlapis (supervisor + worker) | BENAR | `supervisor.py:317-336` `trade_block_reason` (fail-closed: mode None → blokir; `contest` = real); `worker.py:430-434` cek env lagi |
| Bot gagal tertutup bila pemeriksaan tak ada | BENAR | `bots.py:416-419` `_key_block` → `REAL_UNAVAILABLE` |
| F-01: counter gagal per IP jadi 1 bucket | BENAR | `api.py:430,717` `request.client.host`; di belakang `tailscale serve` selalu 127.0.0.1. `auth.py:22-23` MAX_FAILS=5 / 300 dtk, dipakai bersama login dan reauth (`auth.py:87-97`) |
| Unggahan lampiran perlu dicek | SEBAGIAN SUDAH | `api.py:608-646`: header CSRF + Content-Type, batas 2 MB (header dan stream), sniff magic PNG/JPEG, maks file per trade |
| CSV injeksi formula | SUDAH DITANGANI | `api.py:526-528` `_csv_cell` menambah tanda kutip di depan |
| Tes kunci real per jalur | SEBAGIAN BESAR SUDAH | `tests/test_real_keys.py`: 26 tes (matriks env, HTTP, bot restart/resume, identitas login berubah di worker) |

`REALITY: premise-table pass 6 premis, unverified=0 docs/designs/tahap-13-cso-plan.md:§3`

### Temuan
1. `[INFORMATIONAL] (confidence: 8/10) tahap-13-cso-plan.md §5`: gerbang "tes otomatis tiap jalur" ditulis seolah semua tesnya baru, padahal `tests/test_real_keys.py` (26 tes) sudah mencakup sebagian besar jalur. Fase 1 sebaiknya memetakan tes yang ada ke tiap jalur, lalu hanya menambah tes untuk celah: bulk close, drag SL/TP, `/calc` tidak boleh order, dan replay trading tidak boleh menyentuh worker.
2. `[INFORMATIONAL] (confidence: 8/10) auth.py:22-23, api.py:430,717`: makna F-01 perlu diluruskan. Satu bucket global justru **lebih ketat** terhadap brute force, karena maksimal 5 tebakan per 5 menit berlaku untuk semua klien sekaligus. Risiko sebenarnya adalah **pengguncian (DoS)**: siapa pun di tailnet bisa mengunci login pemilik. Tailnet hanya berisi perangkat pemilik, jadi keparahannya RENDAH, bukan TINGGI. Gerbang §5 "F-01 tertutup" perlu diputuskan pengguna (D1).
3. `[INFORMATIONAL] (confidence: 7/10) tahap-13-cso-plan.md §3`: rencana belum punya **model ancaman**, sehingga `/cso` akan menilai keparahan seolah aplikasi publik. Usul: penyerang realistis adalah (a) perangkat tailnet yang dicuri atau terinfeksi, (b) malware lokal di PC (DB, cookie, env), (c) skrip Pine pihak ketiga, dan (d) dependensi npm/pip yang disusupi. Internet publik tidak bisa menjangkau aplikasi (bind 127.0.0.1; `api.py:441-447`).
4. `[INFORMATIONAL] (confidence: 6/10) supervisor.py:326`: mode akun diambil dari `last_heartbeat.trade_mode`. A1 perlu memastikan heartbeat lama tidak dipakai setelah worker restart atau ganti login. Medium confidence, perlu diverifikasi dulu.

Arsitektur: tidak ada modul atau batas baru, jadi design-twice tidak berlaku. Kualitas kode: tidak ada kode baru. Performa: audit ini baca-saja, tidak ada masalah.

### Diagram jalur order yang diaudit (A1)
```
REST order/modify/close/bulk ─┐
bot intent (bots.py) ─────────┼─► Supervisor.trade_block_reason ──None──► submit ─► Worker
WS (bila ada perintah trade) ─┘     │ mode None / tak siap → tolak                 │ env != "1" → tolak (worker.py:433)
                                    │ real/contest → real_allowed (env+saklar akun) │ cek identitas login/server
                                    └ demo → lolos                                  └► mt5.order_send
replay trading, /calc ── TIDAK boleh mencapai submit (dicek di A1)
```

### Tes (Section 3)
```
JALUR                                   STATUS
order manual real tanpa env/saklar      [★★★ TESTED] test_real_keys.py:127
worker env / identitas                  [★★★ TESTED] :453, :461
bot start/restart/resume real           [★★★ TESTED] :317-:400
reauth 429 bersama login                [★★  TESTED] :190
bulk close akun real                    [GAP] petakan di Fase 1
drag SL/TP (modify) akun real           [GAP?] cek apakah masuk :127
replay trading → tidak ke worker        [GAP] tes negatif
/calc → tidak pernah order_send         [GAP] tes negatif
```
Value: protects=bulk close tidak lolos kunci real; fails_when=bulk memanggil worker tanpa trade_block_reason; why_new=matriks HTTP tidak memuat bulk; seam=none; no_claim=terminal MT5 nyata (fake_mt5)

### Mode kegagalan
- Auditor salah menilai keparahan karena tidak ada model ancaman. Ditangani lewat temuan 3 (D2).
- Tes ganda atau celah tidak terlihat. Ditangani lewat temuan 1 (D3).
- Critical gap: **0**.

### NOT in scope
VPS, broker kedua, perombakan auth (passkey), pentest ACL Tailscale (masuk checklist pengguna), dan Pine di Web Worker (sudah di TODOS).

### What already exists
`tests/test_real_keys.py`, `tests/test_auth.py`, `_csv_cell`, `_csrf_upload`/`_sniff`, `PROXY_HEADERS`, dan blokir dua lapis supervisor+worker. Audit memeriksa semua ini, tidak membangun ulang.

### Paralelisasi
Fase 1: Lane A (Opus) A1+A2; Lane B (Sonnet, baca-saja) A3+A5+A6; Lane C (Sonnet, baca-saja) A4+A7+A8. Masing-masing menulis ke `tahap-13-cso-findings-{a,b,c}.md`, lalu Opus menggabungkan. Fase 3 berurutan dengan satu penulis.

## Implementation Tasks
- [ ] **T1 (P1, human: ~1 hari / CC: ~1 jam)**: audit: jalankan Fase 1 sesuai §4. Verify: findings terisi dengan id, keparahan, dan file:baris.
- [ ] **T2 (P1, human: ~1 jam / CC: ~5 mnt)**: rencana: tambah model ancaman (bila D2 = ya). Surfaced by: temuan 3.
- [ ] **T3 (P1, human: ~2 jam / CC: ~15 mnt)**: petakan `test_real_keys.py` ke jalur order, lalu tulis tes celah di t16 (bila D3 = ya). Surfaced by: temuan 1.
- [ ] **T4 (P2, human: ~1 jam / CC: ~10 mnt)**: auth: tindak lanjut F-01 sesuai D1. Surfaced by: temuan 2.

Completion summary: Scope accepted as-is · premise table 6, unverified 0 · Arsitektur 0 · Kualitas kode 0 · Tes: diagram dibuat, 3 celah · Performa 0 · NOT in scope dan What already exists ditulis · TODOS 0 · Critical gap 0 · Unresolved 6 · Outside voice: Codex dimatikan · Paralelisasi 3 jalur.

## 9. Triase Fase 2 (2026-11-17)
Hasil audit per lane, tanpa satu pun jalur yang melewati kunci tiga lapis:

| Lane | File | KRITIS | TINGGI | SEDANG | RENDAH | INFO |
|---|---|---|---|---|---|---|
| A | `tahap-13-cso-findings-a.md` | 0 | 0 | 1 | 2 | 5 |
| B | `-b.md` | 0 | 0 | 0 | 4 | 5 |
| C | `-c.md` | 0 | 0 | 0 | 3 | 4 |

Keputusan pengguna:
- **F-A01 (SEDANG):** sesi curian bisa order real selama kunci menyala, karena tidak ada password per-order. Pengguna **menerima risiko ini secara tertulis** (2026-11-17), jadi tidak ada perubahan kode. Sebagai kompensasi, checklist §5 mendapat langkah 10.
- **RENDAH/INFO:** tes jalur real dan perbaikan murah dikerjakan di `docs/tasks/t16b-tes-real-dan-perbaikan-kecil.md` (F-A03, F-A05, F-C01, F-C04, F-C05). Sisanya masuk TODOS (F-B01..F-B09, F-C02, F-C03, F-C06, F-C07).

Checklist pengguna §5, tambahan:
10. Matikan saklar akun real tiap kali selesai trading, dan jangan biarkan `TRADEDESK_ALLOW_REAL=1` aktif saat tidak dipakai (kompensasi F-A01).

Gerbang "siap order real" yang tersisa:
1. ~~t16b selesai~~: selesai, commit `1f844a0`.
2. ~~`/review` oleh Opus~~: LULUS 2026-11-17, lihat file tugas t16b.
3. Verifikasi Fase 4:
   - [x] pytest 1111 lulus, npm test 789 lulus, build lulus.
   - [x] Perubahan t16b kecil dan tidak menyentuh logika kunci, jadi `/cso --diff` tidak diperlukan.
   - [x] Uji nyata demo `tahap2_check.py` **15/15 lulus** (2026-11-17, Opus). Detail:
     - Server uji di port 8790 dengan `TRADEDESK_DB` di scratchpad dan password uji. `TRADEDESK_ALLOW_REAL` tidak disetel.
     - Kedua akun terbaca `trade_mode=demo`. Uji dijalankan di `exness-demo-1` BTCUSD dengan volume minimum. Skrip hanya menutup tiket yang ia buka sendiri, dan posisi akhir hilang.
     - `/api/calc` dengan header → 200, tanpa header → 403.
     - Server uji dimatikan. Server pengguna di port 8000 tidak sedang berjalan dan tidak disentuh.

## 10. Ringkasan akhir Tahap 13 (2026-11-17)
**Gerbang AI tertutup.** Status:
- 0 temuan KRITIS atau TINGGI. Kunci tiga lapis tidak bisa dilewati dari jalur mana pun, dan ini dibuktikan oleh tes `test_real_keys.py` serta uji demo.
- F-A01 (SEDANG) diterima tertulis oleh pengguna. F-A02 (RENDAH) diterima (D1).
- Perbaikan murah selesai di t16b. Temuan RENDAH/INFO lainnya ada di TODOS (P3).

Langkah berikutnya **hanya dilakukan oleh pengguna sendiri**, memakai checklist §5 (langkah 1–10). Ringkasnya:
1. Siapkan dulu:
   - Password aplikasi kuat dan unik.
   - Tailnet hanya berisi perangkat sendiri.
   - Peluncuran tanpa `-AllowHttp`.
   - Backup manual.
2. Login sendiri di terminal MT5 akun real, setel `TRADEDESK_ALLOW_REAL=1` hanya untuk sesi itu, lalu restart server.
3. Nyalakan saklar akun (reauth). Pastikan badge menampilkan REAL dan login/server benar.
4. Order pertama dengan lot minimum dan SL. Ubah SL sekali, tutup posisi, lalu cek jurnal.
5. Matikan saklar akun dan pastikan order berikutnya ditolak. Biarkan bot real tetap mati.
6. Hapus `TRADEDESK_ALLOW_REAL` setelah selesai, dan **matikan saklar real setiap kali tidak sedang trading** (kompensasi F-A01).

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex | Independent 2nd opinion | 0 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | ISSUES OPEN | 3 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** Codex, plan-review, disabled oleh pengaturan proyek.
- **Jawaban pengguna (2026-11-16):**
  - D1: F-01 **diterima sebagai RENDAH**. Butir gerbang §5 tentang F-01 dihapus.
  - D2: **tambah model ancaman** (§3a).
  - D3: **petakan tes yang ada**; gerbang §5 hanya menuntut tes untuk celah.
  - Q1: audit **dibagi 3 sesi** (Opus A1+A2; dua sesi Sonnet baca-saja).
  - Q2: temuan SEDANG di luar jalur uang/auth **masuk TODOS**.
  - Q3: dependensi dev-only **ditunda**.
- **VERDICT:** ENG CLEARED, siap menjalankan audit Fase 1 setelah pengguna memberi lampu hijau.

NO UNRESOLVED DECISIONS
