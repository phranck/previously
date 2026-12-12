"""Previously BM's boot screen, drawn for a Linux framebuffer.

Previously BM shows the NeXT it emulates as a photo on a dark round gradient,
with the PREVIOUSLY wordmark under it, while the NeXT starts: the gradient
alone for a moment, then the photo and the wordmark fading in. The Linux image
shows the same screen from the initramfs until cage takes the screen, and the
same again, with a line under the wordmark, while the Pi shuts down.

Everything that decides how it looks is BM's. `boot_geometry` holds BM's
constants and the pictures under PICTURES are BM's photos and wordmark, both
generated from previously-bm by packaging/boot_screen.py. The arithmetic below
follows BM's C++ step for step, each function naming the one it follows,
because the Pi runs Python and nothing compiled of BM's:

- `lay_out`: `LayOut()` in core/boot/boot_layout.cpp;
- `Backdrop`: `Backdrop` and `ShadeAt()` in core/boot/boot_layout.cpp;
- `resampled` and `enlarged`: `Resample()` and `Enlarge()` in
  core/picture/resample.cpp;
- `laid`: `Laid()` in interface/boot/boot_picture.cpp;
- `threshold_at` and `level`: `ThresholdAt()` and `LevelOf()` in
  core/picture/dither.cpp, for a framebuffer of any channel depth;
- `eased`: `Eased()` in core/boot/boot_fade.cpp.

Knows nothing of a framebuffer device beyond its pixel format, so
`tests/test_boot_screen.py` tests it anywhere. previously/splash.py reads and
writes the framebuffer and keeps what this draws.
"""

import array
import collections
import math
import pathlib
import sys

from . import boot_geometry as geometry
from . import png

#: Where the package keeps the boot screen's pictures, which
#: packaging/boot_screen.py generates and packaging/build.py installs.
PICTURES = pathlib.Path("/usr/share/previously/boot-screen")

#: The photo each case shows, by the name `config.enclosure` gives the case:
#: the cube for the NeXT Computer and the NeXTcube, the station for every
#: NeXTstation, as BM's `DeviceOf()` decides.
PHOTOS = {"cube": "nextcube.png", "station": "nextstation.png"}
DEVICES = tuple(PHOTOS)

#: The wordmark, at the size BM's boot screen draws it on a screen of fewer
#: than twice `geometry.WORDMARK_ROWS` rows.
WORDMARK = "wordmark.png"

#: The shutdown screen's line, one picture for each of the wordmark's scales
#: from 1 up, as packaging/boot_screen.py draws them.
SHUTDOWN_LINE = "shutdown-%d.png"

#: The rows between the wordmark's foot and the shutdown line where the
#: wordmark is drawn once: `14`, half of BM's `kWordmarkGap`, so the line reads
#: as the wordmark's. It grows with the wordmark. BM has no shutdown screen, so
#: this is the Linux image's own.
SHUTDOWN_GAP = 14

#: How many steps a fade is drawn in each second: `30`, so the fade in of BM's
#: half a second is 15 pictures. BM draws one for each of the NeXT's frames;
#: here each is kept beforehand, and 15 keep the cache of a 4K screen below
#: 70 MB.
FADE_STEPS_PER_SECOND = 30

#: BM's fine channels: a byte's value times `256` (`av::kFineBits` in
#: core/picture/dither.hpp), a byte's largest as one, `0xFF00`, and the
#: largest a channel holds, `0xFFFF`.
FINE_BITS = 8
FINE_UNIT = 1 << FINE_BITS
FINE_FULL = 0xFF00
FINE_TOP = 0xFFFF

#: How much of a part shows as a whole number, all of it: `65536`, one past
#: FINE_TOP, as `kShownWhole` in interface/boot/boot_picture.cpp.
SHOWN_WHOLE = FINE_TOP + 1

#: A byte's largest value.
BYTE_MAX = 255

