"""What every core is doing, cheap enough to send five times a second.

`pi.py` answers the question a person asks when they open a window to check on
the board, and it may fork for it: `vcgencmd` twice and `ps` once. That is the
right shape at one answer every five seconds and the wrong one for a monitor
that draws a live picture. Measured on a Raspberry Pi 5 on 2026-09-28: reading
`/proc/stat` takes less than 0.073 ms, one `vcgencmd` fork takes 1.5 ms, and a
whole answer to `/api/pi` takes 9.9 ms.

So nothing here forks. Everything is a file under `/proc`, which is the kernel
answering out of memory it already holds. A whole reading costs 0.42 ms on that
same Pi while the emulator runs, and 0.13 ms while it does not. Asked for as a
request of its own, one answer costs the service 1.5 ms of a core, measured on
2026-10-12, and most of that is HTTP. That is why Activity Monitor is sent its
readings on one stream rather than asking for each.

**Every figure here is a difference between two moments.** The counters in
`/proc/stat` are totals since the board started, and a total says nothing about
now: a machine that was busy for an hour this morning carries that hour for as
long as it stays up. So a `Sampler` keeps the last sample and reports what has
changed since, which is what a load monitor has always done.

That has three consequences worth knowing. The first reading has nothing to
compare against and says `None` rather than a figure it cannot have. So does
the first after nobody has asked for a while, because a difference across an
hour is the average of that hour, and a window opened now would show it as
what the board is doing now. And whoever asks keeps a sampler of their own: a
stream has its own, and `/api/activity` shares one among everybody who asks it,
so two browsers asking there shorten each other's window. The percentages stay
right either way, because they are measured against the real time between the
two samples rather than against an interval anybody assumed.

The load is the one figure that is not measured per caller. It is an average
over up to fifteen minutes, so one `LoadAverage` is fed by a thread of its own
every few seconds, whether anybody asks or not, and every reading reads it.
"""

import math
import os
import pathlib
import threading
import time

from . import emulator, hardware, pi

#: Where the kernel reports itself. Named rather than written into each
#: function, so a test points them at its own directory.
STAT = pathlib.Path("/proc/stat")
PROCESSES = pathlib.Path("/proc")

#: The least and the most of its time a core can be busy for: 0.0, none of it,
#: and 1.0, all of it. A share outside them is a counter that moved oddly, and
#: is held to them, as the kernel's admin does in `busy_share.hpp`.
BUSY_SHARE_LEAST = 0.0
BUSY_SHARE_MOST = 1.0

#: What a share is multiplied by to be read as a percentage: 100.
PERCENT = 100

#: How often the load takes a sample, in seconds: 5. Its three figures change
#: once in this time, which is also how often Activity Monitor's load chart
#: takes a column.
LOAD_SAMPLE_SECONDS = 5.0

#: The time constants of the three load figures, in seconds: 60, 300 and 900,
#: so one, five and fifteen minutes. A sample that lasts a figure's time
#: constant makes up 1 - 1/e of it. The same as the kernel's admin uses in
#: `load_average.hpp`, so one sentence on the page is true of both.
LOAD_ONE_MINUTE_SECONDS = 60.0
LOAD_FIVE_MINUTES_SECONDS = 300.0
LOAD_FIFTEEN_MINUTES_SECONDS = 900.0

#: Which fields of a `cpu` line in `/proc/stat` are time the core spent doing
#: nothing, counted from the first field after the name: idle and iowait, in
#: the order the kernel writes them.
IDLE_FIELDS = (3, 4)

#: How many of those counters tick per second. The kernel reports its times in
#: these rather than in seconds, and the value is the same on every Raspberry
#: Pi OS build, which is exactly why it is asked for rather than written down.
TICKS_PER_SECOND = os.sysconf("SC_CLK_TCK")

#: Which fields of `/proc/<pid>/stat` are the time the process itself spent on
#: a core, and when it started, as indices after the process name. The name is
#: in brackets and may hold spaces, so everything is counted from the closing
#: bracket rather than from the beginning of the line.
UTIME_FIELD = 11
STIME_FIELD = 12
STARTTIME_FIELD = 19

#: How often a stream sends what the cores are doing: five times a second,
#: because a row of lamps that moves more slowly reads as a figure rather than
#: as a monitor. Reading `/proc/stat` alone is the cheapest thing here.
CORES_EVERY_SECONDS = 0.2

#: How often it sends everything else: the memory, the load and what the
#: emulator costs. Twice a second, which is how often the emulator's chart takes
#: a column, and the share it shows is worked out over that half second.
REST_EVERY_SECONDS = 0.5

#: How old a sample may be and still be compared against. A sample older than
#: this was left by a window that has since been closed, and what changed since
#: then is not what the board is doing now.
COMPARABLE_FOR_SECONDS = 5

