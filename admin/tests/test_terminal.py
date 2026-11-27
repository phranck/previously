"""A shell on a pseudo terminal, and the two directions it is pumped in.

The session is tested against a real shell, because what is worth knowing is
whether a person typing gets an answer and whether what they left behind is
gone afterwards, and neither of those can be faked.

The pumping is tested without one, because what is worth knowing there is what
happens when a side goes away, and arranging that is easier with something
that can be told to.
"""

import json
import os
import pathlib
import select
import signal
import subprocess
import sys
import textwrap
import threading
import time
import warnings
from types import SimpleNamespace

import pytest

import previously.__main__ as entrypoint
from previously import terminal, websocket

#: A shell that is on every machine this runs on, and which says little.
SHELL = "/bin/sh"

#: How long to wait for the shell to answer before calling it broken. It
#: answers in milliseconds; this is the difference between slow and gone.
PATIENCE = 10

#: The admin folder, from which a fresh interpreter imports `previously`.
ADMIN = pathlib.Path(__file__).resolve().parent.parent


def in_a_fresh_interpreter(program):
    """Runs a program in a Python of its own, which has one thread when it forks.

    @param program - Python source that imports `previously` itself, prints
      what the test reads, and fails by raising.
    @returns subprocess.CompletedProcess, with stdout and stderr as text.

    A test that ends a terminal helper needs a helper of its own, and forking
    one here would fork the test process, which has threads by then. The
    program runs in a session of its own, so a signal it sends to its process
    group reaches neither pytest nor what started it.
    """
    return subprocess.run([sys.executable, "-c", textwrap.dedent(program)],
                          cwd=ADMIN, capture_output=True, text=True, timeout=3 * PATIENCE,
                          check=False, start_new_session=True)


def says(session, until, patience=PATIENCE):
    """Reads until the shell has said something, or until it is too late.

    @param session - A Session.
    @param until - The bytes being waited for.
    @param patience - Seconds.
    @returns bytes, everything read so far.

    Asked whether there is anything before reading, because a read on a
    terminal blocks until there is. A shell that says nothing would otherwise
    hold this in its first read and the deadline below would never be looked
    at again: measured in CI, where the suite sat in one test for ten minutes
    with a patience of ten seconds.
    """
    heard = b""
    deadline = time.monotonic() + patience
    while time.monotonic() < deadline:
        if select.select([session.descriptor], [], [], 0.05)[0]:
            heard += session.read()
            if until in heard:
                return heard
    return heard


def has_gone(session, patience=PATIENCE):
    """Waits for the helper to reap the shell.

    @returns bool, whether it had gone in time.

    The shell is the helper's child, not the server's, so signal zero rather
    than waitpid answers whether it still exists. Polling leaves the actual
    exit and reaping time to the operating system.
    """
    deadline = time.monotonic() + patience
    while time.monotonic() < deadline:
        try:
            os.kill(session.pid, 0)
        except OSError:
            return True
        time.sleep(0.02)
    return False


@pytest.fixture
def session(terminal_helper):
    """A shell from the run's terminal helper, ended whatever the test does."""
    made = terminal.Session(shell=SHELL, environment={"PS1": "$ ", "PATH": os.environ["PATH"]},
                            helper=terminal_helper)
    yield made
    made.close()


