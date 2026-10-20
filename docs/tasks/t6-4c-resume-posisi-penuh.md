# Tugas: T6-4c restart tidak menjeda bot karena posisi penuh

Status: DRAFT (menunggu persetujuan pengguna)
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

## Review (diisi perancang)
