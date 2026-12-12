"""The boot and shutdown screens, drawn onto a framebuffer that is a file in
the test's own directory.

What is tested is what the drawer does with the screens previously.boot_screen
lays out: which it keeps for which screen, which NeXT it shows, when it draws
each step of the fade, and that the initramfs and the drawer put the same
bytes on the screen. How a screen looks is tests/test_boot_screen.py's. The
kernel's two answers about the framebuffer are replaced, because a test has no
framebuffer to ask, so they are built here the way linux/fb.h lays them out,
and the pictures are a few pixels each so a screen is laid out in moments.
"""

import types

import pytest
from PIL import Image

from previously import boot_screen, setup, splash


def screeninfo(width, height, bits, fields, stride, visual, name=b"vc4drmfb"):
    """@returns (bytes, bytes), the two structs the kernel answers with.

    @param fields - ((offset, length) of red, of green, of blue).
    @param visual - The visual, as linux/fb.h numbers them.
    @param name - What the driver calls its framebuffer.
    """
    var = [0] * 40
    var[0], var[1], var[2], var[3] = width, height, width, height
    var[6] = bits
    for index, (offset, length) in zip((8, 11, 14), fields):
        var[index], var[index + 1] = offset, length
    fix = splash.FIX_SCREENINFO.pack(name, 0, stride * height, 0, 0, visual,
                                     0, 0, 0, stride, 0, 0, 0, 0, 0, 0)
    return splash.VAR_SCREENINFO.pack(*var), fix


#: The visual of a framebuffer whose pixels are indices into a palette.
FB_VISUAL_PSEUDOCOLOR = 3

#: What vc4's framebuffer is on a Pi 4 and a Pi 5, read on 24.10.2026, and what
#: the firmware's was on a Pi 4.
RGB565 = ((11, 5), (5, 6), (0, 5))
XRGB8888 = ((16, 8), (8, 8), (0, 8))

#: A screen tall enough that the cube, the wordmark under it and the shutdown
#: line under that all stand on it: the cube 67 rows from row 57, the
#: wordmark at row 152 and the line at row 167.
WIDTH, HEIGHT = 160, 200

#: The rows the shutdown line stands from on that screen.
LINE_TOP = 167

#: Each picture as a few pixels of one color, (red, green, blue, opacity).
WHITE = (255, 255, 255, 255)
RED = (255, 0, 0, 255)
PICTURES = {boot_screen.PHOTOS["cube"]: (2, 2, WHITE),
            boot_screen.PHOTOS["station"]: (4, 1, RED),
            boot_screen.WORDMARK: (2, 1, WHITE),
            boot_screen.SHUTDOWN_LINE % 1: (3, 1, WHITE)}


@pytest.fixture
def machine(tmp_path, monkeypatch):
    """The pictures, the cache, /run and /dev in the test's directory, and the
    cube as the NeXT previous.cfg names.

    @returns types.SimpleNamespace whose `device` the test may change.
    """
    pictures = tmp_path / "pictures"
    pictures.mkdir()
    for name, (width, height, color) in PICTURES.items():
        Image.new("RGBA", (width, height), color).save(pictures / name)
    monkeypatch.setattr(boot_screen, "PICTURES", pictures)
    monkeypatch.setattr(splash, "CACHE", tmp_path / "cache")
    monkeypatch.setattr(splash, "SINCE", tmp_path / "since")
    monkeypatch.setattr(splash, "STALE", tmp_path / "stale")
    monkeypatch.setattr(splash, "DEVICES", tmp_path)
    chosen = types.SimpleNamespace(device="cube")
    monkeypatch.setattr(splash, "machine_device", lambda: chosen.device)
    return chosen


@pytest.fixture
def framebuffer(tmp_path, monkeypatch):
    """A framebuffer as a file, and the kernel's answers about it.

    @returns a function taking width, height, bits, fields, the visual, the
      driver's name for it and how many bytes each line has beyond its pixels,
      which makes the file and answers with its path and its stride.
    """
    answers = {}

    def ioctl(device, request, buffer):
        buffer[:] = answers[request]

    monkeypatch.setattr(splash.fcntl, "ioctl", ioctl)

    def make(width=WIDTH, height=HEIGHT, bits=32, fields=XRGB8888,
             visual=splash.FB_VISUAL_TRUECOLOR, name=b"vc4drmfb", padding=0):
        stride = width * bits // 8 + padding
        var, fix = screeninfo(width, height, bits, fields, stride, visual, name)
        answers[splash.FBIOGET_VSCREENINFO] = var
        answers[splash.FBIOGET_FSCREENINFO] = fix
        device = tmp_path / "fb0"
        device.write_bytes(bytes(stride * height))
        return device, stride

    return make


