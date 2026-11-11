# Tugas: T10-2 Dialog Pengaturan chart (ala TradingView)

Status: SIAP (disetujui pengguna 2026-11-11: Simbol + Kanvas + Skala & garis)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Item "Pengaturan chart…" di menu klik kanan (T10-1) dan entri baru "Pengaturan chart…" di menu ⚙ topbar membuka dialog bertab, mirip TradingView. Dialog itu mengatur kanvas dan tampilan simbol. Nilainya disimpan di prefs dan berlaku untuk semua simbol dan akun.

## Lingkup
- Boleh diubah: `frontend/src/store.ts` (field `chartSettings` + normalisasi), `components/LiveChart.tsx` (gabungkan `chartStyles(theme)` dengan override), `App.tsx` (dialog baru, ganti `onSettings` menu klik kanan), `components/Topbar.tsx` (entri ⚙), `App.css`. File baru: `chart/chartSettings.ts` (tipe, default, `mergeStyles`, normalisasi), `chart/ChartSettingsDialog.tsx`, beserta tesnya. Juga panduan dan PDF.
- Tidak boleh disentuh: backend, jalur order, `tokens.css` (hanya dibaca).

## Keputusan desain
- **E1 Model override.** `chartSettings` hanya menyimpan nilai yang diubah pengguna. Nilai kosong berarti ikut palet tema (`CHART_PALETTE`). Mengganti tema gelap/terang tetap bekerja untuk nilai yang tidak di-override. Tombol "Kembalikan ke tema" ada per tab dan untuk semua tab.
- **E2 Tab yang dibangun:**
  - **Simbol:** "Warna bar berdasarkan close sebelumnya" (`candle.bar.compareRule = 'previous_close'`). Body, Border, dan Sumbu (wick) masing-masing punya centang dan warna naik/turun. Centang mati berarti warnanya disamakan transparan. Presisi: Bawaan atau 0–8 desimal (`setSymbol({pricePrecision})`, hanya tampilan). Zona waktu: daftar IANA, bawaan "Jam PC" (`setTimezone`).
  - **Kanvas:** latar Solid/Gradien dengan 1–2 warna (CSS pada kontainer chart, karena kanvas transparan). Garis grid vertikal dan horizontal: centang, warna, gaya solid/putus. Crosshair: warna dan gaya garis. Watermark: centang, teks bebas (bawaan nama simbol + TF), dan warna, dirender sebagai div di belakang kanvas. Skala: warna teks, ukuran font 10–16, warna garis.
  - **Skala & garis** (disetujui pengguna): posisi skala harga kiri/kanan (`yAxis.position`), skala harga log/persen/normal (`yAxis.type`), label dan garis harga terakhir (centang, `candle.priceMark.last.line/text.show`), label harga tertinggi/terendah (centang, `priceMark.high/low.show`). Garis order, posisi, dan alert tidak diatur di sini.
  - **Tidak dibangun:** Status line, Trading, Alert, Event, dan "Buttons" (aplikasi belum punya tombol navigasi atau pane). Tab-tab ini tidak ditampilkan sama sekali, tidak dibuat sebagai tab kosong.
- **E3 Pratinjau langsung.** Perubahan langsung terlihat di chart. "Batal" mengembalikan snapshot saat dialog dibuka, "OK" menyimpan ke prefs. Esc dan tombol X sama dengan Batal.
- **E4 Template.** Dropdown di kiri bawah menyediakan "Simpan sebagai…", "Terapkan", "Hapus", dan "Bawaan aplikasi". Template disimpan di `prefs.chartSettingTemplates` (maksimal 20). Ini terpisah dari template gambar.
- **E5 Validasi saat memuat prefs.** Warna harus `#rgb`, `#rrggbb`, atau `#rrggbbaa`. Ukuran font 10–16. Presisi 0–8. Zona waktu dicek dengan `Intl.DateTimeFormat`. Nilai yang tidak valid dibuang tanpa error, sesuai pola `store.ts:192`.
- **E6 Pemilih warna** memakai `<input type="color">` bawaan plus slider opasitas. Tidak menambah dependensi. Komponen dialog memakai Modal, Button, dan token tema yang sudah ada. Di HP, tab menjadi baris segmen di atas dan dialog tampil layar penuh.
- **E7 Timer candle, price mark, dan garis order/posisi** tidak terpengaruh. Warna naik/turun dari pengaturan Simbol dipakai juga oleh label harga terakhir.

## Langkah
1. `chartSettings.ts`: tipe, normalisasi, `mergeStyles(base, s)`, lalu tes unit (override vs tema, nilai tidak valid dibuang, ganti tema).
2. Sambungkan ke LiveChart (setStyles, setTimezone, setSymbol, latar, watermark), lalu tes.
3. `ChartSettingsDialog` dengan tab Simbol, Kanvas, dan Skala & garis, pratinjau/Batal/OK, dan template, lalu tes (Batal memulihkan, OK menyimpan, reset ke tema).
4. Wiring: menu klik kanan dan entri ⚙. Perbarui tes ChartMenu.
5. QA PC dan HP di server uji dengan `TRADEDESK_DB` terpisah, password uji sendiri, dan akun demo. Foto di `docs/tasks/t10-2-shots/`. Cek tema gelap dan terang.
6. Panduan + PDF, isi Laporan, commit, lalu push.

## Kriteria selesai
- [ ] `npm test` dan `npm run build` lulus, termasuk tes baru
- [ ] Pengaturan bertahan setelah reload dan tidak rusak saat tema diganti
- [ ] QA PC + HP selesai, foto tersimpan
- [ ] Panduan + PDF diperbarui
- [ ] Commit, lalu `git push origin main`

## Berhenti dan lapor bila
- `setTimezone` menggeser data atau garis gambar/order (waktu internal harus tetap UTC ms)
- Override gaya bentrok dengan tradeLines atau timer candle

## Laporan (diisi pelaksana)

## Review (diisi perancang)

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| Eng Review | /plan-eng-review (ringkas) | UI + prefs, tidak menyentuh order | 1 | CLEAR | 0 kritis, 3 info |

- R1 [INFO] (8/10) `setTimezone` KLineChart hanya mengubah label sumbu waktu. Overlay gambar menyimpan timestamp, jadi seharusnya aman. Uji tetap wajib (lihat aturan berhenti).
- R2 [INFO] (7/10) Gradien tidak bisa dibuat di kanvas KLineChart, tetapi kanvasnya transparan sehingga CSS pada kontainer cukup. Pastikan `chartStyles` tidak mengisi latar.
- R3 [INFO] (7/10) Bila presisi diturunkan, label harga di menu klik kanan dan panel order tetap memakai `digits` simbol, bukan presisi tampilan. Ini disengaja agar harga order tidak terpotong.

- R4 [INFO] (7/10) Skala log/persen mengubah konversi piksel ke harga. Harga di menu klik kanan (`convertFromPixel`) dan geser garis order harus diuji di ketiga mode.

VERDICT: disetujui pengguna, siap dibangun.

NO UNRESOLVED DECISIONS
