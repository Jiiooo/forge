# Tahap 9 — Perombakan tampilan (sistem desain, panel resize, timer candle)

Status: DRAFT (menunggu `/plan-eng-review`, `/plan-design-review`, dan persetujuan pengguna)
Tanggal: 2026-11-06 · Koordinator: Opus · Pelaksana: Sonnet

## Permintaan pengguna (apa adanya)
> "saya ingin agar kamu memperbaiki tampilan tradedesk dari segi button dan lainnya terlihat elegan dan professional untuk sebuah aplikasi. Saya ingin agar kamu memperbaiki seolah olah kamu adalah seorang front end engineer yang dibayar mahal untuk memperbaiki tampilan ini. Saya ingin agar semua panel bisa di resize sesuai user yang inginkan dan responsif. Dan saya ingin agar kamu juga tambahkan timer candle stick nya seperti yang ada di trading view"

## Batas keras
- Perubahan tampilan saja. Logika order, akun, bot, alert, dan backend **tidak** diubah (kecuali menambah field preferensi UI yang sudah disimpan bebas-bentuk lewat `PUT /api/ui-settings`).
- Teks UI, label, dan `aria-*` yang dipakai tes tetap sama kecuali tugas menyebut sebaliknya; tes yang ada tidak boleh dilemahkan.
- `npm test` dan `npm run build` lulus di setiap tugas.

## Audit kondisi sekarang (kode, 2026-11-06)
| Temuan | Dampak |
|---|---|
| Satu `App.css` 464 baris, token hanya 9 warna; tidak ada skala jarak, radius, tipografi, bayangan | Ukuran dan jarak acak (padding 2/3/4/5/6/8/10 px bercampur), radius 3/4/6/8/10/12 |
| Tombol tanpa sistem: `.tb`, `.tool`, `.x`, `.retry`, `.primary`, `.ghost`, `.danger`, plus 14 `style={{}}` inline | Tinggi tombol berbeda per panel, tidak ada state focus yang terlihat (aksesibilitas keyboard buruk), disabled tidak konsisten |
| `input:focus { outline: none }` | Fokus keyboard hilang |
| Ikon berupa emoji/karakter Unicode (✎ ✕ ★ ▲) | Tampil beda per OS/HP, terkesan amatir |
| Hanya tema gelap; mockup punya `data-theme` | Tema terang belum ada di aplikasi |
| Lebar/tinggi panel tetap: toolbar 48, sisi 280, panel bawah 240, panel order `max-height: 62%` | Tidak bisa diatur pengguna |
| Font sistem tanpa `tabular-nums` global | Angka harga "melompat" saat berubah |
| Belum ada timer candle | Fitur baru |

Audit visual langsung di aplikasi yang berjalan dilakukan saat review (perlu login pengguna di pane browser); temuan tambahan ditulis di bagian "Hasil audit visual".

