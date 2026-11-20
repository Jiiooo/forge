# T15-0 spike: bundel Python embeddable

Membuktikan TradeDesk jalan dari folder bundel (Python 3.14.7 embeddable + `pip --target`) tanpa `.venv`. Hasil dan angka: `docs/tasks/t15-0-spike.md` (Laporan).

```
powershell -ExecutionPolicy Bypass -File build.ps1                      # hasil di out/ (di-ignore git)
powershell -ExecutionPolicy Bypass -File run-test.ps1 -Scratch <folder> -Password <uji>   # server uji port 8782
out\runtime\python.exe -I check.py <uji>                                # login, akun, candles, UI, alert MT5
```
Hanya akun demo, tanpa order. Hentikan server dan tutup terminal uji sendiri setelah selesai.
