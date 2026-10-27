# Tugas: T7A-2 — terminals.py (salin/tutup/hapus aman) + probe login + worker NEEDS_LOGIN

Status: SELESAI (review diterima)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Membangun dua modul backend yang nanti dipakai alur "Tambah/Hapus akun" (T7A-3), **tanpa** route API, UI, atau perubahan supervisor:
1. `terminals.py`: salin template ke folder akun baru, cari dan tutup proses terminal per path, hapus folder terminal **permanen** dengan pengaman path ketat (keputusan pengguna D3 = hapus permanen).
2. `probe.py`: proses pemeriksa yang menyalakan terminal baru, menunggu pengguna login, lalu membaca identitas akun. Hanya membaca, tanpa jalur order.
3. Perbaikan worker: terminal yang hidup tetapi belum/tidak login sekarang berakhir `NEEDS_LOGIN`, bukan `DEGRADED` berulang.

Acuan: docs/designs/tahap-7-plan.md 7A.2, 7A.3 (butir 3–4 versi baru), 7A.5.4–7A.5.5, "Hasil gerbang G1", temuan A2, A4, Q2, Q3; review T7A-0 dan T7A-1 di docs/tasks/.

Fakta dari uji nyata G1 (wajib dipegang):
- `mt5.initialize(path, portable=True)` pada terminal yang **belum login** gagal `(-10005, 'IPC timeout')` setelah ±timeout; terminal tetap hidup. Setelah login, `initialize` langsung sukses dan `account_info()` terisi.
- `mt5.shutdown()` tidak menutup terminal.
- Login lama di folder terminal ada di `Config\accounts.dat` dan kunci `Login=`/`Server=` di `Config\common.ini` (UTF-16 LE).

## Keputusan (Opus)

### Konfigurasi
`Settings.terminals_dir` (env `TRADEDESK_TERMINALS_DIR`, bawaan `D:\MT5`). Template = `<terminals_dir>\_template`. Tes selalu memakai `tmp_path`.

### terminals.py (fungsi murni + psutil, tanpa MT5)
- `validate_new_id(id)`: `^[a-z0-9][a-z0-9-]{2,31}$`, bukan `_template`. Pesan error Bahasa Indonesia.
- `template_problems(template_dir) -> list[str]`: kosong bila bersih. Bersih = ada `terminal64.exe`, **tidak** ada `Config\accounts.dat`, dan `Config\common.ini` (bila ada) punya `Login=` dan `Server=` kosong (baca UTF-16, cadangan UTF-8). Ini menggantikan daftar login tetap di `make-terminal-template.ps1` (catatan review T7A-0).
- `copy_template(root, id, min_free_bytes=2*1024**3) -> Path`: cek `validate_new_id`, `template_problems` kosong, folder tujuan belum ada, ruang bebas (`shutil.disk_usage(root)`) ≥ batas. Salin ke `<root>\.<id>.partial`, lalu `rename` ke `<root>\<id>`. Gagal di tengah → folder `.partial` dihapus, exception diteruskan. Mengembalikan path `terminal64.exe` yang sudah `resolve()` (catatan review T7A-1: path disimpan dalam bentuk ter-resolve).
- `norm_path(p) -> str`: `os.path.normcase(str(Path(p).resolve()))`. Dipakai semua perbandingan path di modul ini.
- `find_processes(terminal_path) -> list[psutil.Process]`: proses yang `exe`-nya sama menurut `norm_path` (pola metrics.py:30-42).
- `close_terminal(terminal_path, grace_s=5) -> bool`: untuk tiap proses: `taskkill /PID <pid>` (tanpa `/F`, mengirim tutup jendela), tunggu sampai `grace_s`, lalu `proc.kill()` bila masih hidup. True bila semua mati. Hanya proses dengan path itu yang disentuh.
- `delete_terminal_folder(root, terminal_path, active_paths) -> None`: folder = induk `terminal64.exe`. Tolak (exception bertipe, folder tidak disentuh) bila salah satu:
  1. folder tidak berada **di dalam** `root` setelah `resolve()` keduanya (pakai `relative_to`; folder == root juga ditolak);
  2. nama folder `_template` atau berawalan `.`;
  3. `terminal64.exe` tidak ada di folder;
  4. folder itu sendiri symlink/junction (`Path.is_symlink()` / `Path.is_junction()`);
  5. path aktif mana pun di `active_paths` berada di dalam folder itu;
  6. masih ada proses terminal dari folder itu (`find_processes`).
  Lolos → `shutil.rmtree`. Junction **di dalam** folder tidak boleh diikuti (tes membuktikan target junction tetap utuh).

