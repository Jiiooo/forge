# DESIGN.md — Sistem desain Forge

Sumber kebenaran visual frontend. Token ada di `frontend/src/styles/tokens.css`, primitif di `frontend/src/styles/primitives.css`. Rencana: `docs/designs/tahap-9-plan.md`. Gaya: antarmuka trading padat, tanpa gradien/glow, angka harga monospace.

## Aturan emas
1. Tidak ada warna heksa/`rgba()` di luar `tokens.css` (CSS dan JSX). Pakai `var(--token)`. Pengecualian: kanvas KLineChart (tidak bisa `var()`), dipusatkan di `chartStyles(theme)` di `LiveChart.tsx`.
2. Jarak kelipatan 4 px (`--sp-*`), radius `--r-*`, tinggi kontrol `--ctl-*`.
3. Semua tombol punya hover, active, `:focus-visible`, disabled. Jangan pernah `outline: none` tanpa pengganti.
4. Tombol ikon wajib `aria-label` (+ `title`). Ikon dari `lucide-react`, impor per nama.
5. Angka harga/volume/P&L: `font-family: var(--font-mono)` (kelas `.mono`/`.num`) + `tabular-nums`.

## Token
| Kelompok | Token |
|---|---|
| Permukaan | `--bg`, `--surface-1..3` (alias lama `--panel`, `--panel2`) |
| Garis | `--border`, `--border-strong` |
| Teks | `--text`, `--text-muted` (alias `--muted`), `--text-subtle`, `--on-accent` |
| Aksen/status | `--accent`, `--accent-hover`, `--up`, `--down`, `--warn`, `--star` |
| Latar status | `--up-bg`, `--down-bg`, `--warn-bg`, `--hover-bg`, `--overlay` |
| Fokus | `--focus-ring` (cincin 2 px, offset 1 px) |
| Jarak | `--sp-1` 4 … `--sp-6` 24 |
| Radius | `--r-sm` 4, `--r-md` 6, `--r-lg` 10 |
| Tipografi | `--font-sans` (IBM Plex Sans), `--font-mono` (IBM Plex Mono), `--fs-xs` 11, `--fs-sm` 12, `--fs-md` 13, `--fs-lg` 15; bobot 400/500/600 |
| Bayangan | `--shadow-1`, `--shadow-pop` |
| Kontrol | `--ctl-sm` 26, `--ctl-md` 32, `--ctl-lg` 40 (sentuh) |
| Gerak | `--dur` 120 ms |

## Tema
- Gelap = bawaan (`:root`), terang = `:root[data-theme='light']` (`#ffffff/#f8f9fd/#e0e3eb`, teks `#131722`, redup `#5d606b`).
- Pilihan pengguna `prefs.theme`: `system | dark | light` (bawaan `system`; nilai rusak → `system`, `normalizePrefs`). `useApplyTheme` (`src/theme.ts`) menulis `data-theme` di `<html>`, mengikuti `prefers-color-scheme` saat `system`, dan mengganti `<meta name="theme-color">`.
- Chart: `chartStyles(theme)` diterapkan lewat `setStyles` tiap tema berubah. Tambah warna chart baru di sana, bukan di komponen.
- Pilihan tema ada di menu ⚙ (Topbar, kanan atas): Sistem/Gelap/Terang, lalu Peta simbol dan Keluar. Menu memakai `position: fixed` dari koordinat tombol ⚙ agar tidak terpotong topbar. Item Timer candle ditambah di T9-4.

## Komponen
| Komponen | Kelas / React | State |
|---|---|---|
| Tombol | `.btn` + `--primary \| --secondary \| --ghost \| --danger \| --buy \| --sell`, ukuran `--sm \| --md \| --lg`; `<Button variant size>` | hover, active (geser 1 px), focus-visible, disabled (opasitas .45, `not-allowed`) |
| Tombol ikon | `.icon-btn` (`--sm`); `<IconButton aria-label icon>`; `aria-pressed=true`/`.on` = aktif | sama |
| Input/select | elemen asli bergaya token; fokus = border aksen + cincin | focus, disabled |
| Scrollbar, `::selection`, `caret-color` | global di `primitives.css` | — |
| Modal | `<Modal title onClose footer?>` (`components/Modal.tsx`), `.modal-wrap/.modal/.modal-head/.modal-body/.modal-foot` | Esc dan klik overlay menutup; fokus masuk ke kontrol pertama badan dan terperangkap (Tab/Shift+Tab), kembali ke pemicu saat ditutup |
| Ikon alat gambar | `<ToolGlyph tool>` (`drawing/ToolGlyph.tsx`) | alat yang glyph katalognya emoji → lucide; sisanya glyph geometri teks |
| Di jalur T9-3+ | `.input/.select/.tabs/.badge--*/.table/.dialog/.tooltip` | — |

