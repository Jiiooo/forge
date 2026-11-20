# Tahap 15 — Aplikasi desktop mandiri (installer membawa backend)

Status: DIREVIEW (`/plan-eng-review` 2026-11-20, §9), menunggu persetujuan pengguna
Tanggal: 2026-11-20 · Sebelumnya: [tahap-14-plan.md](tahap-14-plan.md) (D1 = pakai ulang launcher dari folder repo)

## 1. Masalah
Installer Tahap 14 (±2 MB) hanya berisi jendela Tauri. Saat pertama dibuka ia meminta "Pilih folder backend…", karena server, `.venv` Python 3.14, `frontend/dist`, dan DB tinggal di folder repo `D:\Project Program\trading-app`. Pengguna ingin aplikasi seperti umumnya: sekali instal, semua komponen dalam satu folder, tanpa memilih lokasi apa pun.

## 2. Tujuan dan bukan-tujuan
**Tujuan**
- Installer NSIS per-user membawa semua yang dibutuhkan untuk menjalankan TradeDesk: runtime Python, paket (termasuk `MetaTrader5`), kode `tradedesk`, launcher, dan `frontend/dist`.
- Buka pertama kali langsung menyala tanpa dialog folder.
- Data pengguna (DB, backup, log, metrik, `accounts.json`, VAPID) berada di luar folder program supaya update dan uninstall tidak menyentuhnya.
- Update = pasang installer versi baru di atasnya; data tetap.

**Bukan tujuan**
- Terminal MT5 tidak dibundel. Itu milik broker/akun dan tetap di `D:\MT5\...` (`TRADEDESK_TERMINALS_DIR`, path tercatat di DB).
- Tidak ada auto-update online, tanda tangan kode (code signing), atau penyimpanan password broker.
- Mode developer (jalan dari repo, `npm run dev`, Tailscale, autostart, `pytest`) tetap ada dan tidak berubah.

## 3. Fakta dari kode (dasar rencana)
- `config.py`: semua path data diturunkan dari env (`TRADEDESK_DB`, `TRADEDESK_ACCOUNTS`, `TRADEDESK_METRICS`, `TRADEDESK_FRONTEND`, `TRADEDESK_BACKUP_DIR`/`LOG_DIR` default `db_path.parent/...`). **Backend tidak perlu diubah**: cukup env diset oleh launcher.
- `launch-desktop.ps1` memakai `$backend\.venv\Scripts\python.exe` dan memeriksa `..\frontend\dist\index.html`; perlu mendukung tata letak bundel.
- `desktop/src-tauri/src/config.rs::resolve_backend_dir` mencari `backend_dir` di `desktop.json` lalu leluhur exe; perlu urutan baru: folder resource bundel lebih dulu.
- `.venv` ±151 MB (termasuk pytest dsb.); `frontend/dist` ±2 MB. Paket runtime saja diperkirakan 60–90 MB, terkompresi installer ±40–60 MB.
- DB pengguna saat ini: `backend/data/tradedesk.db` (+ `backups/`, `logs/`), `backend/accounts.json`, `backend/metrics/`.

