"""Draws Previously BM's boot screen onto a framebuffer while the Pi starts,
the same screen with a line under the wordmark while it shuts down, and keeps
both laid out for the screen there is.

    python3 -m previously.splash fb0
    python3 -m previously.splash fb0 shutdown
    python3 -m previously.splash fb0 --into DIRECTORY

The boot screen is the one Previously BM's kernel shows (previously/
boot_screen.py): the NeXT the emulator runs as a photo on a dark round
gradient, with the PREVIOUSLY wordmark under it, the gradient alone for half a
second and then the photo and the wordmark fading in. The NeXT is a NeXTcube or
a NeXTstation as previous.cfg names the machine at that boot.

Drawing it takes the Pi far longer than a boot may wait, so the package's
initramfs hook runs the third command while an initramfs is built. It lays
everything out once for fb0 as it is at that moment and keeps it under CACHE:
the gradient over the whole screen, each step of the fade for both NeXTs, and
the shutdown screen for both. It puts the gradient into the initramfs, with
what that screen is, in the form /sys/class/graphics/fb0 says it. The
package's script in local-bottom copies the gradient onto fb0 once the root is
mounted, where the console is switched on and fb0 is still that screen, and
writes down when, in SINCE. vc4 comes up in the initramfs as well, so that is
the first moment the Pi can show anything after the firmware.

previously-splash@.service runs the first command when udev sees a framebuffer
appear, which on a Raspberry Pi is vc4's, and again when systemd replays
udev's events for one that appeared in the initramfs. It reads which NeXT
previous.cfg names, waits until the gradient has stood alone for BM's delay,
and draws the fade in out of the cache, step by step at its time. From there
the screen stands until cage takes it. Where the gradient is not on the
screen yet, it draws that first. Where nothing is kept for the screen, it
leaves the word STALE, and previously-initramfs.service builds the initramfs,
and with it the cache, again two minutes after the boot.

previously-splash-shutdown.service runs the second when it stops, which on the
way down is after the console, so cage has given the screen back and the text
console has redrawn it. It draws the kept shutdown screen of the NeXT
previous.cfg names, which stands until the Pi goes dark.

The kernel's own fullscreen logo cannot do this. It draws only on a framebuffer
that exists before `late_initcall_sync`, because `fb_find_logo` in
drivers/video/logo/logo.c answers nothing once `logos_freed` is set. vc4 is a
module and arrives later, so the logo is drawn on the firmware's framebuffer
alone, which stood for 1.4 s at 720 by 480 on a Pi 4 on 24.10.2026.

Each pixel is written in the framebuffer's own format, as the kernel describes
it through FBIOGET_VSCREENINFO, and dithered into it as BM dithers into
RGB565, so the same screen is right at 16 bits a pixel on a Pi 4 and at
whatever another board uses.

Every command runs as root: reading which NeXT previous.cfg names means
reading the home of the user who owns the emulator, and laying out writes the
cache. The units hold everything else read-only.
"""

import fcntl
import json
import pathlib
import re
import struct
import sys
import tempfile
import time

from . import boot_geometry, boot_screen, config, setup
from .settings import Settings

#: The screens there are: the one shown while the Pi starts and the one shown
#: while it shuts down.
KINDS = ("boot", "shutdown")

#: Where the screens laid out for each framebuffer are kept, one directory for
#: each screen there has been, named after what it is. Under /var/cache, since
#: everything there is laid out again from the package's pictures when it is
#: gone, which the package does at every upgrade.
CACHE = pathlib.Path("/var/cache/previously/boot-screen")

#: What the cache keeps for one screen: the gradient over the whole of it, for
#: each NeXT the steps of the fade and where they go, and its shutdown screen,
#: and last a word that says all of them are there.
BACKDROP = "backdrop"
FADE = "%s-fade"
FADE_INDEX = "%s-fade.json"
SHUTDOWN = "%s-shutdown"
COMPLETE = "complete"

