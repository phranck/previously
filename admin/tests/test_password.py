"""Who may change something.

The tests that matter here are the negative ones. A password that accepts the
right value is easy; what has to hold is that it accepts nothing else, that a
machine with no password refuses rather than waves things through, and that a
source getting it wrong over and over is stopped.
"""

import errno
import os
import pathlib
import stat
import threading

import pytest

from previously.password import (
    LARGEST, SMALLEST, Attempts, Password, Sessions, acceptable,
)


@pytest.fixture
def secret(tmp_path):
    """A password nobody has set yet, at a path of this test's own."""
    return Password(tmp_path / "password")


# -- the secret itself ----------------------------------------------------


def test_a_fresh_machine_is_unclaimed(secret):
    """Which is what lets the first browser set a password without fetching
    anything from the Pi."""
    assert secret.claimed is False
    assert secret.matches("anything at all") is False


def test_what_was_set_is_what_matches(secret):
    assert secret.set("a good password") is True

    assert secret.claimed is True
    assert secret.matches("a good password") is True


def test_nothing_else_matches(secret):
    secret.set("a good password")

    assert secret.matches("") is False
    assert secret.matches(None) is False
    assert secret.matches("a good passwore") is False
    # A prefix of the real one, which a comparison that stopped early would
    # treat as closer than a wrong one of the same length.
    assert secret.matches("a good passwor") is False
    assert secret.matches("a good passwords") is False


def test_the_password_itself_is_not_on_disk(tmp_path, secret):
    """What is kept is a hash, so somebody who reads the file has the work of
    guessing rather than the password."""
    secret.set("a good password")

    kept = (tmp_path / "password").read_text()

    assert "a good password" not in kept
    assert kept.startswith("scrypt$")


def test_the_file_is_not_readable_by_everybody(tmp_path, secret):
    secret.set("a good password")

    mode = stat.S_IMODE((tmp_path / "password").stat().st_mode)
    assert mode == 0o640
    assert not mode & stat.S_IROTH


def test_a_new_password_replaces_the_old_one(secret):
    secret.set("the first one")
    secret.set("the second one")

    assert secret.matches("the first one") is False
    assert secret.matches("the second one") is True


def test_two_machines_with_the_same_password_keep_different_hashes(tmp_path):
    """A salt each, so one table of hashes cannot be tried against both."""
    one = Password(tmp_path / "one")
    other = Password(tmp_path / "other")

    one.set("a good password")
    other.set("a good password")

    assert (tmp_path / "one").read_text() != (tmp_path / "other").read_text()


@pytest.mark.parametrize("value", [
    "",
    "short",
    "x" * (SMALLEST - 1),
    "x" * (LARGEST + 1),
    None,
    12345678,
])
def test_a_password_that_is_not_one_is_refused(secret, value):
    """The ceiling matters as much as the floor: without it a body could ask
    this machine to hash a megabyte."""
    assert acceptable(value) is False
    assert secret.set(value) is False
    assert secret.claimed is False


class BrokenFile:
    """A file whose write or flush fails after the live file was opened."""

    def __init__(self, operation):
        self.operation = operation

    def __enter__(self):
        return self

    def __exit__(self, *unused):
        return False

    def write(self, text):
        if self.operation == "write":
            raise OSError("injected write failure")
        return len(text)

    def flush(self):
        if self.operation == "flush":
            raise OSError("injected flush failure")

    def fileno(self):
        return 0


@pytest.mark.parametrize("operation", ["write", "flush"])
def test_a_failed_write_or_flush_preserves_the_previous_hash(secret, monkeypatch, operation):
    secret.set("the first one")
    before = secret.path.read_bytes()
    monkeypatch.setattr(os, "fdopen", lambda *args, **kwargs: BrokenFile(operation))

    with pytest.raises(OSError):
        secret.set("the second one")

    assert secret.path.read_bytes() == before
    assert secret.matches("the first one") is True
    assert list(secret.path.parent.iterdir()) == [secret.path]


def test_a_failed_file_sync_preserves_the_previous_hash(secret, monkeypatch):
    secret.set("the first one")
    before = secret.path.read_bytes()
    monkeypatch.setattr(
        os, "fsync",
        lambda descriptor: (_ for _ in ()).throw(OSError("injected sync failure")),
    )

    with pytest.raises(OSError):
        secret.set("the second one")

    assert secret.path.read_bytes() == before
    assert secret.matches("the first one") is True
    assert list(secret.path.parent.iterdir()) == [secret.path]