#: Which process is the emulator, once it has been found. Checked against its
#: own name on every reading, so a stale number answers nothing: the scan below
#: walks a few hundred directories, and doing that at every reading would cost
#: more than everything else here put together.
_PID = None

#: How often to look for the emulator while it is not running. Finding it
#: costs a read per process, which is 5.6 ms on a Pi 5 against the 0.07 ms
#: everything else here comes to, and a machine that is switched off stays
#: switched off for minutes rather than for a second. When it is running there
#: is nothing to look for: the number is already known and checking it is one
#: read.
LOOK_EVERY_SECONDS = 5

#: When that last happened, or None.
_LOOKED_AT = None


class Sampler:
    """One caller's last samples, so what it is told is what changed since it
    last asked.

    The cores and the emulator are sampled apart, each against its own last
    sample, because a stream sends them at different rates: a share of the
    cores over the last fifth of a second, and the emulator's over the last half.
    """

    def __init__(self):
        #: The last sample of the cores, as (when, cores), and of the emulator,
        #: as (when, its ticks), or None before the first. `when` is the
        #: monotonic clock, because the wall clock can step.
        self.last_cores = None
        self.last_ticks = None

    def cores(self):
        """What each core has been doing since the last time this was asked.

        @returns list of percentages in the kernel's own order, or None where
          there is nothing to compare against.
        """
        now = time.monotonic()
        cores = _cpu_times()
        before = _comparable(self.last_cores, now)
        self.last_cores = (now, cores)
        return _busy(cores, before[1] if before else None)

    def rest(self):
        """Everything a monitor draws but the cores.

        @returns dict with `model`, `board`, `load`, `memory` and `emulator`.
          Anything that could not be read is None, and the window draws that as
          empty rather than as zero. `model` and `board` say which board this
          is, read where the Raspberry Pi window reads them.
        """
        now = time.monotonic()
        ticks = _emulator_ticks()
        before = _comparable(self.last_ticks, now)
        self.last_ticks = (now, ticks)
        return {
            "model": hardware.model(),
            "board": hardware.board(),
            "load": _load(),
            "memory": pi.memory(),
            "emulator": _emulator(ticks, before[1] if before else None,
                                  now - before[0] if before else 0),
        }

    def readings(self):
        """Everything a monitor draws, in one answer.

        @returns dict with `model`, `board`, `cores`, `load`, `memory` and
          `emulator`, as `rest` and `cores` answer them.
        """
        return {**self.rest(), "cores": self.cores()}


class LoadAverage:
    """How busy the board has been: the cores' busy shares added up, over one,
    five and fifteen minutes, so 1.0 is one core fully busy and four cores
    fully busy read 4.0.

    The same figure the kernel's admin reports, worked out the same way
    (`interface/admin-board/load_average.cpp` of the fork). Each sample is the
    busy shares of the cores since the sample before, added up, and each of
    the three figures moves towards it with its own time constant. They start
    at 0, so a board that has been busy for a minute reads 0.63 of it on the
    one-minute figure.

    It is not the Linux load average of `/proc/loadavg`. That one counts the
    processes waiting for a core as well as the ones on it, so it is not the
    figure Activity Monitor explains under its Load.

    An average is a history, so it has to be fed whether anybody asks or not:
    `keep_the_load` does that every LOAD_SAMPLE_SECONDS. Pure apart from the
    lock, so a test feeds it its own clock.
    """

    def __init__(self):
        #: Whether the cores have been read once; False at the start.
        self.started = False
        #: The time of the last sample on the monotonic clock, in seconds; 0
        #: at the start.
        self.last_at = 0.0
        #: The cores at the last sample, as `_cpu_times` reads them; empty at
        #: the start.
        self.last = {}
        #: The one, five and fifteen minute figures, each from 0 to the count
        #: of cores; 0 at the start.
        self.one = 0.0
        self.five = 0.0
        self.fifteen = 0.0
        #: Held while a sample is taken or the figures are read, because the
        #: thread that samples and the requests that read are different
        #: threads.
        self.lock = threading.Lock()

    def update(self, now, cores):
        """Takes a sample.

        @param now - The time in seconds on a clock that only goes forward.
        @param cores - What `_cpu_times` just read.

        The first sample that finds cores only remembers them. One that finds
        none leaves the figures as they were. One whose cores are not the ones
        of the sample before starts again from them and keeps the figures, so
        a core that comes out of a sleep state costs one sample rather than a
        figure that jumps.
        """
        if not cores:
            return
        with self.lock:
            if self.started and set(cores) == set(self.last):
                interval = now - self.last_at
                busy = sum(_busy_share(self.last[name], cores[name]) for name in cores)
                self.one = _weighted(self.one, busy, interval, LOAD_ONE_MINUTE_SECONDS)
                self.five = _weighted(self.five, busy, interval, LOAD_FIVE_MINUTES_SECONDS)
                self.fifteen = _weighted(self.fifteen, busy, interval,
                                         LOAD_FIFTEEN_MINUTES_SECONDS)
            self.last = cores
            self.last_at = now
            self.started = True

    def reading(self):
        """The load, and what it is read against.

        @returns dict with `one`, `five`, `fifteen` and `cores`, or None while
          no cores have been read.

        The core count travels with the figures because they mean nothing
        without it: 4.0 is a board working flat out on four cores and one
        four times too busy for one.
        """
        with self.lock:
            if not self.started:
                return None
            return {"one": self.one, "five": self.five, "fifteen": self.fifteen,
                    "cores": len(self.last)}


