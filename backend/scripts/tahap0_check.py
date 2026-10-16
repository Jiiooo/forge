"""Uji nyata Tahap 0: 2+ terminal MT5 demo portable, masing-masing dari proses Python terpisah.

Jalankan dari folder backend/:
    .venv\\Scripts\\python scripts\\tahap0_check.py

Memeriksa per akun di accounts.json:
  1. initialize(path, portable=True) berhasil;
  2. identitas terminal (login + server) cocok dengan registry;
  3. mode akun dibaca dari terminal (demo/real);
  4. tick XAUUSD/EURUSD (atau simbol pertama di Market Watch) tersedia.
Lalu uji negatif: worker akun A sengaja diarahkan ke terminal akun B -> harus IDENTITY_MISMATCH.
Tidak ada order yang dikirim. Tidak ada password yang dibaca atau disimpan.
"""
from __future__ import annotations

import multiprocessing as mp
import sys
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tradedesk.config import Settings  # noqa: E402
from tradedesk.protocol import AccountSpec, State, Subscribe  # noqa: E402
from tradedesk.registry import load_accounts_file  # noqa: E402


def check(spec: AccountSpec, out) -> None:
    from tradedesk.mt5gw import RealGateway
    from tradedesk.worker import WorkerCore

    gw = RealGateway()
    core = WorkerCore(spec, gw, lambda e: None)
    state = core.start()
    result = {"id": spec.id, "state": state.value, "detail": core.detail, "trade_mode": core.trade_mode, "tick": None}
    if state == State.HEALTHY:
        import time

        for sym in ("XAUUSD", "XAUUSDm", "EURUSD", "EURUSDm"):
            core.handle(Subscribe(sym))
            if sym not in core.tick_symbols:
                continue
            for _ in range(20):  # kuotasi pertama bisa butuh beberapa detik setelah symbol_select
                t = gw.symbol_info_tick(sym)
                if t is not None and t.bid > 0 and t.time > 0:
                    result["tick"] = f"{sym} bid={t.bid} ask={t.ask} offset_server={round((t.time - time.time()) / 1800) * 0.5:+.1f} jam"
                    break
                time.sleep(0.5)
            if result["tick"]:
                break
    gw.shutdown()
    out.put(result)


def run(spec: AccountSpec) -> dict:
    ctx = mp.get_context("spawn")
    q = ctx.Queue()
    p = ctx.Process(target=check, args=(spec, q))
    p.start()
    p.join(timeout=120)
    if p.is_alive():
        p.terminate()
        return {"id": spec.id, "state": "TIMEOUT", "detail": "tidak selesai dalam 120 dtk"}
    return q.get() if not q.empty() else {"id": spec.id, "state": "CRASH", "detail": f"exit code {p.exitcode}"}


def main() -> int:
    specs = load_accounts_file(Settings().accounts_file)
    if len(specs) < 2:
        print("Perlu minimal 2 akun di backend/accounts.json (salin dari accounts.example.json).")
        return 2
    ok = True
    print("== Pemeriksaan per akun (proses terpisah) ==")
    for spec in specs:
        r = run(spec)
        good = r["state"] == "HEALTHY" and r.get("trade_mode") == "demo" and bool(r.get("tick"))
        ok &= good
        tick = r.get("tick") or "TIDAK ADA TICK VALID (pasar tutup atau simbol tanpa kuotasi?)"
        print(f"[{'OK ' if good else 'GAGAL'}] {r['id']}: {r['state']} mode={r.get('trade_mode')} {tick} {r.get('detail') or ''}")
        if r.get("trade_mode") == "real":
            print("        ! Akun REAL terdeteksi. Tahap 0/1a hanya untuk akun demo.")
    a, b = specs[0], specs[1]
    print("== Uji negatif: akun A diarahkan ke terminal B ==")
    r = run(replace(a, terminal_path=b.terminal_path))
    good = r["state"] == "IDENTITY_MISMATCH"
    ok &= good
    print(f"[{'OK ' if good else 'GAGAL'}] {a.id} -> terminal {b.id}: {r['state']} {r.get('detail', '')}")
    print("SEMUA LULUS" if ok else "ADA YANG GAGAL")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