def test_a_failed_replacement_preserves_the_previous_hash(secret, monkeypatch):
    secret.set("the first one")
    before = secret.path.read_bytes()
    monkeypatch.setattr(
        os, "replace",
        lambda source, target: (_ for _ in ()).throw(OSError("injected rename failure")),
    )

    with pytest.raises(OSError):
        secret.set("the second one")

    assert secret.path.read_bytes() == before
    assert secret.matches("the first one") is True
    assert list(secret.path.parent.iterdir()) == [secret.path]


@pytest.mark.parametrize("content", ["", "not a hash"])
def test_an_empty_or_malformed_file_is_claimed_but_never_matches(tmp_path, content):
    (tmp_path / "password").write_text(content)
    secret = Password(tmp_path / "password")

    assert secret.claimed is True
    assert secret.matches("anything at all") is False


def refused(method, path):
    """@param method - The `pathlib.Path` method to stand in for.
    @param path - The one path the system refuses.
    @returns callable - `method`, raising PermissionError for `path` as a file
      the service may not read does, and unchanged for every other path."""
    def refuse(self, *args, **kwargs):
        if self == path:
            raise PermissionError(errno.EACCES, os.strerror(errno.EACCES), str(path))
        return method(self, *args, **kwargs)
    return refuse


def test_an_unreadable_file_is_claimed_but_never_matches(secret, monkeypatch):
    """The refusal is put in place rather than made with a mode, because a mode
    refuses nothing to root, which the CI's container runs the tests as."""
    secret.set("the first one")
    for name in ("stat", "read_text"):
        monkeypatch.setattr(pathlib.Path, name, refused(getattr(pathlib.Path, name), secret.path))

    assert secret.claimed is True
    assert secret.matches("the first one") is False


class PausingFile:
    """A file that pauses before writing so a reader can observe the live path."""

    def __init__(self, handle, opened, resume):
        self.handle = handle
        self.opened = opened
        self.resume = resume

    def __enter__(self):
        return self

    def __exit__(self, *unused):
        return self.handle.__exit__(*unused)

    def write(self, text):
        self.opened.set()
        assert self.resume.wait(5)
        return self.handle.write(text)

    def flush(self):
        self.handle.flush()

    def fileno(self):
        return self.handle.fileno()


def test_a_concurrent_reader_sees_the_old_or_new_complete_hash(secret, monkeypatch):
    secret.set("the first one")
    before = secret.path.read_bytes()
    opened = threading.Event()
    resume = threading.Event()
    original = os.fdopen
    monkeypatch.setattr(
        os, "fdopen",
        lambda *args, **kwargs: PausingFile(original(*args, **kwargs), opened, resume),
    )
    writer = threading.Thread(target=lambda: secret.set("the second one"))
    writer.start()
    try:
        assert opened.wait(5)
        assert secret.path.read_bytes() == before
    finally:
        resume.set()
    writer.join(5)

    assert not writer.is_alive()
    assert secret.matches("the second one") is True


def test_a_file_written_by_something_else_matches_nothing(tmp_path):
    """Rather than raising at the one moment somebody is trying to get in."""
    (tmp_path / "password").write_text("whatever somebody put here")

    assert Password(tmp_path / "password").matches("whatever somebody put here") is False


def test_removing_the_file_unclaims_the_machine_at_once(tmp_path, secret):
    """The whole of the recovery path, and it must not need a restart: the file
    is read on every check rather than held from the start."""
    secret.set("a good password")

    (tmp_path / "password").unlink()

    assert secret.claimed is False
    assert secret.matches("a good password") is False


# -- who is signed in -----------------------------------------------------


def test_a_session_that_was_opened_is_held():
    sessions = Sessions()

    identifier = sessions.open()

    assert sessions.holds(identifier) is True


def test_nothing_else_is_held():
    sessions = Sessions()
    sessions.open()

    assert sessions.holds("not a session") is False
    assert sessions.holds("") is False
    assert sessions.holds(None) is False


def test_two_sessions_differ():
    sessions = Sessions()
    assert sessions.open() != sessions.open()


def test_a_session_that_has_run_out_is_not_held():
    sessions = Sessions(lasting=-1)

    assert sessions.holds(sessions.open()) is False


def test_a_session_can_be_ended():
    sessions = Sessions()
    identifier = sessions.open()

    sessions.forget(identifier)

    assert sessions.holds(identifier) is False


def test_a_new_password_ends_every_session():
    """So a password somebody should not have can be taken back."""
    sessions = Sessions()
    one, other = sessions.open(), sessions.open()

    sessions.forget_them_all()

    assert sessions.holds(one) is False
    assert sessions.holds(other) is False


