#!/usr/bin/env python3
"""Generates the boot screen's pictures and geometry from Previously BM.

    .venv/bin/python packaging/boot_screen.py [--from CHECKOUT]

Previously BM draws its boot screen in the kernel: the NeXT it emulates as a
photo on a dark round gradient, with the PREVIOUSLY wordmark under it
(core/boot/boot_layout.hpp and interface/boot/ in phranck/previously-bm). The
Linux image shows the same screen, and Previously BM is its one source. This
reads it from a shallow clone of previously-bm's main, or from CHECKOUT where
one is named, and writes:

- `previously/boot_geometry.py`, every constant of BM's layout, gradient and
  fade, read out of its headers;
- `packaging/boot-screen/nextcube.png` and `nextstation.png`, BM's photos
  shrunk by BM's own `scripts/build/boot_photos.py`, pixel for pixel what
  BM's kernel resizes from;
- `packaging/boot-screen/wordmark.png`, the wordmark of the previously-admin
  submodule drawn by BM's own `scripts/build/svg_pictures.py` at the size BM's
  boot screen draws it, `BOOT_WORDMARK_SCALE` in its `kit_pictures.py`;
- `packaging/boot-screen/shutdown-<scale>.png`, the line the shutdown screen
  shows under the wordmark, one for each of the wordmark's scales up to
  SHUTDOWN_SCALES. BM has no shutdown screen, so this line is Linux's own.

Every picture is RGBA at eight bits a channel, not premultiplied, as
`previously.png.rgba` reads it. Run this again whenever BM's boot screen or
the wordmark changes. It needs git and Pillow, which `make venv` installs, and
the package build needs neither.
"""

import argparse
import pathlib
import re
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
ADMIN = HERE.parent
sys.path.insert(0, str(ADMIN))
# The names the renderer reads the pictures by. It reads the geometry this
# writes, which stays in the repository, so it imports before this runs.
from previously import boot_screen as renderer  # noqa: E402

#: Where Previously BM is, and the parts of it this reads.
BM_REPOSITORY = "https://github.com/phranck/previously-bm.git"
BM_BRANCH = "main"
BM_PARTS = ("core/boot", "interface/boot/photos", "scripts/build")
BM_SCRIPTS = "scripts/build"
BM_LAYOUT = "core/boot/boot_layout.hpp"
BM_FADE = "core/boot/boot_fade.hpp"
BM_PHOTOS = "interface/boot/photos"

#: The wordmark, as the previously-admin submodule at the root of this
#: repository holds it. BM draws the same file out of its own copy of that
#: submodule.
WORDMARK = ADMIN.parent / "previously-admin" / "web" / "parts" / "wordmark.svg"

#: Where the pictures go, and the module the geometry goes into.
PICTURES = HERE / "boot-screen"
GEOMETRY = ADMIN / "previously" / "boot_geometry.py"

#: BM's constants this reads, by their name in its headers and the name the
#: generated module gives them.
LAYOUT_CONSTANTS = {
    "kSetRows": "SET_ROWS",
    "kCubeSide": "CUBE_SIDE",
    "kStationSide": "STATION_SIDE",
    "kDeviceMiddle": "DEVICE_MIDDLE",
    "kWordmarkRows": "WORDMARK_ROWS",
    "kWordmarkGap": "WORDMARK_GAP",
    "kBackdropMiddle": "BACKDROP_MIDDLE",
    "kBackdropEdge": "BACKDROP_EDGE",
    "kBackdropReach": "BACKDROP_REACH",
    "kShadesPerPixel": "SHADES_PER_PIXEL",
}
#: Of the fade, the delay and the fade in alone: on Linux cage takes the
#: screen before BM's stand would end, so nothing stands or fades out.
FADE_CONSTANTS = {
    "kDelaySeconds": "DELAY_SECONDS",
    "kFadeInSeconds": "FADE_IN_SECONDS",
}

#: How a constant stands in BM's headers: `inline constexpr int kName = 1536;`.
CONSTANT = re.compile(r"inline constexpr [\w:]+ (k\w+) = ([^;{]+);")

