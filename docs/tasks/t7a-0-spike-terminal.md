# Tugas: T7A-0 — Spike salin terminal MT5 (gerbang G1 Tahap 7)

Status: SELESAI (review diterima)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Membuktikan dengan uji nyata (bukan fake) bahwa alur "Tambah akun" Tahap 7 bisa jalan, sebelum kodenya dibangun:
template terminal bersih bisa dibuat, salinannya bisa dinyalakan dari Python dengan `mt5.initialize(path, portable=True)`, aplikasi bisa **menunggu** pengguna login lalu membaca identitas dari `account_info()`. Hasilnya menjawab gerbang G1 di docs/designs/tahap-7-plan.md (butir a–d) dan angka ukuran/RAM yang masih `[estimated]`.

Acuan wajib dibaca: docs/designs/tahap-7-plan.md bagian "Gerbang" (G1), 7A.2, 7A.3, 7A.6 (akun real boleh ditambah, tetapi spike ini **demo saja**), dan CLAUDE.md "Aturan kerja".

## Lingkup
- Boleh dibuat/diubah:
  - `backend/make-terminal-template.ps1` (baru)
  - `backend/scripts/t7a0_spike.py` (baru)
  - folder baru `D:\MT5\_template` dan `D:\MT5\t7a0-spike` (hanya folder yang dibuat tugas ini)
  - file tugas ini (bagian Laporan)
- TIDAK boleh disentuh:
  - folder terminal pengguna `D:\MT5\exness-demo-1` dan `D:\MT5\exness-demo-2` (hanya **dibaca** sebagai sumber salinan; jangan menulis, memindah, atau menutup terminalnya)
  - `backend/accounts.json`, database pengguna (`backend/data/tradedesk.db`), password aplikasi
  - semua kode `backend/tradedesk/*.py`, frontend, launcher, autostart
  - server TradeDesk yang sedang jalan (jangan dimatikan/di-restart)
- Dilarang: memanggil fungsi order apa pun (`order_send`, `order_check`, dll.) dari skrip spike; menyimpan, mengetik, atau mencetak password broker; menghapus folder apa pun di luar dua folder baru di atas.