# -- how often a guess may be made ----------------------------------------


def test_a_source_is_refused_after_too_many_wrong_answers():
    attempts = Attempts(allowed=3, window=300)

    for _ in range(3):
        assert attempts.too_many("10.0.0.23") is False
        attempts.wrong("10.0.0.23")

    assert attempts.too_many("10.0.0.23") is True


def test_one_source_guessing_does_not_refuse_another():
    attempts = Attempts(allowed=1, window=300)

    attempts.wrong("10.0.0.23")

    assert attempts.too_many("10.0.0.23") is True
    assert attempts.too_many("10.0.0.24") is False


def test_a_right_answer_forgets_what_came_before_it():
    attempts = Attempts(allowed=2, window=300)
    attempts.wrong("10.0.0.23")

    attempts.forget("10.0.0.23")
    attempts.wrong("10.0.0.23")

    assert attempts.too_many("10.0.0.23") is False


def test_wrong_answers_are_forgotten_once_the_window_has_passed():
    """Or one bad evening would lock a machine out for good."""
    attempts = Attempts(allowed=1, window=-1)

    attempts.wrong("10.0.0.23")

    assert attempts.too_many("10.0.0.23") is False


class Clock:
    """A monotonic clock a test advances explicitly."""

    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now


def test_expired_sessions_are_swept_without_being_looked_up():
    clock = Clock()
    sessions = Sessions(lasting=10, clock=clock)
    expired = sessions.open()
    clock.now = 5
    active = sessions.open()

    clock.now = 10
    assert sessions.holds(active) is True

    assert expired not in sessions.open_until
    assert sessions.holds(expired) is False
    assert len(sessions.open_until) == 1


def test_expiry_happens_before_the_session_limit_evicts_anybody():
    clock = Clock()
    sessions = Sessions(lasting=10, clock=clock, limit=2)
    expired = sessions.open()
    clock.now = 5
    active = sessions.open()
    clock.now = 10

    newest = sessions.open()

    assert sessions.holds(expired) is False
    assert sessions.holds(active) is True
    assert sessions.holds(newest) is True
    assert len(sessions.open_until) == 2


def test_the_full_session_limit_signs_out_the_oldest_live_session():
    sessions = Sessions(limit=2)
    oldest = sessions.open()
    active = sessions.open()

    newest = sessions.open()

    assert sessions.holds(oldest) is False
    assert sessions.holds(active) is True
    assert sessions.holds(newest) is True
    assert len(sessions.open_until) == 2


def test_session_tables_stay_bounded_under_concurrent_use():
    sessions = Sessions(limit=4)

    def use_them():
        for _ in range(50):
            identifier = sessions.open()
            sessions.holds(identifier)
            if len(identifier) % 2:
                sessions.forget(identifier)

    threads = [threading.Thread(target=use_them) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(5)
        assert not thread.is_alive()

    assert len(sessions.open_until) <= 4


def test_idle_attempt_sources_are_removed_globally():
    clock = Clock()
    attempts = Attempts(allowed=2, window=10, clock=clock)
    attempts.wrong("10.0.0.23")
    clock.now = 2
    attempts.wrong("10.0.0.24")

    clock.now = 12
    assert attempts.too_many("10.0.0.25") is False

    assert attempts.wrong_at == {}


def test_a_full_attempt_table_refuses_a_new_source_without_evicting_limits():
    clock = Clock()
    attempts = Attempts(allowed=2, window=10, clock=clock, limit=2)
    attempts.wrong("10.0.0.23")
    attempts.wrong("10.0.0.24")

    assert attempts.too_many("10.0.0.25") is True
    attempts.wrong("10.0.0.25")
    assert set(attempts.wrong_at) == {"10.0.0.23", "10.0.0.24"}
    assert attempts.too_many("10.0.0.23") is False
    attempts.wrong("10.0.0.23")
    assert attempts.too_many("10.0.0.23") is True

    clock.now = 11
    assert attempts.too_many("10.0.0.25") is False
    assert attempts.wrong_at == {}
    attempts.wrong("10.0.0.25")
    assert attempts.too_many("10.0.0.25") is False


def test_attempt_tables_stay_bounded_under_concurrent_use():
    attempts = Attempts(limit=4)

    def use_them(number):
        for _ in range(50):
            source = "10.0.0.%d" % (number % 8)
            attempts.too_many(source)
            attempts.wrong(source)

    threads = [threading.Thread(target=use_them, args=(number,)) for number in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(5)
        assert not thread.is_alive()

    assert len(attempts.wrong_at) <= 4
