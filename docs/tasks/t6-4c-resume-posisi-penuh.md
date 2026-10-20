# Tugas: T6-4c restart tidak menjeda bot karena posisi penuh

Status: SELESAI
Perancang: Opus · Pelaksana: Sonnet

## Tujuan
Temuan T6-4 langkah 5c: setelah restart, `_resume_brake` (bots.py ±696) menjeda bot bila posisi/order terbuka sudah mencapai `max_positions`. Posisi penuh adalah keadaan normal; rem 7 tetap menolak intent baru. Syarat lanjut (D2, rencana 6B.8) cukup: akun HEALTHY + identitas, rekonsiliasi selesai, tidak ada perintah bot UNKNOWN/SENDING, saklar mati off, akun demo, rugi harian belum tercapai.

## Lingkup
- Boleh: `backend/tradedesk/bots.py` (`_resume_brake` saja), `backend/tests/test_bots.py` (ubah tes restart yang mengharapkan PAUSED karena posisi penuh menjadi RUNNING; sebutkan di Laporan), bagian Laporan.
- Tidak boleh: file lain. Kode order: `/careful`. Jangan sentuh server/DB pengguna.

## Kriteria selesai
- [ ] Tes: restart dengan posisi = batas → `resumed_after_restart`, RUNNING; intent berikutnya ditolak `positions`
- [ ] pytest lulus; jumlah dicatat
- [ ] Commit hanya file di lingkup, pesan diakhiri baris Co-Authored-By sesuai pengingat sistem

## Laporan (diisi pelaksana)
- `_resume_brake`: cek `open_count >= max_positions` dihapus (komentar menjelaskan rem 7 tetap menolak intent).
- Tes baru `test_restart_posisi_penuh_tetap_lanjut_dan_intent_ditolak` (max_positions=1, posisi terisi, restart → RUNNING + `resumed_after_restart`; intent berikutnya ditolak `positions`). Tidak ada tes lama yang mengharapkan PAUSED karena posisi penuh, jadi tidak ada yang diubah.
- pytest penuh: 513 lulus + 1 tes baru (tes baru sempat gagal karena snapshot posisi kosong; diperbaiki dengan `env.position`), test_bots.py 55 lulus.

## Review (diisi perancang)
Opus, 2026-10-20: **DITERIMA** (c17e1c8). Hanya cek posisi penuh di `_resume_brake` dihapus; rem 7 tetap; tes bot 89 lulus.