#: How the easing curve stands there, as CSS's control points.
EASING = re.compile(r"kEaseInOut\{\.x1 = ([\d.]+), \.y1 = ([\d.]+), "
                    r"\.x2 = ([\d.]+), \.y2 = ([\d.]+)\}")

#: What the shutdown screen says under the wordmark, in the previously-admin
#: submodule's Helvetica, TeX Gyre Heros, which the admin sets its windows in.
SHUTDOWN_TEXT = "Shutting down..."
SHUTDOWN_FACE = ADMIN.parent / "previously-admin" / "web" / "fonts" / "texgyreheros-regular.otf"

#: The line's size in pixels where the wordmark is drawn once, on a screen of
#: fewer than twice BM's `kWordmarkRows`: `16`, a little smaller than the
#: wordmark's 18 rows so the wordmark leads. It grows with the wordmark.
SHUTDOWN_TEXT_PIXELS = 16

#: The wordmark's scales a line is drawn for: `1` to `4`, which covers every
#: screen up to 2160 rows, the tallest a Pi 5 drives. A taller screen takes
#: the largest.
SHUTDOWN_SCALES = 4

#: A pixel's opacity in BM's `0xAARRGGBB`, and its three colors.
ALPHA_SHIFT, RED_SHIFT, GREEN_SHIFT = 24, 16, 8
BYTE_MASK = 0xFF


def checkout(into):
    """Clones previously-bm's main shallowly, with only BM_PARTS in it.

    @param into - pathlib.Path of an empty directory.
    @returns pathlib.Path of the checkout.
    """
    subprocess.run(["git", "clone", "--quiet", "--depth", "1", "--filter=blob:none",
                    "--sparse", "--branch", BM_BRANCH, BM_REPOSITORY, str(into)], check=True)
    subprocess.run(["git", "-C", str(into), "sparse-checkout", "set", *BM_PARTS], check=True)
    return into


def commit_of(source):
    """@returns str, the commit the checkout stands at."""
    return subprocess.run(["git", "-C", str(source), "rev-parse", "HEAD"], check=True,
                          capture_output=True, text=True).stdout.strip()


def constant_value(text):
    """One constant's value as BM's header writes it.

    @param text - What stands after the `=`, such as `1536`, `0.45` or
      `0x232323U`.
    @returns int or float.
    """
    text = text.strip()
    if re.fullmatch(r"0x[0-9A-Fa-f]+U?", text):
        return int(text.rstrip("U"), 16)
    if re.fullmatch(r"\d+", text):
        return int(text)
    return float(text)


def constants(source):
    """@returns dict of the generated module's names to BM's values.
    @raises SystemExit where BM's headers lack one of them."""
    found = {}
    for header, names in ((BM_LAYOUT, LAYOUT_CONSTANTS), (BM_FADE, FADE_CONSTANTS)):
        text = (source / header).read_text(encoding="utf-8")
        written = dict(CONSTANT.findall(text))
        for theirs, ours in names.items():
            if theirs not in written:
                raise SystemExit("no %s in %s" % (theirs, header))
            found[ours] = constant_value(written[theirs])
        easing = EASING.search(text)
        if easing:
            found["EASE_IN_OUT"] = tuple(float(value) for value in easing.groups())
    if "EASE_IN_OUT" not in found:
        raise SystemExit("no kEaseInOut in %s" % BM_FADE)
    return found


def module(values, commit):
    """@returns str, the generated module holding the constants."""
    lines = ['"""Previously BM\'s boot screen, as the Linux image lays it out and fades it.',
             "",
             "Generated by packaging/boot_screen.py from %s and" % BM_LAYOUT,
             "%s of phranck/previously-bm at %s." % (BM_FADE, commit),
             "Do not edit by hand: run that again.",
             '"""',
             "",
             "#: The previously-bm commit these were read from.",
             'SOURCE = "%s"' % commit]
    for name, value in values.items():
        if isinstance(value, int) and name.startswith("BACKDROP_") and name != "BACKDROP_REACH":
            written = "0x%06X" % value
        else:
            written = repr(value)
        lines += ["", "#: BM's `%s`." % _theirs(name), "%s = %s" % (name, written)]
    return "\n".join(lines) + "\n"


