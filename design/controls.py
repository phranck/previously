#!/usr/bin/env python3
"""Cuts NeXTSTEP's switch, radio button, knob dimple, scroller arrows, a
browser's folder arrow and a slider's knob out of four grabs of the running
system.

    python3 controls.py

The Application Kit drew both from bitmaps it compiled into its own library,
NXswitch, NXswitchH, NXradio and NXradioH in libNeXT_s, so they are not files
in the disk image that extract.py could read, and so did it the dimple a
scroller's knob carries, the arrows at the foot of its bar and the arrow a
browser puts on a folder. Preferences shows the first of them: its Expert
module has a switch off and one on, its Mouse module a radio button on and
one off, and the File Viewer behind it a scroller with its knob and both
arrows. Those two screens were grabbed with the emulator's own Ctrl+Alt+G on
next5 on 26 October 2026. Edit's Open panel shows the folder arrow on a plain
row and on the chosen one; that screen was grabbed from NeXTSTEP 3.3 on a
NeXTcube Turbo in the desktop simulator on 1 November 2026, its four grays
written as the machine has them. Preferences' Display module shows a
slider's knob, two raised halves with a groove between them, on its
Automatic Screen Dimmer; that screen was grabbed from NeXTSTEP 3.3 on next4
through the test build's screenshot on 18 November 2026. All four are at the
machine's 1120 by 832.

Each control is cut at its own pixel bounds into ../admin/web/parts/, the
folder the admin serves its pictures from, gray face and all: the kit lays
them on the same gray, so nothing has to be taken out. Every pixel of a cut
is put on the nearest of the four grays kit/base.css declares. The grabs
from the emulator hold them exactly, and the one from the test build, whose
framebuffer has 16 bits a pixel, holds each a step off in red and blue,
such as (82, 85, 82) for #555555. The left and right
arrows are the up arrow turned, because the one scroller in the grabs that
runs across is cut off before its arrows.
"""

import pathlib
import sys

from PIL import Image

HERE = pathlib.Path(__file__).parent
# edges.py beside this file reads the grays where kit/base.css declares them,
# and is found from here however this file is run or loaded, the admin's
# tests loading it by its path included.
sys.path.insert(0, str(HERE))
from edges import palette  # noqa: E402
#: Where each channel of a gray written as #rrggbb starts: red, green, blue.
HEX_CHANNELS = (1, 3, 5)
GRABS = HERE / "grabs"
#: Where the controls go: beside every other picture the admin serves.
PARTS = HERE.parent / "admin" / "web" / "parts"

#: Each control, the grab it is cut from, and its bounds as (left, top, right,
#: bottom), right and bottom exclusive. The switches and radio buttons are 15
#: by 15, the dimple 6 by 6, the scroller's arrows 9 by 9, the folder arrow
#: 7 by 7, on a plain row's light gray and on the chosen row's white, and the
#: slider's knob 19 by 14, the inside of its trough's height.
CONTROLS = {
    "switch": ("preferences-expert.png", (583, 393, 598, 408)),
    "switch-on": ("preferences-expert.png", (583, 458, 598, 473)),
    "radio": ("preferences-mouse.png", (626, 405, 641, 420)),
    "radio-on": ("preferences-mouse.png", (626, 387, 641, 402)),
    "dimple": ("preferences-mouse.png", (207, 363, 213, 369)),
    "arrow-up": ("preferences-mouse.png", (206, 499, 215, 508)),
    "arrow-down": ("preferences-mouse.png", (206, 516, 215, 525)),
    "branch": ("edit-open-panel.png", (545, 246, 552, 253)),
    "branch-chosen": ("edit-open-panel.png", (545, 231, 552, 238)),
    "slider-knob": ("preferences-display.png", (473, 408, 492, 422)),
}

#: The arrows the grabs do not show, each as one they do turned, and by how
#: many degrees counter-clockwise.
TURNED = {
    "arrow-left": ("arrow-up", 90),
    "arrow-right": ("arrow-up", 270),
}


def four_grays():
    """@returns list of the four grays kit/base.css declares, each as an
    (r, g, b) tuple, read by edges.palette() from where they are declared."""
    return [tuple(int(value[start:start + 2], 16) for start in HEX_CHANNELS) for value in palette().values()]


def nearest(pixel, grays):
    """@returns tuple, the one of GRAYS nearest PIXEL, an (r, g, b) tuple, by
    the sum of the squares of its channels' differences."""
    return min(grays, key=lambda gray: sum((channel - want) ** 2 for channel, want in zip(pixel, gray)))


def cut(name):
    """@returns PIL.Image of one control, as the grab holds it, each pixel
    on the one of the four grays nearest it."""
    grab, box = CONTROLS[name]
    control = Image.open(GRABS / grab).convert("RGB").crop(box)
    grays = four_grays()
    control.putdata([nearest(pixel, grays) for pixel in control.get_flattened_data()])
    return control


def path(name):
    """@returns pathlib.Path the control is written to."""
    return PARTS / f"{name}.png"


def main():
    for name in CONTROLS:
        cut(name).save(path(name))
    for name, (source, degrees) in TURNED.items():
        cut(source).rotate(degrees).save(path(name))
    print("wrote " + ", ".join(path(name).name for name in [*CONTROLS, *TURNED]))


if __name__ == "__main__":
    main()