### probe.py
- `ProbeCore(path, gw, launch, alive, now, sleep, wait_s=900, init_timeout_ms=5000)`, bisa dites dengan FakeMT5 + jam palsu:
  1. `launch(path)` menyalakan terminal bila `alive(path)` False (nyata: `subprocess.Popen([path, "/portable"])`, PID dicatat).
  2. ulangi `gw.initialize(path, portable=True, timeout=init_timeout_ms)` sampai sukses, `cancel()`, atau `wait_s` habis; jeda 2 dtk antar percobaan; status `WAITING_LOGIN` dengan jumlah percobaan.
  3. bila terminal mati di tengah jalan (pengguna menutup jendela) → `FAILED` "Terminal ditutup sebelum login".
  4. sukses → `account_info()`; None → teruskan menunggu; terisi → `IDENTIFIED` dengan **hanya** `login, server, company, name, trade_mode` (0/1/2 → demo/contest/real), `currency`. Lalu `gw.shutdown()`. Terminal **dibiarkan hidup** (worker normal akan menempel nanti).
  5. habis waktu → `TIMED_OUT`; batal → `CANCELLED`. Pada dua kasus ini dan `FAILED`, probe **tidak** menutup terminal sendiri; pemanggil (T7A-3) memakai `close_terminal` + `delete_terminal_folder`.
- Probe memakai protokol gateway sempit `ProbeGateway` (initialize/shutdown/last_error/account_info saja) dan tidak pernah membuat `CommandStore`. Tes memastikan `probe.py` tidak memanggil `order_send`/`order_check` (mis. gateway palsu yang melempar bila dipanggil).
- `run_probe(path, cmd_q, evt_q, ...)`: entry proses `multiprocessing` spawn (pola `run_worker`), mengirim event status ke `evt_q`, menerima `cancel` dari `cmd_q`. Belum dipanggil dari mana pun selain tes dan uji nyata.

### Worker (perbaikan temuan G1)
`WorkerCore.start` (worker.py:128-131): bila `initialize` gagal dengan kode `-10005` **dan** `terminals.find_processes(spec.terminal_path)` tidak kosong → `NEEDS_LOGIN` dengan detail "Terminal MT5 menyala tetapi belum login atau tidak menjawab. Login di terminal, lalu tekan Coba lagi." Kode lain atau terminal tidak hidup → `DEGRADED` seperti sekarang. Pencarian proses disuntikkan (parameter, bawaan `terminals.find_processes`) supaya tes tidak bergantung psutil. Supervisor **tidak diubah**: `NEEDS_LOGIN` tetap tidak di-restart otomatis (tes lama `test_needs_login_and_mismatch_do_not_restart` harus tetap lulus apa adanya).

## Lingkup
- Boleh diubah/dibuat: `backend/tradedesk/terminals.py` (baru), `backend/tradedesk/probe.py` (baru), `backend/tradedesk/config.py` (hanya `terminals_dir`), `backend/tradedesk/worker.py` (hanya `start()` + parameter injeksi), `backend/tests/fake_mt5.py` (boleh menambah opsi), tes baru `test_terminals.py`, `test_probe.py`, baris baru di `test_worker.py`, `backend/scripts/t7a2_check.py` (baru, uji nyata), file tugas ini.
- TIDAK boleh disentuh: `api.py`, `supervisor.py`, `registry.py`, kode order/bot/alert, frontend, launcher/autostart, DB pengguna, `accounts.json`, folder `D:\MT5\exness-demo-1`, `D:\MT5\exness-demo-2`, `D:\MT5\_template` (hanya dibaca), server yang sedang jalan.