Di layar sentuh (`pointer: coarse`) tombol minimal 40 px.

## Pola tata letak
Topbar 3 zona, panel resize, dan timer candle dibangun di T9-2…T9-4 (lihat rencana Tahap 9). Tata letak sekarang tetap memakai `App.css`.

## Pola Modal
- Header: judul (`--fs-lg`, semibold) + `IconButton` X `aria-label="Tutup dialog"`. Badan scroll sendiri; `footer` opsional untuk baris tombol (dialog lama menaruh tombol di badan lewat `.row-actions`/`.confirm-actions`, tetap sah).
- Tombol aksi: `Button size="sm"`; utama `primary`, batal `secondary`, destruktif/real `danger`, konfirmasi order `buy`/`danger` sesuai sisi. Jangan memakai kelas lama `.primary/.ghost/.tone-*` pada kode baru.
- Layar ≤ 768 px: dialog menjadi bottom sheet. Ukuran dapat diubah ditunda ke T9-3.
- Ikon: lucide per nama; emoji hanya untuk data pengguna (alat Ikon, `COLORS`) dan teks kanvas chart.

## Pola timer candle (T9-4)
- Hitung mundur tutup bar di bawah label harga terakhir: `extendTexts[0]` bawaan KLineChart (`position: 'below_price'`, `updateInterval: 1000`), teks dari `formatExtendText`. Latar ikut naik/turun (`--up`/`--down` via palet kanvas `CHART_PALETTE`), teks putih.
- Waktu: `serverNow = Date.now() + skew`, skew = EMA 0,9/0,1 dari `quote.time_ms − Date.now()` (sampel di luar ±60 dtk dibuang). Tanpa skew (belum ada tick), saat replay, opsi mati, atau `serverNow > tutup + 2 mnt` teks kosong (tersembunyi).
- Opsi: menu ⚙ → "Timer candle" (`menuitemcheckbox`), disimpan di `prefs.candleTimer` (bawaan `true`). Logika murni di `chart/candleTimer.ts`.
- Chart dibuat ulang tiap `digits/tf/simbol/ready/offsetKnown/replaying` berubah, jadi efek gaya timer wajib memakai deps yang sama dengan efek pembuatan chart.

## Contoh
Benar:
```tsx
<Button variant="primary" size="sm" onClick={save}>Simpan</Button>
<IconButton aria-label="Tutup" icon={<X size={14} aria-hidden />} onClick={close} />
```
```css
.chip { padding: var(--sp-1) var(--sp-2); border-radius: var(--r-sm); background: var(--surface-2); color: var(--text); }
```
Salah:
```css
.chip { padding: 5px 7px; border-radius: 3px; background: #2a2e39; color: #fff; }  /* angka acak + warna heksa → tema terang bocor */
input:focus { outline: none; }                                                    /* fokus keyboard hilang */
```
```tsx
<button onClick={close}>✕</button>   {/* emoji/karakter sebagai ikon, tanpa aria-label */}
```

## Ikon dan nama (T16-0, sejak 0.16.0)
Nama tampilan **Forge**. Sumber ikon: `desktop/icon-src/forge.svg` (landasan tempa abu-abu + lilin chart oranye menyala + 2 percikan, latar `#1d1a1a`) dan `forge-small.svg` (versi sederhana untuk 16/32 px, juga `frontend/public/favicon.svg`). Ikon Tauri dibuat dengan `cargo tauri icon desktop/icon-src/forge-1024.png`; ikon PWA di `frontend/public`. Warna ikon mengikuti aksen oranye, bukan token tema.