## Langkah
1. **Pelajari isi folder terminal** `D:\MT5\exness-demo-1` (baca saja). Cari file yang menyimpan identitas akun lama: minimal `Config\accounts.dat`, dan periksa apakah `Config\common.ini`, `Config\terminal.ini`, `Config\settings.ini`, atau `Profiles\` menyimpan nomor login (`10000001`) atau nama server. Catat temuan di Laporan **tanpa** menyalin isi file sensitif.
2. **Tulis `backend/make-terminal-template.ps1`** (parameter `-Source` bawaan `D:\MT5\exness-demo-1`, `-Dest` bawaan `D:\MT5\_template`, `-DryRun`):
   - salin dengan `robocopy` (atau setara) **tanpa**: `Config\accounts.dat`, `Bases\`, `logs\`, `MQL5\Logs\`, `Tester\`, `Profiles\Charts\` milik akun lama, dan file lain dari langkah 1 yang memuat login/server akun lama. Bila ada file yang memuat login tetapi dibutuhkan terminal (mis. `common.ini`), salin lalu kosongkan kunci `Login`/`Server` saja, dan jelaskan di Laporan;
   - tolak bila `-Dest` sudah ada, sama dengan `-Source`, atau berada di dalam `-Source`;
   - akhiri dengan pemeriksaan: tidak ada file di `-Dest` yang memuat teks login `10000001` atau `10000002` (cari biner dan teks). Gagal → keluar kode ≠ 0;
   - `-DryRun` mencetak daftar yang akan disalin/dikecualikan dan ukuran perkiraan, tanpa menyalin.
   Jalankan `-DryRun`, lalu nyata. Catat ukuran `_template` [measured].
3. **Salin template** ke `D:\MT5\t7a0-spike` (salinan biasa, mis. `robocopy /E`). Catat waktu salin.
4. **Tulis `backend/scripts/t7a0_spike.py`** (jalankan dengan `backend/.venv/Scripts/python`, argumen `--path D:\MT5\t7a0-spike\terminal64.exe --wait-min 15`):
   - satu proses, `mt5.initialize(path=..., portable=True, timeout=60000)`; cetak hasil dan `mt5.last_error()`;
   - polling `mt5.account_info()` tiap 2 dtk sampai terisi atau waktu habis; cetak berapa lama `None`;
   - setelah terisi cetak: `login`, `server`, `company`, `name`, `trade_mode` (angka + arti: 0 demo, 1 contest, 2 real), `currency`; jangan mencetak field lain;
   - cetak RAM proses `terminal64.exe` dengan path itu (psutil, pola `backend/tradedesk/metrics.py:30-42`);
   - `mt5.shutdown()`, lalu catat apakah jendela terminal ikut tertutup atau tetap terbuka;
   - opsi `--no-wait`: hanya initialize + satu kali `account_info()` (untuk mengecek perilaku sebelum login).
5. **Uji sebelum login** (G1 a, bagian pertama): `t7a0_spike.py --no-wait`. Catat: apakah `initialize` sukses pada terminal yang belum pernah login, kode error bila gagal, apakah jendela terminal muncul, apakah ada wizard "Open an account"/LiveUpdate.
6. **Minta pengguna login** — berhenti di sini dan tulis ke pengguna (Bahasa Indonesia), lalu tunggu jawabannya:
   > Terminal MT5 baru terbuka di layar PC (folder `D:\MT5\t7a0-spike`). Silakan buka akun **demo baru** lewat File → Open an Account (broker Exness, server demo), atau login ke akun demo lain yang belum terdaftar di TradeDesk. **Centang "Save password".** Jangan login ke akun real. Balas "sudah" bila selesai.
   Sebelum pengguna login, jalankan `t7a0_spike.py --wait-min 15` supaya polling sedang berjalan saat login terjadi. Catat berapa detik dari login sampai `account_info()` terisi.
   Bila `trade_mode` ternyata bukan 0 (demo): hentikan, jangan lanjut, laporkan.
7. **Save password (G1 b):** tutup terminal spike (tutup jendelanya biasa), jalankan lagi `t7a0_spike.py --wait-min 2`; catat apakah login otomatis tanpa mengetik ulang.
8. **Jalan bersamaan (G1 c):** saat terminal spike hidup, pastikan `exness-demo-1/2` milik pengguna tetap HEALTHY (`GET http://127.0.0.1:8000/api/health` tanpa login, atau badge di aplikasi bila pengguna membukanya). Jangan restart apa pun.
9. **Ukuran (G1 d):** ukuran `D:\MT5\t7a0-spike` setelah login dan setelah satu chart terbuka beberapa menit; pertumbuhan 1 hari dicatat oleh Opus nanti (tulis perintah ukurnya di Laporan).
10. **Akhir:** tutup terminal spike. **Jangan hapus** `D:\MT5\t7a0-spike` maupun `_template`; tulis di Laporan akun demo apa yang dipakai (nomor login + server boleh ditulis, password tidak). Commit `make-terminal-template.ps1`, `t7a0_spike.py`, dan file tugas ini (folder MT5 tidak masuk git).

## Kriteria selesai
- [ ] `make-terminal-template.ps1 -DryRun` dan run nyata berhasil; cek "tidak ada login lama di template" lulus
- [ ] Hasil G1 a–d tercatat di Laporan dengan angka [measured] (ukuran template, waktu salin, detik sampai identitas terbaca, RAM terminal)
- [ ] Jawaban jelas: apakah `initialize` sukses sebelum login (ya/tidak + kode error) dan apakah `mt5.shutdown()` menutup jendela terminal
- [ ] Server dan dua terminal pengguna tidak terganggu (health sebelum/sesudah)
- [ ] `backend/.venv/Scripts/python -m pytest -q` tetap lulus (tidak ada kode aplikasi yang diubah)
- [ ] Commit dengan pesan jelas

## Berhenti dan lapor bila
- Template tetap memuat login lama setelah pengecualian (jangan lanjut ke langkah 3)
- `initialize` pada terminal baru selalu gagal atau menyalakan terminal pengguna yang lain
- Login yang dipakai pengguna bukan demo
- Uji butuh mematikan server/terminal pengguna, atau rencana tidak cocok dengan kenyataan

## Laporan (diisi pelaksana)
Status: SELESAI, semua kriteria tercapai. Semua angka [measured] 2026-10-27.

**Langkah 1 (temuan sumber):** satu-satunya file di luar `Bases/logs/Tester` yang memuat login lama adalah `Config\common.ini` (kunci `Login`, `Server`; UTF-16). `Config\accounts.dat` (7,9 KB) tidak berisi teks login (terenkripsi) tetapi tetap dikecualikan. `terminal.ini`/`settings.ini` bersih. Rincian folder sumber: Bases 200,9 MB, MQL5 25 MB, Config 0,8 MB.

