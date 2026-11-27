"""The two signs a notification wears beside the stop sign are what
design/signs.py draws, and the warning triangle's PNG file is what it paints
from the same shapes.

They are generated, and a sign edited by hand is a change the next run throws
away without saying so. This is what says so.
"""

import importlib.util
import io

from PIL import Image

import pytest

from conftest import INTERFACE

#: The tool, loaded from where it lives rather than installed. It writes
#: nothing when it is imported.
DRAWER = INTERFACE.parent.parent / "design" / "signs.py"


@pytest.fixture(scope="module")
def signs():
    spec = importlib.util.spec_from_file_location("signs", DRAWER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("name", ["info", "alert"])
def test_each_sign_is_what_the_drawer_says(signs, name):
    served = signs.path(name).read_text(encoding="utf-8")

    assert served == signs.drawing(name), "run design/signs.py"


@pytest.mark.parametrize("compression", [None, 0, 9])
def test_the_alert_sign_is_also_the_picture_the_drawer_paints(signs, compression):
    served = signs.picture_path("alert").read_bytes()
    painted = signs.picture("alert")
    if compression is not None:
        # PNG encoders can compress the same pixels differently. Exercise
        # both extremes without changing the committed picture.
        with Image.open(io.BytesIO(painted)) as image:
            buffer = io.BytesIO()
            image.save(buffer, "PNG", compress_level=compression)
            painted = buffer.getvalue()

    with Image.open(io.BytesIO(served)) as stored, Image.open(io.BytesIO(painted)) as drawn:
        assert stored.mode == drawn.mode == "RGBA", "run design/signs.py"
        assert stored.size == drawn.size, "run design/signs.py"
        assert stored.tobytes() == drawn.tobytes(), "run design/signs.py"


def test_painting_the_alert_sign_twice_gives_the_same_bytes(signs):
    assert signs.picture("alert") == signs.picture("alert")


def test_a_fill_takes_the_pixels_whose_middle_its_edge_runs_through(signs):
    # The slanted edge from (4, 0) to (0, 4) runs through the middles of the
    # pixels whose column and row add up to 3.
    shape = signs.Polygon(points=((0, 0), (4, 0), (0, 4)), color=signs.BLACK)

    assert signs.painted(shape, (4, 4)) == {
        (column, row) for column in range(4) for row in range(4) if column + row <= 3}


def test_a_hairline_takes_one_pixel_a_row(signs):
    # A steep line from (1.5, 0.5) down to (2.5, 3.5): the pixel that holds it
    # at each row's middle, and none beside it.
    shape = signs.Polygon(points=((1.5, 0.5), (2.5, 3.5), (1.5, 0.5)), color=signs.BLACK,
                          width=1, filled=False)

    assert signs.painted(shape, (4, 4)) == {(1, 0), (1, 1), (2, 2), (2, 3)}


def test_a_wide_stroke_takes_nothing_past_its_ends_along_its_own_line(signs):
    # A stroke 2.4 wide along the line from (1, 2) to (3, 2), the edge between
    # rows 1 and 2: the pixels it reaches into, and none further along that
    # edge.
    shape = signs.Polygon(points=((1, 2), (3, 2), (1, 2.001)), color=signs.BLACK,
                          width=2.4, filled=False)

    taken = signs.painted(shape, (8, 4))

    assert {(1, 1), (2, 1), (1, 2), (2, 2)} <= taken
    assert not any(column > 4 for column, _ in taken)


def test_a_wide_stroke_takes_every_pixel_it_reaches_into(signs):
    # A dot of a stroke 2.4 wide at (2, 2): a circle of radius 1.2, which
    # reaches into the four pixels round the point and the eight beside them,
    # a pixel's width away, but not into the corners, 1.41 away.
    shape = signs.Polygon(points=((2, 2), (2, 2.001), (2.001, 2)), color=signs.BLACK,
                          width=2.4, filled=False)

    assert signs.painted(shape, (4, 4)) == {(1, 1), (2, 1), (1, 2), (2, 2), (0, 1), (0, 2),
                                            (3, 1), (3, 2), (1, 0), (2, 0), (1, 3), (2, 3)}
