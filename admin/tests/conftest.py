"""What more than one test file needs.

Settings takes a complete set of values, because filling gaps in the
constructor would put the defaults in a second place and the two would drift.
Tests therefore start from DEFAULTS and override what they care about, which is
what this helper is for.
"""

import json
import os
import pathlib
import re
import socket
import sys

import pytest

from previously import terminal
from previously.settings import DEFAULTS, Settings

#: The start of the DeprecationWarning Python gives where a process that has
#: more than one thread forks, whose child can hang on a lock another thread
#: held. A filter that makes it an error neither fails the test nor shows the
#: warning (Python 3.13, pytest 9.2), so the run counts it instead.
FORK_WITH_THREADS = re.compile(r"This process .*is multi-threaded")

#: The node IDs of the tests during which this process forked with more than
#: one thread, in the order they ran; empty at the start, and "(outside a
#: test)" for a fork outside one.
forks_with_threads = []

#: The admin folder, from which the terminal helper's interpreter imports
#: `previously`.
ADMIN = pathlib.Path(__file__).resolve().parent.parent

#: What the terminal helper's interpreter runs: it imports `previously` from
#: the folder its first argument names and serves the socket whose descriptor
#: its second argument names.
HELPER_PROGRAM = """
import socket, sys
sys.path.insert(0, sys.argv[1])
from previously import terminal
terminal._help(socket.socket(fileno=int(sys.argv[2])))
"""


class SpawnedHelper(terminal.Helper):
    """A terminal helper started in an interpreter of its own.

    The service forks its helper before its first thread
    (`previously/__main__.py`). A test process may have threads before this
    file is imported, such as pytest-xdist's in each of its workers, and the
    child of a fork would run Python beside a lock another thread held. A
    spawned interpreter runs no Python of this process, so it starts the same
    way however many threads this process has. Everything after the start is
    `terminal.Helper`'s own.
    """

    def __init__(self):
        """Spawns the helper and waits for its channel to become ready.

        @raises OSError where the socketpair, the spawn or the handshake fails.
        """
        parent, child = socket.socketpair()
        try:
            child.set_inheritable(True)
            pid = os.posix_spawn(sys.executable, [sys.executable, "-c", HELPER_PROGRAM, str(ADMIN),
                                                  str(child.fileno())], os.environ)
        except BaseException:
            parent.close()
            raise
        finally:
            child.close()
        self._attach(pid, parent)


#: The run's one terminal helper, started while pytest imports this file.
TERMINAL_HELPER = SpawnedHelper()


def pytest_warning_recorded(warning_message, nodeid):
    """Counts a fork from this process while it had more than one thread.

    @param warning_message - The warning, as `warnings.WarningMessage`.
    @param nodeid - The test it came from, or "" outside a test.
    """
    if (issubclass(warning_message.category, DeprecationWarning)
            and FORK_WITH_THREADS.match(str(warning_message.message))):
        forks_with_threads.append(nodeid or "(outside a test)")


def pytest_sessionfinish(session):
    """Fails the run where any test forked this process with threads.

    @param session - pytest's session, whose exit status becomes
      `ExitCode.TESTS_FAILED` then.
    """
    if forks_with_threads:
        session.exitstatus = pytest.ExitCode.TESTS_FAILED


def pytest_terminal_summary(terminalreporter):
    """Names each test that forked this process with threads.

    @param terminalreporter - pytest's reporter, which prints the section.
    """
    if forks_with_threads:
        terminalreporter.section("forks from a process with threads")
        for nodeid in forks_with_threads:
            terminalreporter.write_line(nodeid)


def pytest_unconfigure():
    """Ends the run's terminal helper and every shell it still owns."""
    TERMINAL_HELPER.close()


@pytest.fixture(scope="session")
def terminal_helper():
    """The run's one terminal helper, TERMINAL_HELPER.

    @returns terminal.Helper, which no test closes: a test that ends a helper
      forks one of its own in a fresh interpreter.
    """
    return TERMINAL_HELPER


#: The admin interface this service serves, the submodule previously-admin at
#: the root of this repository, pinned to a tag of phranck/previously-admin.
SHARED = ADMIN.parent / "previously-admin"

