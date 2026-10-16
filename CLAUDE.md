# Trading App — Ringkasan Proyek

Aplikasi trading pribadi: analisis chart selengkap TradingView (atau lebih), trading manual ke akun MT5 (Exness atau broker MT5 lain), dibuka dari **browser PC dan HP**.
Ringkasan ini disusun dari sesi perencanaan 2026-10-16 (transkrip asli: `transkrip-sesi-perencanaan.zip`).

## Status saat ini
- Tahap: **perencanaan + mockup**. Belum ada kode aplikasi.
- Mockup interaktif (data contoh, tanpa koneksi akun): [mockup/index.html](mockup/index.html) — buka langsung di Chrome/Edge (klik dua kali), atau lewat server statis `.claude/launch.json` (`python -m http.server 8765 --directory mockup`). File: `tools.js` (katalog ±80 alat gambar + submenu), `chart.js` (data simulasi, indikator, render kanvas), `app.js` (UI, order/posisi simulasi, alert, shortcut, tampilan HP), `style.css`. Mesin chart di mockup buatan sendiri hanya untuk peraga; di aplikasi nyata diganti KLineChart.
- Mockup juga berisi **Replay** (seperti TradingView Bar Replay: pilih bar/tanggal, play/pause, maju/mundur, kecepatan, replay trading simulasi) dan halaman **Rencana** (tombol "Rencana" di header): arsitektur, alur data, kontrak API REST/WebSocket, model data, pemetaan alat → KLineChart, tahapan 0–6 dengan checklist + "selesai bila", alur kerja gstack, risiko. **Halaman Rencana adalah acuan utama urutan pengerjaan.**
- Bentuk aplikasi: **web app** (PC + HP, nanti PWA yang bisa di-install); backend + terminal MT5 jalan di Windows PC/VPS. Bungkus desktop (Tauri/Electron) opsional nanti.
- Repo Git sudah di-`git init` (branch `main`). Transkrip zip diabaikan lewat `.gitignore`.

## gstack (terpasang 2026-10-16, v1.91.101.0)
Dipasang global di `~/.claude/skills/gstack` (Windows: file copy — jalankan ulang `./setup` setelah `git pull` / pakai `/gstack-upgrade`). Review pihak luar ke Codex **dimatikan** (`codex_reviews disabled`), telemetry off. `/cso` belum tersedia (butuh Visual Studio 2022 Build Tools C++).
Alur per tahap: `/office-hours` (sekali di awal) → `/plan-ceo-review` → `/plan-eng-review` → `/plan-design-review` (tahap UI) → implementasi → `/review` → `/qa` → `/ship` → `/document-release`; `/careful` atau `/guard` saat menyentuh kode order/akun; `/retro` mingguan.
Skill lain: /autoplan, /spec, /investigate, /design-review, /design-shotgun, /design-html, /benchmark, /canary, /browse, /diagram, /make-pdf, /learn, /context-save, /context-restore, /freeze, /unfreeze, /gstack-upgrade.
- Risiko yang harus dicek di Tahap 0: wheel paket `MetaTrader5` untuk Python 3.14 (fallback venv Python 3.13). Semua panggilan MT5 lewat satu worker (paket tidak thread-safe).
- **EA dan bot/otomatisasi DITUNDA** atas permintaan pengguna. Fokus: aplikasi berjalan dulu + alat chart lengkap.
- Langkah berikutnya setelah mockup disetujui: Tahap 0 dan Tahap 1 (lihat di bawah). **Jangan eksekusi tahap berikutnya sebelum pengguna menyetujui.**

## Keputusan yang sudah diambil
| Topik | Keputusan |
|---|---|
| Platform | Aplikasi **web responsif** untuk PC & HP (PWA). Bukan klien tiruan MT5. |
| Koneksi broker | Lewat jalur resmi: paket Python **`MetaTrader5`** ke terminal MT5 yang sudah login di Windows. Satu terminal = satu akun. |
| Chart | **KLineChart** (Apache 2.0). Opsional paralel: ajukan TradingView Advanced Charts; pustaka chart dibuat bisa diganti tanpa mengubah backend. |
| Lokasi jalan | PC pengguna dulu, pindah ke **VPS Windows** nanti. |
| Akses dari HP | Jaringan rumah dulu; dari luar lewat VPN pribadi (mis. Tailscale), **bukan** membuka port ke internet. |
| Lokasi proyek | `D:\Project Program\trading-app` |

## Teknologi
| Bagian | Pilihan |
|---|---|
| Backend | Python 3.14, FastAPI, WebSocket, paket `MetaTrader5` |
| Database | SQLite dulu → PostgreSQL saat di VPS |
| Frontend | React + TypeScript + Vite + KLineChart |
| Indikator | Bawaan KLineChart untuk tampilan; `pandas` di backend (nanti untuk bot/backtest) |

## Arsitektur
```
Terminal MT5 (login, Windows)  ──paket MetaTrader5──►  Backend FastAPI
  (1 terminal per akun)                                 • lapisan konektor (get_candles, subscribe_ticks,
                                                          place_order, positions, ...)
                                                        • candle & tick realtime (polling 100–250 ms)
                                                        • order & posisi, pengaman risiko
                                                        • penyimpanan gambar chart, pengaturan, jurnal
                                        WebSocket + REST ▼
                                      Frontend React + KLineChart (browser PC/HP)
```
Konektor: **MT5** prioritas pertama. MT4 (perlu jembatan EA + socket) dan cTrader/API broker lain = nanti.

