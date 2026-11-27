"""What the Raspberry Pi underneath is doing.

A machine that boots straight into an emulator has nobody watching it.
Everything that goes wrong looks the same from the front, which is a screen
that does not change, so the difference between a stopped emulator, a sound
device that lost its stream and a board throttling itself is invisible unless
something says so.

Every reading here comes from a file or from vcgencmd, and every one of them
answers with None rather than an exception when it cannot be had. A window that
shows four readings and a gap is more use than one that shows an error.
"""

import pathlib
import re
import shutil
import subprocess

from . import emulator, hardware

#: How long to wait for vcgencmd. It answers in milliseconds, so anything
#: slower than this has gone wrong rather than got busy.
TIMEOUT_SECONDS = 5

#: What the bits of vcgencmd get_throttled mean. The low four are now, the high
#: four are since the machine last started, and they stay set once they have
#: been. From Raspberry Pi's own documentation.
#:
#: Names rather than words, because the browser shows these in whichever of its
#: six languages is in force and a word written here could only ever be in one.
#: `lang/en.js` and the rest carry them as `throttling.<name>`.
THROTTLING_NOW = {
    0: "under-voltage",
    1: "frequency-capped",
    2: "throttled",
    3: "temperature-limit",
}
THROTTLING_SINCE_BOOT = {
    16: "under-voltage",
    17: "frequency-capped",
    18: "throttled",
    19: "temperature-limit",
}

#: Where the chip's temperature stops being a number and becomes a warning:
#: from here a Pi 5 begins to slow itself down. Sent with the readings, so the
#: Raspberry Pi window marks the same temperature that `notifications.py` raises a
#: notification for.
TEMPERATURE_LIMIT_C = 80

#: Where the kernel reports what each sound card's playback stream is doing.
#: An emulator that opened a device once and never asks again leaves this at
#: "closed" while its own configuration still names the card, which is the one
#: failure that looks like nothing at all.
SOUND_CARDS = pathlib.Path("/proc/asound")

#: The file in `SOUND_CARDS` that lists every card with its full name. The
#: card's own `id` file holds only the short id.
CARD_LIST = "cards"

#: One card's first line in `CARD_LIST`: the number, the id in brackets padded
#: with spaces, the driver, and after the first " - " the full name. A dash
#: inside the driver's name (`vc4-hdmi`) has no spaces around it, so it is not
#: the separator.
CARD_LINE = re.compile(r"^\s*\d+\s+\[(?P<id>[^\]\s]+)\s*\]:\s.*?\s-\s(?P<name>\S.*?)\s*$")

#: What the kernel says about memory. Named here so a test can point it
#: somewhere else, the way it can with the sound cards above.
MEMINFO = pathlib.Path("/proc/meminfo")

#: What the kernel calls the boot it is running, a new one at every start.
#: Named here so a test can point it somewhere else.
BOOT_ID = pathlib.Path("/proc/sys/kernel/random/boot_id")

#: What the console writes down when the emulator ends badly, inside the
#: service's own runtime directory. One line each, and the whole file is gone
#: at every boot because that directory is a tmpfs. `setup.py` writes the line
#: that writes it, and `install.sh` carries the same lines.
CRASHES = "crashes"


def readings(runtime_directory=None):
    """Everything this window shows, in one answer.

    @param runtime_directory - pathlib.Path of the service's own, where the
      console writes down an emulator that ended badly. None leaves that one
      reading out, which is what a test that is asking about the board wants.
    @returns dict. Any reading that could not be had is None, and the page
      leaves that line empty rather than saying something untrue. `model` and
      `board` say which board this is, as `hardware.py` reads them, and the page
      shows the board's drawing over its model.
    """
    return {
        "model": hardware.model(),
        "board": hardware.board(),
        "uptime_seconds": _uptime_seconds(),
        "temperature_c": _temperature(),
        "temperature_limit_c": TEMPERATURE_LIMIT_C,
        "throttling": _throttling(),
        "emulator": _emulator(),
        "crashes": crashes(runtime_directory),
        "sound": _sound(),
        "disk": _disk(),
        "memory": memory(),
    }


def crashes(runtime_directory):
    """How often the emulator has ended badly since the board came up.

    @param runtime_directory - pathlib.Path of the service's own, or None.
    @returns dict with `count` and `last`, the second being when the last one
      was in seconds since the epoch. None where nothing is recorded, which is
      the ordinary state of a machine that is behaving.

    The console writes one line per crash, and that file lives on a tmpfs, so
    a board that has just started has none: what is in it is what happened
    since. Nothing here works out a date, which is the whole point of putting
    it there.

    Core dumps are the other answer to this question and this project takes
    neither. Debian sets the soft core limit to 0 for every user, so nothing
    is written; nine dumps of 37 MB each once sat in the home for two days and
    nobody read one. What somebody wants to know is that it crashed.
    """
    if runtime_directory is None:
        return None
    try:
        written = (runtime_directory / CRASHES).read_text().splitlines()
    except OSError:
        return None

    when = []
    for line in written:
        said = line.split()
        if said and said[0].isdigit():
            when.append(int(said[0]))
    if not when:
        return None
    return {"count": len(when), "last": max(when)}


def _uptime_seconds():
    """@returns How long the board has been up, in whole seconds, or None."""
    try:
        first = pathlib.Path("/proc/uptime").read_text().split()[0]
        return int(float(first))
    except (OSError, ValueError, IndexError):
        return None