#: Where the interface is written, which is not where it is served from. The
#: tests read the sources, because that is what somebody edits; what ships is
#: built out of them, and previously-admin's own tests hold the two together.
INTERFACE = SHARED / "interface"

#: Every language the interface speaks, by the name of its catalog, English
#: first because it is the one the others are measured against.
LANGUAGES = ["en", "de", "fr", "it", "es", "sv"]

#: One entry of a catalog: a quoted key, a colon, a quoted sentence, whose
#: escapes, such as `\n` for a line break, are those of a JSON string.
ENTRY = re.compile(r'^\s*"([^"]+)":\s*("(?:[^"\\]|\\.)*"),\s*$')


def catalogue(language):
    """Every entry in one language, read out of its catalog in `interface/lang/`.

    @param language - One of LANGUAGES.
    @returns dict of each key to its sentence, in the order the catalog holds
      them.

    The catalogs are read as text rather than run, because this suite has no
    JavaScript in it and one entry per line is all that needs to be understood.
    """
    text = (INTERFACE / "lang" / f"{language}.js").read_text(encoding="utf-8")
    found = {}
    for line in text.splitlines():
        match = ENTRY.match(line)
        if match:
            found[match.group(1)] = json.loads(match.group(2))
    return found


def page_source():
    """Everything this application's own code is written in, as one text.

    @returns str

    The interface is one module per subject under `interface/app/`, and a test
    that asked only `app.js` would read the twenty lines that start the page
    and none of what it starts.
    """
    modules = sorted((INTERFACE / "app").glob("*.js"))
    return "\n".join(path.read_text(encoding="utf-8")
                     for path in [INTERFACE / "app.js", *modules])


def settings_for(tmp_path, **overrides):
    """Settings for a test, bound to a port the system picks.

    @param tmp_path - The test's directory, which holds the previous.cfg this
      points at unless an override says otherwise.
    @param overrides - Any key of DEFAULTS, as the string a config file would
      carry, so "port": "0" rather than 0.
    @returns Settings
    """
    values = dict(DEFAULTS)
    values.update({
        "address": "127.0.0.1",
        "port": "0",
        "previous_config": str(tmp_path / "previous.cfg"),
        "documents": str(tmp_path / "Previously"),
        "password_file": str(tmp_path / "password"),
        "runtime_directory": str(tmp_path),
        # Where the disks would be and where the privileged helper would say
        # what it is doing. Both into the test's own directory, because the
        # defaults are a real folder in somebody's home and a real one under
        # /run, and a test has no business reading either.
        "disks": str(tmp_path / "nextstep"),
        # Not `setup`, because the runtime directory above is this same one and
        # the request the helper reads is a file of that name in it.
        "setup_directory": str(tmp_path / "setup-progress"),
        # Both into the test's own directory, because what the service keeps in
        # them is real on the machine running the suite: the note about its last
        # write, and the configurations somebody saved.
        "state_directory": str(tmp_path),
        "machines_file": str(tmp_path / "machines.json"),
    })
    values.update({key: str(value) for key, value in overrides.items()})
    return Settings(values)


@pytest.fixture(autouse=True)
def nothing_remembered_about_packages():
    """What dpkg, apt, GitHub and the archive last said, thrown away before and
    after every test.

    The service keeps these answers for a while, because the Installer window
    asks twice a second and the Raspberry Pi window every five seconds. Between
    two tests it would be one test's machine answering another test's question.
    """
    from previously import archive, release, setup

    keepers = (setup, release, archive)
    for keeper in keepers:
        keeper.forget()
    yield
    for keeper in keepers:
        keeper.forget()


@pytest.fixture
def readable_config(tmp_path):
    """A previous.cfg describing a machine, at the path settings_for expects.

    @returns pathlib.Path
    """
    path = tmp_path / "previous.cfg"
    path.write_text(
        "[System]\nnMachineType = 1\nbTurbo = TRUE\nnCpuLevel = 4\n"
        "nCpuFreq = 33\n\n[Memory]\nnMemoryBankSize0 = 64\n"
    )
    return path
