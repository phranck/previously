"""Who may change something, and how that is decided.

Reading is open. Anything on the home network may see which machine is
configured and whether it is running, because knowing that costs nothing.

Changing anything needs the password: writing a configuration, stopping the
emulator, taking a picture of the screen. Sitting at the machine and pressing
F12 needs physical access; being on the network does not, and that difference
is what this answers.

The password is chosen in the interface the first time somebody reaches an
unclaimed machine, and this file keeps nothing but a hash of it. A browser that
has given it holds a session rather than the secret, so what sits in the
browser opens this one machine for a month and is no use anywhere else.

Whoever is on the network when the machine is still unclaimed can claim it.
That window is the price of not fetching a secret over SSH, and the interface
says plainly while it is open.
"""

import hashlib
import hmac
import os
import secrets
import tempfile
import threading
import time

#: What a password may be. The floor is low enough for a tool on one's own
#: network and high enough that the limit below has something to protect; the
#: ceiling is there so that a body cannot ask this machine to hash a megabyte.
SMALLEST = 8
LARGEST = 128

#: How the hash is made. scrypt comes with Python, so this adds nothing to
#: install, and these three are its published interactive parameters: 16384
#: blocks of 8, which is 16 MB of memory per check, once per sign in.
SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SALT_BYTES = 16
HASH_BYTES = 32

#: Written into the file with the hash, so a file made by an older version is
#: still read by a newer one that has changed them.
STORED = "scrypt${n}${r}${p}${salt}${hash}"

#: The cookie a signed in browser carries, and how long one lasts. Long, because
#: this replaces a secret that was typed once and kept for good, and a month of
#: not being asked again is what makes that an improvement rather than a swap.
COOKIE = "previously_session"
SESSION_SECONDS = 30 * 24 * 60 * 60

#: 32 bytes as hex, which is 256 bits. What matters here is guessing rather
#: than collisions, and at that size neither is a strategy.
SESSION_BYTES = 32

#: How often a source may get the password wrong before it is refused for a
#: while. Ten is more than a person mistypes and far less than a machine needs.
WRONG_ATTEMPTS = 10
WRONG_WINDOW_SECONDS = 300


def _parameters(stored):
    """Returns the fields of a stored scrypt hash, or raises ValueError."""
    kind, n, r, p, salt, expected = stored.split("$")
    if kind != "scrypt":
        raise ValueError("not a scrypt hash")
    n, r, p = int(n), int(r), int(p)
    if n <= 0 or r <= 0 or p <= 0:
        raise ValueError("invalid scrypt parameters")
    if len(bytes.fromhex(salt)) != SALT_BYTES or len(bytes.fromhex(expected)) != HASH_BYTES:
        raise ValueError("invalid scrypt salt or hash length")
    return kind, n, r, p, salt, expected


