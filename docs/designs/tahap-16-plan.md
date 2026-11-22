# Tahap 16: Forge sepenuhnya + hemat RAM

Status: DRAFT, menunggu persetujuan pengguna (2026-11-22)
Sumber: permintaan pengguna 2026-11-22: ganti semua kata "tradedesk" dan ikon lama menjadi Forge (termasuk nama repo GitHub), lalu buat aplikasi hemat RAM untuk laptop spek rendah. Setelah selesai, pasang installer baru.

Sebelumnya T16-0 (0.16.0) sudah mengganti **nama tampilan** dan ikon. Tahap ini mengganti **nama internal** dan menurunkan RAM.

## A. Ganti nama internal (T16-1)

| Bagian | Sekarang | Jadi | Cara aman |
|---|---|---|---|
| Paket Python | `backend/tradedesk/` | `backend/forge/` | `git mv` + ganti import; `python -m forge.api` |
| Env | `TRADEDESK_*` | `FORGE_*` | baca `FORGE_*`, fallback ke `TRADEDESK_*` lama (skrip/Task Scheduler lama tetap jalan) |
| Folder data | `%APPDATA%\TradeDesk` | `%APPDATA%\Forge` | migrasi sekali saat start: bila `Forge` belum ada dan `TradeDesk` ada → **salin** (bukan pindah) lewat `datacopy` (sqlite backup + integrity_check), tulis penanda; folder lama dibiarkan sebagai cadangan. Path terminal di DB yang menunjuk ke `...\TradeDesk\data\terminals` ikut diganti (atau terminal tetap di lokasi lama, dipilih yang tidak memindah file 255 MB) |
| File DB | `tradedesk.db` | `forge.db` | bagian dari migrasi di atas |
| Identifier Tauri | `id.tradedesk.desktop` | `id.forge.desktop` | salin folder WebView2 lama (localStorage: tema, ukuran panel) saat pertama start |
| Cookie, header CSRF `X-TradeDesk`, kunci localStorage, cache SW | lama | `forge`/`X-Forge` | ganti frontend + backend bersamaan; satu kali login ulang diterima |
| Task Scheduler, mutex, shortcut skrip | `TradeDesk` | `Forge` | skrip install menghapus task lama |
| Dokumen, komentar, tes | | Forge | |
| Repo GitHub | `Jiiooo/tradedesk` | `Jiiooo/forge` | diganti pengguna di GitHub Settings (atau di browser pane bila pengguna masuk), lalu `git remote set-url`. GitHub meneruskan URL lama |

**Sengaja TIDAK diganti** (data di broker, bukan nama aplikasi): comment order MT5 `td:<id>` dan magic number. Posisi terbuka lama dikenali lewat itu; menggantinya membuat rekonsiliasi dan jurnal kehilangan jejak. Sumber SL/TP `tradedesk` di tabel jurnal dibaca sebagai alias `forge`. Folder lokal repo `trading-app` juga tetap.

Ikon lama: cari sisa `◆`, `icons.svg` lama, ikon di `mockup/`, ikon shortcut dari `install-desktop-shortcut.ps1`, lalu ganti dengan ikon Forge.

Risiko utama: data hilang saat migrasi folder. Mitigasi: salin, bukan pindah; cek integritas; folder lama tidak dihapus; tes migrasi (kosong, ada lama, keduanya ada, salinan gagal → tetap jalan dengan data lama). Menyentuh order/akun (rekonsiliasi), jadi wajib `/review` Opus.

## B. Hemat RAM (T16-2)

Ukuran saat ini (PC pengguna, 1 akun, 1 chart): WebView ±640 MB (renderer 250, GPU 185, browser 127, utility 63), Python ±180 MB, jendela 28 MB → **±850 MB**. Target: **< 450 MB** untuk 1 akun dan 1 chart, tanpa fitur hilang.

Langkah (diukur sebelum/sesudah dengan skrip ukur yang sama, skenario tetap):
1. **Skrip ukur** `desktop/measure-ram.ps1`: jumlah working set + private bytes semua proses milik Forge (WebView berdasarkan user-data-folder, Python berdasarkan path runtime), skenario 1 akun/1 chart dan 2 akun/4 chart, 5 menit.
2. **WebView2**: `additionalBrowserArgs` hemat (mis. `--renderer-process-limit=1`, matikan fitur Edge yang tidak dipakai: SmartScreen, translate, spellcheck, autofill, sync), `MemoryUsageTargetLevel = Low` saat jendela diminimalkan (WebView2 API). GPU: tetap menyala secara default (chart canvas butuh), opsi "Mode hemat" di ⚙ mematikannya untuk laptop tanpa GPU yang baik. Setiap flag diukur; yang tidak menurunkan RAM dibuang.
3. **Frontend**:
   - pecah kode (lazy import) untuk Pine/PineTS (799 KB, hanya dimuat saat indikator Pine dipakai, iframe sandbox dibuat saat dibutuhkan dan dihapus saat tidak ada indikator Pine), Jurnal, Replay, Bot, Risk cockpit, Alat gambar lanjutan;
   - batasi bar di memori per chart (default 2000 tampil, ambil lagi saat geser), buang cache simbol yang tidak dilihat;
   - perhitungan indikator hanya untuk chart yang terlihat; chart di tab tersembunyi berhenti menggambar;
   - font: hanya woff2, bobot yang dipakai.
4. **Python**: supervisor tidak mengimpor `numpy`/`mt5ind`/strategi sampai dibutuhkan (alert/bot aktif); worker tidak memuat modul yang tidak dipakai; `uvicorn` tanpa `[standard]` bila uji kecepatan WS tidak turun (sudah ada di TODOS). Cek proses Python ekstra (resource tracker multiprocessing).
5. **Mode hemat** (⚙ → "Mode hemat untuk laptop ringan"): satu sakelar ramah awam yang menyalakan: GPU mati, maksimal 2 chart, animasi mati, interval tick 250 ms. Default mati; bila RAM laptop < 8 GB, aplikasi menawarkan sekali.

Dampak ukuran: installer tidak boleh naik (target sama atau lebih kecil). Tanpa dependensi baru.

## Urutan dan uji
1. T16-1 ganti nama internal → pytest, Vitest, cargo test, uji migrasi data di folder uji (salinan DB uji), uji nyata port 8782 di akun demo (chart, 1 order demo 0,01 lalu tutup, cek jurnal mengenali posisi lama `td:`), `/review` Opus.
2. T16-2 hemat RAM → angka sebelum/sesudah di laporan, semua tes lulus, uji chart/Pine/replay tetap jalan.
3. Build `Forge_0.17.0_x64-setup.exe`, lalu pasang di laptop pengguna (atas permintaan pengguna), cek data termigrasi, login, akun, chart.

## Keputusan yang dibutuhkan pengguna
Hanya persetujuan rencana ini. Satu hal yang akan terasa: setelah update, **masuk (login) sekali lagi** karena nama cookie berganti.
