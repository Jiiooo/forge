import pytest

from tradedesk.config import BindError, Settings


def test_loopback_always_allowed():
    Settings(host="127.0.0.1").check_bind(has_password=False)
    Settings(host="localhost").check_bind(has_password=False)


@pytest.mark.parametrize("host", ["192.168.1.20", "10.0.0.7", "172.16.4.2"])
def test_bind_rejects_lan(host):
    with pytest.raises(BindError, match="Tailscale"):
        Settings(host=host, allow_remote=True).check_bind(has_password=True)


def test_bind_rejects_unspecified_and_hostname():
    with pytest.raises(BindError, match="0.0.0.0"):
        Settings(host="0.0.0.0", allow_remote=True).check_bind(has_password=True)
    with pytest.raises(BindError, match="nama host"):
        Settings(host="pc-saya", allow_remote=True).check_bind(has_password=True)


def test_bind_accepts_tailscale_only_with_password_and_flag():
    with pytest.raises(BindError, match="password"):
        Settings(host="100.101.102.103", allow_remote=True).check_bind(has_password=False)
    with pytest.raises(BindError, match="ALLOW_REMOTE"):
        Settings(host="100.101.102.103", allow_remote=False).check_bind(has_password=True)
    Settings(host="100.101.102.103", allow_remote=True).check_bind(has_password=True)


def test_allowed_origins_include_bind_public_and_dev():
    s = Settings(host="100.101.102.103", port=8000, public_origins=("http://pc-saya:8000",))
    assert s.allowed_origins[0] == "http://100.101.102.103:8000"
    assert "http://pc-saya:8000" in s.allowed_origins
    assert "http://127.0.0.1:5173" in s.allowed_origins
    assert "*" not in s.allowed_origins
