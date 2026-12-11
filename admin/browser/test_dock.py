"""The dock and the floor in a real browser: driven by the keyboard, and in a
window too short for every tile the dock holds.

happy-dom says what the dock does with a key event it is handed. Only a
browser says that Tab arrives in the column from the menu above it, that
Option and an arrow reach the page as the dock reads them, and how the tile
the keyboard is on is drawn against its neighbors and the edge of the screen.

The page's own dock holds the Workspace tile and the Config Editor until
somebody changes it, and Preferences is an application that stands on the
floor while its window is open.

The dock counts its slots in the height of the window, and every tile stands
on a slot of its own. A window one tile high has one slot, which the Workspace
tile holds, so every other tile stands below the screen until the window is
tall enough again. The desk goes on answering throughout.
"""

import pytest

from conftest import FOCUS_MENU, GREETING, GREETING_MS, WINDOW

#: How long a window may take to open, in milliseconds.
OPEN_MS = 2_000

#: How long the floor may take to show a tile for an application that has
#: just started, in milliseconds. Its icon travels there first.
FLOOR_MS = 2_000

#: The path of the application the dock holds before anybody has changed it.
EDITOR = "/Apps/Config Editor.app"

#: The tile that holds the keyboard: where it stands, what it stands for, and
#: its slot in the dock, or null where no tile holds it.
FOCUSED = """() => {
  const tile = document.activeElement;
  if (tile?.tagName !== "NX-TILE") return null;
  return {
    holder: tile.parentElement.tagName.toLowerCase(),
    value: tile.getAttribute("value"),
    fixed: tile.hasAttribute("fixed"),
    title: tile.getAttribute("title"),
    slot: Number(tile.style.gridRow) || null,
  };
}"""

#: Where the desk keeps what it remembers in the browser's storage, which is
#: `STORE` in `previously-admin/design/kit/desk.js`. The page's bundle offers no way to ask.
STORE = "nextstep-workspace:v4"

#: The slot the dock remembers for a tile. Takes `[store, name]`: `STORE` and
#: the tile's name.
REMEMBERED_SLOT = """([store, name]) => JSON.parse(localStorage.getItem(store))
  .dock.places[name]"""

#: Whether the dock holds a tile for the application whose path is given.
DOCKED = "(path) => document.querySelector(`nx-dock nx-tile[value=\"${path}\"]`) !== null"

#: How the tile that holds the keyboard is drawn: its outline, and where that
#: outline lies against the tile's edge.
FOCUSED_LOOK = """() => {
  const style = getComputedStyle(document.activeElement);
  return { style: style.outlineStyle, width: style.outlineWidth,
           color: style.outlineColor, offset: style.outlineOffset };
}"""

#: A window one tile high: shorter than two of the dock's slots of 68.
ONE_TILE_HIGH = {"width": WINDOW["width"], "height": 100}

#: The slot each tile of the dock stands on, in the order of the column.
SLOTS = "() => [...document.querySelectorAll('nx-dock nx-tile')].map((tile) => tile.style.gridRow)"

#: Listens for the next `resize`. The dock's own listener was added when the
#: page loaded, so this one runs after the dock has arranged its tiles.
LISTEN_FOR_THE_RESIZE = """() => {
  window.resized = false;
  addEventListener("resize", () => { window.resized = true; }, { once: true });
}"""

#: Whether the `resize` that `LISTEN_FOR_THE_RESIZE` waits for has run.
RESIZED = "() => window.resized"

#: How long the page may take to hear of its new size, in milliseconds.
RESIZE_MS = 5_000

#: How long the test that resizes the desk may take as a whole, in seconds.
#: Against a page whose main thread is stuck, WebKit answers neither
#: `evaluate` nor `wait_for_function`, whatever timeout the call was given. So
#: only a bound on the whole test makes a stuck desk fail it rather than hold
#: up the suite.
RESIZING_SECONDS = 30


def press(page, *keys):
    """Presses each key in turn on whatever holds the keyboard.

    @param page the desk.
    @param keys the keys, as Playwright's keyboard names them.
    """
    for key in keys:
        page.keyboard.press(key)


def every_tile_on_a_slot_of_its_own(page):
    """@returns bool, whether the dock holds more than one tile and no two of
    them stand on one slot."""
    slots = page.evaluate(SLOTS)
    return len(slots) > 1 and len(set(slots)) == len(slots)