## Langkah
1. Baca `worker.py` (start, `run_worker`), `mt5gw.py`, `tests/fake_mt5.py`, `metrics.py:30-42`, `config.py`, dua laporan/review tugas T7A-0 dan T7A-1.
2. Tes dulu:
   - `test_terminals.py` (tmp_path): id valid/tidak; `template_problems` (accounts.dat ada, Login terisi UTF-16, bersih); `copy_template` sukses, tujuan sudah ada, disk kurang (injeksi `disk_usage`), gagal di tengah → `.partial` hilang; `delete_terminal_folder` menolak tiap kondisi 1–6 (termasuk `..` di path, huruf besar-kecil berbeda, folder == root, junction sebagai folder, path aktif di dalam) dan **membuktikan target junction di dalam folder tetap utuh** (buat junction dengan `cmd /c mklink /J`; lewati tes dengan `pytest.skip` hanya bila mklink tidak tersedia); sukses menghapus.
   - `test_probe.py`: login setelah N percobaan → `IDENTIFIED` dengan field yang benar; `account_info` None setelah initialize sukses → tetap menunggu; habis waktu; batal; terminal mati → `FAILED`; terminal sudah hidup → `launch` tidak dipanggil; trade_mode 2 → "real" (probe tidak menolak; keputusan D2); gateway order melempar bila dipanggil.
   - `test_worker.py`: `-10005` + proses hidup → `NEEDS_LOGIN`; `-10005` tanpa proses → `DEGRADED`; kode lain → `DEGRADED`.
3. Implementasi sampai tes lulus. `backend/.venv/Scripts/python -m pytest -q` lulus semua (tes lama tidak diubah).
4. **Uji nyata** (`backend/scripts/t7a2_check.py`, `TRADEDESK_TERMINALS_DIR=D:\MT5`), hanya folder buatan tugas ini:
   a. `copy_template` ke id `t7a2-check` → catat waktu; `template_problems(_template)` kosong.
   b. probe pada `D:\MT5\t7a2-check` (belum login) dengan `init_timeout_ms=5000` selama ±1 menit → catat berapa detik tiap percobaan gagal dan kode error; lalu `cancel`.
   c. `close_terminal` pada `t7a2-check` → catat apakah tutup biasa cukup atau perlu kill; lalu `delete_terminal_folder` dengan `active_paths` = path dua akun pengguna dari `backend/accounts.json` (dibaca saja) → folder hilang.
   d. probe pada `D:\MT5\t7a0-spike` (sudah login, Save password, akun demo 10000003) → catat detik sampai `IDENTIFIED` dan isi identitas; trade_mode harus demo, bila bukan berhenti. Lalu `close_terminal` (jangan hapus folder ini).
   e. `GET http://127.0.0.1:8000/api/health` sebelum dan sesudah: tetap `healthy:2`.
5. Isi Laporan dengan angka [measured], commit file yang kamu ubah.

## Kriteria selesai
- [ ] Semua tes langkah 2 ada dan lulus; `pytest -q` lulus; tes lama tidak diubah
- [ ] `delete_terminal_folder` terbukti menolak keenam kondisi dan tidak mengikuti junction
- [ ] Uji nyata a–e tercatat (waktu salin, durasi percobaan initialize 5 dtk sebelum login, cara tutup terminal, waktu sampai IDENTIFIED)
- [ ] Tidak ada perubahan di api/supervisor/registry/frontend; terminal dan server pengguna tidak terganggu
- [ ] Commit dengan pesan jelas

## Berhenti dan lapor bila
- `delete_terminal_folder` atau `close_terminal` akan menyentuh path di luar folder buatan tugas ini
- Probe pada `t7a0-spike` membaca akun selain demo 10000003
- `initialize` dengan timeout pendek berperilaku lain dari G1 (mis. menggantung jauh melewati timeout) sehingga desain probe perlu diubah
- Rencana tidak cocok dengan kode yang ada

## Laporan (diisi pelaksana)
Status: SELESAI. Semua angka [measured] 2026-10-27.

**Dibuat/diubah:** `terminals.py`, `probe.py` (baru); `config.py` (`terminals_dir`); `worker.py` (`start()` + parameter `find_procs`, impor `terminals`); `test_terminals.py` (35 tes), `test_probe.py` (12 tes), +3 tes di `test_worker.py`; `scripts/t7a2_check.py`. `fake_mt5.py` tidak diubah (tes probe memakai subclass di dalam tes). Tidak menyentuh api/supervisor/registry/frontend.

