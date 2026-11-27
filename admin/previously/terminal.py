"""A shell session, on a pseudo terminal this process owns.

What runs on that terminal is `ssh` to this machine's own SSH server, so what
somebody sees is the login prompt sshd puts up and what they get afterwards is
an ordinary login shell. This service never learns a password, never changes
user, and needs no privilege to hand out a shell that can do everything the
person logging in can do.

Forking a shell directly is the other way, and it is worse in both directions.
It would give a shell without asking anybody who they are, and that shell would
inherit this service's sandbox: no sudo, a read-only home, and a person left
wondering why. `/bin/login` would ask, but it changes user, which needs a
privilege the unit refuses for this whole process tree, and on current Debian
it no longer works when called from another program at all.

The same shape is what WeTTY uses when it is not running as root, for the same
reasons.

One session at a time, because a person at one browser is what this is for and
a second one would be a second shell nobody is watching.
"""

import fcntl
import json
import os
import pty
import re
import select
import signal
import socket
import struct
import termios
import threading
import time

from . import websocket

#: The client that carries the login, and where it goes. The loopback rather
#: than a name, so nothing is looked up, and this machine rather than another,
#: because a tool for one Pi has no business reaching further.
SSH = "/usr/bin/ssh"
SSH_HOST = "127.0.0.1"

#: How that client is told to behave.
#:
#: The host key is not checked and not written down, because the service's home
#: is read only and because the other end of the loopback is this machine: an
#: impostor there would already be root on it. Passwords rather than keys, so
#: that a key put in authorized_keys later cannot quietly turn the login prompt
#: off. The banner is quieted because it would otherwise print a line about the
#: host key above every login.
SSH_OPTIONS = (
    "-o", "StrictHostKeyChecking=no",
    "-o", "UserKnownHostsFile=/dev/null",
    "-o", "LogLevel=ERROR",
    "-o", "PubkeyAuthentication=no",
    "-o", "PreferredAuthentications=keyboard-interactive,password",
    "-o", "ConnectTimeout=5",
)

#: What a login name may look like, which is what a Unix login name may look
#: like. Checked because it goes into an argument list, and a name beginning
#: with a dash would be read as an option to the client rather than as a person.
LOGIN_NAME = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")

#: How long a browser has to say who is logging in before the session is given
#: up. Without it, connecting and saying nothing holds the one session there is.
FIRST_WORD_SECONDS = 10

#: What is run when a test asks for a shell rather than a login.
FALLBACK_SHELL = "/bin/sh"

#: What the shell is told it is. A terminal that claims more than the browser
#: draws leaves programs painting things nobody sees, and xterm is what the
#: emulator on the other side actually is.
TERM = "xterm-256color"

#: How long the shell is given to leave after being asked, before it is made
#: to. A shell that ignores a hangup is a shell that has stopped listening.
GOODBYE_SECONDS = 2

#: How much is read from the terminal at once.
MOUTHFUL = 4096


#: The helper's startup handshake over its socketpair.
HELPER_READY = b"R"

#: The bytes in one descriptor passed with SCM_RIGHTS.
DESCRIPTOR_BYTES = struct.calcsize("i")

#: The largest decimal process identity the helper's answer needs.
ANSWER_BYTES = 32

#: How often the helper checks whether shell children need reaping.
HELPER_POLL_SECONDS = 0.05

#: The helper may first ask a shell to leave and then make it leave.
HELPER_GOODBYE_SECONDS = 2 * GOODBYE_SECONDS