#: When the initramfs drew the gradient, in seconds since the boot as
#: /proc/uptime says it. In /run, which initramfs-tools moves onto the root
#: (`mount -n -o move /run ${rootmnt}/run` in its init), so the drawing unit
#: reads it, and gone at the next boot. `packaging/build.py` writes the script
#: that writes it with the same path.
SINCE = pathlib.Path("/run/previously-boot-screen-since")

#: What the initramfs's script and the drawing unit leave where nothing was
#: kept for the screen there is, which has previously-initramfs.service build
#: the initramfs and the cache again. `packaging/build.py` names it to both.
STALE = pathlib.Path("/run/previously-initramfs-stale")

#: Where the framebuffers are, by the name udev hands over.
DEVICES = pathlib.Path("/dev")

#: What the firmware's framebuffer is called, which simplefb names it
#: (drivers/video/fbdev/simplefb.c in raspberrypi/linux). vc4 takes the screen
#: from it at another mode, so nothing is drawn or laid out for it.
FIRMWARE_FRAMEBUFFER = "simple"

#: What the gradient laid out for the initramfs and the screen it is for are
#: called, in the directory they are written into. `packaging/build.py` writes
#: the script that reads them with the same names.
FRAME = "frame"
GEOMETRY = "geometry"

#: The two requests from linux/fb.h, and the visual whose pixels are written as
#: red, green and blue bitfields.
FBIOGET_VSCREENINFO = 0x4600
FBIOGET_FSCREENINFO = 0x4602
FB_VISUAL_TRUECOLOR = 2

#: struct fb_var_screeninfo from linux/fb.h: forty unsigned 32 bit fields,
#: from xres to the last reserved one. The red, green and blue bitfields are
#: three each, offset, length and msb_right, starting at the ninth.
VAR_SCREENINFO = struct.Struct("=40I")

#: struct fb_fix_screeninfo from linux/fb.h, in the machine's own alignment,
#: because two of its fields are an unsigned long. The `0L` pads the end to
#: that alignment as the compiler does, because the kernel copies the whole of
#: its struct into the buffer and a shorter buffer would be written past.
FIX_SCREENINFO = struct.Struct("@16sLIIIIHHHILIIH2H0L")


class Unsupported(Exception):
    """A framebuffer this does not draw on, or a screen nothing is kept for."""


class Screen:
    """What a framebuffer is, as the kernel describes it.

    @param var - bytes of struct fb_var_screeninfo.
    @param fix - bytes of struct fb_fix_screeninfo.
    @raises Unsupported where its pixels are not red, green and blue
      bitfields in whole bytes.
    """

    def __init__(self, var, fix):
        fields = VAR_SCREENINFO.unpack(var)
        self.width, self.height = fields[0], fields[1]
        self.virtual_width, self.virtual_height = fields[2], fields[3]
        self.x_offset, self.y_offset = fields[4], fields[5]
        self.bits = fields[6]
        self.red, self.green, self.blue = fields[8:10], fields[11:13], fields[14:16]
        fixed = FIX_SCREENINFO.unpack(fix)
        self.name = fixed[0].split(b"\0", 1)[0].decode("ascii", "replace")
        self.visual = fixed[5]
        self.stride = fixed[9]
        if self.visual != FB_VISUAL_TRUECOLOR or self.bits % 8 or not self.bits:
            raise Unsupported("visual %d at %d bits a pixel" % (self.visual, self.bits))
        for offset, length in (self.red, self.green, self.blue):
            if not 0 < length <= 8 or offset + length > self.bits:
                raise Unsupported("a color of %d bits at bit %d of %d"
                                  % (length, offset, self.bits))

    @property
    def size(self):
        """@returns int, the bytes of one pixel."""
        return self.bits // 8

    @property
    def start(self):
        """@returns int, where the visible part begins in the device."""
        return self.y_offset * self.stride + self.x_offset * self.size

    def packer(self):
        """@returns boot_screen.Packer, which writes pixels in this format."""
        return boot_screen.Packer(boot_screen.Format(self.size, self.red, self.green, self.blue))


