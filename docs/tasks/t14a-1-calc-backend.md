# Tugas: T14A-1 kalkulator risiko backend

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet
Rencana: docs/designs/tahap-11-plan.md (baca §3 keputusan dan §10 ledger R1-R4)

## Tujuan
`/api/calc` mendukung risiko jumlah uang dan basis balance/equity, menolak angka tak hingga, dan memotong lot ke Lot maks di satu tempat.

## Lingkup
- Boleh: `backend/tradedesk/protocol.py` (CalcRisk), `worker.py` (calc_risk), `supervisor.py` (calc_risk passthrough), `api.py` (calc; cockpit memakai helper `floor_step` yang sama), tes backend terkait, `tests/fake_mt5.py`.
- Tidak boleh: `orders.py`, jalur submit/commands, kunci real, frontend.

## Langkah
1. `CalcRisk`: tambah `risk_money: float | None = None`, `basis: str = "balance"` (`balance|equity`).
2. `Worker.calc_risk`: basis dari `account_info().balance` atau `.equity`; mode `risk_money` (mata uang akun) -> `raw = risk_money / loss_per_lot`; floor ke step, batas vmax seperti sekarang. Respons tambah `loss_per_lot`, `basis`, `basis_value`. Note < vmin tetap.
3. `api.calc`: tepat satu dari `volume|risk_pct|risk_money` (422 bila tidak); semua angka wajib `math.isfinite`, bukan bool, > 0 (termasuk field lama, R2); `basis` tak dikenal -> 422; `risk_pct > 100` -> 422 seperti sekarang; `risk_money > basis_value` -> note "lebih dari 100% basis", lot 0.
4. R3: setelah balasan worker, `vol = floor_step(min(vol, vmax, trade_settings(acc)["max_lot"]), step)`; bila berubah isi `capped_by` = `"volume_max"` atau `"max_lot"`, hitung ulang `risk_money = round(loss_per_lot*vol, 2)` dan `risk_pct`. Pakai satu `floor_step` (pindah ke tingkat modul bila perlu), jangan duplikasi.
5. Tes pytest: mode uang, basis equity, isfinite (inf, nan, bool, string), tepat-satu, potong max_lot + capped_by, properti seed tetap 500 kombinasi: risiko aktual <= target + 0,01. Regresi: respons mode volume/risk_pct lama tetap punya field lama; tes cockpit tetap lulus.

## Kriteria selesai
- [x] `backend/.venv/Scripts/python -m pytest -q` lulus
- [x] Semua butir Langkah 5 punya tes
- [x] Commit + `git push origin main`

## Berhenti dan lapor bila
- Rencana tidak cocok dengan kode yang ada
- Butuh keputusan pengguna, atau perlu menyentuh orders.py / submit / kunci real / jalur order
- Jangan pernah mengirim order real atau menyetel TRADEDESK_ALLOW_REAL; uji server memakai TRADEDESK_DB terpisah

## Laporan (diisi pelaksana)
- Selesai: `CalcRisk` (+`risk_money`, `basis`), `Worker.calc_risk` (mode uang, basis balance/equity, respons +`loss_per_lot/basis/basis_value`), `api.calc` (isfinite, bukan bool, tepat satu mode, basis 422, potong `volume_max`/`max_lot` + `capped_by`, hitung ulang risiko dan margin), `floor_step` jadi fungsi modul. Fake MT5: `equity_bonus`. Tes baru: `tests/test_calc.py`.
- pytest penuh: 1060 lulus.
- Keputusan: pemotongan Lot maks hanya di mode risiko (`risk_pct`/`risk_money`); mode `volume` memakai lot pengguna apa adanya. `capped_by` dihitung dari lot sesuai target sebelum batas (worker sudah memotong ke vmax sendiri).
- `bots.py` masih punya `floor_step` sendiri (di luar Lingkup, tidak disentuh).

## Review (diisi perancang)

Review Opus (2026-11-16): **LULUS.** Validasi isfinite/tepat-satu/basis benar; pemotongan max_lot di `api.calc` memakai `floor_step` tingkat modul yang sama dengan cockpit; regresi mode lama terjaga (pytest penuh lulus). Perbaikan kecil oleh Opus: pemotongan memakai `symbol_info` ber-cache (60 dtk) alih-alih `fresh_symbol_info`, agar lot otomatis tidak memanggil worker dua kali per hitung.
