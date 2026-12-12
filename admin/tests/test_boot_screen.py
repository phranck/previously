"""Previously BM's boot screen as the Linux image draws it.

Each expectation here is one Previously BM's own tests hold its C++ to
(core/boot/boot_layout_test.cpp, boot_fade_test.cpp, core/picture/
dither_test.cpp and resample_test.cpp in phranck/previously-bm), so the screen
the Pi draws is laid out, shaded, eased, dithered and resized as BM's is.
"""

import pathlib

import pytest

from previously import boot_screen

#: The pictures packaging/boot_screen.py generated from Previously BM.
PICTURES = pathlib.Path(__file__).resolve().parent.parent / "packaging" / "boot-screen"

#: RGB565, which vc4's framebuffer is on a Pi 4 and a Pi 5.
RGB565 = boot_screen.Format(2, (11, 5), (5, 6), (0, 5))

#: A byte's largest value as a fine channel, and how far a fine value may lie
#: from the one BM's tests name and still be the same byte.
FULL = boot_screen.FINE_FULL
ONE_BYTE = boot_screen.FINE_UNIT


def size_of(name):
    """@returns (int, int), a generated picture's width and height."""
    width, height, _ = boot_screen.picture(name, PICTURES)
    return width, height


def laid_out(width, height, device="cube"):
    """@returns boot_screen.Layout of the real pictures on that screen."""
    return boot_screen.lay_out(width, height, device,
                               size_of(boot_screen.PHOTOS[device]),
                               size_of(boot_screen.WORDMARK))


# -- where the parts stand ---------------------------------------------------


def test_the_cube_stands_where_bm_puts_it_on_its_own_screen():
    layout = laid_out(2048, 1536)

    assert layout.device == (776, 435, 496, 512)
    assert layout.wordmark_scale == 2
    assert layout.wordmark == (847, 435 + 512 + 56, 354, 36)
    assert layout.middle_column == 1024
    assert layout.middle_row == pytest.approx(691.2)
    assert layout.reach == pytest.approx(1132)


def test_the_station_is_fitted_into_its_wider_square():
    layout = laid_out(2048, 1536, "station")

    assert layout.device[2:] == (640, 131)