## Keputusan desain (D9-x)
- **D9-1 Token.** File baru `frontend/src/styles/tokens.css`: warna semantik (`--bg`, `--surface-1..3`, `--border`, `--border-strong`, `--text`, `--text-muted`, `--text-subtle`, `--accent`, `--accent-hover`, `--up`, `--down`, `--warn`, `--focus-ring`), skala jarak 4-px (`--sp-1`=4 … `--sp-6`=24), radius (`--r-sm` 4, `--r-md` 6, `--r-lg` 10), tipografi (`--fs-xs` 11, `--fs-sm` 12, `--fs-md` 13, `--fs-lg` 15; berat 400/500/600), bayangan (`--shadow-1`, `--shadow-pop`), tinggi kontrol (`--ctl-sm` 26, `--ctl-md` 32, `--ctl-lg` 40 untuk sentuh), durasi animasi 120 ms. Nama variabel lama (`--panel`, `--panel2`, `--muted`) dipertahankan sebagai alias agar perubahan bertahap aman.
- **D9-2 Tema.** (D2 eng-review: disetujui gelap + terang.) Gelap (default, palet sekarang dihaluskan; teks redup dinaikkan ke ±`#8f93a0`, kontras ≥4,5:1, D9) dan terang (D10: latar `#ffffff`, panel `#f8f9fd`, garis `#e0e3eb`, teks `#131722`, teks redup `#5d606b`, aksen `#2962ff`, naik `#089981`, turun `#f23645`). `data-theme` di `<html>`, pilihan `system | dark | light` di prefs (`theme`). Warna chart KLineChart (grid, sumbu, crosshair, candle, teks) diambil dari token lewat satu fungsi `chartStyles(theme)` dan diterapkan dengan `setStyles` saat tema berubah. `<meta name="theme-color">` ikut berganti (PWA).
- **D9-3 Font.** (D7 design-review: IBM Plex menggantikan Inter.) IBM Plex Sans (UI, berat 400/500/600) + IBM Plex Mono (angka harga, sumbu, tabel P&L) di-bundel lokal lewat `@fontsource/ibm-plex-sans` dan `@fontsource/ibm-plex-mono` subset latin (OFL, tanpa CDN agar PWA/HTTPS offline aman), fallback font sistem. Font chart KLineChart ikut diset ke Plex. `font-variant-numeric: tabular-nums` untuk semua angka harga/volume/P&L. Catat lisensi di `THIRD_PARTY_NOTICES.md`.
- **D9-4 Ikon.** `lucide-react` (ISC), di-tree-shake. Ganti emoji di topbar, toolbar gambar, tombol tutup/hapus, navigasi HP, dan panel. Ikon alat gambar yang belum ada padanannya di lucide memakai SVG inline kecil di `drawing/icons.tsx`. Semua tombol ikon wajib `aria-label` + tooltip (`title`).
- **D9-5 Primitif.** Kelas CSS `.btn` + pengubah `--primary | --secondary | --ghost | --danger | --buy | --sell`, ukuran `--sm | --md | --lg`, `.icon-btn`, `.input`, `.select`, `.tabs/.tab`, `.badge--*`, `.table`, `.dialog`, `.toolbar-group`, `.kbd`, `.tooltip`. Semua punya state hover, active, `:focus-visible` (cincin `--focus-ring` 2 px), disabled (opasitas .45 + `cursor: not-allowed`). Komponen React tipis `Button`/`IconButton` hanya membungkus kelas (tanpa pustaka UI baru). Tombol BUY/SELL di panel order memakai warna `--up`/`--down` penuh dengan harga di dalamnya seperti TradingView.
- **D9-6 Layout resize.** Komponen `Splitter` (pointer events + `setPointerCapture`, keyboard ←/→/↑/↓ langkah 16 px, `Home` = lipat, dobel-klik = ukuran default, `role="separator"` + `aria-valuenow/min/max`). Hook `usePanelSize(key, def, min, max)` membaca/menulis `prefs.layout` (debounce yang sudah ada 500 ms; saat seret hanya state lokal, simpan saat lepas). Panel yang bisa diubah:

  | Panel | Arah | Default | Min | Maks | Lipat |
  |---|---|---|---|---|---|
  | Kolom kanan (watchlist/bot + order) | lebar | 300 | 220 | 520 atau 45% viewport | ya → strip 0 px + tombol buka |
  | Pembagi watchlist ↔ panel order | tinggi | 55% | 120 px | total − 160 px | order bisa dilipat ke header |
  | Panel bawah (posisi/order/alert/akun) | tinggi | 240 | 120 | 70% tinggi `.body` | ya → hanya baris tab |
  | Toolbar alat gambar | lebar tetap 44 | — | — | — | ya (tombol) |
  | Dialog indikator / dialog besar | lebar & tinggi via pegangan sudut | 640×560 | 420×320 | 95vw×90vh | — |
  | Sub-pane indikator di chart | tinggi | bawaan KLineChart (sudah bisa diseret) | — | — | dicek, tidak dibuat ulang |

  Ukuran dikunci ulang ke batas saat jendela mengecil. Chart dipanggil `chart.resize()` lewat `ResizeObserver` (sekali per frame). Selama seret, iframe Pine dan kanvas diberi `pointer-events: none` agar seret tidak "tersangkut".