def _theirs(ours):
    """@returns str, the name BM gives a constant of the generated module."""
    if ours == "EASE_IN_OUT":
        return "kEaseInOut"
    for names in (LAYOUT_CONSTANTS, FADE_CONSTANTS):
        for theirs, name in names.items():
            if name == ours:
                return theirs
    raise KeyError(ours)


def picture(width, height, pixels):
    """@returns PIL.Image in RGBA of BM's `0xAARRGGBB` pixels."""
    data = bytearray()
    for pixel in pixels:
        data += bytes(((pixel >> RED_SHIFT) & BYTE_MASK, (pixel >> GREEN_SHIFT) & BYTE_MASK,
                       pixel & BYTE_MASK, (pixel >> ALPHA_SHIFT) & BYTE_MASK))
    return Image.frombytes("RGBA", (width, height), bytes(data))


def ink(pixels):
    """@returns tuple of red, green and blue, the color the wordmark's opaque
    pixels have, which the shutdown line is set in."""
    opaque = [pixel for pixel in pixels if (pixel >> ALPHA_SHIFT) & BYTE_MASK == BYTE_MASK]
    common = max(set(opaque), key=opaque.count)
    return ((common >> RED_SHIFT) & BYTE_MASK, (common >> GREEN_SHIFT) & BYTE_MASK,
            common & BYTE_MASK)


def shutdown_line(scale, color):
    """@returns PIL.Image in RGBA, SHUTDOWN_TEXT at SHUTDOWN_TEXT_PIXELS times
    `scale`, as tall as the face's line, on nothing."""
    face = ImageFont.truetype(str(SHUTDOWN_FACE), SHUTDOWN_TEXT_PIXELS * scale)
    ascent, descent = face.getmetrics()
    width = round(face.getlength(SHUTDOWN_TEXT))
    mask = Image.new("L", (width, ascent + descent), 0)
    ImageDraw.Draw(mask).text((0, ascent), SHUTDOWN_TEXT, font=face, fill=BYTE_MASK, anchor="ls")
    line = Image.new("RGBA", mask.size, color + (0,))
    line.putalpha(mask)
    return line


def main():
    """Reads Previously BM and writes the pictures and the geometry module."""
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="source", help="a previously-bm checkout to read")
    arguments = parser.parse_args()
    with tempfile.TemporaryDirectory() as scratch:
        source = (pathlib.Path(arguments.source) if arguments.source
                  else checkout(pathlib.Path(scratch) / "previously-bm"))
        commit = commit_of(source)
        # BM's own build scripts, so the photos shrink and the wordmark draws
        # exactly as BM's build has them. They need the standard library alone.
        sys.path.insert(0, str(source / BM_SCRIPTS))
        import boot_photos
        import kit_pictures

        PICTURES.mkdir(exist_ok=True)
        for name in boot_photos.PHOTOS:
            decoded = kit_pictures.decode((source / BM_PHOTOS / name).read_bytes())
            picture(*boot_photos.kept(*decoded)).save(PICTURES / name, optimize=True)
        width, height, pixels = kit_pictures.read_picture(
            WORDMARK.name, WORDMARK.read_bytes(), kit_pictures.BOOT_WORDMARK_SCALE)
        picture(width, height, pixels).save(PICTURES / renderer.WORDMARK, optimize=True)
        color = ink(pixels)
        for scale in range(1, SHUTDOWN_SCALES + 1):
            shutdown_line(scale, color).save(PICTURES / (renderer.SHUTDOWN_LINE % scale),
                                             optimize=True)
        GEOMETRY.write_text(module(constants(source), commit), encoding="utf-8")
    print("wrote %s and the pictures in %s, from previously-bm at %s"
          % (GEOMETRY, PICTURES, commit))


if __name__ == "__main__":
    main()