## 4. Keputusan yang diusulkan
| # | Keputusan | Pilihan (rekomendasi **tebal**) | Alasan |
|---|---|---|---|
| D1 | Cara membawa Python | **A) Python embeddable 3.14 resmi (python.org zip) + `pip install --target` paket runtime**, B) PyInstaller satu exe, C) installer Python penuh | A: tanpa "freeze", modul `multiprocessing` (worker per akun) dan import lazy `MetaTrader5` bekerja apa adanya; mudah diperiksa. PyInstaller rawan dengan `multiprocessing`/spawn dan antivirus. |
| D2 | Lokasi data | **A) `%APPDATA%\TradeDesk\data\` (DB, backups, logs, metrics, accounts.json), di samping `desktop.json` yang sudah ada** (BUKAN `%LOCALAPPDATA%\TradeDesk`: itu folder instalasi, lihat §9 F1), B) tetap pakai `D:\...\backend\data` | Standar aplikasi Windows; aman dari uninstall/update. |
| D3 | Pindah data lama | **A) Wizard sekali jalan di splash: bila data baru kosong dan data repo ada → tawarkan "Salin data dari D:\…\backend" (salin, bukan pindah; repo tetap utuh)**, B) skrip manual | Pengguna tidak kehilangan akun, layout, jurnal, password app. Salin pakai `backup` API sqlite (konsisten), hanya saat server mati. |
| D4 | Koeksistensi dengan repo | **A) Aplikasi terinstal = mode produksi port 8000 dengan data `%APPDATA%TradeDeskdata`; repo = mode dev. Keduanya tidak boleh jalan bersamaan pada port 8000 (sudah ditangani mode pinjam / galat port)** | Satu sumber kebenaran untuk data harian. Tailscale/autostart yang menunjuk repo didokumentasikan ulang (lihat D6). |
| D5 | Isi bundel | `resources/runtime/` (python embeddable + site-packages), `resources/backend/` (`tradedesk/`, `launch-desktop.ps1`, `run-tailscale.ps1`, `tradedesk.ico`), `resources/frontend/dist/`, `resources/shared/mt5_specs.json` (dibaca `mt5ind/_schema.py` lewat `parents[3]`, §9 F2) | Tata letak relatif sama dengan repo (`backend` dan `frontend` bersaudara) sehingga launcher hanya perlu memilih `python.exe`. |
| D6 | Tailscale/autostart | **Ditunda ke TODOS**; skrip `run-tailscale.ps1` ikut dibundel tapi pemakaian HP dari aplikasi terinstal diuji di tahap ini hanya bila mudah (T15-QA) | Menjaga lingkup kecil. |
| D7 | Build | Skrip `desktop/build-bundle.ps1`: unduh/cek hash Python embeddable (dicache di `desktop/.cache`, tidak di-commit), `pip install --target` dari `backend/pyproject.toml` (tanpa dev), salin kode + `npm run build`, lalu `cargo tauri build`. Versi 0.15.0. | Bisa diulang; hash Python dipaku di skrip. |
| D8 | Folder backend manual | Tombol "Pilih folder backend…" tetap ada sebagai jalan darurat/dev, tidak muncul bila bundel lengkap | Kompatibel mundur. |

## 5. Tugas (pelaksana Sonnet, satu per satu)
- **T15-0 Spike (±½ hari):** Python embeddable 3.14 + `pip --target` paket runtime; jalankan `python -m tradedesk.api` dengan DB uji di port 8782 dari folder di luar repo; buktikan worker `multiprocessing` + `MetaTrader5` (akun demo) + `frontend/dist`. Ukur ukuran. Gagal → kembali ke D1 sebelum lanjut.
- **T15-1 Launcher + resolve:** `launch-desktop.ps1` memilih `python.exe` dari `..\runtime\` bila ada (else `.venv`), menerima `-DataDir` dan menyetel `TRADEDESK_DB/ACCOUNTS/METRICS/FRONTEND`; `config.rs` mencari resource bundel lebih dulu; Tauri mengoper `%APPDATA%\TradeDesk\data`. Tes Rust + skrip `-DryRun`.
- **T15-2 Salin data lama (D3):** deteksi + konfirmasi di splash, salin pakai `sqlite3.backup` + file pendamping, verifikasi `integrity_check`, tidak menimpa data baru yang sudah ada. Tes pytest untuk fungsi salin.
- **T15-3 Build & installer:** `build-bundle.ps1`, `tauri.conf.json` resources, versi 0.15.0, uninstall tidak menghapus `%APPDATA%\TradeDesk\data`. Dokumen: panduan §17, instalasi-laptop-baru §13, CLAUDE.md.
- **T15-QA:** instal bersih di akun Windows ini (shortcut pengguna dicadangkan/dipulihkan), buka pertama tanpa dialog, salin data uji, ulang 17 butir inti T14-QA yang relevan, update 0.15.0→0.15.1 data tetap, uninstall data tetap. Port 8782 + data uji untuk semua kecuali satu cek akhir oleh pengguna.

## 6. Risiko
- R1: Python 3.14 embeddable + `MetaTrader5` wheel cp314 — wheel harus ada untuk 3.14 (sudah dipakai di `.venv`, jadi tersedia). Dicek T15-0.
- R2: `multiprocessing` spawn di embeddable butuh `python3XX._pth` yang benar (`import site`, path `Lib\site-packages`). Dicek T15-0.
- R3: Antivirus/SmartScreen pada installer lebih besar tanpa tanda tangan — sama seperti Tahap 14, pengguna klik "Run anyway".
- R4: Salah salin data → kehilangan jurnal/akun. Mitigasi: salin bukan pindah, repo tetap utuh, `integrity_check`, backup `pre-copy`.
- R5: Dua sumber data (repo vs terinstal) membingungkan. Mitigasi: splash menampilkan lokasi data; dokumen jelas; galat port bila keduanya jalan.

## 7. Keamanan
Tidak ada perubahan pada auth, kunci tiga lapis real, CSRF, atau izin IPC. Bundel tidak berisi DB, `accounts.json`, password, atau VAPID. Folder program per-user (`%LOCALAPPDATA%\TradeDesk`) bisa ditulis user — sama seperti `.venv` di repo sekarang; dicatat sebagai INFO.

## 8. Pertanyaan untuk pengguna
1. D2/D3: setuju data pindah (disalin) ke `%LOCALAPPDATA%\TradeDesk\data`, atau tetap di folder repo?
2. Ukuran installer ±40–60 MB dapat diterima?

## 9. Laporan `/plan-eng-review` (Opus, 2026-11-20)
Langkah 0: lingkup diterima apa adanya (± 6 file diubah: `launch-desktop.ps1`, `config.rs`, `main.rs`, `tauri.conf.json`, skrip build baru, fungsi salin data + tes; tanpa kelas/layanan baru). Backend tidak perlu diubah karena semua path data lewat env (`config.py:27-31`).

Temuan (sudah dimasukkan ke rencana di atas):
- **F1 [CRITICAL] (9/10)** rencana awal menaruh data di `%LOCALAPPDATA%\TradeDesk\data`, padahal itu folder instalasi NSIS per-user (`t14-3-installer.md:90`: "Lokasi sebenarnya `%LOCALAPPDATA%\TradeDesk`"). Update/uninstall bisa menimpa atau menghapus DB. **Perbaikan:** data di `%APPDATA%\TradeDesk\data` (folder yang sudah memuat `desktop.json`).
- **F2 [CRITICAL] (9/10)** `backend/tradedesk/mt5ind/_schema.py:9` `SPECS_PATH = Path(__file__).resolve().parents[3] / "shared" / "mt5_specs.json"`: bundel wajib membawa `shared/` bersaudara dengan `backend/`, atau alert/bot indikator MT5 gagal. **Perbaikan:** D5 menambah `resources/shared/`; T15-0 mengecek `import tradedesk.mt5ind` dari bundel.
- **F3 [INFORMATIONAL] (9/10)** `launch-desktop.ps1:19` dan `:237` menulis `.venv\Scripts\python.exe` secara keras (path dan perintah jendela server), dan `:271` memeriksa `..rontend\dist`. T15-1 harus mengganti ketiganya lewat satu variabel `$py` (+ `TRADEDESK_FRONTEND`), bukan hanya baris 19. `Get-Terminals` (`:76`) mencocokkan `ExecutablePath` terminal, tidak terpengaruh.
- **F4 [INFORMATIONAL] (8/10)** update di atas versi lama: file `.py` lama yang dihapus di versi baru bisa tertinggal di folder resource. T15-3: hook NSIS pre-install menghapus `resourcesackend	radedesk` dan `resourcesuntime` sebelum menyalin; T15-QA menguji update.
- **F5 [INFORMATIONAL] (7/10)** dua sumber data (repo dev vs terinstal) pada port 8000: bila server repo menyala (autostart lama), aplikasi terinstal "meminjam" dan menampilkan data repo. Splash/menu ⚙ menampilkan lokasi DB aktif (`/api/health` sudah bisa ditambah field path? tidak: cukup tampilkan di splash dari env yang dioper). Dicatat di dokumen; tidak diblokir.
- Supervisor memakai `mp.get_context("spawn")` (`supervisor.py:193`), cocok dengan Python embeddable selama `python314._pth` menyertakan `Lib\site-packages` dan `import site` (R2, dicek T15-0). Wheel cp314 untuk `MetaTrader5 5.0.6231`, numpy, cffi, cryptography sudah ada di `.venv` (Python 3.14.7), jadi R1 rendah.

Tes yang wajib: Rust (`resolve_backend_dir` urutan bundel → config → leluhur exe; path data), pytest salin data (sumber ada/tidak ada, tujuan sudah ada = tidak menimpa, integrity gagal = batal), `-DryRun` launcher dengan tata letak bundel, T15-QA instal bersih/update/uninstall.
Performa: tidak ada jalur panas baru; waktu start mungkin +1–2 dtk (unzip tidak ada, hanya import dari disk).

## GSTACK REVIEW REPORT
| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| Eng Review | `/plan-eng-review` | Tahap baru wajib review | 1 | CLEAR (setelah perbaikan) | 2 CRITICAL diperbaiki di rencana, 3 INFORMATIONAL dimasukkan ke tugas |

VERDICT: ENG CLEARED, menunggu keputusan pengguna D2/D3 dan ukuran installer.

**UNRESOLVED DECISIONS:**
- D3: salin data lama dari repo ke `%APPDATA%\TradeDesk\data` saat pertama buka (rekomendasi) atau tetap pakai data di folder repo.