def boot():
    """@returns str, what the kernel calls the boot it is running, or None
    where it will not say.

    A new one at every start of the board, which is what tells the page that
    the board has restarted. Whether a request for the status failed does not:
    one that falls into the restart waits for the board and comes back like
    any other, and on next5 on 24.10.2026 none of thirty failed.
    """
    return _first_line(BOOT_ID) or None


def _temperature():
    """@returns The chip's temperature in degrees, or None.

    vcgencmd answers `temp=52.1'C`, with an apostrophe where a degree sign
    would go.
    """
    answer = _vcgencmd("measure_temp")
    found = re.search(r"temp=([\d.]+)", answer)
    return float(found.group(1)) if found else None


def _throttling():
    """What the board has had to do about power and heat.

    @returns dict with `now` and `since_boot`, each a list of plain words, and
      `raw` as the number itself. None where vcgencmd cannot be asked.

    Said in words rather than as a bitfield, because a reader should not have
    to hold a table of bits to find out that the power supply is not enough.
    The two halves are kept apart: something happening now is a problem, and
    something that happened once may have been the moment a drive was plugged
    in.
    """
    answer = _vcgencmd("get_throttled")
    found = re.search(r"throttled=0x([0-9a-fA-F]+)", answer)
    if not found:
        return None

    bits = int(found.group(1), 16)
    return {
        "raw": bits,
        "now": [word for bit, word in THROTTLING_NOW.items() if bits & (1 << bit)],
        "since_boot": [word for bit, word in THROTTLING_SINCE_BOOT.items()
                       if bits & (1 << bit)],
    }


def _emulator():
    """What the emulator process is costing.

    @returns dict, or None where it is not running.

    Two threads run when a NeXTdimension is configured, so around 150 per cent
    of one core is ordinary here and says nothing is wrong.
    """
    answer = _ask(["ps", "-o", "etimes=,pcpu=,rss=", "-C", emulator.PROCESS])
    fields = answer.split()
    if len(fields) < 3:
        return None
    try:
        return {
            "uptime_seconds": int(fields[0]),
            "cpu_percent": float(fields[1]),
            "memory_mb": int(fields[2]) // 1024,
        }
    except ValueError:
        return None


def _sound():
    """Which card is playing, and what its stream is doing.

    @returns dict with `card` and `playing`, or None where there is no card.

    The card that matters is whichever one has a stream open. Where none has,
    the first is reported so the window can say which device sound would go to.
    """
    cards = []
    try:
        directories = sorted(SOUND_CARDS.glob("card*"))
    except OSError:
        return None

    full_names = _card_names()
    for directory in directories:
        short_id = _first_line(directory / "id")
        state = _first_line(directory / "pcm0p/sub0/status")
        if short_id is None:
            continue
        cards.append({
            "card": full_names.get(short_id, short_id),
            "playing": state == "state: RUNNING",
        })

    if not cards:
        return None
    return next((card for card in cards if card["playing"]), cards[0])


def _card_names():
    """The full name of each sound card, by the short id the kernel gives it.

    @returns dict from id to name, empty where `cards` cannot be read. A card
      missing from it is shown by its id.

    Each card's first line in `cards` reads ` 2 [mini           ]: USB-Audio -
    NeXT SoundBox mini`, with the id in brackets and the driver before the
    dash. The `id` file in the card's directory holds only that short id, and
    on next5 it reads `vc4hdmi0` where the full name is `vc4-hdmi-0`. The
    indented line under each card is its long name and is not matched.
    """
    try:
        lines = (SOUND_CARDS / CARD_LIST).read_text().splitlines()
    except OSError:
        return {}

    names = {}
    for line in lines:
        found = CARD_LINE.match(line)
        if found:
            names[found.group("id")] = found.group("name")
    return names


def _disk():
    """How much room is left where everything lives.

    @returns dict with `free_mb` and `used_percent`, or None.

    The disk image and the shared directory are both on the card, so this is
    the one number that decides whether either can grow.
    """
    try:
        usage = shutil.disk_usage("/")
    except OSError:
        return None
    return {
        "free_mb": usage.free // (1024 * 1024),
        "total_mb": usage.total // (1024 * 1024),
        "used_percent": round((usage.total - usage.free) * 100 / usage.total),
    }


def memory():
    """@returns dict with `total_mb` and `available_mb`, or None.

    Available rather than free, because Linux lends unused memory to the page
    cache and free alone makes a healthy machine look exhausted.

    Public, because `activity.py` answers the same question twice a second and
    a second reading of `/proc/meminfo` would be a second answer to it.
    """
    wanted = {"MemTotal": None, "MemAvailable": None}
    try:
        for line in MEMINFO.read_text().splitlines():
            key, _, rest = line.partition(":")
            if key in wanted:
                wanted[key] = int(rest.split()[0]) // 1024
    except (OSError, ValueError, IndexError):
        return None

    if wanted["MemTotal"] is None or wanted["MemAvailable"] is None:
        return None
    return {"total_mb": wanted["MemTotal"], "available_mb": wanted["MemAvailable"]}


def _first_line(path):
    """@returns The first line of a file, stripped, or None."""
    try:
        with path.open() as handle:
            return handle.readline().strip()
    except OSError:
        return None


def _vcgencmd(*arguments):
    """@returns What vcgencmd said, or an empty string."""
    return _ask(["vcgencmd", *arguments])


def _ask(command):
    """Runs a reading command.

    @param command - The argument list.
    @returns Its stripped output, or an empty string on any failure. Nothing
      here is worth an exception: a reading that cannot be had is a blank line
      in a window.
    """
    try:
        result = subprocess.run(
            command, capture_output=True, text=True,
            timeout=TIMEOUT_SECONDS, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return result.stdout.strip()
