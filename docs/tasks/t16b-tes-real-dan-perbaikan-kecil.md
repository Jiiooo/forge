# Tugas: T16B tes jalur real + perbaikan kecil audit Tahap 13

Status: SELESAI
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
- [x] Tes backend: `backend/.venv/Scripts/python -m pytest -q` lulus
- [x] Tes frontend: `npm test` lulus, `npm run build` lulus
- [x] Tes baru gagal bila cek `trade_block_reason` di route terkait dihapus (verifikasi manual sekali, lalu kembalikan)
- [x] Commit dengan pesan jelas lalu `git push origin main`

## Berhenti dan lapor bila
- Tes membuktikan ada jalur yang **lolos** kunci real. Jangan perbaiki sendiri; lapor ke Opus.
- Rencana tidak cocok dengan kode, atau perlu menyentuh file terlarang.
- Jangan setel `TRADEDESK_ALLOW_REAL`, jangan nyalakan saklar real, dan jangan pakai terminal MT5 nyata.

## Laporan (diisi pelaksana)
- Tidak ada jalur yang lolos kunci real. Semua tes baru lulus.
- Tes baru di `test_real_keys.py`: `test_matriks_http_kind_lain` (modify_sltp, close, close_by, modify_pending, cancel_pending × env on/off × kunci mati/identitas beda/dimatikan, `sent==0`, tanpa baris commands), `test_bulk_real_dikunci`, `test_calc_real_tidak_pernah_order_send`, `test_replay_session_real_tidak_membuat_perintah` (hanya ada penyimpanan sesi; tidak ada langkah replay trading terpisah di server), `test_logout_dan_calc_butuh_csrf`, `test_journal_save_sync_kolom_tak_dikenal`.
- Verifikasi manual: `if block:` di `submit_command` dinonaktifkan sementara, 12 tes baru/lama gagal; sudah dikembalikan.
- F-A05/F-C05: `require_csrf` di `/api/logout` dan `/api/calc`. Karena CSRF mewajibkan body JSON untuk POST, frontend logout kini mengirim `{}` dan header (`api.ts`). Tes lama (test_calc, test_trade_api, test_api, test_https, test_volume_profile) disesuaikan dengan header/body itu.
- F-C04: `save_sync` memakai `ValueError`. F-C01: `certifi>=2026.10.18` di pyproject, venv kini 2026.10.23; `pip-audit` tidak lagi melaporkan certifi (sisa: opentelemetry-api 1.45.1 CVE-2026-126360, di luar lingkup, dicatat). pip-audit terpasang di venv.
- Hasil: pytest 1111 lulus, npm test 789 lulus, build lulus.
- Catatan: saya sempat memakai `git stash`/`pop` sekali untuk membandingkan dasar; sudah dipulihkan utuh.


## Review (diisi perancang)
**LULUS (Opus, 2026-11-17).**

Perubahan produksi sesuai lingkup:
- `require_csrf` ditambahkan di `/logout` dan `/calc`.
- `ValueError` menggantikan `assert` di `save_sync`.
- `certifi>=2026.10.18`.
- `api.ts` mengirim header CSRF untuk logout dan calc. Hanya ada satu pemanggil untuk masing-masing, sudah dicek dengan grep.

Logika kunci real tidak disentuh. Tes baru terbukti gagal saat cek blokir dimatikan. Pengulangan oleh Opus: `test_real_keys` + `test_calc` + `test_auth` 134 lulus.

Catatan proses: pelaksana sempat memakai `git stash`, yang dilarang untuk sesi bersama. Isinya sudah dipulihkan utuh, jadi tidak ada dampak, tetapi ini perlu diingat untuk brief berikutnya.

Sisa di luar lingkup: opentelemetry-api CVE-2026-126360 (F-C02, sudah ada di TODOS).
