# Tugas: T14-QA Uji penuh aplikasi desktop

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana induk: [docs/designs/tahap-14-plan.md](../designs/tahap-14-plan.md) (T14-QA). Sebelumnya: t14-0 sampai t14-3 (lihat Review masing-masing).

## Tujuan
Membuktikan aplikasi desktop hasil build **rilis** (exe di `desktop/src-tauri/target/release/`, atau installer yang dipasang lalu di-uninstall lagi) bekerja untuk alur harian pengguna, tanpa proses yatim. Ini tugas uji saja: **jangan mengubah kode**. Bug yang ditemukan dicatat, tidak diperbaiki.

## Lingkup
- Boleh diubah: file tugas ini (Laporan) dan aset bukti kecil di `docs/tasks/t14-qa-assets/` (PNG, opsional).
- TIDAK boleh: kode apa pun; DB, password, dan server port 8000 milik pengguna; shortcut milik pengguna (bila memasang installer, cadangkan lalu pulihkan dan cocokkan hash seperti T14-3).

## Aturan keamanan (wajib)
- Port 8782 (**selalu `TRADEDESK_PORT=8782`**), dengan DB, password, dan `desktop.json` uji di scratch (`TRADEDESK_DESKTOP_CONFIG`), dan hanya akun demo.
- **Tidak ada order apa pun**, termasuk demo. Kalkulator dan garis draf boleh dipakai karena tidak mengirim order. Jangan menyetel `TRADEDESK_ALLOW_REAL`.
- Jangan menyentuh terminal MT5 yang bukan milik uji. Bila ada yang menghalangi, berhenti dan minta pengguna menutupnya langsung di sesi ini.
- Hapus file uji yang dibuat di `~/Downloads` setelah selesai.

## Skenario (catat hasil + bukti singkat per baris)
1. Buka dari exe rilis → splash → login uji → chart live bergerak (bila pasar buka; bila tutup, catat).
2. Multi-chart 2 dan 4 grid, ganti simbol dan TF, simpan layout, buka ulang aplikasi → layout kembali.
3. Replay: putar, maju bar, keluar.
4. Indikator: tambah 2 indikator MT5 + 1 Pine contoh (garis Pine tampil: screenshot).
5. Alat gambar: gambar trendline + Fib, buka ulang aplikasi → masih ada.
6. Alert harga uji terpicu → toast di dalam aplikasi + notifikasi Windows (satu kali).
7. Jurnal: buka, ekspor CSV (tersimpan di Downloads tanpa prompt), lampiran gambar lewat **pemilih file native** (klik sungguhan; lihat T14-0 R7).
8. Snapshot: unduh PNG dan salin ke clipboard. Menu "tab baru" tidak ada.
9. Layar penuh: tombol Layar penuh / Shift+F / F11, lalu keluar dengan Esc.
10. Kalkulator risiko + garis draf (tanpa kirim order).
11. Tutup/buka berulang **5 kali** → setelah setiap tutup tidak ada `tradedesk-desktop`, launcher `powershell`, `python`, atau `terminal64` milik uji yang tersisa; port 8782 bebas. Catat lama tutup (dtk).
12. Kill paksa exe (`taskkill /F`) → semuanya ikut mati.
13. Mode pinjam: server uji sudah jalan → aplikasi meminjam → tutup → server tetap hidup.
14. Instance kedua → fokus ke jendela yang ada, tetap 1 launcher.
15. Ukuran/posisi jendela diingat; maximized diingat.
16. Galat: port 8782 diduduki proses lain → halaman galat dengan petunjuk → bebaskan port → Coba lagi berhasil.
17. Keamanan: dari halaman 127.0.0.1 (CDP pada build debug boleh untuk butir ini), `invoke('retry')` dan `plugin:opener|open_url` ditolak; link luar terbuka di browser default.