- **D9-7 Responsif.** Titik patah: ≥1280 penuh; 821–1279 kolom kanan default 260 dan panel bawah default 200; ≤820 tampilan HP yang sudah ada (tab bawah `MobileNav`, splitter dimatikan). Panel order di HP menjadi bottom sheet dengan pegangan seret (setengah/penuh/tertutup), mengikuti mockup. Target sentuh ≥40 px di `pointer: coarse`.
- **D9-8 Timer candle.** Ditampilkan di bawah label harga terakhir pada sumbu harga, satu kotak berwarna sama (hijau/merah sesuai candle terakhir), format `mm:ss`, `hh:mm:ss` bila ≥1 jam, `Nd hh:mm` untuk D1 ke atas — seperti TradingView.
  - Implementasi (D1 eng-review, disetujui): fitur bawaan KLineChart v10 `candle.priceMark.last.extendTexts: [{ show, position: 'below_price', updateInterval: 1000, backgroundColor: <ikut naik/turun> }]` + `setFormatter({ formatExtendText })` yang memanggil `formatCountdown(barCloseMs(data.timestamp, tf) − serverNow(), tf)` (`node_modules/klinecharts/dist/index.d.ts:395-409, 896-905`). Tanpa overlay DOM. Bila timer harus disembunyikan, `formatExtendText` mengembalikan `''` dan `extendTexts[0].show=false`. Ganti TF/simbol/opsi → `setStyles` ulang. Harus diuji nyata bahwa `updateInterval` memang menggambar ulang tanpa tick (pasar sepi); bila tidak, fallback `setInterval` 1 s yang memanggil `setStyles` yang sama.
  - Jam: `serverNow = Date.now() + skew`. `skew` diperbarui dari quote live: `skew = max(skewLama·0.9 + sampel·0.1, …)` dengan sampel `quote.time_ms − Date.now()` (waktu tick broker dalam UTC ms; catatan T5-10: jam broker Exness ±4,7 dtk lebih cepat dari PC). Fungsi murni `barCloseMs(barStart, tf)` (M1…H4 = `+tfMs`; D1 = `+86400000`; W1 = `+7 hari`; MN1 = awal bulan berikutnya UTC) dan `formatCountdown(ms, tf)` diuji unit.
  - Disembunyikan bila: opsi mati, mode replay, belum ada bar, atau `serverNow > barClose + 2 menit` (pasar tutup/tidak ada tick) → tidak menampilkan angka negatif.
  - Opsi: `prefs.candleTimer` (default `true`), tombol di menu pengaturan chart di topbar.

- **D9-9 Topbar 3 zona** (D5). Kiri: logo, pemilih akun + badge DEMO/REAL + titik kesehatan, tombol simbol, TF (kontrol segmen), tipe chart, Indikator. Kanan: Alert, Replay, kill switch, lalu menu ⚙ berisi Tema (Sistem/Gelap/Terang), Timer candle (centang), Peta simbol, Keluar. Label/`aria-label` tombol lama dipertahankan. Di ≤820 topbar bisa digulir horizontal seperti sekarang.
- **D9-10 DESIGN.md** (D8). T9-1 membuat `DESIGN.md` di akar repo: token, komponen + state, aturan tema, pola tata letak, contoh benar/salah. Scrollbar, `::selection`, `caret-color`, dan cincin fokus ikut token.
- **D9-11 State panel** (D6):

  | Fitur | Memuat | Kosong | Error | Catatan |
  |---|---|---|---|---|
  | Chart | skeleton garis tipis + teks "Memuat XAUUSD M15…" di tengah | — | kotak di tengah: pesan + tombol "Coba lagi" | `.placeholder` lama dipakai ulang |
  | Watchlist | 6 baris skeleton | "Watchlist kosong" + tombol "Tambah simbol" | teks merah kecil di bawah judul | |
  | Posisi / Order / Riwayat | baris skeleton | "Tidak ada posisi terbuka" (teks lama) | banner tipis di atas tabel | |
  | Alert / Bot | skeleton | teks kosong lama + tombol buat | banner | |
  | Akun putus (DEGRADED/NEEDS_LOGIN) | — | — | badge kesehatan kuning/merah + banner atas yang bisa ditutup | logika tidak berubah |
  | Timer candle | tidak tampil | tidak tampil (pasar tutup) | — | |

## Tugas (berurutan, satu penulis kode)
| Tugas | Isi | File utama |
|---|---|---|
| T9-1 | Token, tema gelap/terang + toggle, font IBM Plex, `DESIGN.md`, primitif CSS + `Button`/`IconButton`, `chartStyles(theme)`, fokus terlihat | `styles/tokens.css`, `styles/primitives.css`, `App.css`, `store.ts` (field prefs), `components/Topbar.tsx`, `components/LiveChart.tsx` (styles saja), `main.tsx`, `index.html` |
| T9-2a | Terapkan sistem ke kerangka: topbar, toolbar gambar + flyout, kolom kanan, watchlist, panel order (BUY/SELL), tab panel bawah + tabel, nav HP; ganti emoji → ikon | `components/*`, `drawing/DrawingToolbar.tsx`, `drawing/ToolFlyout.tsx`, `trading/OrderPanel.tsx`, `trading/TradeTabs.tsx`, `App.css` |
| T9-2b | Terapkan ke dialog dan isi panel: `Modal`, dialog indikator/alert/akun/simbol/peta simbol, Alert/Bot/Cockpit/Status/Journal, replay bar, chip garis, float-props, login | sisanya di `src/**` (tampilan saja) |
| T9-3 | `Splitter`, `usePanelSize`, layout resize + lipat + simpan, `ResizeObserver` chart, dialog bisa diubah ukuran, bottom sheet HP | `components/Splitter.tsx`, `layout/usePanelSize.ts`, `App.tsx`, `App.css`, `components/Modal.tsx` |
| T9-4 | Timer candle (extendTexts bawaan) + skew jam server + opsi | `chart/candleTimer.ts` (+ tes), `components/LiveChart.tsx`, `components/Topbar.tsx` |
| T9-5 | QA visual PC (1440, 1280, 1024) dan HP (390×844) tema gelap+terang, perbaiki temuan; update `docs/panduan-pengguna.md` + PDF (`make-pdf`) | `docs/*` |

