#!/usr/bin/env python3
"""Cuts NeXTSTEP's switch, radio button, knob dimple, scroller arrows and a
browser's folder arrow out of three grabs of the running system.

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
written as the machine has them. All three are at the machine's 1120 by 832.

Each control is cut at its own pixel bounds into ../admin/web/parts/, the
folder the admin serves its pictures from, gray face and all: the kit lays
them on the same gray, so nothing has to be taken out. The left and right
arrows are the up arrow turned, because the one scroller in the grabs that
runs across is cut off before its arrows.
"""

import pathlib

from PIL import Image

HERE = pathlib.Path(__file__).parent
GRABS = HERE / "grabs"
#: Where the controls go: beside every other picture the admin serves.
PARTS = HERE.parent / "admin" / "web" / "parts"

#: Each control, the grab it is cut from, and its bounds as (left, top, right,
#: bottom), right and bottom exclusive. The switches and radio buttons are 15
#: by 15, the dimple 6 by 6, the scroller's arrows 9 by 9 and the folder arrow
#: 7 by 7, on a plain row's light gray and on the chosen row's white.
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
}

#: The arrows the grabs do not show, each as one they do turned, and by how
#: many degrees counter-clockwise.
TURNED = {
    "arrow-left": ("arrow-up", 90),
    "arrow-right": ("arrow-up", 270),
}


def cut(name):
    """@returns PIL.Image of one control, as the grab holds it."""
    grab, box = CONTROLS[name]
    return Image.open(GRABS / grab).convert("RGB").crop(box)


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