def test_tab_from_the_menu_reaches_the_dock_and_the_arrows_walk_it(desk):
    """The dock follows the menu in the Tab order and arrives on the
    Workspace tile at its head. Down goes to the Config Editor below it, and
    nothing lies further down or to either side."""
    desk.evaluate(FOCUS_MENU)
    press(desk, "Tab")
    head = desk.evaluate(FOCUSED)
    press(desk, "ArrowDown")
    editor = desk.evaluate(FOCUSED)
    press(desk, "ArrowDown", "ArrowLeft")
    still = desk.evaluate(FOCUSED)

    assert head["holder"] == "nx-dock" and head["fixed"]
    assert editor["value"] == EDITOR
    assert still["value"] == EDITOR


def test_enter_on_a_tile_starts_its_application(desk):
    """Enter on the Config Editor's tile opens its window, as a double click
    does."""
    desk.evaluate(FOCUS_MENU)
    press(desk, "Tab", "ArrowDown", "Enter")

    desk.wait_for_function("() => !document.querySelector('nx-window[name=editor]').hidden",
                           timeout=OPEN_MS)


def test_option_and_an_arrow_carry_a_tile_and_delete_takes_it_out(desk):
    """Option and Down carry the Config Editor to the next slot, which the
    dock remembers, and Option and Up carry it back. Delete takes it out of
    the dock, because it is not running, and the keyboard goes to the
    Workspace tile above it."""
    desk.evaluate(FOCUS_MENU)
    press(desk, "Tab", "ArrowDown")
    before = desk.evaluate(FOCUSED)["slot"]

    press(desk, "Alt+ArrowDown")
    moved = desk.evaluate(FOCUSED)["slot"]
    remembered = desk.evaluate(REMEMBERED_SLOT, [STORE, "editor"])
    press(desk, "Alt+ArrowUp")
    back = desk.evaluate(FOCUSED)["slot"]

    press(desk, "Delete")

    assert moved == before + 1 and remembered == moved
    assert back == before
    assert not desk.evaluate(DOCKED, EDITOR)
    assert desk.evaluate(FOCUSED)["fixed"]


def test_the_tile_the_keyboard_is_on_wears_the_ring_inside_its_bevel(desk):
    """A black ring a pixel wide, drawn inside the tile, so neither the tile
    beside it nor the edge of the screen covers any of it."""
    desk.evaluate(FOCUS_MENU)
    press(desk, "Tab", "ArrowDown")
    look = desk.evaluate(FOCUSED_LOOK)

    assert (look["style"], look["width"], look["color"]) == ("solid", "1px", "rgb(0, 0, 0)")
    assert look["offset"] == "-4px"


def test_the_floor_follows_the_dock_and_enter_brings_its_window_up(desk):
    """Preferences, opened, stands on the floor, last of what has been
    started. Tab from the dock reaches the floor, End goes to the tile of
    Preferences, which is named after it, and Enter brings its window back to
    the front after another window was raised over it."""
    desk.evaluate("() => document.querySelector('nx-window[name=preferences]').open()")
    desk.wait_for_function(
        "() => document.querySelector('nx-floor nx-tile[opens=preferences]') !== null",
        timeout=FLOOR_MS)
    desk.evaluate("() => document.querySelector('nx-window[name=files]').open()")
    desk.evaluate(FOCUS_MENU)

    press(desk, "Tab", "Tab", "End")
    tile = desk.evaluate(FOCUSED)
    press(desk, "Enter")

    assert tile["holder"] == "nx-floor"
    assert tile["title"] == "Preferences"
    desk.wait_for_function(
        "() => !document.querySelector('nx-window[name=preferences]').hasAttribute('inactive')",
        timeout=OPEN_MS)


def test_a_desk_opened_one_tile_high_answers(service, browser):
    """The Workspace tile takes the one slot on the screen, and the others
    stand below it."""
    context = browser.new_context(viewport=ONE_TILE_HIGH)
    try:
        page = context.new_page()
        page.goto(service)
        page.wait_for_selector(GREETING, state="attached", timeout=GREETING_MS)

        assert every_tile_on_a_slot_of_its_own(page)
    finally:
        context.close()


@pytest.mark.timeout(RESIZING_SECONDS)
def test_a_desk_made_one_tile_high_answers(desk):
    """Made that short while it is open, the desk arranges the dock again and
    goes on answering."""
    desk.evaluate(LISTEN_FOR_THE_RESIZE)
    desk.set_viewport_size(ONE_TILE_HIGH)
    desk.wait_for_function(RESIZED, timeout=RESIZE_MS)

    assert every_tile_on_a_slot_of_its_own(desk)