Tiap tugas: file `docs/tasks/t9-N-*.md`, pelaksana Sonnet, review Opus dengan `git diff`, `npm test`, `npm run build`, dan screenshot PC + HP.

## Rencana tes
- Unit (Vitest): `barCloseMs` untuk M1, M5, M15, H1, H4, D1, W1, MN1 (termasuk akhir bulan/tahun kabisat); `formatCountdown` (59 dtk, 1 jam, 1 hari, nol, negatif → null); skew EMA dan batas; `usePanelSize` clamp min/maks/lipat dan pemulihan dari prefs rusak; `Splitter` keyboard (panah, Home, dobel-klik) dan atribut ARIA; toggle tema menulis prefs dan `data-theme`.
- Regresi: semua tes yang ada tetap lulus tanpa diubah maknanya.
- Visual: screenshot sebelum/sesudah per tugas di PC dan HP (pane browser, `resize_window` mobile), tema gelap dan terang.
- Manual: seret semua pembatas, muat ulang → ukuran pulih; HP: bottom sheet order; timer berhitung mundur dan reset saat bar baru, sembunyi saat replay.

## Risiko
- Diff CSS besar bisa memecah tampilan HP yang sudah lulus uji G1 → T9-5 wajib uji HP ulang.
- Prefs disimpan server: ukuran panel PC dan HP bercampur → `layout` hanya dipakai pada lebar >820.
- Kanvas KLineChart dan iframe Pine menangkap pointer saat seret → tangani di `Splitter`.
- Jam PC melenceng → skew dari tick broker; tanpa tick (pasar tutup) timer disembunyikan.

## Hasil audit visual
(diisi setelah pengguna login di pane browser)

## Review — /plan-eng-review (2026-11-06)
Target: `docs/designs/tahap-9-plan.md`. Mode: scope accepted as-is.

**Temuan**
1. [INFORMATIONAL] (confidence: 9/10) D9-8 — overlay DOM mengulang fitur bawaan `candle.priceMark.last.extendTexts` + `formatExtendText` (klinecharts `index.d.ts:395-409, 896-905`). → D1: pakai bawaan. **Diterima.**
2. [CRITICAL] (confidence: 8/10) Regresi tampilan — 60+ tes Vitest memakai label/role (`aria-selected`, teks tombol); T9-2 menyentuh semua komponen, dan tata letak HP sudah lulus gerbang G1. Kontrak regresi (wajib, tanpa tanya): label, `role`, `aria-*` tetap; tes lama tidak diubah maknanya; screenshot HP 390×844 tiap tugas T9-2a/2b/3; `.view-*` di ≤820 tetap bekerja.
3. [INFORMATIONAL] (confidence: 8/10) `store.ts:151-158` — prefs disimpan server dengan debounce 500 ms. Field baru (`theme`, `layout`, `candleTimer`) wajib divalidasi di `normalizePrefs` (nilai rusak → default, ukuran di-clamp). Seret hanya ubah state lokal; simpan saat `pointerup`. Masuk T9-1/T9-3.
4. [INFORMATIONAL] (confidence: 7/10) Dependensi baru (`lucide-react`, font Plex; semula Inter) menambah cache PWA. Impor ikon per-nama (tree-shake) dan hanya subset latin font; catat ukuran `dist/` sebelum/sesudah di laporan T9-1.
5. [INFORMATIONAL] (confidence: 7/10) D2 tema terang: disetujui. Semua warna hard-code (`#fff`, `rgba(0,0,0,.4)`, `#ffb300`) harus lewat token, kalau tidak tema terang bocor. T9-1 menambah cek `grep` warna heksa di luar `tokens.css` (sisa yang disengaja dicatat).
6. [INFORMATIONAL] (confidence: 6/10) Medium confidence: kanvas KLineChart dan iframe Pine bisa menelan `pointermove` saat seret; `setPointerCapture` di `Splitter` biasanya cukup. Verifikasi manual di T9-3.