class Password:
    """The one secret this machine has, as a hash on disk.

    The file is read on every check rather than held in memory, so a machine
    whose password file has been removed is unclaimed from that moment. That is
    the whole of the recovery path, and it must not need a restart to take
    effect.
    """

    def __init__(self, path):
        """@param path - Where the hash is kept."""
        self.path = path

    @property
    def claimed(self):
        """@returns bool - Whether the file exists, even where it cannot be read."""
        try:
            self.path.stat()
        except FileNotFoundError:
            return False
        except OSError:
            return True
        return True

    def validate(self):
        """Checks that the current file contains a usable hash.

        An absent file is not valid here, because this is called for a claimed
        machine. Empty, malformed and unreadable files raise instead of opening
        the unauthenticated claim path.
        """
        stored = self._stored()
        if stored is None:
            raise ValueError("no stored password hash")
        _parameters(stored)

    def set(self, value):
        """Writes a new password over whatever was there.

        @param value - What was typed.
        @returns bool - False where it is too short or too long, and then
          nothing is written.

        The mode is set on the file descriptor rather than afterwards, so the
        hash is never on disk world-readable, not even for the moment between
        being written and being chmod-ed. A synchronized temporary file replaces
        the old one atomically in the same directory.
        """
        if not acceptable(value):
            return False

        salt = secrets.token_bytes(SALT_BYTES)
        stored = STORED.format(
            n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P,
            salt=salt.hex(), hash=_hashed(value, salt).hex())

        self.path.parent.mkdir(parents=True, exist_ok=True)
        descriptor = None
        temporary = None
        replaced = False
        try:
            descriptor, temporary = tempfile.mkstemp(
                prefix=self.path.name + ".", dir=self.path.parent, text=True)
            os.fchmod(descriptor, 0o640)
            with os.fdopen(descriptor, "w") as handle:
                descriptor = None
                handle.write(stored + "\n")
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, self.path)
            replaced = True
            directory = os.open(self.path.parent, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        finally:
            if descriptor is not None:
                os.close(descriptor)
            if not replaced and temporary is not None:
                try:
                    os.unlink(temporary)
                except FileNotFoundError:
                    pass
        return True

    def matches(self, offered):
        """Whether what was typed is this machine's password.

        @param offered - What the request carried, or None where it carried
          nothing.
        @returns bool - False on an unclaimed or unreadable machine, because
          nothing is the password until a valid hash can be read.

        Compared with compare_digest rather than ==, because a comparison that
        stops at the first wrong byte tells the caller how much of their guess
        was right, one byte at a time.
        """
        try:
            stored = self._stored()
            if stored is None or not offered:
                return False
            kind, n, r, p, salt, expected = _parameters(stored)
            computed = _hashed(offered, bytes.fromhex(salt), n=n, r=r, p=p)
        except (OSError, ValueError, TypeError):
            return False
        return hmac.compare_digest(computed.hex(), expected)

    def _stored(self):
        """@returns str - The line in the file, or None only where it is absent.

        Other read errors propagate to `validate()` or are refused by
        `matches()` instead of being mistaken for an unclaimed machine.
        """
        try:
            return self.path.read_text().strip()
        except FileNotFoundError:
            return None


def acceptable(value):
    """@param value - What was typed. @returns bool - Whether it may be set."""
    return isinstance(value, str) and SMALLEST <= len(value) <= LARGEST


def _hashed(value, salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P):
    """@returns bytes - The hash of one password with one salt.

    The parameters are read back from the file rather than taken from here, so
    a hash written before they changed is still checked with the ones it was
    made with.
    """
    return hashlib.scrypt(value.encode("utf-8"), salt=salt,
                          n=n, r=r, p=p, dklen=HASH_BYTES)


#: The most simultaneous browser sessions. Sixty-four entries with their
#: identifiers and timestamps measured 13,296 bytes on the project's Python.
SESSION_LIMIT = 64

#: The most sources with recent wrong answers. At ten timestamps each, 256
#: entries measured 126,274 bytes on the project's Python.
ATTEMPT_SOURCE_LIMIT = 256


class Sessions:
    """Which browsers are signed in, with expiry and a global bound.

    In memory, so a restart signs everybody out and nothing about who was here
    reaches the disk. A service that is restarted asks for the password again,
    which is one panel rather than the trip this whole change is about.

    Locked, because the server answers each request on a thread of its own.
    Every operation first removes expired sessions. Once 64 live sessions exist,
    opening another signs out the one whose expiry is nearest. Equal expiry
    times follow insertion order, so the oldest session goes first.
    """

    def __init__(self, lasting=SESSION_SECONDS, limit=SESSION_LIMIT, clock=None):
        """@param lasting - How long one is good for, in seconds.
        @param limit - The most live sessions, 64 for the service.
        @param clock - A monotonic clock for tests, or time.monotonic."""
        self.lasting = lasting
        self.limit = limit
        self.clock = clock if clock is not None else time.monotonic
        self.open_until = {}
        self.lock = threading.Lock()

    def open(self):
        """@returns str - A new session, good from now.

        Expired entries go first. At the live limit, the oldest session is
        ended so the browser that just gave the password can sign in.
        """
        identifier = secrets.token_hex(SESSION_BYTES)
        with self.lock:
            now = self.clock()
            self._expire(now)
            if len(self.open_until) >= self.limit:
                oldest = min(self.open_until, key=self.open_until.get)
                del self.open_until[oldest]
            self.open_until[identifier] = now + self.lasting
        return identifier

    def holds(self, identifier):
        """@param identifier - What the cookie carried, or None.
        @returns bool - Whether it is a session that has not run out."""
        if not identifier:
            return False
        with self.lock:
            self._expire(self.clock())
            return identifier in self.open_until

    def forget(self, identifier):
        """Ends one session. @param identifier - Which."""
        with self.lock:
            self._expire(self.clock())
            self.open_until.pop(identifier, None)

    def forget_them_all(self):
        """Signs every browser out, which is what a new password means: the
        one that set it is given a fresh session, and anything else holding an
        old one has to give the new password."""
        with self.lock:
            self.open_until.clear()

    def _expire(self, now):
        """Removes every session whose expiry has arrived. Lock held by caller."""
        for identifier in [key for key, until in self.open_until.items() if until <= now]:
            del self.open_until[identifier]


class Attempts:
    """How often each source has got the password wrong lately.

    By source address and by nothing else, because there is one secret here and
    no accounts to count against. What this buys is that a machine on the
    network cannot work through a list of passwords at network speed, which is
    the one attack a hash alone does not answer.

    Every operation removes old timestamps and empty source records under the
    existing lock. At 256 live sources, an unknown source is refused and is not
    inserted. No live source is evicted, so the bound cannot weaken its rate
    limit. Expired records make room for new sources again.
    """

    def __init__(self, allowed=WRONG_ATTEMPTS, window=WRONG_WINDOW_SECONDS,
                 limit=ATTEMPT_SOURCE_LIMIT, clock=None):
        """@param allowed - How many wrong answers a source gets.
        @param window - Over how many seconds they are counted.
        @param limit - The most sources with recent answers, 256 for the service.
        @param clock - A monotonic clock for tests, or time.monotonic."""
        self.allowed = allowed
        self.window = window
        self.limit = limit
        self.clock = clock if clock is not None else time.monotonic
        self.wrong_at = {}
        self.lock = threading.Lock()

    def too_many(self, source):
        """@param source - The address the request came from.
        @returns bool - Whether this source is refused for now. A new source
          is refused while the live table is full, which fails closed."""
        with self.lock:
            self._expire(self.clock())
            recent = self.wrong_at.get(source)
            if recent is not None:
                return len(recent) >= self.allowed
            return len(self.wrong_at) >= self.limit

    def wrong(self, source):
        """Counts one wrong answer. @param source - Where it came from.

        An unknown source at the global limit is already refused by too_many()
        and adds no record, keeping memory bounded.
        """
        with self.lock:
            now = self.clock()
            self._expire(now)
            if source not in self.wrong_at and len(self.wrong_at) >= self.limit:
                return
            self.wrong_at.setdefault(source, []).append(now)

    def forget(self, source):
        """Forgets a source's wrong answers, which a right one earns.

        @param source - Where the right answer came from.
        """
        with self.lock:
            self._expire(self.clock())
            self.wrong_at.pop(source, None)

    def _expire(self, now):
        """Drops old timestamps and empty source records. Lock held by caller."""
        since = now - self.window
        for source, timestamps in tuple(self.wrong_at.items()):
            recent = [at for at in timestamps if at > since]
            if recent:
                self.wrong_at[source] = recent
            else:
                del self.wrong_at[source]