## Kriteria selesai
- [x] Tabel 1–17 terisi: LULUS / GAGAL / TIDAK DIUJI (dengan alasan)
- [x] Daftar bug (bila ada) dengan langkah reproduksi dan tingkat (KRITIS/TINGGI/SEDANG/RENDAH)
- [x] Tidak ada perubahan kode; commit file tugas (+aset) lalu `git push origin main`

## Berhenti dan lapor bila
- Ada terminal MT5 milik pengguna yang menghalangi.
- Ada perilaku yang mengancam data atau proses pengguna.

## Laporan (diisi pelaksana)

Dijalankan 2026-11-18 (Sonnet). Build: `desktop/src-tauri/target/release/tradedesk-desktop.exe` (rilis, 9,85 MB, build 08:27 dari T14-3). Semua uji di port 8782 (`TRADEDESK_PORT=8782`), DB/password/backup/log/metrik/`desktop.json` di scratch, akun demo `exness-demo-1`, WebView2 dikendalikan lewat CDP (port 9343, env `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`; build rilis, tanpa mengubah kode). **Tidak ada order apa pun**, `TRADEDESK_ALLOW_REAL` tidak disetel, server/DB/password/shortcut pengguna dan port 8000 tidak disentuh, installer tidak dipasang (uji dari exe rilis). Pasar buka (XAUUSD bergerak). Tidak ada kode yang diubah. File uji di Downloads (`jurnal.csv`, PNG snapshot) dihapus. `.window-state.json` di `%APPDATA%\id.tradedesk.desktop` dicadangkan lalu dikembalikan persis seperti semula. Server dan terminal demo uji sudah mati; tidak ada proses uji tersisa.

