import pytest

from tradedesk.auth import FAIL_WINDOW_S, SESSION_S, Auth, LoginError, token_hash
from tradedesk.registry import Registry


class Clock:
    def __init__(self) -> None:
        self.t = 1_800_000_000.0

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def auth(tmp_path):
    clock = Clock()
    a = Auth(Registry(tmp_path / "td.db"), now=clock)
    a.set_password("rahasia-aman")
    return a, clock


def test_password_stored_as_argon2_hash(auth):
    a, _ = auth
    stored = a.registry.get_setting("auth.password_hash")
    assert stored.startswith("$argon2") and "rahasia-aman" not in stored


def test_short_password_rejected(tmp_path):
    with pytest.raises(ValueError):
        Auth(Registry(tmp_path / "x.db")).set_password("pendek")


def test_login_without_password_set(tmp_path):
    with pytest.raises(LoginError) as e:
        Auth(Registry(tmp_path / "x.db")).login("apa", "1.2.3.4")
    assert e.value.status == 503


def test_login_success_creates_hashed_session(auth):
    a, _ = auth
    token = a.login("rahasia-aman", "127.0.0.1")
    assert a.session_valid(token)
    assert a.registry.session_expires(token) is None          # token mentah tidak disimpan
    assert a.registry.session_expires(token_hash(token)) is not None


def test_wrong_password_and_rate_limit(auth):
    a, clock = auth
    for _ in range(5):
        with pytest.raises(LoginError) as e:
            a.login("salah", "10.0.0.5")
        assert e.value.status == 401
    with pytest.raises(LoginError) as e:
        a.login("rahasia-aman", "10.0.0.5")  # password benar pun ditahan
    assert e.value.status == 429
    assert a.login("rahasia-aman", "10.0.0.6")  # IP lain tidak terdampak
    clock.t += FAIL_WINDOW_S + 1
    assert a.login("rahasia-aman", "10.0.0.5")


def test_session_expiry_and_sliding_extension(auth):
    a, clock = auth
    token = a.login("rahasia-aman", "127.0.0.1")
    clock.t += 2 * 24 * 3600
    assert a.session_valid(token)  # dipakai -> diperpanjang
    clock.t += SESSION_S - 3600
    assert a.session_valid(token)
    clock.t += SESSION_S + 1
    assert not a.session_valid(token)
    assert not a.session_valid(None) and not a.session_valid("palsu")


def test_logout_and_password_change_end_sessions(auth):
    a, _ = auth
    t1 = a.login("rahasia-aman", "127.0.0.1")
    a.logout(t1)
    assert not a.session_valid(t1)
    t2 = a.login("rahasia-aman", "127.0.0.1")
    a.set_password("password-baru-123")
    assert not a.session_valid(t2)