**Arsitektur.** Modul baru: `Splitter` + `usePanelSize` (satu pemilik state ukuran: `prefs.layout`), `chart/candleTimer.ts` (fungsi murni), `styles/*.css`. Bentuk kedua yang dipertimbangkan: pustaka `react-resizable-panels`; ditolak karena tata letak sekarang flex biasa dengan 3 pembatas, dan HP memakai tab, jadi hook kecil lebih dangkal-antarmuka namun cukup (tanpa dependensi). Red flag: tidak ada; ukuran panel hanya ditulis lewat `usePanelSize`.

```
pointerdown(Splitter) → state lokal (clamp min/maks) → CSS var --side-w/--bottom-h
pointerup → updatePrefs(layout) → debounce 500 ms → PUT /api/ui-settings
ResizeObserver(.chart-wrap) → rAF → chart.resize()
quote(time_ms) → skew EMA → serverNow() → formatExtendText → label sumbu (tiap 1 s)
```

**Tes (wajib):** `candleTimer.test.ts` (barCloseMs M1…MN1 termasuk 31 Des dan 29 Feb; formatCountdown 0/59 dtk/1 j/1 h/negatif; skew EMA + batas ±60 dtk), `usePanelSize.test.tsx` (clamp, lipat, prefs rusak), `Splitter.test.tsx` (panah, Home, dobel-klik, ARIA), `store.test.ts` (normalisasi theme/layout/candleTimer), tes tema (toggle → `data-theme` + prefs). Semua tes lama tetap lulus.

**Performa.** `setStyles` tiap detik hanya bila fallback dipakai; `ResizeObserver` dibatasi 1×/frame. Tidak ada jalur backend.

**Outside voice:** dinonaktifkan (`codex_reviews: disabled`).

**Susunan (D3):** 6 tugas berurutan, disetujui.

## Review — /plan-design-review (2026-11-06)
Klasifikasi: OPERATE (UI aplikasi). Nilai awal 5/10 → akhir 8/10. Mockup AI tidak dibuat (generator butuh API key OpenAI); acuan visual tetap `mockup/index.html`. Suara luar dilewati (D11).

| Pass | Awal | Akhir | Keputusan |
|---|---|---|---|
| 1 Hierarki | 6 | 9 | D5 topbar 3 zona + menu ⚙ |
| 2 State | 3 | 8 | D6 tabel state (D9-11) |
| 3 Alur | 7 | 8 | storyboard di bawah |
| 4 AI slop | 6 | 8 | D7 IBM Plex; emoji → ikon (D9-4); tanpa gradien/glow |
| 5 Sistem desain | 5 | 9 | D8 DESIGN.md |
| 6 Responsif/a11y | 6 | 8 | D9 kontras teks redup; target sentuh 40 px; fokus terlihat |
| 7 Tertunda | 4 | 9 | D10 palet terang |

Storyboard: (1) buka aplikasi → chart penuh, akun/simbol/TF jelas di kiri atas (yakin); (2) seret pembatas → kursor `col-resize`, garis aksen 2 px saat hover/seret (kendali); (3) muat ulang → ukuran sama (percaya); (4) lihat sumbu harga → timer berjalan di bawah harga (tenang, tahu kapan bar tutup); (5) HP → tab bawah, panel order sebagai sheet (satu tangan).

Pengecualian sadar: teks dasar 13 px (bukan 16 px) karena kepadatan aplikasi trading; kompensasi dengan kontras ≥4,5:1.
Belum dalam lingkup: mockup gambar AI, animasi selain transisi 120 ms, kustomisasi warna candle oleh pengguna.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex (disabled) | Independent 2nd opinion | 0 | disabled | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR | 6 issues, 0 critical gaps (kontrak regresi masuk rencana) |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR | score: 5/10 → 8/10, 7 decisions |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, disabled oleh konfigurasi pengguna.
- **VERDICT:** ENG + DESIGN CLEARED — siap minta persetujuan pengguna.

NO UNRESOLVED DECISIONS

## Persetujuan pengguna
Disetujui pengguna 2026-11-11 setelah melihat hasil T9-1..T9-5.
