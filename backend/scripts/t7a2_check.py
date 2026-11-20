"""Uji nyata T7A-2 (a-e). Hanya menyentuh folder t7a2-check buatan skrip ini; t7a0-spike hanya ditutup, tidak dihapus.

Jalankan: backend/.venv/Scripts/python backend/scripts/t7a2_check.py  (TRADEDESK_TERMINALS_DIR bawaan D:\\MT5)
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tradedesk import probe, terminals  # noqa: E402
from tradedesk.config import Settings  # noqa: E402
from tradedesk.mt5gw import RealGateway  # noqa: E402

ROOT = Settings().terminals_dir or Path(r"D:\MT5")
NEW_ID = "t7a2-check"
SPIKE = ROOT / "t7a0-spike" / "terminal64.exe"
EXPECT_SPIKE_LOGIN = 10000003


def health(tag):
    try:
        with urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=5) as r:
            print(f"[e] health {tag}: {r.read().decode()}")
    except Exception as e:
        print(f"[e] health {tag}: GAGAL {e}")


def run_probe(path, wait_s, init_timeout_ms, cancel_after=None):
    gw = RealGateway()
    t0 = time.monotonic()

    def alive(p):
        return bool(terminals.find_processes(p))

    def launch(p):
        import subprocess
        subprocess.Popen([p, "/portable"], cwd=str(Path(p).parent))
        print(f"    terminal dinyalakan t={time.monotonic() - t0:.1f}s")

    core = probe.ProbeCore(str(path), gw, launch, alive, wait_s=wait_s, init_timeout_ms=init_timeout_ms,
                           poll_cancel=(lambda: time.monotonic() - t0 >= cancel_after) if cancel_after else None)
    ev = core.run()
    print(f"    hasil {ev.status} setelah {time.monotonic() - t0:.1f}s, percobaan={ev.attempts}")
    for n, dur, code in core.attempt_log:
        print(f"      percobaan {n}: {dur:.1f}s kode={code}")
    return ev


def main():
    health("sebelum")
    print(f"[a] template_problems(_template) = {terminals.template_problems(ROOT / '_template')}")
    t = time.monotonic()
    exe = terminals.copy_template(ROOT, NEW_ID)
    print(f"[a] copy_template -> {exe} dalam {time.monotonic() - t:.2f}s")

    print("[b] probe pada terminal belum login, init_timeout 5000 ms, ±60 dtk lalu cancel")
    run_probe(exe, wait_s=900, init_timeout_ms=5000, cancel_after=60)

    print("[c] close_terminal + delete_terminal_folder")
    accounts = json.loads((Path(__file__).resolve().parents[1] / "accounts.json").read_text(encoding="utf-8"))
    active = [a["terminal_path"] for a in accounts]
    t = time.monotonic()
    procs = terminals.find_processes(exe)
    print(f"    proses terminal hidup: {len(procs)}")
    ok = terminals.close_terminal(exe, grace_s=5)
    print(f"    close_terminal -> {ok} dalam {time.monotonic() - t:.1f}s")
    terminals.delete_terminal_folder(ROOT, exe, active)
    print(f"    folder ada setelah hapus: {exe.parent.exists()}")

    print("[d] probe pada t7a0-spike (sudah login)")
    ev = run_probe(SPIKE, wait_s=120, init_timeout_ms=5000)
    print(f"    identitas: {ev.identity}")
    if not ev.identity or ev.identity["login"] != EXPECT_SPIKE_LOGIN or ev.identity["trade_mode"] != "demo":
        print("    BERHENTI: identitas tidak sesuai harapan")
    print(f"    close_terminal spike -> {terminals.close_terminal(SPIKE)}")
    health("sesudah")


if __name__ == "__main__":
    main()
