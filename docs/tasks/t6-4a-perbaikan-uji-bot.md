# Tugas: T6-4a perbaikan temuan uji nyata bot (SL/TP dibulatkan, setelan deviation di UI)

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Dua temuan uji nyata T6-4 (2026-10-20, docs/tasks/t6-4-uji-nyata-bot.md "Hasil"):
1. Bot mengirim SL/TP mentah hasil ATR (mis. `4123.095857142857`) tanpa dibulatkan ke `digits` simbol. Harus dibulatkan ke `digits` (pakai `point`/`digits` dari symbol_info yang sudah diambil di `_brake`) sebelum `submit_command`. Pembulatan SL tidak boleh membuat risiko melewati batas: risiko dihitung dengan SL yang **sudah dibulatkan**, dan pembulatan SL dilakukan menjauhi entry tidak boleh (bulatkan ke arah entry atau ke terdekat, lalu cek ulang sisi SL).
2. Tidak ada UI untuk mengubah `deviation` (dan `max_lot`) per akun; hanya API `PUT /api/trade-settings/{account_id}` (api.py ±701). Tambahkan bagian kecil "Setelan trading akun" di tab Akun (panel bawah) atau di panel order: input `max_lot` dan `deviation` (point) dengan validasi yang sama dengan server (lot 0–100, deviation 0–1000), tombol Simpan, pesan galat dari server ditampilkan.

## Lingkup
- Boleh: `backend/tradedesk/bots.py` (hanya pembulatan SL/TP di `_brake`/`handle_intent`), `backend/tests/test_bot_limits.py` atau `test_bots.py` (tambahan), frontend: komponen setelan baru + tempat memasangnya + `api.ts` + Vitest, bagian "Laporan".
- Tidak boleh: `orders.py`, `supervisor.py`, `worker.py`, `mt5gw.py`, `alerts.py`, aturan validasi server `trade-settings`, tes lama (boleh menambah, tidak mengubah).
- Kode order: `/careful`. Jangan kirim order ke terminal nyata; jangan sentuh server/DB pengguna (bot uji pengguna sedang berjalan).

## Kriteria selesai
- [ ] Tes: SL/TP intent dengan banyak desimal → request ke `submit_command` memakai nilai dibulatkan ke `digits`; risiko dicek dengan SL dibulatkan; SL yang setelah dibulatkan berada di sisi salah tetap ditolak `bad_sl`
- [ ] Vitest: form setelan menampilkan nilai sekarang, menyimpan, menampilkan galat 422
- [ ] pytest, `npm test`, `npm run build` lulus; jumlah sebelum/sesudah dicatat
- [ ] Commit hanya file di lingkup, pesan diakhiri baris Co-Authored-By sesuai pengingat sistem

## Berhenti dan lapor bila
- Pembulatan butuh perubahan di luar bots.py
- Butuh keputusan pengguna

## Laporan (diisi pelaksana)
- bots.py: `_brake` membulatkan SL dan TP ke digits (dari `digits`, atau diturunkan dari `point`; tanpa keduanya tidak dibulatkan) SEBELUM cek sisi SL dan hitung risiko. Pembulatan ke terdekat; SL yang setelah dibulatkan di sisi salah (atau <= 0) ditolak `bad_sl`. `handle_intent` mengirim `plan["sl"]`/`plan["tp"]` yang sudah dibulatkan.
- Tes baru (test_bot_limits.py, +3): request submit memakai nilai dibulatkan; calc_risk menerima SL dibulatkan; SL jadi sisi salah setelah pembulatan → bad_sl.
- Frontend: `trading/TradeSettingsForm.tsx` (batas lot >0–100, deviation bulat 0–1000, Simpan, galat server ditampilkan) dipasang di tab Akun (App.tsx) + 3 Vitest.
- Hasil: pytest 510 lulus (sebelumnya 507); Vitest 257 lulus (sebelumnya 254); `npm run build` lulus.
- Catatan: server validasi `max_lot` > 0 (bukan >= 0); form mengikuti server.

## Review (diisi perancang)
Opus, 2026-10-20: **DITERIMA** (d526da2). SL/TP dibulatkan ke digits sebelum cek sisi + risiko; `plan` membawa SL/TP terbulatkan ke request; form setelan di tab Akun. Diulang: lihat hasil pytest di T6-4.
