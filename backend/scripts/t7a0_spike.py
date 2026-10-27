"""Spike T7A-0: initialize terminal salinan + tunggu login pengguna, baca account_info.

Tanpa fungsi order. Tidak mencetak password. Jalankan dengan venv backend:
  python scripts/t7a0_spike.py --path D:\\MT5\\t7a0-spike\\terminal64.exe --wait-min 15
  python scripts/t7a0_spike.py --path ... --no-wait
"""
import argparse
import os
import time

import MetaTrader5 as mt5
import psutil

MODES = {0: "demo", 1: "contest", 2: "real"}


def terminal_procs(path: str):
    want = os.path.normcase(os.path.abspath(path))
    out = []
    for p in psutil.process_iter(["name", "exe", "memory_info"]):
        try:
            if p.info["exe"] and os.path.normcase(os.path.abspath(p.info["exe"])) == want:
                out.append(p)
        except (psutil.Error, OSError):
            pass
    return out


def ram_mb(path: str):
    return round(sum(p.info["memory_info"].rss for p in terminal_procs(path)) / 1048576, 1)


def print_info(a):
    mode = MODES.get(a.trade_mode, "?")
    print(f"login={a.login} server={a.server} company={a.company} name={a.name} "
          f"trade_mode={a.trade_mode} ({mode}) currency={a.currency}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--path", required=True)
    ap.add_argument("--wait-min", type=float, default=15)
    ap.add_argument("--no-wait", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    ok = mt5.initialize(path=args.path, portable=True, timeout=60000)
    print(f"initialize={ok} dalam {time.time() - t0:.1f}s last_error={mt5.last_error()}")
    if not ok:
        return 1
    print(f"RAM terminal64 (path ini): {ram_mb(args.path)} MB, proses={len(terminal_procs(args.path))}")

    a = mt5.account_info()
    if args.no_wait:
        print("account_info:", "None" if a is None else "terisi")
        if a is not None:
            print_info(a)
    else:
        t1 = time.time()
        deadline = t1 + args.wait_min * 60
        while a is None and time.time() < deadline:
            time.sleep(2)
            a = mt5.account_info()
        waited = time.time() - t1
        if a is None:
            print(f"account_info tetap None setelah {waited:.0f}s; last_error={mt5.last_error()}")
        else:
            print(f"account_info None selama {waited:.1f}s, lalu terisi")
            print_info(a)
            print(f"RAM terminal64 (path ini): {ram_mb(args.path)} MB")
    mt5.shutdown()
    time.sleep(3)
    print(f"setelah shutdown: proses terminal ini masih hidup = {bool(terminal_procs(args.path))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