@pytest.fixture
def clock(monkeypatch):
    """The seconds since the boot, which only a sleep moves on.

    @returns types.SimpleNamespace: `now`, which the test sets, and `slept`,
      the time at the end of every sleep.
    """
    clock = types.SimpleNamespace(now=10.0, slept=[])

    def sleep(seconds):
        clock.now += seconds
        clock.slept.append(clock.now)

    monkeypatch.setattr(splash, "now", lambda: clock.now)
    monkeypatch.setattr(splash.time, "sleep", sleep)
    return clock


def laid_out(tmp_path):
    """Lays fb0 out as the initramfs hook does. @returns the frame's bytes."""
    assert splash.main(["fb0", "--into", str(tmp_path / "initramfs")]) == 0
    return (tmp_path / "initramfs" / splash.FRAME).read_bytes()


def kept(tmp_path, name):
    """@returns bytes, one file kept for the one screen laid out."""
    (directory,) = (tmp_path / "cache").iterdir()
    return (directory / name).read_bytes()


# -- laying out ----------------------------------------------------------------


def test_the_initramfs_gets_the_gradient_the_cache_keeps(tmp_path, machine, framebuffer):
    """The whole screen, padding and all, so the script copies it as it is."""
    _, stride = framebuffer(padding=8)

    frame = laid_out(tmp_path)

    assert frame == kept(tmp_path, splash.BACKDROP)
    assert len(frame) == stride * HEIGHT
    assert kept(tmp_path, splash.COMPLETE).decode().strip() == splash.boot_geometry.SOURCE


def test_sixteen_bits_a_pixel_is_laid_out_as_well(tmp_path, machine, framebuffer):
    """What vc4's framebuffer is on a Pi 4 and a Pi 5."""
    _, stride = framebuffer(bits=16, fields=RGB565, padding=4)

    assert len(laid_out(tmp_path)) == stride * HEIGHT


def test_a_screen_laid_out_once_is_kept(tmp_path, machine, framebuffer, monkeypatch):
    """Laying out takes the Pi seconds, and every initramfs build asks again."""
    framebuffer()
    first = laid_out(tmp_path)

    def build(*arguments):
        raise AssertionError("laid out again")

    monkeypatch.setattr(splash, "build", build)

    assert laid_out(tmp_path) == first


def test_the_cache_is_kept_under_the_screen_s_geometry(tmp_path, machine, framebuffer):
    framebuffer(bits=16, fields=RGB565)
    laid_out(tmp_path)

    assert [path.name for path in (tmp_path / "cache").iterdir()] == ["160-200-16-320-0-0"]


def test_the_geometry_is_said_the_way_sysfs_says_it():
    """virtual_size, bits_per_pixel, stride and pan, in that order and form, as
    /sys/class/graphics/fb0 gives them: `1024,600 16 2048 0,0` on next5 on
    24.10.2026. The initramfs compares the two as text."""
    screen = splash.Screen(*screeninfo(1024, 600, 16, RGB565, 2048, splash.FB_VISUAL_TRUECOLOR))

    assert splash.geometry(screen) == "1024,600 16 2048 0,0\n"


def test_nothing_is_laid_out_for_the_firmwares_framebuffer(
        tmp_path, machine, framebuffer, capsys):
    """vc4 takes the screen from it, so a frame laid out for it is one the
    initramfs would never find a screen for."""
    framebuffer(name=splash.FIRMWARE_FRAMEBUFFER.encode())
    into = tmp_path / "initramfs"

    assert splash.main(["fb0", "--into", str(into)]) == 1
    assert not into.exists()
    assert not (tmp_path / "cache").exists()
    assert "firmware" in capsys.readouterr().err


# -- the boot screen -----------------------------------------------------------