#: The sampler `/api/activity` answers from, which everybody asking that route
#: shares.
_SHARED = Sampler()

#: The load, one for the service, which `keep_the_load` feeds and every
#: reading reads.
_LOAD = LoadAverage()

#: Whether `keep_the_load` has started its thread, and the lock that makes
#: starting it once safe.
_KEEPING = False
_STARTING = threading.Lock()


def sample_the_load(now):
    """Takes one sample of the load from `/proc/stat`.

    @param now - The time in seconds on the monotonic clock.
    """
    _LOAD.update(now, _cpu_times())


def keep_the_load():
    """Starts the thread that samples the load every LOAD_SAMPLE_SECONDS.

    Once per service. It lives as long as the service does, and a daemon
    thread is what lets the service stop without waiting for it. Reading
    `/proc/stat` is the cheapest reading here, so a sample every five seconds
    costs nothing worth measuring.
    """
    global _KEEPING
    with _STARTING:
        if _KEEPING:
            return
        _KEEPING = True
    threading.Thread(target=_keeping, name="load", daemon=True).start()


def _keeping():
    """Samples the load for as long as the service runs."""
    while True:
        sample_the_load(time.monotonic())
        time.sleep(LOAD_SAMPLE_SECONDS)


def readings():
    """Everything a monitor draws, against the last sample anybody asked for.

    @returns dict as `Sampler.readings` describes it.
    """
    return _SHARED.readings()


def forget():
    """Throws the shared sample, the load and the process number away, so a
    test starts from the state a service that has just come up is in."""
    global _PID, _LOOKED_AT, _LOAD
    _SHARED.last_cores = None
    _SHARED.last_ticks = None
    _LOAD = LoadAverage()
    _PID = None
    _LOOKED_AT = None


def _comparable(last, now):
    """@returns the last sample where it is recent enough to compare against,
    and None where there is none or it is older than COMPARABLE_FOR_SECONDS."""
    return last if last and now - last[0] <= COMPARABLE_FOR_SECONDS else None


def _cpu_times():
    """How long every core has been busy and how long it has existed.

    @returns dict of the kernel's own name for each core, such as `cpu0`, to
      (busy ticks, total ticks). Empty where `/proc/stat` cannot be read.

    The summary line the kernel writes first is left out. It is the sum of the
    others, and a monitor that draws one bar per core has no use for it.
    """
    found = {}
    try:
        lines = STAT.read_text().splitlines()
    except OSError:
        return found

    for line in lines:
        fields = line.split()
        name = fields[0] if fields else ""
        if not name.startswith("cpu") or name == "cpu":
            continue
        try:
            times = [int(field) for field in fields[1:]]
        except ValueError:
            continue
        total = sum(times)
        idle = sum(times[field] for field in IDLE_FIELDS if field < len(times))
        found[name] = (total - idle, total)
    return found


def _busy(now, before):
    """What each core has been doing since the last reading.

    @param now - What `_cpu_times` just read.
    @param before - What it read last time, or None.
    @returns list of percentages in the kernel's own order, or None where
      there is nothing to compare against.

    A core that appears between two readings has no figure of its own yet and
    is reported as 0 rather than left out, so the window keeps one bar per core
    rather than changing shape underneath somebody.
    """
    if not now:
        return None
    if not before:
        return None

    return [round(_busy_share(before.get(name, now[name]), now[name]) * PERCENT, 1)
            for name in sorted(now)]


def _busy_share(before, after):
    """How much of the time between two readings a core was busy.

    @param before - (busy ticks, total ticks) at the first reading.
    @param after - The same at the second.
    @returns float from BUSY_SHARE_LEAST to BUSY_SHARE_MOST, and
      BUSY_SHARE_LEAST where no time passed between the two.
    """
    spent = after[1] - before[1]
    if spent <= 0:
        return BUSY_SHARE_LEAST
    share = (after[0] - before[0]) / spent
    return min(max(share, BUSY_SHARE_LEAST), BUSY_SHARE_MOST)