#: The 8 by 8 Bayer matrix of core/picture/dither.cpp, each place's rank.
BAYER = ((0, 32, 8, 40, 2, 34, 10, 42),
         (48, 16, 56, 24, 50, 18, 58, 26),
         (12, 44, 4, 36, 14, 46, 6, 38),
         (60, 28, 52, 20, 62, 30, 54, 22),
         (3, 35, 11, 43, 1, 33, 9, 41),
         (51, 19, 59, 27, 49, 17, 57, 25),
         (15, 47, 7, 39, 13, 45, 5, 37),
         (63, 31, 55, 23, 61, 29, 53, 21))
MATRIX_SIDE = len(BAYER)
MATRIX_MASK = MATRIX_SIDE - 1
MATRIX_PLACES = MATRIX_SIDE * MATRIX_SIDE

#: sRGB's transfer function, IEC 61966-2-1, as core/boot/boot_layout.cpp
#: writes it.
SRGB_ENCODED_KNEE = 0.04045
SRGB_LIGHT_KNEE = 0.0031308
SRGB_SLOPE = 12.92
SRGB_OFFSET = 0.055
SRGB_SCALE = 1.0 + SRGB_OFFSET
SRGB_EXPONENT = 2.4

#: Where each channel stands in a color written `0xRRGGBB`.
RED_SHIFT, GREEN_SHIFT = 16, 8

#: How often `eased` halves the time to find it on the curve: `40`, as
#: `kEasingSteps` in core/boot/boot_fade.cpp.
EASING_STEPS = 40

#: A rectangle of the screen: its left column, its top row, its width and its
#: height, all in pixels.
Box = collections.namedtuple("Box", "left top width height")

#: Where the boot screen's parts stand on one screen, as BM's `Layout`.
Layout = collections.namedtuple(
    "Layout", "device wordmark wordmark_scale middle_column middle_row reach")

#: A picture ready to lay over the gradient: its width, its height, and its
#: pixels row after row, each (red, green, blue, opacity) as fine values with
#: the color premultiplied, as BM's `av::FinePixel`.
Part = collections.namedtuple("Part", "width height pixels")

#: A framebuffer's pixel format: the bytes of one pixel, and each of red,
#: green and blue as (offset, length) in bits, as the kernel describes it.
Format = collections.namedtuple("Format", "size red green blue")


def rounded(value):
    """@returns int, `value` rounded half away from zero, as C's lround."""
    return math.floor(value + 0.5) if value >= 0 else -math.floor(-value + 0.5)


def truncated(dividend, divisor):
    """@returns int, the quotient rounded toward zero, as C++ divides."""
    quotient = abs(dividend) // divisor
    return quotient if dividend >= 0 else -quotient


# -- where the parts stand ---------------------------------------------------


def side_of(device):
    """@returns int, the side of the square a device's photo is fitted into on
    a screen of `geometry.SET_ROWS` rows. @param device - One of DEVICES."""
    return geometry.STATION_SIDE if device == "station" else geometry.CUBE_SIDE


def fitted(width, height, side):
    """@returns (int, int), a photo of `width` by `height` fitted into a square
    of `side` with its shape kept, as BM's `Fitted()`."""
    def proportion(shorter, longer):
        return max(1, rounded(side * shorter / longer))
    if width >= height:
        return side, proportion(height, width)
    return proportion(width, height), side


def start_around(middle, length):
    """@returns int, where a part of `length` starts so its middle stands at
    `middle`, as BM's `StartAround()`."""
    return rounded(middle - length * 0.5)