def geometry(screen):
    """@returns str, what the screen is, as /sys/class/graphics/fb0 says it:
    `virtual_size`, `bits_per_pixel`, `stride` and `pan`, one after another,
    which on next5 on 24.10.2026 was `1024,600 16 2048 0,0`.

    @param screen - The Screen.

    The initramfs compares this with what sysfs says as text, because a shell
    there has nothing else to compare with. A frame laid out for one screen
    and copied onto another is torn rather than a picture.
    """
    return "%d,%d %d %d %d,%d\n" % (screen.virtual_width, screen.virtual_height,
                                    screen.bits, screen.stride,
                                    screen.x_offset, screen.y_offset)


def kept_for(screen, cache=None):
    """@returns pathlib.Path, where the screens laid out for this screen are
    kept: a directory named after its geometry, such as
    `1024-600-16-2048-0-0`.

    @param screen - The Screen. @param cache - CACHE where left out.
    """
    return (cache or CACHE) / re.sub(r"[^0-9]+", "-", geometry(screen).strip())


def kept(directory):
    """@returns bool, whether everything for one screen is kept there."""
    return (directory / COMPLETE).is_file()


def build(screen, directory, pictures=None):
    """Lays the boot screen and the shutdown screen out for one screen and
    keeps them.

    @param screen - The Screen.
    @param directory - pathlib.Path where they are kept, replaced whole.
    @param pictures - Where the pictures are, `boot_screen.PICTURES` where
      left out.

    Written into a directory beside it and moved into place, so a boot that
    reads it while it is being written finds the last one whole or none.
    """
    packer = screen.packer()
    mark = boot_screen.picture(boot_screen.WORDMARK, pictures)
    directory.parent.mkdir(parents=True, exist_ok=True)
    scratch = pathlib.Path(tempfile.mkdtemp(dir=directory.parent))
    backdrop_frame = None
    for device in boot_screen.DEVICES:
        photo = boot_screen.picture(boot_screen.PHOTOS[device], pictures)
        layout = boot_screen.lay_out(screen.width, screen.height, device,
                                     photo[:2], mark[:2])
        backdrop = boot_screen.Backdrop(layout)
        if backdrop_frame is None:
            # The gradient's middle and reach follow the screen alone, so
            # both NeXTs stand on the same one.
            backdrop_frame = boot_screen.backdrop_frame(screen.width, screen.height,
                                                        screen.stride, packer, backdrop)
            (scratch / BACKDROP).write_bytes(backdrop_frame)
        parts = [(layout.device, boot_screen.resampled(*photo, *layout.device[2:])),
                 (layout.wordmark, boot_screen.enlarged(*mark, layout.wordmark_scale))]
        frame = bytearray(backdrop_frame)
        _keep_the_fade(scratch, device, screen, packer, backdrop, parts, frame)
        line = _shutdown_line(layout, pictures)
        parts = [(boot_screen.under_the_wordmark(layout, line[:2]),
                  boot_screen.enlarged(*line, 1))]
        for box, part in parts:
            on_screen, rows = boot_screen.part_rows(
                box, part, boot_screen.under(backdrop, box), 1.0, packer,
                screen.width, screen.height)
            boot_screen.placed(frame, screen.stride, screen.size, on_screen, rows)
        (scratch / (SHUTDOWN % device)).write_bytes(bytes(frame))
    (scratch / COMPLETE).write_text(boot_geometry.SOURCE + "\n", encoding="utf-8")
    scratch.chmod(0o755)
    if directory.exists():
        for old in directory.iterdir():
            old.unlink()
        directory.rmdir()
    scratch.rename(directory)