@pytest.mark.parametrize("rows, side", [(1080, 360), (600, 200)])
def test_the_cube_grows_with_the_screen_s_rows(rows, side):
    assert laid_out(rows * 16 // 9, rows).device.height == side


def test_on_a_small_screen_the_wordmark_is_drawn_once():
    """1024 by 600, which next5's screen is."""
    layout = laid_out(1024, 600)

    assert layout.wordmark_scale == 1
    assert layout.wordmark.width == 177
    assert layout.wordmark.top == layout.device.top + 200 + 28
    assert layout.reach == pytest.approx(442.1875)


def test_the_shutdown_line_stands_centered_under_the_wordmark():
    layout = laid_out(1024, 600)
    line = boot_screen.under_the_wordmark(layout, (115, 24))

    assert line.top == (layout.wordmark.top + layout.wordmark.height
                        + boot_screen.SHUTDOWN_GAP)
    assert line.left + line.width / 2 == pytest.approx(512, abs=0.5)


# -- the gradient ------------------------------------------------------------


@pytest.fixture(scope="module")
def backdrop():
    """The gradient on BM's own screen."""
    return boot_screen.Backdrop(laid_out(2048, 1536))


def test_the_gradient_is_bm_s_gray_in_its_middle(backdrop):
    red, green, blue = backdrop.at(1023, 690)

    assert 0x22F0 <= red <= 0x2300
    assert red == green == blue


@pytest.mark.parametrize("column, row", [(0, 1535), (1024 + 1132, 691)])
def test_the_gradient_ends_in_bm_s_edge(backdrop, column, row):
    assert backdrop.at(column, row)[0] == 0x1100


def test_the_gradient_is_blended_in_light_rather_than_in_bytes(backdrop):
    """Halfway in bytes would be 0x1A00, and halfway in light is lighter."""
    assert 0x1B40 <= backdrop.at(1024 + 566, 691)[0] <= 0x1B80


# -- the fade ----------------------------------------------------------------


def test_the_fade_eases_in_and_out():
    eased = boot_screen.eased

    assert eased(0.0) == pytest.approx(0.0, abs=1e-9)
    assert eased(1.0) == pytest.approx(1.0)
    assert eased(0.5) == pytest.approx(0.5)
    assert eased(0.1) < 0.1
    assert eased(0.9) > 0.9
    assert eased(-1.0) == pytest.approx(0.0, abs=1e-9)
    assert eased(2.0) == pytest.approx(1.0)


def test_the_fade_ends_with_everything_shown_at_its_length():
    steps = boot_screen.fade_in_steps()
    times = [seconds for seconds, _ in steps]
    shown = [share for _, share in steps]

    assert times == sorted(times)
    assert times[-1] == pytest.approx(0.5)
    assert shown == sorted(shown)
    assert shown[-1] == pytest.approx(1.0)


def test_a_part_shows_from_nothing_to_whole():
    under, over = (0x1000, 0x2000, 0x3000), (FULL, FULL, FULL, FULL)

    assert boot_screen.laid(under, over, 0) == under
    assert boot_screen.laid(under, over, boot_screen.SHOWN_WHOLE) == (FULL, FULL, FULL)


# -- dithering ---------------------------------------------------------------


def every_place(packer, color):
    """@returns list of int, a color as each place of the matrix packs it."""
    side = boot_screen.MATRIX_SIDE
    return [packer.value(color, column, row) for row in range(side) for column in range(side)]


@pytest.mark.parametrize("color, packed", [((0, 0, 0), 0), ((FULL, FULL, FULL), 0xFFFF)])
def test_black_and_white_are_never_dithered(color, packed):
    assert set(every_place(boot_screen.Packer(RGB565), color)) == {packed}


def test_bm_s_gray_is_dithered_to_its_exact_level_on_average():
    packed = every_place(boot_screen.Packer(RGB565), (0x2300, 0x2300, 0x2300))
    levels = [value >> 11 for value in packed]
    mean = sum(levels) / len(levels)
    exact = 0x2300 * 31 / boot_screen.BYTE_MAX / boot_screen.FINE_UNIT

    assert 4.2 < mean < 4.3
    assert abs(mean - exact) <= 1 / 64


def test_a_pixel_is_written_low_byte_first():
    assert boot_screen.Packer(RGB565).bytes_of([0x1234]) == b"\x34\x12"


# -- resizing ----------------------------------------------------------------


def channel(part, index, which):
    """@returns int, one fine channel of one pixel of a Part."""
    return part.pixels[index][which]


def test_halving_white_and_black_gives_gray():
    pixels = [(255.0, 255.0, 255.0, 255.0), (0.0, 0.0, 0.0, 255.0)]
    halved = boot_screen.resampled(2, 1, pixels, 1, 1)

    assert channel(halved, 0, 0) == pytest.approx(0x7F80, abs=ONE_BYTE)
    assert channel(halved, 0, 3) == FULL


def test_a_clear_pixel_gives_no_color_of_its_own():
    """Premultiplied, so a clear green pixel adds no green beside red."""
    pixels = [(255.0, 0.0, 0.0, 255.0), (0.0, 0.0, 0.0, 0.0)]
    halved = boot_screen.resampled(2, 1, pixels, 1, 1)

    assert channel(halved, 0, 1) == 0
    assert channel(halved, 0, 3) == pytest.approx(0x7F80, abs=ONE_BYTE)
    assert channel(halved, 0, 0) == pytest.approx(0x7F80, abs=ONE_BYTE)


def test_doubling_black_and_white_blends_between_them():
    pixels = [(0.0, 0.0, 0.0, 255.0), (255.0, 255.0, 255.0, 255.0)]
    doubled = boot_screen.resampled(2, 1, pixels, 4, 1)
    reds = [channel(doubled, index, 0) for index in range(4)]

    assert reds[0] == 0
    assert reds[1] == pytest.approx(0x3FC0, abs=ONE_BYTE)
    assert reds[2] == pytest.approx(0xBF40, abs=ONE_BYTE)
    assert reds[3] == FULL


def test_a_half_clear_gray_keeps_its_opacity_at_its_own_size():
    gray, alpha = 0x60, 0x80
    share = alpha / boot_screen.BYTE_MAX
    pixels = [(gray * share, gray * share, gray * share, float(alpha))]
    kept = boot_screen.resampled(1, 1, pixels, 1, 1)

    assert channel(kept, 0, 3) == pytest.approx(0x8000, abs=ONE_BYTE)
    assert channel(kept, 0, 1) == pytest.approx(gray * alpha * 256 / 0xFF, abs=ONE_BYTE)


def test_enlarging_draws_each_pixel_as_a_square():
    pixels = [(255.0, 0.0, 0.0, 255.0), (0.0, 0.0, 255.0, 255.0)]
    enlarged = boot_screen.enlarged(2, 1, pixels, 2)
    red, blue = (FULL, 0, 0, FULL), (0, 0, FULL, FULL)

    assert (enlarged.width, enlarged.height) == (4, 2)
    assert enlarged.pixels == [red, red, blue, blue, red, red, blue, blue]