def lay_out(screen_width, screen_height, device, photo, wordmark):
    """Lays the boot screen out on one screen, as BM's `LayOut()`.

    @param screen_width - The screen's columns, from 1 up.
    @param screen_height - Its rows, from 1 up.
    @param device - One of DEVICES.
    @param photo - (width, height) of the device's photo, as kept.
    @param wordmark - (width, height) of the wordmark at its own pixels.
    @returns Layout: the device's side scaled from `geometry.SET_ROWS` to the
      screen's rows with the photo fitted into it, centered across with its
      middle at `geometry.DEVICE_MIDDLE` of the rows; the wordmark
      `geometry.WORDMARK_GAP` rows under it at its scale; the gradient's
      middle at the device's.
    """
    side = max(1, rounded(side_of(device) * screen_height / geometry.SET_ROWS))
    drawn_width, drawn_height = fitted(photo[0], photo[1], side)
    middle_column = screen_width * 0.5
    middle_row = screen_height * geometry.DEVICE_MIDDLE
    device_box = Box(start_around(middle_column, drawn_width),
                     start_around(middle_row, drawn_height), drawn_width, drawn_height)
    scale = max(1, screen_height // geometry.WORDMARK_ROWS)
    wordmark_width = wordmark[0] * scale
    wordmark_box = Box(start_around(middle_column, wordmark_width),
                       device_box.top + device_box.height + geometry.WORDMARK_GAP * scale,
                       wordmark_width, wordmark[1] * scale)
    reach = geometry.BACKDROP_REACH * screen_height / geometry.SET_ROWS
    return Layout(device_box, wordmark_box, scale, middle_column, middle_row, reach)


def under_the_wordmark(layout, line):
    """@returns Box, where the shutdown line stands: centered under the
    wordmark, SHUTDOWN_GAP rows below it at the wordmark's scale.
    @param layout - The Layout. @param line - (width, height) of the line."""
    return Box(start_around(layout.middle_column, line[0]),
               layout.wordmark.top + layout.wordmark.height + SHUTDOWN_GAP * layout.wordmark_scale,
               line[0], line[1])


# -- the gradient ------------------------------------------------------------


def light_of(encoded):
    """@returns float, the light an sRGB channel of 0 to 1 stands for."""
    if encoded <= SRGB_ENCODED_KNEE:
        return encoded / SRGB_SLOPE
    return ((encoded + SRGB_OFFSET) / SRGB_SCALE) ** SRGB_EXPONENT


def encoded_of(light):
    """@returns float, the sRGB channel of 0 to 1 that stands for a light."""
    if light <= SRGB_LIGHT_KNEE:
        return light * SRGB_SLOPE
    return SRGB_SCALE * light ** (1.0 / SRGB_EXPONENT) - SRGB_OFFSET


def shade_at(share):
    """@returns (int, int, int), the gradient's fine color `share` of the way
    from its middle, 0, to its reach, 1, blended in linear light, as BM's
    `ShadeAt()`."""
    def channel(shift):
        middle = light_of(((geometry.BACKDROP_MIDDLE >> shift) & BYTE_MAX) / BYTE_MAX)
        edge = light_of(((geometry.BACKDROP_EDGE >> shift) & BYTE_MAX) / BYTE_MAX)
        return rounded(encoded_of(middle + (edge - middle) * share) * BYTE_MAX * FINE_UNIT)
    return channel(RED_SHIFT), channel(GREEN_SHIFT), channel(0)


class Backdrop:
    """The gradient laid out for one screen, its colors worked out once for
    each `geometry.SHADES_PER_PIXEL`th of a pixel of distance from its middle,
    as BM's `Backdrop`.

    @param layout - The Layout, which says where the middle is and how far
      the gradient reaches.
    """

    def __init__(self, layout):
        self.middle_column = layout.middle_column
        self.middle_row = layout.middle_row
        reach = max(0.0, layout.reach)
        steps = math.ceil(reach * geometry.SHADES_PER_PIXEL) + 1
        self.shades = [shade_at(min(1.0, step / geometry.SHADES_PER_PIXEL / reach)
                                if reach > 0 else 1.0)
                       for step in range(steps)]

    def indices(self, row, first, end):
        """@returns list of int, the shade of each pixel of one row from
        column `first` up to `end`, as BM's `At()` finds it by distance."""
        down = row + 0.5 - self.middle_row
        down_squared = down * down
        last = len(self.shades) - 1
        per_pixel = geometry.SHADES_PER_PIXEL
        found = []
        for column in range(first, end):
            across = column + 0.5 - self.middle_column
            steps = math.sqrt(across * across + down_squared) * per_pixel
            found.append(rounded(steps) if steps < last else last)
        return found

    def at(self, column, row):
        """@returns (int, int, int), the fine color at one pixel."""
        return self.shades[self.indices(row, column, column + 1)[0]]


# -- the photo and the wordmark ----------------------------------------------


def premultiplied(rows, width, height):
    """@returns list of (float, float, float, float), each pixel of an RGBA
    picture as BM's `Premultiplied()`: its colors times its opacity, 0 to 255,
    and its opacity. @param rows - The rows, as `png.rgba` answers them."""
    pixels = []
    for line in rows[:height]:
        for at in range(0, width * 4, 4):
            red, green, blue, alpha = line[at:at + 4]
            share = alpha / BYTE_MAX
            pixels.append((red * share, green * share, blue * share, float(alpha)))
    return pixels


def fine_of(value):
    """@returns int, a channel of 0 to 255 as a fine one, 0 to FINE_FULL."""
    return min(FINE_FULL, max(0, rounded(value * FINE_UNIT)))


def fine_pixel(weighed):
    """@returns (int, int, int, int), a weighed pixel as a fine one, its color
    never above its opacity, as BM's `FinePixelOf()`."""
    alpha = fine_of(weighed[3])
    return (min(alpha, fine_of(weighed[0])), min(alpha, fine_of(weighed[1])),
            min(alpha, fine_of(weighed[2])), alpha)


def tents(from_size, to_size):
    """@returns list of list of (int, float), for each result pixel along one
    direction the source pixels its tent weighs and each one's share, as BM's
    `TentOf()` and `UnderTent()` find them."""
    scale = from_size / to_size
    radius = max(1.0, scale)
    found = []
    for index in range(to_size):
        center = (index + 0.5) * scale - 0.5
        taps = []
        for source in range(math.ceil(center - radius), math.floor(center + radius) + 1):
            weight = 1.0 - abs(source - center) / radius
            if weight > 0.0:
                taps.append((min(max(source, 0), from_size - 1), weight))
        total = sum(weight for _, weight in taps)
        found.append([(source, weight / total) for source, weight in taps])
    return found


def resampled(width, height, pixels, to_width, to_height):
    """A picture resized with a tent filter, across first and then down, as
    BM's `Resample()`.

    @param width - The picture's columns. @param height - Its rows.
    @param pixels - Its pixels, as `premultiplied` answers them.
    @param to_width - The result's columns, from 1 up.
    @param to_height - Its rows, from 1 up.
    @returns Part.
    """
    across = tents(width, to_width)
    step = []
    for row in range(height):
        line = pixels[row * width:(row + 1) * width]
        step.append([tuple(sum(line[source][channel] * share for source, share in taps)
                           for channel in range(4)) for taps in across])
    result = []
    for taps in tents(height, to_height):
        for column in range(to_width):
            result.append(fine_pixel(tuple(sum(step[source][column][channel] * share
                                               for source, share in taps)
                                           for channel in range(4))))
    return Part(to_width, to_height, result)


def enlarged(width, height, pixels, scale):
    """@returns Part, a picture with each pixel drawn as a square of `scale`,
    as BM's `Enlarge()`. @param pixels - As `premultiplied` answers them."""
    result = []
    for row in range(height * scale):
        line = pixels[(row // scale) * width:(row // scale + 1) * width]
        for column in range(width * scale):
            result.append(fine_pixel(line[column // scale]))
    return Part(width * scale, height * scale, result)


def picture(name, directory=None):
    """@returns (int, int, list), one of the pictures under PICTURES, as its
    width, its height and its pixels as `premultiplied` answers them.
    @param directory - Where to read it, PICTURES where left out."""
    width, height, rows = png.rgba(((directory or PICTURES) / name).read_bytes())
    return width, height, premultiplied(rows, width, height)


# -- laying a part over the gradient -----------------------------------------


def laid(under, over, shown):
    """@returns (int, int, int), a part's pixel laid over the gradient's color
    under it, as BM's `Laid()`.

    @param under - The gradient's fine color there.
    @param over - The part's fine pixel, premultiplied.
    @param shown - How much of the part shows, 0 to SHOWN_WHOLE.
    """
    alpha = over[3]
    result = []
    for channel in range(3):
        base = under[channel]
        change = over[channel] - (base * alpha) // FINE_FULL
        result.append(min(FINE_TOP, max(0, base + truncated(change * shown, SHOWN_WHOLE))))
    return tuple(result)


def shown_whole(shown):
    """@returns int, a share of 0 to 1 as 0 to SHOWN_WHOLE, as BM's `DrawPart()`
    takes it."""
    return rounded(min(1.0, max(0.0, shown)) * SHOWN_WHOLE)


# -- dithering into the framebuffer's pixels ---------------------------------


def threshold_at(column, row):
    """@returns int, the share of a level, in 256ths, a place adds before its
    channel is cut to a level, as BM's `ThresholdAt()`."""
    rank = BAYER[row & MATRIX_MASK][column & MATRIX_MASK]
    return (rank * FINE_UNIT + FINE_UNIT // 2) // MATRIX_PLACES


def level(fine, largest, threshold):
    """@returns int, one channel's level, 0 to `largest`, as BM's `LevelOf()`:
    `largest` is 31 for RGB565's red, 63 for its green, 255 for a byte."""
    return min(largest, ((fine * largest) // BYTE_MAX + threshold) >> FINE_BITS)


class Packer:
    """Turns fine colors into a framebuffer's pixels, dithered.

    @param pixel_format - The Format.
    """

    def __init__(self, pixel_format):
        self.size = pixel_format.size
        self.channels = [(offset, (1 << length) - 1)
                         for offset, length in (pixel_format.red, pixel_format.green,
                                                pixel_format.blue)]
        self.thresholds = [[threshold_at(column, row) for column in range(MATRIX_SIDE)]
                           for row in range(MATRIX_SIDE)]

    def value(self, color, column, row):
        """@returns int, a fine color as the pixel at that place."""
        threshold = self.thresholds[row & MATRIX_MASK][column & MATRIX_MASK]
        packed = 0
        for fine, (offset, largest) in zip(color, self.channels):
            packed |= level(fine, largest, threshold) << offset
        return packed

    def table(self, colors, row):
        """@returns list of list of int: for each column of the matrix, every
        one of `colors` as the pixel in that column of `row`. A row of the
        gradient is then looked up rather than dithered pixel by pixel."""
        return [[self.value(color, column, row) for color in colors]
                for column in range(MATRIX_SIDE)]

    def bytes_of(self, values):
        """@returns bytes, pixel values in the framebuffer's byte order, low
        byte first as the Pi stores them."""
        typecode = {2: "H", 4: "I"}.get(self.size)
        if typecode is not None and array.array(typecode).itemsize == self.size:
            packed = array.array(typecode, values)
            if sys.byteorder == "big":
                packed.byteswap()
            return packed.tobytes()
        return b"".join(value.to_bytes(self.size, "little") for value in values)


# -- whole pictures ----------------------------------------------------------


def backdrop_frame(screen_width, screen_height, stride, packer, backdrop):
    """@returns bytes, the gradient over the whole screen as the framebuffer
    holds it: `stride` bytes to a row, as BM's `DrawBackdrop()` draws it."""
    frame = bytearray(stride * screen_height)
    row_bytes = screen_width * packer.size
    tables = [packer.table(backdrop.shades, row) for row in range(MATRIX_SIDE)]
    for row in range(screen_height):
        table = tables[row & MATRIX_MASK]
        indices = backdrop.indices(row, 0, screen_width)
        values = [table[column & MATRIX_MASK][shade] for column, shade in enumerate(indices)]
        frame[row * stride:row * stride + row_bytes] = packer.bytes_of(values)
    return bytes(frame)


def clipped(box, screen_width, screen_height):
    """@returns Box, the part of `box` on the screen, which may be empty."""
    left, top = max(0, box.left), max(0, box.top)
    right = min(screen_width, box.left + box.width)
    bottom = min(screen_height, box.top + box.height)
    return Box(left, top, max(0, right - left), max(0, bottom - top))


def under(backdrop, box):
    """@returns list of (int, int, int), the gradient's fine colors in a box,
    row after row, which a part is laid over, as BM's `BackdropUnder()`."""
    colors = []
    for row in range(box.top, box.top + box.height):
        colors += [backdrop.shades[index]
                   for index in backdrop.indices(row, box.left, box.left + box.width)]
    return colors


def part_rows(box, part, beneath, shown, packer, screen_width, screen_height):
    """A part laid over the gradient at how much of it shows, as BM's
    `DrawPart()` draws it.

    @param box - Where the part stands, as large as its pixels.
    @param part - The Part. @param beneath - `under` for that box.
    @param shown - How much of it shows, 0 to 1.
    @param packer - The Packer.
    @returns (Box, bytes): the part of the box on the screen, and its pixels
      row after row, as many bytes to a row as it is wide.
    """
    on_screen = clipped(box, screen_width, screen_height)
    share = shown_whole(shown)
    values = []
    for row in range(on_screen.top, on_screen.top + on_screen.height):
        start = (row - box.top) * box.width
        for column in range(on_screen.left, on_screen.left + on_screen.width):
            at = start + column - box.left
            values.append(packer.value(laid(beneath[at], part.pixels[at], share), column, row))
    return on_screen, packer.bytes_of(values)


def placed(frame, stride, size, on_screen, rows):
    """Writes a part's rows into a whole frame.

    @param frame - bytearray of the frame, changed in place.
    @param stride - Its bytes to a row. @param size - Its bytes to a pixel.
    @param on_screen - Where the rows go, as `part_rows` answers.
    @param rows - Their bytes.
    """
    row_bytes = on_screen.width * size
    for row in range(on_screen.height):
        at = (on_screen.top + row) * stride + on_screen.left * size
        frame[at:at + row_bytes] = rows[row * row_bytes:(row + 1) * row_bytes]


# -- the fade ----------------------------------------------------------------


def along(first, second, at):
    """@returns float, a cubic Bézier from 0 to 1 along one axis, as BM's
    `Along()`."""
    rest = 1.0 - at
    return 3.0 * rest * rest * at * first + 3.0 * rest * at * at * second + at * at * at


def eased(share, easing=None):
    """@returns float, the progress CSS's `ease-in-out` gives at a share of
    the time, as BM's `Eased()`. @param easing - (x1, y1, x2, y2),
    `geometry.EASE_IN_OUT` where left out."""
    x1, y1, x2, y2 = easing or geometry.EASE_IN_OUT
    time = min(1.0, max(0.0, share))
    first, second = min(1.0, max(0.0, x1)), min(1.0, max(0.0, x2))
    low, high = 0.0, 1.0
    for _ in range(EASING_STEPS):
        at = (low + high) / 2.0
        if along(first, second, at) < time:
            low = at
        else:
            high = at
    return along(y1, y2, (low + high) / 2.0)


def fade_in_steps():
    """@returns list of (float, float): for each step of the fade in, the
    seconds from its start at which it is drawn and how much of the parts it
    shows, the last showing all of them."""
    count = max(1, math.ceil(geometry.FADE_IN_SECONDS * FADE_STEPS_PER_SECOND))
    return [(geometry.FADE_IN_SECONDS * step / count, eased(step / count))
            for step in range(1, count + 1)]
