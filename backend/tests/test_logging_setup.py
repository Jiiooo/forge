import logging
import re
from datetime import date

from tradedesk import logging_setup as ls


def test_file_name_and_timestamped_line(tmp_path):
    h = ls.DailyFileHandler(tmp_path / "logs", 14, today=lambda: date(2026, 10, 20))
    h.setFormatter(logging.Formatter(ls.FORMAT))
    lg = logging.getLogger("t.logging")
    lg.setLevel(logging.INFO)
    lg.addHandler(h)
    try:
        lg.info("halo")
    finally:
        lg.removeHandler(h)
        h.close()
    f = tmp_path / "logs" / "server-2026-10-20.log"
    assert f.exists()
    assert re.match(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3} INFO t\.logging: halo", f.read_text(encoding="utf-8"))


def test_prune_only_old_server_logs(tmp_path):
    for d in ("2026-09-01", "2026-10-05", "2026-10-06", "2026-10-20"):
        (tmp_path / f"server-{d}.log").write_text("x")
    (tmp_path / "watchdog.log").write_text("x")
    (tmp_path / "server-bukan-tanggal.log").write_text("x")
    gone = ls.prune_logs(tmp_path, 14, date(2026, 10, 20))
    assert sorted(p.name for p in gone) == ["server-2026-09-01.log", "server-2026-10-05.log"]
    left = {p.name for p in tmp_path.iterdir()}
    assert {"watchdog.log", "server-bukan-tanggal.log", "server-2026-10-06.log", "server-2026-10-20.log"} == left


def test_rollover_switches_file_and_prunes(tmp_path):
    cur = [date(2026, 10, 20)]
    (tmp_path / "server-2026-10-01.log").write_text("x")
    h = ls.DailyFileHandler(tmp_path, 14, today=lambda: cur[0])
    h.setFormatter(logging.Formatter("%(message)s"))
    lg = logging.getLogger("t.rollover")
    lg.setLevel(logging.INFO)
    lg.addHandler(h)
    try:
        lg.info("a")
        cur[0] = date(2026, 10, 21)
        (tmp_path / "server-2026-10-06.log").write_text("x")
        lg.info("b")
    finally:
        lg.removeHandler(h)
        h.close()
    assert (tmp_path / "server-2026-10-20.log").read_text().strip() == "a"
    assert (tmp_path / "server-2026-10-21.log").read_text().strip() == "b"
    assert not (tmp_path / "server-2026-10-06.log").exists()