**Tes:** `pytest -q` = **579 passed** (sebelumnya 525), tes lama tidak diubah. `delete_terminal_folder` terbukti menolak keenam kondisi (di luar root, `..`, root sendiri, `_template`/berawalan `.`, tanpa terminal64.exe, folder itu junction, path aktif di dalam termasuk beda huruf besar-kecil, terminal masih hidup); tes junction di dalam folder membuktikan target junction tetap utuh (mklink tersedia, tidak ada yang di-skip). `probe.py` tidak memuat `order_send`/`order_check`/`CommandStore` (tes membaca source).

**Catatan desain:** `delete_terminal_folder` melepas symlink/junction di dalam folder lebih dulu (`os.rmdir`/`unlink` pada tautannya saja), baru `rmtree`. `ProbeCore` punya `attempt_log` (untuk uji nyata) dan `poll_cancel`; `run_probe` menerima string `"cancel"` di `cmd_q`. Event probe: `ProbeEvent(status, attempts, detail, identity, pid)`; event pertama di `run_probe` membawa PID Popen.

**Uji nyata (`t7a2_check.py`):**
- a. `template_problems(_template)` = []. `copy_template` ke `t7a2-check`: **0,63 dtk**.
- b. Probe pada terminal belum login: percobaan 1 = **8,0 dtk** (termasuk start terminal), percobaan 2–8 = **5,5 dtk** masing-masing (timeout 5000 ms + ±0,5 dtk), semua kode **-10005**. Perilaku sesuai G1, tidak menggantung melewati timeout. Cancel efektif di 63,3 dtk (8 percobaan).
- c. `close_terminal` (1 proses): **1,6 dtk**, tutup biasa (taskkill tanpa /F) cukup, tidak perlu kill (grace 5 dtk). `delete_terminal_folder` dengan `active_paths` = dua akun pengguna: folder hilang.
- d. Probe pada `t7a0-spike`: terminal dinyalakan probe, **IDENTIFIED setelah 3,3 dtk** (percobaan 1, initialize 3,1 dtk): login 10000003, Exness-MT5Trial7, Exness Technologies Ltd, name `test_tradedesk3`, trade_mode `demo`, USD. Lalu `close_terminal` → True. Folder spike tidak dihapus.
- e. `/api/health` sebelum dan sesudah: `{"ok":true,"healthy":2}`. Dua terminal pengguna tetap hidup; `D:\MT5` berisi `_template`, `exness-demo-1`, `exness-demo-2`, `t7a0-spike` (t7a2-check sudah hilang).

## Review (diisi perancang)
Diterima (Opus, 2026-10-27). Diperiksa: diff 4761b16 (`terminals.py`, `probe.py`, `worker.py`, `config.py`, tes), laporan uji nyata; `pytest -q` dijalankan ulang oleh Opus: 579 passed.
- `delete_terminal_folder`: enam pengaman sesuai keputusan; cek 1 memakai path ter-resolve + `relative_to`, cek 4 menelusuri path mentah sampai root sehingga junction di rantai induk juga tertangkap; tautan di dalam folder dilepas sebelum `rmtree`. Diterima.
- `probe.py`: gateway sempit, tanpa jalur order; terminal dibiarkan hidup setelah IDENTIFIED/gagal sesuai keputusan. Diterima.
- Worker: `-10005` + proses hidup → `NEEDS_LOGIN`; supervisor tidak diubah.
Catatan untuk T7A-3 (bukan penolakan):
- Cek 6 hanya melihat proses `terminal64.exe` dengan path persis; `MetaEditor64.exe`/`metatester64.exe` dari folder yang sama tidak dicek. Bila rmtree gagal karena file terkunci, alur hapus harus melaporkan sisa folder (bukan diam) dan baris akun tetap terhapus.
- `copy_template` belum punya kunci; alur tambah T7A-3 wajib satu alur sekaligus (kunci server) supaya dua permintaan dengan id sama tidak berebut `.partial`.
- Probe: angka terukur (percobaan 5,5 dtk; IDENTIFIED 3,3 dtk) dipakai untuk teks UI "menunggu login".
