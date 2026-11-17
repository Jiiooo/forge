# Tugas: T16B tes jalur real + perbaikan kecil audit Tahap 13

Status: SIAP
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Menutup gerbang §5/D3 di `docs/designs/tahap-13-cso-plan.md`: setiap jalur order punya tes yang membuktikan kunci real berlaku. Selain itu, perbaikan RENDAH/INFO yang murah dari audit diterapkan: F-A03, F-A05, F-C01, F-C04, F-C05.

## Lingkup
- File yang boleh diubah:
  - `backend/tests/test_real_keys.py`
  - `backend/tradedesk/api.py`: hanya menambah `require_csrf` ke `/api/logout` dan `/api/calc`
  - `backend/tradedesk/journal.py`: hanya `save_sync`, `assert` diganti `if ... raise ValueError`
  - `backend/pyproject.toml` / lock: `certifi>=2026.10.18`
  - pemanggil frontend `/api/calc` dan logout, bila header `X-TradeDesk` belum terkirim (cek `frontend/src/api.ts`)
- File yang TIDAK boleh disentuh: `supervisor.py`, `worker.py`, `orders.py`, `bulk.py`, `bots.py`, dan logika kunci real lainnya. Tugas ini hanya menambah tes, bukan mengubah perilaku kunci.

## Langkah
1. Tes (F-A03, lihat `docs/designs/tahap-13-cso-findings-a.md` bagian F-A03 dan peta tes):
   - parametrisasi `test_matriks_http` atas kind `modify`, `close`, `close_by`;
   - `POST /api/bulk` di akun real/contest dengan kunci mati → 403 dan `sent == 0`; kunci menyala tetapi identitas berubah → ditolak;
   - `/api/calc` di akun real dengan fake yang men-raise di `order_send` → tetap 200;
   - `POST /replay-sessions` (dan langkah replay trading) → tidak ada baris `commands` dan `order_send` tidak dipanggil.
2. `require_csrf` untuk `/api/logout` (F-A05) dan `/api/calc` (F-C05). Pastikan frontend mengirim header `X-TradeDesk: 1`; tambahkan tes 403 bila header tidak ada.
3. `journal.py` `save_sync`: ganti `assert` dengan `ValueError` (F-C04) dan tambahkan tes kolom tak dikenal.
4. Naikkan `certifi>=2026.10.18` (F-C01), lalu jalankan `pip-audit` dan pastikan F-C01 hilang.

## Kriteria selesai
- [ ] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus
- [ ] Tes frontend: `npm test` lulus, `npm run build` lulus
- [ ] Tes baru gagal bila cek `trade_block_reason` di route terkait dihapus (verifikasi manual sekali, lalu kembalikan)
- [ ] Commit dengan pesan jelas lalu `git push origin main`

## Berhenti dan lapor bila
- Tes membuktikan ada jalur yang **lolos** kunci real. Jangan perbaiki sendiri; lapor ke Opus.
- Rencana tidak cocok dengan kode, atau perlu menyentuh file terlarang.
- Jangan setel `TRADEDESK_ALLOW_REAL`, jangan nyalakan saklar real, dan jangan pakai terminal MT5 nyata.

## Laporan (diisi pelaksana)

## Review (diisi perancang)