## Struktur folder rencana
```
trading-app/
├── backend/   connectors/ market/ trading/ storage/ api/   (bots/ ea/ nanti)
├── frontend/  chart/ trading/ layout/                      (bots/ nanti)
├── mockup/    index.html (mockup interaktif)
└── docs/
```

## Tata letak UI (lihat mockup)
- **Atas:** simbol, timeframe (M1–MN), Indikator, Alert, Layout, akun (badge **DEMO/REAL**).
- **Kiri:** toolbar alat gambar ala TradingView; tiap grup punya **submenu flyout** (ikon menampilkan alat terakhir dipakai, ada favorit ★ dan shortcut).
- **Tengah:** chart candlestick + panel indikator bawah (RSI/MACD/Volume), garis posisi/SL/TP di chart.
- **Kanan:** watchlist + panel order (Market/Limit/Stop, lot, SL/TP, SELL/BUY).
- **Bawah:** tab Posisi | Order | Riwayat | Jurnal, P/L realtime, tombol tutup.
- **HP:** chart penuh, toolbar alat jadi laci, panel kanan/bawah jadi tab di bawah layar.

## Alat chart (target: selengkap TradingView, bahkan lebih)
| Grup | Isi submenu |
|---|---|
| Cursor | Cross, Dot, Arrow, Eraser |
| Lines | Trendline (Alt+T), Ray, Info line, Extended line, Trend angle, Horizontal line (Alt+H), Horizontal ray (Alt+J), Vertical line (Alt+V), Crossline (Alt+C) |
| Channels | Parallel channel, Regression trend, Flat top/bottom, Disjoint channel |
| Pitchforks | Pitchfork, Schiff, Modified Schiff, Inside pitchfork |
| Fibonacci & Gann | Fib retracement, Trend-based extension, Fib channel, Time zone, Speed fan, Circles, Spiral, Arcs, Wedge; Gann box, Gann square, Gann fan |
| Patterns | XABCD, Cypher, Head & Shoulders, ABCD, Triangle, Three drives; Elliott impulse/correction/triangle/combo |
| Projection & Measure | **Long position, Short position** (R:R + lot dari % risiko), Forecast, Date range, Price range, Date & price range, Bars pattern, Ghost feed |
| Shapes & Brushes | Brush, Highlighter, Arrow, Rectangle, Rotated rectangle, Ellipse, Circle, Path, Polyline, Triangle, Arc, Curve |
| Text & Annotation | Text, Anchored text, Note, Callout, Comment, Price label, Price note, Signpost, Flag, Table |
| Icons | Emoji, stiker, simbol |
| Utilitas | Ruler, Zoom in/out, Magnet (lemah/kuat), Stay in drawing mode, Lock all, Hide (gambar/indikator/semua), Remove (gambar/indikator/semua) |
| **Lebih dari TradingView** | Template gambar, favorit + shortcut keyboard, sinkron gambar antar-timeframe, garis order/SL/TP yang tersambung langsung ke akun MT5 (geser = ubah order) |

Semua gambar disimpan per **akun + simbol + timeframe** di database.

## Tahapan
0. **Persiapan:** akun **demo** Exness MT5 login di terminal, Algo Trading aktif, Node.js + paket Python.
1. **Chart live (MVP):** daftar simbol, candle riwayat, tick realtime via WebSocket, candle berjalan diperbarui, timeframe M1–MN, indikator dasar, bisa dibuka di HP (jaringan rumah).
2. **Trading manual:** panel order (market/limit/stop, lot, SL/TP), daftar posisi & order (tutup sebagian/semua), garis entry/SL/TP bisa digeser, alat Long/Short, konfirmasi order, batas lot, penanda besar akun REAL.
3. **Alat gambar:** mulai dari grup MVP (crosshair, garis, Fibonacci, teks, ruler, zoom, hide, hapus), lalu lengkapi semua grup di tabel di atas; simpan ke database.
4. **(Ditunda) EA & bot:** EA MQL5 (.ex5/.mq5) dikelola aplikasi dan dipantau via magic number; bot Python (`on_bar`/`on_tick`), backtest, mode paper, batas rugi harian, kill switch, log keputusan.
5. **Penyempurnaan:** alat lanjutan, multi-chart, alarm harga + notifikasi, jurnal, multi-akun/broker, pindah ke VPS.

## Aturan kerja (wajib)
- Semua pengujian di **akun demo**. Jangan pernah mengirim order ke akun real.
- Password akun **tidak** ditulis ke kode/file; login dilakukan pengguna langsung di terminal MT5.
- Tidak membuat klien tiruan yang terhubung langsung ke server broker; hanya lewat terminal MT5 + paket resmi.
- Tiap tahap selesai dengan uji coba dan demo ke pengguna sebelum lanjut.
- Komunikasi dengan pengguna dalam **Bahasa Indonesia**.

## Batasan yang perlu diingat
- Komputer/VPS harus tetap menyala selama terminal MT5 dipakai.
- Tick MT5 diambil dengan polling (bukan push); interval 100–250 ms terasa realtime.
- Untuk pemakaian pribadi tidak ada masalah lisensi; kalau nanti dibagikan/dijual, urusan lisensi data & regulasi berbeda.
