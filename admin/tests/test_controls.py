"""Every control is what design/controls.py cuts, in NeXTSTEP's four grays.

They come out of grabs of the running system, and a picture edited by hand
is a change the next run throws away without saying so. This is what says so.
"""

import importlib.util

import pytest
from PIL import ImageChops, Image

from conftest import INTERFACE

#: The tool, loaded from where it lives rather than installed. It writes
#: nothing when it is imported.
CUTTER = INTERFACE.parent.parent / "design" / "controls.py"


@pytest.fixture(scope="module")
def controls():
    spec = importlib.util.spec_from_file_location("controls", CUTTER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_each_control_is_what_the_cutter_cuts(controls):
    stale = []
    for name in controls.CONTROLS:
        served = Image.open(controls.path(name)).convert("RGB")
        cut = controls.cut(name)
        if served.size != cut.size or ImageChops.difference(served, cut).getbbox() is not None:
            stale.append(name)

    assert stale == [], "run design/controls.py"


def test_every_control_is_in_the_four_grays(controls):
    grays = set(controls.four_grays())
    off = [name for name in controls.CONTROLS
           if not set(Image.open(controls.path(name)).convert("RGB").get_flattened_data()) <= grays]

    assert off == []