def changed_rows(drawn, other, stride):
    """@returns set of int, the rows in which two frames differ."""
    return {offset // stride for offset in range(len(drawn)) if drawn[offset] != other[offset]}


def test_the_nexts_fade_in_once_the_gradient_has_stood_alone(
        tmp_path, machine, framebuffer, clock):
    """The initramfs drew the gradient at 10 s. The NeXT starts to show half a
    second later, as on BM, and stands whole half a second after that."""
    device, stride = framebuffer()
    frame = laid_out(tmp_path)
    device.write_bytes(frame)
    splash.SINCE.write_text("10.00 3.20\n", encoding="ascii")
    clock.now = 10.2

    assert splash.main(["fb0"]) == 0

    assert clock.slept[0] == pytest.approx(10.0 + 0.5 + boot_screen.fade_in_steps()[0][0])
    assert clock.now == pytest.approx(11.0)
    drawn = device.read_bytes()
    assert drawn != frame
    assert min(changed_rows(drawn, kept(tmp_path, splash.SHUTDOWN % "cube"), stride)) \
        >= LINE_TOP


def test_without_the_initramfs_the_gradient_comes_first(
        tmp_path, machine, framebuffer, clock):
    """A board whose initramfs drew nothing still shows BM's whole screen,
    from the moment the drawer starts."""
    device, _ = framebuffer()
    laid_out(tmp_path)
    clock.now = 3.0

    assert splash.main(["fb0"]) == 0

    assert clock.now == pytest.approx(4.0)
    assert device.read_bytes()[:16] == kept(tmp_path, splash.BACKDROP)[:16]


def test_a_screen_nothing_is_kept_for_asks_for_the_initramfs(
        tmp_path, machine, framebuffer, clock, capsys):
    """Laying out there and then would take the boot far longer than it may
    wait, so it is left for previously-initramfs.service."""
    device, _ = framebuffer()

    assert splash.main(["fb0"]) == 1
    assert splash.STALE.exists()
    assert device.read_bytes() == bytes(len(device.read_bytes()))
    assert "nothing is laid out" in capsys.readouterr().err


@pytest.mark.parametrize("kind", ["boot", "shutdown"])
def test_the_next_shown_is_the_one_previous_cfg_names(
        tmp_path, machine, framebuffer, clock, kind):
    device, _ = framebuffer()
    laid_out(tmp_path)

    shown = {}
    for chosen in boot_screen.DEVICES:
        machine.device = chosen
        assert splash.main(["fb0", kind]) == 0
        shown[chosen] = device.read_bytes()

    assert shown["cube"] != shown["station"]
    if kind == "shutdown":
        assert shown["station"] == kept(tmp_path, splash.SHUTDOWN % "station")


def test_the_shutdown_screen_is_the_boot_screen_with_a_line_under_it(
        tmp_path, machine, framebuffer, clock):
    device, stride = framebuffer()
    laid_out(tmp_path)
    assert splash.main(["fb0"]) == 0
    booted = device.read_bytes()

    assert splash.main(["fb0", "shutdown"]) == 0

    assert changed_rows(device.read_bytes(), booted, stride) == {LINE_TOP}


# -- which NeXT ----------------------------------------------------------------


def test_a_machine_nobody_owns_yet_shows_the_cube(monkeypatch):
    """As BM shows the cube for a machine it does not know."""
    def nobody():
        raise setup.Refused("setup.no-owner")

    monkeypatch.setattr(splash.setup.Owner, "from_unit", nobody)

    assert splash.machine_device() == "cube"


def test_a_nextstation_shows_the_station(tmp_path, monkeypatch):
    """Read from the owner's previous.cfg, whose path the admin's settings name."""
    owner = types.SimpleNamespace(home=tmp_path)
    configured = tmp_path / "previous.cfg"
    monkeypatch.setattr(splash.setup.Owner, "from_unit", lambda: owner)
    monkeypatch.setattr(splash.Settings, "load", lambda home=None: types.SimpleNamespace(
        previous_config=configured if home == tmp_path else None))
    monkeypatch.setattr(splash.config, "read",
                        lambda path: {"enclosure": "station" if path == configured else None})

    assert splash.machine_device() == "station"


# -- what the drawer refuses ---------------------------------------------------


def test_a_framebuffer_that_is_not_true_color_is_left_alone(tmp_path, machine, framebuffer):
    """A palette's indices are no colors this could write."""
    framebuffer(bits=8, fields=((0, 8), (0, 8), (0, 8)), visual=FB_VISUAL_PSEUDOCOLOR)

    assert splash.main(["fb0", "--into", str(tmp_path / "initramfs")]) == 1


def test_colors_that_do_not_fit_the_pixel_are_left_alone(tmp_path, machine, framebuffer):
    """A framebuffer that says so is one this does not understand, and a pixel
    written past its own bytes lands on the next one."""
    framebuffer(bits=8, fields=RGB565)

    assert splash.main(["fb0", "--into", str(tmp_path / "initramfs")]) == 1


def test_the_name_has_to_be_a_framebuffers(capsys):
    """udev hands over a kernel name, and anything holding a separator is a
    path this does not open."""
    assert splash.main(["../tty1"]) == 2


def test_a_screen_nobody_has_is_refused(capsys):
    assert splash.main(["fb0", "farewell"]) == 2


def test_a_framebuffer_that_is_not_there_ends_quietly(tmp_path, machine, capsys):
    """The boot goes on without its screen, and the journal says why."""
    assert splash.main(["fb7"]) == 1
    said = capsys.readouterr().err
    assert "no boot screen on fb7" in said
    assert "No such file" in said


def test_the_structs_are_as_long_as_the_kernels():
    """Measured on a Pi 4 with the C compiler on 24.10.2026: 160 and 80 bytes.
    A shorter buffer would have the kernel write past its end."""
    assert splash.VAR_SCREENINFO.size == 160
    assert splash.FIX_SCREENINFO.size == 80
