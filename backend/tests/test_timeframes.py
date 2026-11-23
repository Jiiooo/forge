"""T17-1: satu sumber daftar TF + tidak ada literal daftar TF di luar modul timeframes."""
import json
import re
from pathlib import Path

from forge import timeframes as T
from forge.protocol import TIMEFRAMES as P_TFS
from forge.bar_history import TF_MS as B_MS

ROOT = Path(__file__).resolve().parents[2]
OFFICIAL = ["M1", "M2", "M3", "M4", "M5", "M6", "M10", "M12", "M15", "M20", "M30",
            "H1", "H2", "H3", "H4", "H6", "H8", "H12", "D1", "W1", "MN1"]


def test_21_tf_resmi_urut_dan_turunan_sama():
    assert list(T.TIMEFRAMES) == OFFICIAL
    assert P_TFS == T.TIMEFRAMES and B_MS is T.TF_MS


def test_durasi_dan_validasi():
    assert T.tf_ms("M2") == 120_000 and T.tf_ms("H12") == 43_200_000 and T.tf_ms("W1") == 604_800_000
    assert T.is_valid("H6") and not T.is_valid("M7") and not T.is_valid(None) and not T.is_valid(5)
    rows = json.loads((ROOT / "shared" / "timeframes.json").read_text(encoding="utf-8"))["timeframes"]
    assert [r["name"] for r in rows] == OFFICIAL
    assert next(r for r in rows if r["name"] == "MN1")["calendar"] is True
    assert {r["group"] for r in rows} == {"Menit", "Jam", "Hari"}


def test_tanpa_literal_daftar_tf_di_luar_modul():
    pat = re.compile(r"""['"]M1['"]\s*,\s*['"]M5['"]""")
    bad = []
    for base in (ROOT / "backend" / "forge", ROOT / "frontend" / "src"):
        for f in base.rglob("*"):
            if f.suffix not in {".py", ".ts", ".tsx"} or ".test." in f.name or f.name.startswith("test_"):
                continue
            if pat.search(f.read_text(encoding="utf-8", errors="ignore")):
                bad.append(str(f.relative_to(ROOT)))
    assert not bad, bad