def _keep_the_fade(scratch, device, screen, packer, backdrop, parts, frame):
    """Keeps every step of one NeXT's fade in, and draws the last into a frame.

    @param scratch - pathlib.Path where it is kept.
    @param device - One of `boot_screen.DEVICES`.
    @param screen - The Screen. @param packer - Its Packer.
    @param backdrop - The `boot_screen.Backdrop` the parts lie on.
    @param parts - list of (Box, Part), the photo and the wordmark.
    @param frame - bytearray of the gradient, into which the parts are drawn
      whole, as the last step leaves them.

    The steps go into one file one after another, each the parts' rows in
    the order of `parts`, and the index says where on the screen each part's
    rows go and at what time each step is drawn.
    """
    beneath = [boot_screen.under(backdrop, box) for box, _ in parts]
    steps = boot_screen.fade_in_steps()
    boxes = []
    with open(scratch / (FADE % device), "wb") as fade:
        for number, (_, shown) in enumerate(steps):
            for (box, part), colors in zip(parts, beneath):
                on_screen, rows = boot_screen.part_rows(box, part, colors, shown, packer,
                                                        screen.width, screen.height)
                fade.write(rows)
                if number == 0:
                    boxes.append(list(on_screen))
                if number == len(steps) - 1:
                    boot_screen.placed(frame, screen.stride, screen.size, on_screen, rows)
    index = {"boxes": boxes, "times": [seconds for seconds, _ in steps]}
    (scratch / (FADE_INDEX % device)).write_text(json.dumps(index), encoding="utf-8")


def _shutdown_line(layout, pictures):
    """@returns (int, int, list), the shutdown line for the wordmark's scale,
    or for the largest there is where the wordmark is larger still."""
    scale = layout.wordmark_scale
    while scale > 1 and not ((pictures or boot_screen.PICTURES)
                             / (boot_screen.SHUTDOWN_LINE % scale)).is_file():
        scale -= 1
    return boot_screen.picture(boot_screen.SHUTDOWN_LINE % scale, pictures)


def machine_device():
    """@returns str, the NeXT previous.cfg names, as one of
    `boot_screen.DEVICES`: the cube where nobody owns the emulator yet or the
    file cannot be read, as BM shows the cube for a machine it does not know.
    """
    try:
        owner = setup.Owner.from_unit()
        path = Settings.load(home=owner.home).previous_config
        return config.read(path)["enclosure"]
    except (setup.Refused, config.NotReadable, OSError):
        return boot_screen.DEVICES[0]


def now():
    """@returns float, the seconds since the boot, the clock /proc/uptime
    counts, which the initramfs writes SINCE in."""
    return time.clock_gettime(time.CLOCK_BOOTTIME)


def _screen_of(device):
    """@returns Screen, what the kernel says of an open framebuffer.

    @param device - The open file.
    @raises Unsupported as Screen does.
    """
    var = bytearray(VAR_SCREENINFO.size)
    fix = bytearray(FIX_SCREENINFO.size)
    fcntl.ioctl(device, FBIOGET_VSCREENINFO, var)
    fcntl.ioctl(device, FBIOGET_FSCREENINFO, fix)
    return Screen(bytes(var), bytes(fix))


def _since():
    """@returns float, when the initramfs drew the gradient, or None where it
    did not."""
    try:
        return float(SINCE.read_text(encoding="ascii").split()[0])
    except (OSError, ValueError, IndexError):
        return None


def _write_rows(device, screen, box, rows):
    """Writes a part's rows onto the screen at its place.

    @param device - The open framebuffer. @param screen - Its Screen.
    @param box - Where they go, as `boot_screen.part_rows` answers.
    @param rows - Their bytes.
    """
    row_bytes = box[2] * screen.size
    for row in range(box[3]):
        device.seek(screen.start + (box[1] + row) * screen.stride + box[0] * screen.size)
        device.write(rows[row * row_bytes:(row + 1) * row_bytes])