class Helper:
    """A single-threaded process that creates terminals for the server.

    Construct it before the first server or background thread. There is no
    restart after that point, because replacing the helper would then fork a
    threaded server and recreate the lock risk this class removes.
    """

    def __init__(self):
        """Forks the helper and waits for its local channel to become ready.

        @raises OSError where the socketpair, fork or handshake fails. No
          server thread exists yet, so the child can safely run Python.
        """
        parent, child = socket.socketpair()
        try:
            pid = os.fork()
        except BaseException:
            parent.close()
            child.close()
            raise
        if pid == 0:
            try:
                parent.close()
                _help(child)
            finally:
                os._exit(0)
        child.close()
        self._attach(pid, parent)

    def _attach(self, pid, connection):
        """Takes over a helper that has started and waits until it is ready.

        @param pid - The helper's process id, which `close()` reaps.
        @param connection - This side of the helper's socketpair, which this
          object owns from here on and closes in `close()`.
        @raises OSError where the helper does not answer with HELPER_READY,
          after it has been closed and reaped.
        """
        self.lock = threading.Lock()
        self.pid = pid
        self.connection = connection
        try:
            if connection.recv(1) != HELPER_READY:
                raise OSError("terminal helper did not become ready")
        except BaseException:
            self.close()
            raise

    def __enter__(self):
        """@returns Helper - This one, for deterministic service shutdown."""
        return self

    def __exit__(self, *unused):
        """Closes the channel and reaps the helper."""
        self.close()

    def create(self, command, argv, environment):
        """Creates one shell and returns its PID and terminal master.

        @param command - The existing SSH client or test shell to exec.
        @param argv - Its argument list, already decided by Session.
        @param environment - Its environment, including TERM.
        @returns tuple of (PID, descriptor). The caller owns the descriptor.
        @raises OSError where this helper is closed, has gone, or cannot create
          or return the terminal. No replacement helper is started here.
        """
        with self.lock:
            if self.connection is None:
                raise OSError("terminal helper is closed")
            request = json.dumps({"command": command, "argv": argv,
                                  "environment": environment}).encode("ascii") + b"\n"
            self.connection.sendall(request)
            answer, ancillary, flags, _ = self.connection.recvmsg(
                ANSWER_BYTES, socket.CMSG_SPACE(DESCRIPTOR_BYTES))
            descriptors = [struct.unpack("i", data[:DESCRIPTOR_BYTES])[0]
                           for level, kind, data in ancillary
                           if level == socket.SOL_SOCKET and kind == socket.SCM_RIGHTS]
            try:
                pid = int(answer)
            except ValueError as error:
                pid = 0
                if not descriptors:
                    raise OSError("invalid terminal helper response") from error
            if (flags & (socket.MSG_TRUNC | socket.MSG_CTRUNC) or pid <= 0
                    or len(descriptors) != 1):
                for descriptor in descriptors:
                    os.close(descriptor)
                raise OSError("terminal helper could not create a shell")
            return pid, descriptors[0]

    def close(self):
        """Ends remaining shells, closes the channel and reaps the helper.

        Twice is once. Creation and close share a lock, so no request can still
        be using the channel while it is shut down.
        """
        with self.lock:
            connection = self.connection
            self.connection = None
        if connection is not None:
            try:
                connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            connection.close()
        if self.pid is not None:
            self._wait_for_helper()
            self.pid = None

    def _wait_for_helper(self):
        """Waits for the helper, killing it only if its own cleanup gets stuck."""
        until = time.monotonic() + HELPER_GOODBYE_SECONDS
        while time.monotonic() < until:
            try:
                reaped, _ = os.waitpid(self.pid, os.WNOHANG)
            except ChildProcessError:
                return
            if reaped:
                return
            time.sleep(HELPER_POLL_SECONDS)
        try:
            os.kill(self.pid, signal.SIGKILL)
        except OSError:
            pass
        try:
            os.waitpid(self.pid, 0)
        except (ChildProcessError, OSError):
            pass


def _help(connection):
    """Serves terminal requests in the single-threaded helper process.

    Polling rather than a SIGCHLD handler means a shell cannot be reaped in
    the interval between pty.fork() and adding its PID to `children`.
    """
    children = set()
    try:
        connection.sendall(HELPER_READY)
        with connection.makefile("rb", buffering=0) as requests:
            while True:
                _reap(children)
                if not select.select([requests], [], [], HELPER_POLL_SECONDS)[0]:
                    continue
                request = requests.readline()
                if not request:
                    break
                _answer(connection, request, children)
    finally:
        _stop(children)
        connection.close()


def _answer(connection, request, children):
    """Creates one requested shell and passes its master back over the socket."""
    descriptor = None
    try:
        said = json.loads(request)
        pid, descriptor = pty.fork()
        if pid == 0:
            try:
                os.execve(said["command"], said["argv"], said["environment"])
            except BaseException:
                # The child must never unwind into a second copy of the helper.
                os._exit(1)
        children.add(pid)
        connection.sendmsg([str(pid).encode("ascii")],
                           [(socket.SOL_SOCKET, socket.SCM_RIGHTS,
                             struct.pack("i", descriptor))])
    except (KeyError, TypeError, ValueError, OSError):
        connection.sendmsg([b"0"])
    finally:
        if descriptor is not None:
            # Only the server keeps a master. Otherwise the shell's exit would
            # never appear as EOF on the terminal.
            os.close(descriptor)


def _reap(children):
    """Reaps every shell that has ended and removes it from the live set."""
    while True:
        try:
            pid, _ = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            return
        if pid == 0:
            return
        children.discard(pid)