# -- a real shell ---------------------------------------------------------


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_what_is_typed_is_answered(session):
    session.write(b"echo hallo-vom-pi\n")

    assert b"hallo-vom-pi" in says(session, b"hallo-vom-pi")


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_the_shell_is_this_user_and_not_root(session):
    """The service runs as the emulator's owner and the shell is forked from
    it, so it is that user and nothing else. Worth a test rather than a
    comment, because the day it is not is the day it matters."""
    mine = str(os.getuid()).encode()
    session.write(b"id -u\n")

    # Past the echo of the line itself, which arrives first and holds no
    # answer, to what the shell says back. What is between the two is the
    # shell's own: measured in CI it answers `id -u\r\n$ 1001\r\n$ `, with
    # the prompt ahead of the number, and on a Mac it answers without one.
    heard = says(session, mine)
    answer = heard.split(b"\r\n", 1)[-1]
    assert mine in answer, heard


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_the_shell_is_told_how_large_the_window_is(session):
    """Without this a shell believes it is 24 by 80 whatever the window does,
    and anything that draws itself is drawn in the wrong place."""
    session.resize(40, 100)
    session.write(b"stty size\n")

    assert b"40 100" in says(session, b"40 100")


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_nothing_is_left_running_when_the_session_ends(terminal_helper):
    """What a browser closing must not leave behind."""
    made = terminal.Session(shell=SHELL, environment={"PATH": os.environ["PATH"]},
                            helper=terminal_helper)
    pid = made.pid

    made.close()

    with pytest.raises(OSError):
        # Signal zero asks whether it is there at all, and it is not.
        for _ in range(200):
            os.kill(pid, 0)
            time.sleep(0.01)


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_a_shell_that_has_gone_says_nothing_more(session):
    session.write(b"exit\n")
    # Read what it says on the way out first, and only then ask whether it has
    # gone: a shell that nobody is reading from can be waiting to be read.
    says(session, b"nothing that will come", patience=2)

    assert has_gone(session), "the shell is still there"
    # Nothing comes back, which is the whole of what a gone shell means here
    # and what attach watches for. Whether a write is still taken is the
    # terminal's business and differs by system: Linux goes on taking them
    # into a buffer nobody reads, and a Mac refuses at once.
    assert session.read() == b""
    assert says(session, b"anything at all", patience=1) == b""


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_repeated_sessions_have_no_forkpty_warning(terminal_helper):
    """One early helper serves every shell without forking the server."""
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        for marker in (b"first", b"second"):
            made = terminal.Session(shell=SHELL, environment={"PATH": os.environ["PATH"]},
                                    helper=terminal_helper)
            made.write(b"echo " + marker + b"\n")
            assert marker in says(made, marker)
            made.close()

    assert not [warning for warning in seen if "forkpty" in str(warning.message)]


def forbid_server_forks(monkeypatch):
    """Makes any fork or forkpty in the server process fail the test."""
    def forbidden():
        raise AssertionError("the server process tried to fork")

    for name in ("fork", "forkpty"):
        monkeypatch.setattr(os, name, forbidden)


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_a_request_thread_never_forks(terminal_helper, monkeypatch):
    """The helper was created first, so a later request thread needs no fork."""
    forbid_server_forks(monkeypatch)
    made = []
    thread = threading.Thread(target=lambda: made.append(terminal.Session(
        shell=SHELL, environment={"PATH": os.environ["PATH"]}, helper=terminal_helper)))
    thread.start()
    thread.join()
    assert len(made) == 1
    try:
        made[0].write(b"echo threaded\n")
        assert b"threaded" in says(made[0], b"threaded")
    finally:
        made[0].close()


#: Starts a shell through a helper of its own, closes the helper, and prints
#: the shell's and the helper's process numbers as JSON.
CLOSE_A_HELPER_WITH_A_SHELL = f"""
    import json, os
    from previously import terminal

    helper = terminal.Helper()
    environment = {{"PATH": os.environ["PATH"]}}
    made = terminal.Session(shell={SHELL!r}, environment=environment, helper=helper)
    helper_pid = helper.pid
    helper.close()
    print(json.dumps({{"shell": made.pid, "helper": helper_pid}}))
    made.close()
"""


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_helper_shutdown_ends_and_reaps_the_shell():
    """Closing the service channel leaves neither shell nor helper running."""
    finished = in_a_fresh_interpreter(CLOSE_A_HELPER_WITH_A_SHELL)
    assert finished.returncode == 0, finished.stderr
    pids = json.loads(finished.stdout)

    assert has_gone(SimpleNamespace(pid=pids["shell"]))
    with pytest.raises(OSError):
        os.kill(pids["helper"], 0)


#: Closes a helper of its own, forbids every fork, and prints "refused" where
#: a session asked of the closed helper fails with OSError.
ASK_A_CLOSED_HELPER = f"""
    import os
    from previously import terminal

    helper = terminal.Helper()
    helper.close()

    def forbidden(*unused):
        raise AssertionError("the process tried to fork")

    os.fork = os.forkpty = forbidden
    environment = {{"PATH": os.environ["PATH"]}}
    try:
        terminal.Session(shell={SHELL!r}, environment=environment, helper=helper)
    except OSError:
        print("refused")
"""


def test_a_closed_helper_has_no_restart():
    """A replacement after threads exist would reintroduce the threaded fork."""
    finished = in_a_fresh_interpreter(ASK_A_CLOSED_HELPER)

    assert finished.returncode == 0, finished.stderr
    assert finished.stdout == "refused\n"