def _weighted(figure, busy, interval, constant):
    """Moves a load figure towards a sample.

    @param figure - The figure so far.
    @param busy - The cores' busy shares added up over the sample.
    @param interval - How many seconds the sample covers.
    @param constant - The figure's time constant in seconds, one of
      LOAD_ONE_MINUTE_SECONDS, LOAD_FIVE_MINUTES_SECONDS and
      LOAD_FIFTEEN_MINUTES_SECONDS.
    @returns The figure after the sample. The old one weighs
      exp(-interval / constant), so a sample that lasts the time constant
      makes up 1 - 1/e of it.
    """
    kept = math.exp(-interval / constant)
    return figure * kept + busy * (1 - kept)


def _load():
    """@returns The load as `LoadAverage.reading` answers it."""
    return _LOAD.reading()


def _emulator(ticks, before, seconds):
    """What the emulator has cost since the last reading.

    @param ticks - (its own ticks, its start time), or None where it is not
      running.
    @param before - The same from the reading before, or None.
    @param seconds - How long ago that reading was.
    @returns dict with `cpu_percent`, `memory_mb` and `uptime_seconds`, or None
      where the emulator is not running.

    The percentage is of one core, so a NeXTdimension running its second thread
    reads above 100 and nothing is wrong. `ps` would answer this too, and its
    answer is the average since the process started, which on a machine that
    has been up for days is a figure about last Tuesday.
    """
    if ticks is None or _PID is None:
        return None

    spent = None
    if before is not None and seconds > 0:
        spent = round((ticks[0] - before[0]) * 100 / (TICKS_PER_SECOND * seconds), 1)

    return {
        "cpu_percent": spent,
        "memory_mb": _emulator_memory(),
        "uptime_seconds": _emulator_uptime(ticks[1]),
    }


def _emulator_ticks():
    """@returns (ticks on a core, start time in ticks), or None.

    Both come out of the one line `/proc/<pid>/stat` holds, because reading it
    twice would be two answers about two moments.
    """
    pid = _emulator_pid()
    if pid is None:
        return None
    try:
        line = (PROCESSES / str(pid) / "stat").read_text()
        after = line[line.rindex(")") + 1:].split()
        return (int(after[UTIME_FIELD]) + int(after[STIME_FIELD]),
                int(after[STARTTIME_FIELD]))
    except (OSError, ValueError, IndexError):
        return None


def _emulator_memory():
    """@returns How much the emulator is holding, in megabytes, or None.

    The resident figure, which is the second field of `/proc/<pid>/statm` and
    is counted in pages.
    """
    pid = _emulator_pid()
    if pid is None:
        return None
    try:
        pages = int((PROCESSES / str(pid) / "statm").read_text().split()[1])
    except (OSError, ValueError, IndexError):
        return None
    return pages * os.sysconf("SC_PAGE_SIZE") // (1024 * 1024)


def _emulator_uptime(started_at):
    """@returns How long the emulator has been running, in seconds, or None.

    Its start is written down as how far into this boot it happened, so the
    board's own uptime is the other half of the sum.
    """
    try:
        booted_for = float((PROCESSES / "uptime").read_text().split()[0])
    except (OSError, ValueError, IndexError):
        return None
    return max(0, int(booted_for - started_at / TICKS_PER_SECOND))


def _emulator_pid():
    """Which process is the emulator.

    @returns int, or None where it is not running, or where the last look for
      it was too recent to be worth repeating.

    Kept between readings and checked against its own name each time. A process
    that has gone takes its number with it, and a number that now belongs to
    something else fails that check, which is what makes keeping it safe.

    Looking for it afresh is the expensive part, because it means a read per
    process on the machine. So while there is nothing to find, that happens
    every few seconds rather than every reading: an emulator that is not
    running is not about to be missed by a monitor that notices it five seconds
    later.
    """
    global _PID, _LOOKED_AT

    if _PID is not None and _named(_PID) == emulator.PROCESS:
        return _PID

    _PID = None
    now = time.monotonic()
    if _LOOKED_AT is not None and now - _LOOKED_AT < LOOK_EVERY_SECONDS:
        return None
    _LOOKED_AT = now

    try:
        entries = sorted(PROCESSES.iterdir())
    except OSError:
        return None

    for entry in entries:
        if not entry.name.isdigit():
            continue
        if _named(entry.name) == emulator.PROCESS:
            _PID = int(entry.name)
            return _PID
    return None


def _named(pid):
    """@returns What a process calls itself, or None where it has gone."""
    try:
        return (PROCESSES / str(pid) / "comm").read_text().strip()
    except OSError:
        return None
