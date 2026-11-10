# Pemberitahuan komponen pihak ketiga

## PineTS 0.13.1 — GNU AGPL-3.0

- Paket npm `pinets` **0.13.1** (dikunci persis di `frontend/package.json`), repo `https://github.com/LuxAlgo/PineTS`, hak cipta LuxAlgo dan kontributor.
- Lisensi: **GNU Affero General Public License v3.0** (`AGPL-3.0-only`; teks lengkap ada di `frontend/node_modules/pinets/LICENSE`). Penulis PineTS juga menawarkan lisensi komersial terpisah.
- Dipakai untuk: menjalankan indikator kustom Pine (Tahap 7C) di iframe sandbox browser. Bundel `pinets.min.browser.js` dimuat lazy dan tidak diubah.

### Apa artinya untuk TradeDesk

- **Pemakaian pribadi (satu pengguna, di PC dan HP sendiri): aman.** AGPL tidak mewajibkan apa pun bila program hanya dipakai sendiri.
- **Bila TradeDesk dibagikan, dijual, atau dilayankan ke pihak lain** (termasuk sebagai layanan web), AGPL §13 mewajibkan source lengkap TradeDesk dibuka kepada pengguna tersebut. Alternatifnya: membeli lisensi komersial dari LuxAlgo, atau mencabut fitur Pine (folder `frontend/src/pine`, `backend/tradedesk/custom_indicators.py`) sebelum dibagikan.
- Skrip Pine yang ditempel pengguna adalah data milik pengguna; tidak ada skrip pihak ketiga yang disertakan dalam repo selain contoh uji di `frontend/src/pine/__fixtures__` (ditulis untuk proyek ini).

## Dependensi PineTS (runtime)

`acorn`, `acorn-walk`, `astring` (lisensi MIT, terkandung dalam bundel PineTS). `npm audit`: 0 kerentanan pada 2026-10-28.

## Font dan ikon antarmuka (Tahap 9)

- `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` (font IBM Plex, SIL Open Font License 1.1), dibundel lokal subset latin, tanpa CDN.
- `lucide-react` (ISC), diimpor per ikon.