def _signal_group(pid, which):
    """Sends one signal to a shell's whole process group, if it still exists.

    @param pid - The shell's process id, which is also its group's: the child
      of `pty.fork()` makes itself a session and group leader with `setsid()`.
    @param which - The signal.

    The group is named by the shell's own id rather than asked of the system,
    because a child that has not reached `setsid()` yet is still in the
    helper's group, which is the service's, and in a test run that of pytest
    and everything that started it. Until then that group of the shell's does
    not exist, and the signal goes to the shell's process alone, which has no
    children before its `exec`.
    """
    try:
        os.killpg(pid, which)
    except ProcessLookupError:
        try:
            os.kill(pid, which)
        except OSError:
            pass
    except OSError:
        pass


def _stop(children):
    """Ends and reaps every shell the helper still owns."""
    for pid in tuple(children):
        _signal_group(pid, signal.SIGHUP)
    until = time.monotonic() + GOODBYE_SECONDS
    while children and time.monotonic() < until:
        _reap(children)
        if children:
            time.sleep(HELPER_POLL_SECONDS)
    for pid in tuple(children):
        _signal_group(pid, signal.SIGKILL)
    for pid in tuple(children):
        try:
            os.waitpid(pid, 0)
        except ChildProcessError:
            pass
        children.discard(pid)


class Session:
    """One shell on one pseudo terminal."""

    def __init__(self, rows=24, columns=80, login=None, shell=None,
                 environment=None, *, helper):
        """Starts the login through the prefork helper and keeps its terminal.

        @param rows - How tall the browser's terminal is.
        @param columns - How wide.
        @param login - Who is logging in. What runs is then the SSH client,
          and what answers is this machine's own SSH server.
        @param shell - A program to run instead, which is how the tests get a
          terminal without a login.
        @param environment - What it runs with, for tests. The service's own
          by default, with TERM set to what the browser draws.
        @param helper - The Helper created before the server's first thread.

        The helper alone calls pty.fork(), in its own single-threaded process.
        Its child immediately execs. The server only chooses the command and
        receives the master descriptor and PID, so no request thread forks.

        The PTY gives the shell a session and a controlling terminal. Without
        those, Ctrl+C would be a character rather than an interruption.
        """
        self.rows = rows
        self.columns = columns
        if shell:
            command = shell
            argv = [shell, "-l"]
        else:
            if not is_a_login_name(login):
                raise ValueError("not a login name: %r" % (login,))
            command = SSH
            argv = [SSH, *SSH_OPTIONS, "-l", login, SSH_HOST]
        values = dict(environment or os.environ, TERM=TERM)

        self.ended = False
        self.pid, self.descriptor = helper.create(command, argv, values)
        self.resize(rows, columns)

    def read(self):
        """What the shell has said.

        @returns bytes, or b"" once there is nothing more, which is the shell
          having gone.
        """
        try:
            return os.read(self.descriptor, MOUTHFUL)
        except OSError:
            return b""

    def write(self, data):
        """What the person typed.

        @param data - bytes for the shell.
        @returns bool, False where the terminal refused it.

        Not a way of asking whether the shell is still there. Measured on
        Linux: writing to the terminal of a shell that has gone goes on being
        taken, because what it is written into is the terminal's own buffer
        and nothing is reading it. On a Mac the same write fails at once.

        What says the shell has gone is read returning nothing, which is what
        attach watches, so nothing here depends on this answering that.
        """
        try:
            os.write(self.descriptor, data)
            return True
        except OSError:
            return False

    def resize(self, rows, columns):
        """Tells the terminal how large the browser's window is.

        @param rows - Lines.
        @param columns - Characters across.

        Without this the shell believes it is 24 by 80 whatever the window
        does, and anything that draws itself, from a prompt with a right edge
        to a pager, is drawn in the wrong place.
        """
        self.rows = max(1, int(rows))
        self.columns = max(1, int(columns))
        size = struct.pack("HHHH", self.rows, self.columns, 0, 0)
        try:
            fcntl.ioctl(self.descriptor, termios.TIOCSWINSZ, size)
        except OSError:
            pass

    def close(self):
        """Ends the shell and everything it started.

        The hangup goes to the whole process group rather than to the shell
        alone, because what a person left running is the shell's children and
        a signal to the shell would leave them holding the terminal.

        The shell is ended before the terminal is closed, and that order is
        the whole of it. Another thread is waiting in a read on this
        descriptor, and closing a descriptor somebody is blocked on does not
        wake them on Linux: the read stays where it is and the number can be
        handed to the next file this service opens. What does wake them is the
        shell going, because the terminal then has nothing on the other end.

        Twice is once. Whichever side notices first ends the session, and the
        other arrives here a moment later.
        """
        if self.ended:
            return
        self.ended = True
        self._signal(signal.SIGHUP)
        if not self._gone(GOODBYE_SECONDS):
            self._signal(signal.SIGKILL)
            self._gone(GOODBYE_SECONDS)
        try:
            os.close(self.descriptor)
        except OSError:
            pass

    def _signal(self, which):
        """Sends one signal to the shell's whole group."""
        _signal_group(self.pid, which)

    def _gone(self, seconds):
        """Waits for the helper to reap the shell.

        @returns bool, whether it has gone by then. The shell is the helper's
          child rather than the server's, so waitpid cannot answer here. Signal
          zero still finds a zombie until the helper reaps it. Waiting in slices
          keeps a shell that will not leave from taking the thread with it.
        """
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            try:
                os.kill(self.pid, 0)
            except OSError:
                return True
            time.sleep(HELPER_POLL_SECONDS)
        return False