def draw_boot(name, devices=None, cache=None):
    """Draws the boot screen onto one framebuffer and fades the NeXT in.

    @param name - The framebuffer's name, such as `fb0`.
    @param devices - Where the device files are, DEVICES where left out.
    @param cache - CACHE where left out.
    @raises Unsupported where nothing is kept for the screen, after leaving
      STALE, and as Screen does; OSError where the device cannot be opened.
    """
    with open((devices or DEVICES) / name, "r+b", buffering=0) as device:
        screen = _screen_of(device)
        directory = kept_for(screen, cache)
        if not kept(directory):
            try:
                STALE.touch()
            except OSError:
                pass
            raise Unsupported("nothing is laid out for this screen yet")
        machine = machine_device()
        since = _since()
        if since is None:
            device.seek(screen.start)
            device.write((directory / BACKDROP).read_bytes())
            since = now()
        index = json.loads((directory / (FADE_INDEX % machine)).read_text(encoding="utf-8"))
        steps = (directory / (FADE % machine)).read_bytes()
        boxes = index["boxes"]
        step_bytes = [box[2] * box[3] * screen.size for box in boxes]
        start = since + boot_geometry.DELAY_SECONDS
        at = 0
        for seconds in index["times"]:
            wait = start + seconds - now()
            if wait > 0:
                time.sleep(wait)
            for box, length in zip(boxes, step_bytes):
                _write_rows(device, screen, box, steps[at:at + length])
                at += length


def draw_shutdown(name, devices=None, cache=None):
    """Draws the shutdown screen of the NeXT previous.cfg names onto one
    framebuffer, as the whole of its screen.

    @param name - The framebuffer's name. @param devices - As `draw_boot`.
    @param cache - CACHE where left out.
    @raises Unsupported where nothing is kept for the screen, and as Screen
      does; OSError where the device cannot be opened.
    """
    with open((devices or DEVICES) / name, "r+b", buffering=0) as device:
        screen = _screen_of(device)
        directory = kept_for(screen, cache)
        if not kept(directory):
            raise Unsupported("nothing is laid out for this screen")
        device.seek(screen.start)
        device.write((directory / (SHUTDOWN % machine_device())).read_bytes())


def lay_out(name, into, devices=None, cache=None, pictures=None):
    """Lays both screens out for one framebuffer where nothing is kept for its
    screen yet, and writes the gradient and what that screen is for the
    initramfs to draw from.

    @param name - The framebuffer's name, such as `fb0`.
    @param into - pathlib.Path of the directory both go into, which is made
      where it is not there.
    @param devices - As `draw_boot` takes it. @param cache - CACHE where left
      out. @param pictures - As `build` takes it.
    @raises Unsupported where the framebuffer is the firmware's, and as
      `draw_boot` raises.
    """
    with open((devices or DEVICES) / name, "rb") as device:
        screen = _screen_of(device)
    if screen.name == FIRMWARE_FRAMEBUFFER:
        raise Unsupported("it is the firmware's, which vc4 takes the screen from")
    directory = kept_for(screen, cache)
    if not kept(directory):
        build(screen, directory, pictures)
    into.mkdir(parents=True, exist_ok=True)
    (into / FRAME).write_bytes((directory / BACKDROP).read_bytes())
    (into / GEOMETRY).write_text(geometry(screen), encoding="utf-8")


def main(argv=None):
    """@returns int, the exit status.

    @param argv - The framebuffer's name, and optionally which of KINDS to
      draw, the boot screen where left out. Or the framebuffer's name, then
      `--into` and a directory, to lay both out instead.
    """
    arguments = sys.argv[1:] if argv is None else argv
    into = None
    if len(arguments) == 3 and arguments[1] == "--into":
        into = pathlib.Path(arguments[2])
        arguments = arguments[:1]
    if not 1 <= len(arguments) <= 2 or "/" in arguments[0]:
        print("usage: python3 -m previously.splash fb0 [%s]\n"
              "       python3 -m previously.splash fb0 --into DIRECTORY"
              % "|".join(KINDS), file=sys.stderr)
        return 2
    name = arguments[0]
    if into is not None:
        try:
            lay_out(name, into)
        except (Unsupported, OSError) as failure:
            print("no boot screen laid out for %s: %s" % (name, failure), file=sys.stderr)
            return 1
        return 0
    kind = arguments[1] if len(arguments) == 2 else KINDS[0]
    if kind not in KINDS:
        print("no screen called %s" % kind, file=sys.stderr)
        return 2
    try:
        (draw_boot if kind == KINDS[0] else draw_shutdown)(name)
    except (Unsupported, OSError) as failure:
        print("no %s screen on %s: %s" % (kind, name, failure), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