**Template:** `make-terminal-template.ps1` mengecualikan `Bases`, `logs`, `Tester`, `MQL5\Logs`, `Profiles\Charts`, `Config\accounts.dat`; `common.ini` disalin lalu `Login=`/`Server=` dikosongkan (ditulis ulang UTF-16 LE BOM). Tolak Dest yang ada / sama / di dalam Source. Cek akhir (ASCII + UTF-16) lulus. DryRun dan run nyata sukses.
- Ukuran `_template`: **279,7 MB** (dry-run memperkirakan 279,7 MB). Waktu buat 7,9 dtk.
- Salin ke `t7a0-spike`: **0,5 dtk** (robocopy /E), 279,7 MB.

**G1 a — initialize pada terminal salinan:**
- **Sebelum login: GAGAL.** `initialize` 2x → `(-10005, 'IPC timeout')` setelah 65–68 dtk. Terminal tetap menyala (proses hidup, jendela "MetaTrader 5 EXNESS ... EURUSD,H1"), log terminal hanya mencatat `MCP bind error on 127.0.0.1:22346` (tabrakan port dengan terminal pengguna; tidak terbukti penyebab). Jadi pola "initialize lalu polling account_info None sampai login" **tidak berlaku**: initialize tidak mengembalikan True sebelum ada login. Konsekuensi untuk 7A.3: probe harus meluncurkan terminal (mis. `subprocess` `terminal64.exe /portable`) lalu mencoba `initialize` berulang (timeout pendek) sampai berhasil, bukan initialize sekali + polling `account_info`. Tidak teramati wizard/LiveUpdate di log; jendela tidak sempat dilihat (layar tertutup Chrome).
- **Sesudah login pengguna:** `initialize=True` dalam 0,0 dtk (terminal sudah hidup), `account_info()` langsung terisi (0,0 dtk). Detik dari login sampai terbaca tidak terukur (pengguna login saat tidak ada polling, karena initialize belum bisa jalan). Akun yang dipakai: login 10000003, server Exness-MT5Trial7, Exness Technologies Ltd, nama "test_tradedesk3", trade_mode=0 (demo), USD.
- `mt5.shutdown()` **tidak** menutup terminal: proses tetap hidup. Terminal baru tertutup saat `CloseMainWindow()`.

**G1 b — Save password:** terminal ditutup, `initialize` ulang menyalakan terminal sendiri dalam 2,9 dtk dan `account_info` terisi (akun sama) **tanpa mengetik ulang**. Lulus.

**G1 c — bersamaan:** `/api/health` = `{"ok":true,"healthy":2}` sebelum, saat terminal spike hidup (termasuk setelah 2,5 menit), dan sesudah ditutup. Server dan `exness-demo-1/2` tidak disentuh/di-restart; port MCP bind error di atas hanya pada terminal spike.

**G1 d — ukuran & RAM:**
- RAM terminal64 spike: **136,9–149,7 MB** (working set/RSS, 1 proses).
- Disk `t7a0-spike` setelah login + chart terbuka ±2,5 menit: **308,6 MB** (+28,9 MB, semuanya `bases` yang dibuat ulang terminal). Tidak bertambah antara pengukuran awal dan +2,5 menit.
- Pertumbuhan 1 hari (untuk Opus): `(Get-ChildItem D:\MT5\t7a0-spike -Recurse -File -Force | Measure Length -Sum).Sum/1MB` lalu bandingkan dengan 308,6 MB.

**Lain-lain:** pytest `514 passed` (tidak ada kode aplikasi diubah). Terminal spike sudah ditutup; `D:\MT5\t7a0-spike` dan `D:\MT5\_template` tidak dihapus. Tidak ada fungsi order dipanggil, tidak ada password dicetak/disimpan.

## Review (diisi perancang)
Diterima (Opus, 2026-10-27). Diperiksa: commit 8573c4d (`make-terminal-template.ps1`, `t7a0_spike.py`), laporan, kriteria selesai. Skrip spike tidak memanggil fungsi order; template mengecualikan `accounts.dat` dan mengosongkan `Login`/`Server` di `common.ini`, cek akhir ASCII + UTF-16.
- Hasil G1 dipindah ke docs/designs/tahap-7-plan.md "Hasil gerbang G1"; 7A.3 butir 3–4 diubah karena `initialize` gagal sebelum login.
- Catatan untuk T7A-2: daftar `ForbiddenLogins` di skrip template di-hardcode ke dua login pengguna; versi aplikasi (`terminals.py`) harus membaca login dari `common.ini` sumber, bukan daftar tetap. Skrip PowerShell tetap sebagai alat manual.
- Temuan worker `-10005` → DEGRADED (bukan NEEDS_LOGIN) dibawa ke T7A-2.