def attach(session, connection, reader=None):
    """Moves bytes between a shell and a browser until one of them goes.

    @param session - A Session.
    @param connection - A websocket.Connection.
    @param reader - What starts the thread that listens to the browser. For
      tests; the default starts a real one.

    Two directions and two threads, because each waits on something the other
    cannot see: this one waits on the terminal, and the other on the socket.
    Whichever ends first takes the session and the connection with it, which
    is what stops a shell being left running by a browser that was closed.
    """
    listening = (reader or _listener)(session, connection)
    try:
        while True:
            said = session.read()
            if not said:
                break
            connection.send(said)
    except (websocket.Closed, OSError):
        pass
    finally:
        session.close()
        connection.close()
        if listening is not None:
            listening.join(timeout=GOODBYE_SECONDS)


def _listener(session, connection):
    """Starts the thread that carries what the browser says to the shell."""
    thread = threading.Thread(target=listen, args=(session, connection),
                              name="terminal", daemon=True)
    thread.start()
    return thread


def listen(session, connection):
    """Carries what the browser says to the shell, until either goes.

    Binary is what the shell sees, so a keystroke and a paste arrive that way.
    Text is what the session is told, which today is how large the window has
    become, and never reaches the shell.
    """
    try:
        while True:
            kind, data = connection.receive()
            if kind == websocket.BINARY:
                if not session.write(data):
                    return
                continue
            said = websocket.message(data.decode("utf-8", "replace"))
            size = said.get("resize")
            if isinstance(size, list) and len(size) == 2:
                session.resize(size[0], size[1])
    except (websocket.Closed, OSError, ValueError):
        pass
    finally:
        # The other direction is waiting in a read on the terminal, and what
        # wakes it is the shell going rather than the descriptor closing. So
        # the browser having gone ends the session, and the session ending is
        # what the other side sees.
        session.close()


def is_a_login_name(name):
    """Whether this is a name somebody could be called on a Unix machine.

    @param name - What the browser said.
    @returns bool

    Checked rather than trusted, because it becomes an argument to the SSH
    client and one beginning with a dash would be read as an option. Whether
    such a person exists is sshd's business and not this one's.
    """
    return isinstance(name, str) and bool(LOGIN_NAME.match(name))


def open_for(connection, helper, waiting=FIRST_WORD_SECONDS):
    """Waits for a browser to say who is logging in, and starts that login.

    @param connection - A websocket.Connection.
    @param helper - The Helper created before the server's first thread.
    @param waiting - How long to wait for the first word, in seconds. The
      caller is expected to have put a timeout on the socket itself.
    @returns Session, or None where nothing usable was said or the helper
      cannot create a terminal. A dead or closed helper is never restarted.

    The first thing a browser sends is a text frame carrying the name and how
    large its terminal is, so the login starts at the size it will be read at
    rather than at a size it is corrected from a moment later.
    """
    try:
        kind, data = connection.receive()
    except (websocket.Closed, OSError, ValueError):
        return None
    if kind != websocket.TEXT:
        return None

    said = websocket.message(data.decode("utf-8", "replace"))
    login = said.get("login")
    if not is_a_login_name(login):
        return None

    size = said.get("size")
    if not (isinstance(size, list) and len(size) == 2):
        size = [24, 80]
    try:
        return Session(rows=size[0], columns=size[1], login=login, helper=helper)
    except (ValueError, OSError):
        return None