| # | Hasil | Bukti / catatan |
|---|---|---|
| 1 | LULUS | Exe rilis → `/api/health` siap 3,6 dtk → UI `http://127.0.0.1:8782/` (`desktop=true`) → login uji → chart XAUUSD M15 live: bid 3802,173 → 3801,492 dalam 8 dtk, timer candle jalan, 10 canvas. Splash tidak sempat difoto (terlalu singkat, ±4 dtk). `docs/tasks/t14-qa-assets/01-chart.png` |
| 2 | LULUS | Tata letak 2 grid (20 canvas) dan 4 grid (40 canvas); chart 2 → EURUSD, chart 3 → H1, simpan (Simpan/autosave). Tutup dan buka ulang aplikasi: 4 chart kembali dengan simbol/TF yang sama (XAUUSD M15, EURUSD M15, XAUUSD H1, XAUUSD M15), sesi login tetap. `docs/tasks/t14-qa-assets/02-grid4.png` |
| 3 | LULUS | Replay: pilih bar awal (17 Nov 19.30) → Play 4 dtk = maju 4 bar (→ 20.30) → jeda → Bar berikut ×2 → keluar replay: panel replay hilang, chart kembali realtime. Tombol SELL/BUY replay tidak disentuh. |
| 4 | LULUS | 2 indikator MT5 (Bollinger Bands, Stochastic Oscillator panel bawah) + Pine contoh `ta.sma(close,20)` (periksa "tidak ada masalah", simpan, pasang): iframe `sandbox="allow-scripts"`, legenda "QA SMA20 sma20: 3,828.xxx" dan **garis kuning terlihat di chart**. `docs/tasks/t14-qa-assets/04-pine-line.png` (Aktif 7/20) |
| 5 | LULUS | Trendline + Fib retracement digambar (klik sungguhan lewat CDP); tutup lalu buka ulang aplikasi: kedua gambar masih ada di posisi sama. `docs/tasks/t14-qa-assets/05-reopen.png` |
| 6 | LULUS | Izin notifikasi di UI "Izinkan notifikasi" → `granted` (Rust). 4 alert harga cross XAUUSD (demo, hanya alert) → semua `fired`; toast dalam aplikasi muncul ("QA T14 …") dan notifikasi Windows muncul di pojok kanan bawah (tag `alert-<id>`, satu per alert; `registration.getNotifications()` memuat `alert-qadn0002`/`alert-qaup0002`). Alert uji dihapus. `docs/tasks/t14-qa-assets/06-toast.png` (toast "TradeDesk" di kanan bawah, di atas jendela MT5) |
| 7 | LULUS | Jurnal: sinkron deal demo → 43 trade. **Ekspor CSV**: `jurnal.csv` (44 baris + header, `;`, UTC) langsung tersimpan di Downloads **tanpa prompt**. **Lampiran lewat pemilih file native**: klik sungguhan "Unggah PNG/JPEG…" → dialog Windows "Open" (filter PNG/JPG) muncul, nama file diketik + Enter → "Lampiran (1/5)", `<img>` naturalWidth 1925. `docs/tasks/t14-qa-assets/07-picker.png` |
| 8 | LULUS | Menu Snapshot hanya: Unduh PNG, Salin gambar, Lampirkan ke trade…, Bagikan… ("Buka di tab baru" **tidak ada**). Unduh PNG → `TradeDesk_XAUUSD_M15_2026-11-18_0954.png` tersimpan tanpa prompt. Salin gambar → `Clipboard.ContainsImage()` = True (1475x716). |
| 9 | LULUS | Tombol "Layar penuh", Shift+F, F11: jendela jadi layar penuh (rect = 1536x864 = layar, `fullscreenElement` ada), Esc keluar (rect 1554x882 normal) untuk ketiganya. Catatan uji: saat jendela sedang terminimalkan, layar penuh tidak aktif (lihat catatan B2). |
| 10 | LULUS | SL 3794,656 / TP 3809,656 → "Lot dari %": 0,01 lot, "Risiko: 4,94 USD (0.74%)"; garis draf "DRAF SL −4,94 USD · 0,01 lot" dan "DRAF TP" tampil di chart. Tidak ada order dikirim. `docs/tasks/t14-qa-assets/10-calc.png` |
| 11 | LULUS | 5 siklus tutup (WM_CLOSE)/buka: tutup 3,7–3,8 dtk; setelah tiap tutup tidak ada `tradedesk-desktop`, launcher `powershell`, `python`, `terminal64` milik uji; port 8782 bebas. Buka siap 3,5–3,6 dtk. |
| 12 | LULUS | `taskkill /F /IM tradedesk-desktop.exe` saat berjalan penuh (launcher, 2 python, terminal64, port LISTEN): semuanya mati dalam 0,4 dtk, port bebas (termasuk terminal MT5, sesuai desain Job Object). |
| 13 | LULUS | Server uji dijalankan lebih dulu (`python -m tradedesk.api`, port 8782) → aplikasi dibuka (UI tampil, 1 launcher mode pinjam) → ditutup: aplikasi/launcher keluar, server python dan terminal tetap hidup, `/api/health` ok. Server lalu saya matikan sendiri. |
| 14 | LULUS | Jendela pertama diminimalkan, instance kedua dijalankan: proses kedua langsung keluar (kode 0), tetap 1 `tradedesk-desktop` dan 1 launcher, jendela pertama dipulihkan dari minimized dan difokuskan. |
| 15 | LULUS | Dipindah/diubah ukuran (120,90, 1000x700) → tutup → buka: posisi/ukuran sama (`.window-state.json` terisi). Maximized → tutup → buka: kembali maximized (`maximized:true`). File state asli dikembalikan setelah uji. |
| 16 | LULUS (dengan catatan B1) | Port 8782 diduduki `TcpListener` → aplikasi menampilkan splash "mode sudah-jalan" lalu **setelah 60 dtk** halaman galat: "Server belum siap setelah 60 dtk. Penyebab umum: port 8782 dipakai aplikasi lain; …" + tombol Coba lagi / Buka folder log / Pilih folder backend…. Port dibebaskan → klik "Coba lagi" → UI tampil dalam <3 dtk. `docs/tasks/t14-qa-assets/16-error.png` |
| 17 | LULUS | Dari halaman `http://127.0.0.1:8782` (`__TAURI_INTERNALS__` ada): `invoke('retry')`, `plugin:opener\|open_url`, `plugin:opener\|open_path`, `pick_backend_dir`, `plugin:app\|version`, `plugin:shell\|open` semuanya **"not allowed by ACL"**. Link http(s) luar (anchor tanpa target dan `window.open`) terbuka di browser default (Chrome); halaman aplikasi tetap `127.0.0.1:8782`; tidak ada jendela baru di aplikasi. |

