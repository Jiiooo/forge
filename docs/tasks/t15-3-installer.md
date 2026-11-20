# Tugas: T15-3 Build bundel + installer mandiri + dokumen

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-15-plan.md](../designs/tahap-15-plan.md) (D5, D7, §9 F4). Sebelumnya: t15-0 (spike `spikes/t15-0-bundle/build.ps1`), t15-1 (Mode::Bundle, `-DataDir`), t15-2 (salin data + splash). Lihat Review masing-masing untuk hal yang dibawa ke sini.

## Tujuan
`desktop/build-bundle.ps1` menghasilkan installer NSIS `TradeDesk_0.15.0_x64-setup.exe` yang membawa runtime Python + backend + frontend + shared. Setelah dipasang, aplikasi langsung menyala dalam mode bundel tanpa memilih folder.

## Lingkup
- Boleh: `desktop/build-bundle.ps1` (baru), `desktop/src-tauri/tauri.conf.json` (resources, versi 0.15.0, hook NSIS), file hook NSIS baru bila perlu, `desktop/package.json`/`Cargo.toml` (versi), `.gitignore`, `backend/run-tailscale.ps1` (hanya bila memilih `$py` runtime seperti launcher; opsional), dokumen (`docs/panduan-pengguna.md` §17, `docs/instalasi-laptop-baru.md` §13, `docs/autostart.md` §8, `CLAUDE.md`, `TODOS.md`), file tugas ini.
- TIDAK: kode backend Python, frontend `src/`, logika Rust selain yang wajib untuk resource path (jelaskan bila ada); DB/password/server port 8000/`%APPDATA%\TradeDesk\data`/shortcut milik pengguna.

## Kerjakan
1. **`build-bundle.ps1`** (berdasar spike): unduh/cache `python-3.14.7-embed-amd64.zip` di `desktop/.cache` (hash dipaku; bila mudah verifikasi `.sigstore`, bila tidak catat TOFU), susun `desktop/bundle/` = `runtime/` (+ `_pth`), `backend/` (`tradedesk/`, `launch-desktop.ps1`, `run-tailscale.ps1`, `tradedesk.ico`), `frontend/dist/` (jalankan `npm run build` dulu), `shared/mt5_specs.json`. `pip install --target` dependensi runtime dari `backend/pyproject.toml` (tanpa dev). Buang: `site-packages/bin/`, folder `tests/` paket, `__pycache__`, `*.pyi`; lalu `compileall` agar start cepat (opsional, catat). Jangan ubah `uvicorn[standard]` di tahap ini. Lalu `cargo tauri build`. `desktop/bundle/` dan `.cache/` di-`.gitignore`.
2. **`tauri.conf.json`:** `bundle.resources` memetakan `desktop/bundle/*` ke `resource_dir()` sehingga `resource_dir()/backend/launch-desktop.ps1` dan `resource_dir()/runtime/python.exe` ada (cocok dengan `config::resolve_backend`). Versi 0.15.0.
3. **Update bersih (F4):** hook NSIS pre-install menghapus folder resource `backend\tradedesk`, `runtime`, `frontend`, `shared` lama sebelum menyalin. Uninstall tidak menyentuh `%APPDATA%\TradeDesk`.
4. **Uji pasang (scratch, port 8782):** cadangkan shortcut pengguna (hash) seperti T14-3, pasang `/S`, jalankan exe terpasang dengan `TRADEDESK_DESKTOP_CONFIG` uji (port 8782, `backend_dir` menunjuk "repo palsu" berisi DB uji untuk menguji tawaran salin) → splash menawarkan salin → **Salin data** → login password uji → chart demo tampil (1 akun demo uji, terminal portable uji; bila tidak tersedia, catat) → tutup, tidak ada proses tersisa. Ulangi dengan config uji baru + **Mulai kosong** → server naik dengan DB kosong (catat perilaku login). Update: build ulang sebagai 0.15.1 sementara (jangan commit versi itu) atau pasang ulang 0.15.0 di atasnya, pastikan file lama terhapus (sisipkan file penanda di `resources\backend\tradedesk\` sebelum update) dan data tetap. Uninstall `/S` → folder instalasi dan shortcut hilang, data uji tetap; pulihkan shortcut pengguna, cocokkan hash. **Tanpa order.**
5. **Ukuran:** catat ukuran installer dan folder terpasang, waktu buka sampai UI.
6. **Dokumen:** panduan §17 (pasang, pertama buka: salin data / mulai kosong, setel password pada data baru dengan perintah dari t15-2 Laporan, lokasi data `%APPDATA%\TradeDesk\data`, update, copot), instalasi-laptop-baru §13 (cukup installer + terminal MT5 + salin data), autostart §8, CLAUDE.md status Tahap 15 (dibangun, menunggu T15-QA), TODOS (Tailscale dari mode bundel bila belum didukung, `.sigstore` bila TOFU, `uvicorn[standard]`).
7. `pytest -q`, `cargo test`, `npm test` lulus.

## Kriteria selesai
- [ ] Langkah 1–7, bukti + angka di Laporan
- [ ] Shortcut, DB, dan data pengguna tidak berubah (hash/listing sebelum-sesudah)
- [ ] Commit (tanpa biner/bundle), lalu `git push origin main`

## Berhenti dan lapor bila
- Resource Tauri tidak bisa dipetakan ke tata letak yang dibutuhkan tanpa mengubah logika Rust secara berarti.
- Ada proses/terminal/shortcut pengguna yang menghalangi.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