#: Forks a child that stays in its parent's process group, as a shell from
#: `pty.fork()` does until it has called `setsid()`, sends it a hangup through
#: `_signal_group()`, and prints as JSON whether the parent was hung up too and
#: which signal ended the child.
HANG_UP_A_CHILD_IN_ITS_PARENTS_GROUP = """
    import json, os, signal, time
    from previously import terminal

    child = os.fork()
    if child == 0:
        time.sleep(30)
        os._exit(0)
    hung_up = []
    signal.signal(signal.SIGHUP, lambda *unused: hung_up.append(True))
    terminal._signal_group(child, signal.SIGHUP)
    _, status = os.waitpid(child, 0)
    ended_by = os.WTERMSIG(status) if os.WIFSIGNALED(status) else None
    print(json.dumps({"parent_hung_up": bool(hung_up), "child_ended_by": ended_by}))
"""


def test_a_hangup_for_a_shell_not_yet_on_its_own_reaches_no_other_process():
    """A session closed right after it started finds its shell still in the
    helper's process group, which is the service's and, in a test run, that
    of pytest and everything that started it. Hanging up that group ended
    the service and the run; the shell alone is what the hangup is for."""
    finished = in_a_fresh_interpreter(HANG_UP_A_CHILD_IN_ITS_PARENTS_GROUP)
    assert finished.returncode == 0, finished.stderr

    assert json.loads(finished.stdout) == {"parent_hung_up": False,
                                           "child_ended_by": signal.SIGHUP}


def fake_entrypoint(monkeypatch):
    """Loads no real settings or password for an entry-point test."""
    settings = SimpleNamespace(password_file="password", address="127.0.0.1", port=80)
    monkeypatch.setattr(entrypoint.Settings, "load", lambda: settings)
    monkeypatch.setattr(entrypoint, "Password", lambda path: SimpleNamespace(claimed=True))


def test_the_helper_precedes_the_service_and_is_closed(monkeypatch):
    """Everything the service starts, including its threads, follows the helper."""
    events = []
    fake_entrypoint(monkeypatch)

    class Startup:
        def __init__(self):
            events.append("helper")

        def __enter__(self):
            return self

        def __exit__(self, *unused):
            events.append("closed")

    monkeypatch.setattr(entrypoint.terminal, "Helper", Startup)
    monkeypatch.setattr(entrypoint, "serve", lambda *args: events.append("serve"))

    assert entrypoint.main() == 0
    assert events == ["helper", "serve", "closed"]


def test_a_helper_startup_failure_prevents_the_service(monkeypatch):
    fake_entrypoint(monkeypatch)
    called = []

    def broken():
        raise OSError("no helper")

    monkeypatch.setattr(entrypoint.terminal, "Helper", broken)
    monkeypatch.setattr(entrypoint, "serve", lambda *args: called.append(True))

    assert entrypoint.main() == 1
    assert called == []


# -- who is logging in ----------------------------------------------------


@pytest.mark.parametrize("name", ["next", "pi", "_service", "a", "user-2", "x" * 32])
def test_a_name_somebody_could_be_called(name):
    assert terminal.is_a_login_name(name) is True


@pytest.mark.parametrize("name", [
    "-oProxyCommand=something",   # read as an option rather than a person
    "root; rm -rf /",
    "Next",                       # a Unix login name is lower case
    "with space",
    "",
    None,
    42,
    "x" * 33,
])
def test_a_name_nobody_could_be_called(name):
    assert terminal.is_a_login_name(name) is False


def test_a_session_refuses_to_start_without_a_name():
    """The name becomes an argument to the SSH client, so this is checked
    where the client is started rather than only where the name arrives."""
    with pytest.raises(ValueError):
        terminal.Session(login="-oProxyCommand=something", helper=object())


def test_the_first_word_says_who_is_logging_in_and_how_large_the_window_is():
    started = {}
    helper = object()

    class Pretending:
        def __init__(self, **how):
            started.update(how)

    connection = Talking([(websocket.TEXT, b'{"login": "next", "size": [40, 100]}')])
    terminal.Session, keeping = Pretending, terminal.Session
    try:
        terminal.open_for(connection, helper)
    finally:
        terminal.Session = keeping

    assert started == {"rows": 40, "columns": 100, "login": "next", "helper": helper}


def test_a_size_that_is_not_one_falls_back_to_the_ordinary(monkeypatch):
    started = {}
    helper = object()
    monkeypatch.setattr(terminal, "Session", lambda **how: started.update(how))
    connection = Talking([(websocket.TEXT, b'{"login": "next", "size": "wide"}')])

    terminal.open_for(connection, helper)

    assert started == {"rows": 24, "columns": 80, "login": "next", "helper": helper}