### Daftar bug / temuan
Tidak ada KRITIS/TINGGI. Tidak ada yang diperbaiki (tugas uji).

- **B1 (SEDANG/RENDAH): port diduduki proses non-TradeDesk menunggu 60 dtk dan log di halaman galat basi.** Karena `Test-Listening` benar, launcher masuk "mode sudah-jalan" (pinjam), lalu menunggu `/api/health` penuh 60 dtk sebelum galat; pengguna melihat splash "Menyalakan TradeDesk (mode sudah-jalan)…" selama semenit. Ekor log di halaman galat juga menampilkan baris `uvicorn.access` lama dari `launcher-server-8782.log` run sebelumnya (bukan dari percobaan ini), jadi menyesatkan. Reproduksi: duduki port (mis. `TcpListener` pada 127.0.0.1:8782), buka exe, tunggu. Saran: pada mode pinjam beri batas lebih pendek (±10 dtk) atau cek identitas `/api/health`; kosongkan/tandai log lama.
- **B2 (RENDAH, belum terbukti penyebabnya): jendela ditemukan dalam keadaan terminimalkan** setelah beberapa menit pemakaian (cek `IsIconic` = True, rect −25600; `fullscreenElement` tidak aktif saat itu, F11/Shift+F hanya menyalakan mode fokus). Jendela terminal MT5 uji (yang dinyalakan server) tampil di depan aplikasi di dua tangkapan layar. Saya tidak melihat aplikasi minimize sendiri pada start berikutnya (start normal tidak iconic), jadi penyebab (terminal MT5 mengambil fokus, atau tindakan tidak sengaja) belum pasti. Mohon dicek pengguna saat pemakaian nyata; tidak ada langkah reproduksi pasti.
- **B3 (RENDAH, kosmetik): legenda/OHLC overlay pada grid 4 chart menimpa candle** (judul "XAUUSD · 15" dan baris MA tumpang tindih dengan chart di panel kecil, lihat `docs/tasks/t14-qa-assets/02-grid4.png`). Bukan regresi desktop (UI yang sama dengan browser); di-catat karena terlihat pada layar 1925 px.
- **B4 (INFO): `<a target="_blank">` sintetis yang saya sisipkan lewat CDP tidak membuka browser**, sedangkan `window.open(...)` dan anchor tanpa target membuka Chrome. Aplikasi sendiri tidak punya anchor `_blank` (hanya `window.open` di `SnapshotMenu`, kini tidak dipakai di desktop), jadi tidak berdampak; dicatat untuk kelengkapan.
- **Catatan:** notifikasi pertama pada 2 alert awal tidak tertinggal di `getNotifications()` setelah beberapa menit (toast Windows kedaluwarsa); notifikasi alert berikutnya tertinggal dengan benar dan hanya satu per alert id.

Tidak diuji: splash visual (terlalu singkat), SmartScreen/instal interaktif (di luar T14-QA; exe rilis dipakai langsung), mode Tailscale/HTTPS, uji HP.

## Review (diisi perancang)

Opus, 2026-11-19: **LULUS.** Commit ae5a5d0 hanya menyentuh file tugas + 8 PNG di `t14-qa-assets/` (tidak ada kode). Ke-17 butir terisi dengan bukti; aturan keamanan dipatuhi (port 8782, scratch, tanpa order, state pengguna dipulihkan). Temuan: B1 (mode pinjam menunggu 60 dtk bila port diduduki proses lain + ekor log basi) dan B2 (jendela terminimalkan, penyebab belum pasti) masuk TODOS; B3 (legenda grid 4 menimpa candle) masuk TODOS sebagai kosmetik UI umum; B4 tidak berdampak. Tahap 14 selesai di PC.
