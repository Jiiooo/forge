"""T7B-0: periksa CSV emas indikator MT5 (hanya stdlib, tanpa MT5).

Pakai: python backend/scripts/t7b0_check.py <folder __golden__>

Cek struktur (baris, kolom vs manifest, waktu naik tegas, kolom tidak kosong total
setelah 300 bar pertama) lalu uji kalibrasi SMA/EMA/RSI(14, Close) dari OHLCV
terhadap kolom MT5 pada 1000 bar terakhir. Keluar kode 0 bila semua lulus.
"""
import csv
import gzip
import io
import json
import sys
from pathlib import Path

WARMUP = 300
CAL_BARS = 1000
CAL_LIMIT = 1e-4  # ambang berhenti-dan-lapor dari file tugas (relatif)


def open_text(path: Path):
    if path.suffix == ".gz":
        return io.TextIOWrapper(gzip.open(path, "rb"), encoding="ascii", newline="")
    return open(path, "r", encoding="ascii", newline="")


def find_file(folder: Path, name: str) -> Path | None:
    for cand in (folder / name, folder / (name + ".gz")):
        if cand.exists():
            return cand
    return None


def load(path: Path):
    with open_text(path) as f:
        rd = csv.reader(f)
        header = next(rd)
        cols = {h: [] for h in header}
        for row in rd:
            for h, v in zip(header, row):
                cols[h].append(float(v) if v != "" else None)
            if len(row) != len(header):
                raise ValueError(f"{path.name}: jumlah sel baris {len(cols['time'])} tidak cocok header")
    return header, cols


def sma(x, n):
    out = [None] * len(x)
    s = sum(x[:n])
    out[n - 1] = s / n
    for i in range(n, len(x)):
        s += x[i] - x[i - n]
        out[i] = s / n
    return out


def ema(x, n):
    out = [None] * len(x)
    out[n - 1] = sum(x[:n]) / n
    k = 2.0 / (n + 1)
    for i in range(n, len(x)):
        out[i] = x[i] * k + out[i - 1] * (1 - k)
    return out


def rsi(x, n):
    out = [None] * len(x)
    gains = [max(x[i] - x[i - 1], 0.0) for i in range(1, len(x))]
    losses = [max(x[i - 1] - x[i], 0.0) for i in range(1, len(x))]
    ag = sum(gains[:n]) / n
    al = sum(losses[:n]) / n
    out[n] = 100.0 if al == 0 else 100.0 - 100.0 / (1 + ag / al)
    for i in range(n + 1, len(x)):
        ag = (ag * (n - 1) + gains[i - 1]) / n
        al = (al * (n - 1) + losses[i - 1]) / n
        out[i] = 100.0 if al == 0 else 100.0 - 100.0 / (1 + ag / al)
    return out


def compare(mine, ref):
    ma = mr = 0.0
    for a, b in zip(mine[-CAL_BARS:], ref[-CAL_BARS:]):
        if a is None or b is None:
            raise ValueError("nilai kosong di jendela kalibrasi")
        d = abs(a - b)
        ma = max(ma, d)
        mr = max(mr, d / max(1.0, abs(b)))
    return ma, mr


def main(folder: Path) -> int:
    ok = True
    mf = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    files = mf["files"]
    inds = set()
    print(f"manifest: {len(files)} file, bars={mf['bars']}, build={mf['terminal_build']}")
    for fm in files:
        path = find_file(folder, fm["file"])
        if path is None:
            print(f"GAGAL {fm['file']}: file tidak ada")
            ok = False
            continue
        header, cols = load(path)
        mcols = [c["name"] for c in fm["columns"]]
        base = ["time", "open", "high", "low", "close", "tick_volume", "real_volume", "spread"]
        if header != base + mcols:
            print(f"GAGAL {path.name}: kolom CSV tidak sama dengan manifest")
            ok = False
            continue
        n = len(cols["time"])
        if n != 2000 or fm["rows"] != 2000:
            print(f"GAGAL {path.name}: {n} baris (harus 2000)")
            ok = False
        t = cols["time"]
        if any(t[i] >= t[i + 1] for i in range(n - 1)):
            print(f"GAGAL {path.name}: waktu tidak naik tegas")
            ok = False
        empty_all, partial = [], []
        for c in fm["columns"]:
            inds.add(c["indicator"])
            tail = cols[c["name"]][WARMUP:]
            if c["indicator"] != "FRACTALS" and all(v is None for v in tail):
                empty_all.append(c["name"])
            elif any(v is None for v in tail) and c["indicator"] != "FRACTALS":
                partial.append(c["name"])
        if empty_all:
            print(f"GAGAL {path.name}: kolom kosong total setelah {WARMUP} bar: {empty_all}")
            ok = False
        info = f", sel kosong sebagian di {len(partial)} kolom" if partial else ""
        print(f"ok    {path.name}: {n} baris, {len(mcols)} kolom indikator{info}")
        if partial:
            print("      sebagian kosong:", ", ".join(partial))

        # kalibrasi (set bawaan: MA/RSI periode 14, Close)
        if fm["set"] == "default":
            close = cols["close"]
            tests = [
                ("SMA(14)", sma(close, 14), cols.get("MA_SMA_14_CLOSE_MA")),
                ("EMA(14)", ema(close, 14), cols.get("MA_EMA_14_CLOSE_MA")),
                ("RSI(14)", rsi(close, 14), cols.get("RSI_14_CLOSE_RSI")),
            ]
            for label, mine, ref in tests:
                if ref is None:
                    print(f"GAGAL {path.name}: kolom acuan {label} tidak ada")
                    ok = False
                    continue
                ma, mr = compare(mine, ref)
                flag = "ok" if mr <= CAL_LIMIT else "GAGAL"
                if flag == "GAGAL":
                    ok = False
                print(f"  kalibrasi {label}: max|d|={ma:.3e}  max|d|/max(1,|v|)={mr:.3e}  {flag}")
    names_ok = len({i for i in inds if not i.startswith("MA_")}) + (1 if any(i.startswith("MA_") for i in inds) else 0)
    print(f"indikator unik (MA dihitung 1): {names_ok} (target 38)")
    if names_ok != 38:
        ok = False
    print("LULUS" if ok else "GAGAL")
    return 0 if ok else 1


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(Path(sys.argv[1])))
