import os
import subprocess
from types import SimpleNamespace

import pytest

from tradedesk import terminals
from tradedesk.terminals import TerminalError, UnsafeDeleteError


def make_template(root, login="", server="", accounts_dat=False, utf16=True):
    t = root / "_template"
    (t / "Config").mkdir(parents=True)
    (t / "terminal64.exe").write_bytes(b"MZ")
    text = f"[Common]\r\nLogin={login}\r\nServer={server}\r\n"
    (t / "Config" / "common.ini").write_bytes(text.encode("utf-16") if utf16 else text.encode())
    (t / "MQL5").mkdir()
    (t / "MQL5" / "a.txt").write_text("x")
    if accounts_dat:
        (t / "Config" / "accounts.dat").write_bytes(b"secret")
    return t


def make_terminal(root, name="acc-1"):
    d = root / name
    d.mkdir()
    (d / "terminal64.exe").write_bytes(b"MZ")
    (d / "data.txt").write_text("x")
    return d


def no_procs(_):
    return []


# ---------- validate_new_id ----------
@pytest.mark.parametrize("good", ["abc", "exness-demo-3", "a" * 32, "9ab"])
def test_valid_ids(good):
    terminals.validate_new_id(good)


@pytest.mark.parametrize("bad", ["", "ab", "a" * 33, "-abc", "ABC", "a b c", "a_b", "../x", "a/b", "_template", "ab.c"])
def test_invalid_ids(bad):
    with pytest.raises(TerminalError):
        terminals.validate_new_id(bad)


# ---------- template_problems ----------
def test_template_clean(tmp_path):
    assert terminals.template_problems(make_template(tmp_path)) == []


def test_template_with_accounts_dat(tmp_path):
    assert any("accounts.dat" in p for p in terminals.template_problems(make_template(tmp_path, accounts_dat=True)))


def test_template_with_login_utf16_and_utf8(tmp_path):
    t = make_template(tmp_path, login="12345", server="X-Server")
    probs = terminals.template_problems(t)
    assert any("Login" in p for p in probs) and any("Server" in p for p in probs)
    (t / "Config" / "common.ini").write_bytes(b"[Common]\r\nLogin=777\r\nServer=\r\n")
    assert any("Login" in p for p in terminals.template_problems(t))


def test_template_missing_exe(tmp_path):
    t = make_template(tmp_path)
    (t / "terminal64.exe").unlink()
    assert any("terminal64.exe" in p for p in terminals.template_problems(t))


# ---------- copy_template ----------
def test_copy_template_success(tmp_path):
    make_template(tmp_path)
    exe = terminals.copy_template(tmp_path, "acc-1", min_free_bytes=0)
    assert exe == (tmp_path / "acc-1" / "terminal64.exe").resolve()
    assert (tmp_path / "acc-1" / "MQL5" / "a.txt").exists()
    assert not (tmp_path / ".acc-1.partial").exists()


def test_copy_template_dest_exists(tmp_path):
    make_template(tmp_path)
    (tmp_path / "acc-1").mkdir()
    with pytest.raises(TerminalError):
        terminals.copy_template(tmp_path, "acc-1", min_free_bytes=0)


def test_copy_template_not_clean(tmp_path):
    make_template(tmp_path, accounts_dat=True)
    with pytest.raises(TerminalError):
        terminals.copy_template(tmp_path, "acc-1", min_free_bytes=0)
    assert not (tmp_path / "acc-1").exists()


def test_copy_template_low_disk(tmp_path):
    make_template(tmp_path)
    with pytest.raises(TerminalError, match="disk"):
        terminals.copy_template(tmp_path, "acc-1", disk_usage=lambda p: SimpleNamespace(free=1024))
    assert not (tmp_path / "acc-1").exists()


def test_copy_template_failure_removes_partial(tmp_path, monkeypatch):
    make_template(tmp_path)

    def boom(src, dst, *a, **k):
        os.makedirs(dst)
        (tmp_path / ".acc-1.partial" / "half.txt").write_text("x")
        raise OSError("disk penuh")

    monkeypatch.setattr(terminals.shutil, "copytree", boom)
    with pytest.raises(OSError):
        terminals.copy_template(tmp_path, "acc-1", min_free_bytes=0)
    assert not (tmp_path / ".acc-1.partial").exists()
    assert not (tmp_path / "acc-1").exists()


def test_copy_template_invalid_id(tmp_path):
    make_template(tmp_path)
    with pytest.raises(TerminalError):
        terminals.copy_template(tmp_path, "../evil", min_free_bytes=0)


# ---------- delete_terminal_folder ----------
def test_delete_success(tmp_path):
    d = make_terminal(tmp_path)
    terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [], find=no_procs)
    assert not d.exists()