@pytest.mark.parametrize("first", [
    (websocket.BINARY, b'{"login": "next"}'),
    (websocket.TEXT, b'{"login": "-oProxyCommand=x"}'),
    (websocket.TEXT, b"not json"),
])
def test_nothing_is_started_for_a_first_word_this_does_not_trust(first, monkeypatch):
    monkeypatch.setattr(terminal, "Session", lambda **how: "started")

    assert terminal.open_for(Talking([first]), object()) is None


def test_nothing_is_started_for_a_browser_that_says_nothing(monkeypatch):
    monkeypatch.setattr(terminal, "Session", lambda **how: "started")

    assert terminal.open_for(Talking([]), object()) is None


# -- the two directions ---------------------------------------------------


class Pretend:
    """A session that says what it was given, and can be told to end."""

    def __init__(self, lines=None):
        self.lines = list(lines or [])
        self.written = b""
        self.size = None
        self.closed = False
        self.descriptor = os.open(os.devnull, os.O_RDONLY)

    def read(self):
        return self.lines.pop(0) if self.lines else b""

    def write(self, data):
        self.written += data
        return True

    def resize(self, rows, columns):
        self.size = (rows, columns)

    def close(self):
        self.closed = True
        try:
            os.close(self.descriptor)
        except OSError:
            pass


class Talking:
    """A connection with things waiting to be received."""

    def __init__(self, messages=None):
        self.messages = list(messages or [])
        self.sent = []
        self.closed = False

    def receive(self):
        if not self.messages:
            raise websocket.Closed("nothing more")
        return self.messages.pop(0)

    def send(self, data, opcode=websocket.BINARY):
        self.sent.append(data)

    def close(self):
        self.closed = True


def test_what_the_shell_says_reaches_the_browser():
    session = Pretend([b"one", b"two"])
    connection = Talking()

    terminal.attach(session, connection, reader=lambda *_: None)

    assert connection.sent == [b"one", b"two"]


def test_a_shell_that_ends_takes_the_connection_with_it():
    session = Pretend([b"goodbye"])
    connection = Talking()

    terminal.attach(session, connection, reader=lambda *_: None)

    assert session.closed and connection.closed


def test_what_the_browser_types_reaches_the_shell():
    session = Pretend()
    connection = Talking([(websocket.BINARY, b"ls -l\n")])

    terminal.listen(session, connection)

    assert session.written == b"ls -l\n"


def test_a_size_is_told_to_the_session_and_not_typed_at_it():
    session = Pretend()
    connection = Talking([(websocket.TEXT, b'{"resize": [30, 90]}')])

    terminal.listen(session, connection)

    assert session.size == (30, 90)
    assert session.written == b""


@pytest.mark.parametrize("said", [
    b"not json",
    b'{"resize": "wide"}',
    b'{"resize": [1]}',
    b'{"something": "else"}',
])
def test_a_text_frame_that_says_nothing_this_knows_is_ignored(said):
    session = Pretend()
    connection = Talking([(websocket.TEXT, said)])

    terminal.listen(session, connection)

    assert session.size is None
    assert session.written == b""


def test_a_browser_that_goes_away_ends_the_session():
    """What the other direction is waiting on is the shell, so the browser
    going has to end the session rather than only its descriptor. A close
    does not wake a thread that is blocked reading; the shell going does."""
    session = Pretend()
    connection = Talking()

    terminal.listen(session, connection)

    assert session.closed


@pytest.mark.skipif(not pathlib.Path(SHELL).exists(), reason="no " + SHELL)
def test_the_shell_is_ended_before_its_terminal_is_closed(terminal_helper):
    """The order is the fix for a session that stayed open after the browser
    had gone: the reader waits on the terminal, and only the shell going wakes
    it."""
    made = terminal.Session(shell=SHELL, environment={"PATH": os.environ["PATH"]},
                            helper=terminal_helper)
    order = []
    made._signal = lambda which, first=made._signal: (order.append("signal"), first(which))[1]
    closing = os.close

    def note(descriptor, first=closing):
        if descriptor == made.descriptor:
            order.append("close")
        return first(descriptor)

    terminal.os.close = note
    try:
        made.close()
    finally:
        terminal.os.close = closing

    assert order and order[0] == "signal"
    assert "close" in order
