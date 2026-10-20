# Tugas: T5-9a Uji nyata Tahap 5 di PC (bagian yang tidak butuh G2)

Status: SELESAI (dengan 1 temuan)
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Menguji dengan **terminal MT5 demo nyata** fitur Tahap 5 yang sudah dibangun (T5-1 sampai T5-6) dan yang semua laporannya menulis "BELUM, dibawa ke T9". Hasil dicatat jujur: LULUS / GAGAL / BELUM DIUJI dengan bukti. Tidak membangun fitur baru. Cockpit (T8) dan peta lintas-broker (T7) tidak termasuk karena menunggu G2.

## Persiapan (wajib, berurutan)
1. Server pengguna sedang jalan di 127.0.0.1:8000 lewat `run-tailscale.ps1` dan memakai terminal demo. Terminal tidak boleh dipakai dua proses, jadi **hentikan server pengguna dulu**: cari proses yang listen di port 8000 dan hentikan (`Stop-Process`). Jangan ubah `tailscale serve`.
2. `cd frontend && npm run build`.
3. Server uji: `TRADEDESK_DB=<scratchpad>/t9.db`, set password uji sendiri lewat `python -m tradedesk.auth set-password` dengan DB uji itu (**jangan pernah DB pengguna**), `TRADEDESK_PORT=8026`, host 127.0.0.1, `accounts.json` pengguna (akun demo yang sama). Hanya akun ber-`trade_mode` demo.
4. Di akhir (juga bila gagal di tengah): hentikan server uji, lalu **jalankan lagi server pengguna**: `powershell -ExecutionPolicy Bypass -File backend\run-tailscale.ps1` di latar, dan pastikan `https://pc.tailnet.ts.net/` menjawab 200. Tulis di Laporan.

## Langkah uji (browser pane + API dengan cookie sesi uji)
| # | Uji | Lulus bila |
|---|---|---|
| 1 | Tes otomatis | `pytest -q`, `npm test`, `npm run build` hijau (catat jumlah) |
| 2 | Volume profile nyata (T5-5) | rentang 1 hari BTCUSD: catat jumlah tick, durasi `GET /api/volume-profile`, `volume_kind`; tidak ada restart worker selama permintaan (cek state akun tetap HEALTHY); rentang 8 hari ditolak 422. Ukur juga 3 hari. Bila durasi > 15 dtk, catat sebagai risiko |
| 3 | Alert gambar (T5-6) | hline dekat harga BTCUSD (selisih kecil) → `fired` dari server tanpa klien WS; trendline miring di M15 melewati harga → `fired`; ubah gambar → `ref_side` dihitung ulang; hapus gambar → alert `cancelled` |
| 4 | Alert indikator (T5-6) | RSI(14) M1 dengan nilai yang pasti terlintasi dalam beberapa menit (pilih dari nilai RSI sekarang) → `fired` hanya tepat setelah bar M1 tutup (catat `fired_at` vs waktu buka bar berikutnya); catat berapa kali riwayat 5000 candles dimuat ulang selama 10 menit (risiko celah M1 dari review) |
| 5 | Template gambar (T5-4) | simpan template, jadikan bawaan, gambar baru memakai gaya itu, reload tetap |
| 6 | Backup (T5-3) | server uji start → backup dibuat di folder backup DB uji; `GET /api/backup/status` ok; matikan server uji → `python -m tradedesk.backup restore <file>` dengan `TRADEDESK_DB` uji berhasil + `pre-restore-*`; saat server uji hidup restore ditolak |
| 7 | PWA PC (T5-2) | di Chrome PC (bukan pane): manifest terbaca, SW aktif, `/api/*` tidak di-cache; matikan server uji dengan tab terbuka → kerangka atau "Server tidak terjangkau", tidak ada harga yang tampak segar tanpa tanda putus (screenshot) |
| 8 | Layout 375 px dengan data nyata (T5-2) | emulasi 375×812: tab Alert kartu, bilah replay ringkas, menu template, dialog alert gambar terbaca (screenshot) |
| 9 | Order | **tidak ada** order dikirim: `/api/commands`, posisi, order tetap kosong dari uji ini (cek di akhir) |

Bersihkan semua alert, gambar, template uji di DB uji (DB uji boleh dibiarkan di scratchpad).

## Lingkup
- Boleh diubah: hanya bagian "Laporan" file ini, dan subbagian baru "Hasil uji nyata Tahap 5 (T9a)" di `docs/designs/tahap-5-plan.md` tepat di bawah "Hasil gerbang G1" (bukan di akhir file: `## GSTACK REVIEW REPORT` harus tetap bagian terakhir).
- TIDAK boleh: mengubah kode (bila menemukan bug, catat dengan bukti dan berhenti di langkah itu; Opus yang menulis tugas perbaikan), DB/password pengguna, `tailscale serve`, mengirim order.

## Kriteria selesai
- [ ] Langkah 1–9 tercatat dengan bukti (angka, status API, screenshot); yang tidak bisa ditandai BELUM DIUJI + alasan
- [ ] Server pengguna jalan lagi dan HTTPS menjawab 200
- [ ] Commit hanya dokumen

## Berhenti dan lapor bila
- Ada indikasi akun bukan demo
- Worker restart/FAILED saat volume profile
- Server pengguna tidak bisa dijalankan lagi

## Laporan (diisi pelaksana)
Dikerjakan Opus langsung, 2026-10-20. Hasil lengkap: docs/designs/tahap-5-plan.md, "Hasil uji nyata Tahap 5 (T9a, PC)". Ringkas: 2, 3, 5, 6, 8 (tab Alert), 9 LULUS; **4 GAGAL**: SMA M1 terpicu di detik 56 (bukan saat bar tutup menurut jam PC); 7 dan sebagian 8 BELUM. Server pengguna jalan lagi, HTTPS 200.

## Review (diisi perancang)