def test_delete_rejects_outside_root(tmp_path):
    root = tmp_path / "root"
    root.mkdir()
    d = make_terminal(tmp_path, "elsewhere")
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(root, d / "terminal64.exe", [], find=no_procs)
    assert d.exists()


def test_delete_rejects_dotdot(tmp_path):
    root = tmp_path / "root"
    root.mkdir()
    d = make_terminal(root, "acc-1")
    other = make_terminal(tmp_path, "outside")
    sneaky = root / "acc-1" / ".." / ".." / "outside" / "terminal64.exe"
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(root, sneaky, [], find=no_procs)
    assert other.exists() and d.exists()


def test_delete_rejects_root_itself(tmp_path):
    (tmp_path / "terminal64.exe").write_bytes(b"MZ")
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, tmp_path / "terminal64.exe", [], find=no_procs)
    assert (tmp_path / "terminal64.exe").exists()


def test_delete_case_difference_is_still_inside_check(tmp_path):
    d = make_terminal(tmp_path)
    upper_root = str(tmp_path).upper()
    terminals.delete_terminal_folder(upper_root, d / "terminal64.exe", [], find=no_procs)
    assert not d.exists()


def test_delete_case_difference_active_path_blocks(tmp_path):
    d = make_terminal(tmp_path)
    active = str(d / "TERMINAL64.EXE").upper()
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [active], find=no_procs)
    assert d.exists()


def test_delete_rejects_template_and_dot_folders(tmp_path):
    t = make_template(tmp_path)
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, t / "terminal64.exe", [], find=no_procs)
    h = make_terminal(tmp_path, ".hidden")
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, h / "terminal64.exe", [], find=no_procs)
    assert t.exists() and h.exists()


def test_delete_rejects_folder_without_exe(tmp_path):
    d = tmp_path / "acc-1"
    d.mkdir()
    (d / "data.txt").write_text("x")
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [], find=no_procs)
    assert (d / "data.txt").exists()


def mklink_junction(link, target):
    r = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], capture_output=True, text=True)
    if r.returncode != 0:
        pytest.skip(f"mklink tidak tersedia: {r.stderr or r.stdout}")


def test_delete_rejects_folder_that_is_junction(tmp_path):
    real = make_terminal(tmp_path, "real-1")
    link = tmp_path / "linked-1"
    mklink_junction(link, real)
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, link / "terminal64.exe", [], find=no_procs)
    assert (real / "data.txt").exists()


def test_delete_rejects_active_path_inside(tmp_path):
    d = make_terminal(tmp_path)
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [str(d / "terminal64.exe")], find=no_procs)
    assert d.exists()


def test_delete_active_path_elsewhere_is_fine(tmp_path):
    d = make_terminal(tmp_path)
    other = make_terminal(tmp_path, "acc-2")
    terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [str(other / "terminal64.exe")], find=no_procs)
    assert not d.exists() and other.exists()


def test_delete_rejects_running_terminal(tmp_path):
    d = make_terminal(tmp_path)
    with pytest.raises(UnsafeDeleteError):
        terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [], find=lambda p: [object()])
    assert d.exists()


def test_delete_does_not_follow_inner_junction(tmp_path):
    d = make_terminal(tmp_path)
    precious = tmp_path / "precious"
    precious.mkdir()
    (precious / "keep.txt").write_text("jangan hapus")
    mklink_junction(d / "link", precious)
    terminals.delete_terminal_folder(tmp_path, d / "terminal64.exe", [], find=no_procs)
    assert not d.exists()
    assert (precious / "keep.txt").read_text() == "jangan hapus"


# ---------- close_terminal ----------
class FakeProc:
    def __init__(self, pid, dies_on_taskkill):
        self.pid, self.alive, self.dies, self.killed = pid, True, dies_on_taskkill, False

    def is_running(self):
        return self.alive

    def kill(self):
        self.killed = True
        self.alive = False


def run_close(procs):
    t = [0.0]
    calls = []

    def run(cmd, **k):
        calls.append(cmd)
        pid = int(cmd[2])
        for p in procs:
            if p.pid == pid and p.dies:
                p.alive = False

    def sleep(s):
        t[0] += s

    ok = terminals.close_terminal("x", grace_s=2, find=lambda p: procs, run=run, now=lambda: t[0], sleep=sleep)
    return ok, calls


def test_close_graceful():
    p = FakeProc(11, True)
    ok, calls = run_close([p])
    assert ok and not p.killed and calls == [["taskkill", "/PID", "11"]]


def test_close_falls_back_to_kill():
    p = FakeProc(12, False)
    ok, calls = run_close([p])
    assert ok and p.killed and "/F" not in calls[0]
