"""A shelf and the File Viewer's three bands, driven by a real keyboard.

happy-dom says which thing an arrow goes to when it is handed where every
thing is. Only a browser lays a shelf out, so only a browser says that the
arrows follow the rows a window of that width really wraps its things into,
that the thing the keyboard reaches is scrolled into view without the desk
moving, how that thing is drawn, and that the File Viewer keeps the keyboard
when it shows a folder's contents in place of the folder's.

The first tests lay a shelf of their own in a window of their own, whose
things nothing else changes. The others use the page's own File Viewer, whose
root holds Apps, Disks, Discs, Documents and Machines.
"""

#: How many things the shelf the test lays holds. Enough for four rows at the
#: width it starts at, which is more than its window shows.
THINGS = 10

#: The width the test's window starts at, in the desk's pixels, which fits
#: three things across, and the width it is made narrower to, which fits two.
WIDE = 480
NARROW = 350

#: How long a folder may take to open in the File Viewer, in milliseconds.
OPEN_MS = 5_000

#: Lays a window holding a shelf of `THINGS` things in a scroller, `WIDE`
#: across and shorter than they need, with the second thing grayed. Every
#: `nx-choose` the shelf raises is kept in `window.opened` and goes no
#: further, so the page does not try to open anything.
LAY_SHELF = """([count, width]) => {
  const things = Array.from({ length: count }, (_, index) =>
    `<nx-thing icon="folder" label="Thing ${index + 1}" value="/${index + 1}"
       ${index === 1 ? "disabled" : ""}></nx-thing>`).join("");
  document.body.insertAdjacentHTML("beforeend", `
    <nx-window name="keys-shelf" title="Shelf" x="300" y="120" w="${width}" h="260" id="keys-shelf">
      <nx-scroller><nx-shelf id="keys-things">${things}</nx-shelf></nx-scroller>
    </nx-window>`);
  window.opened = [];
  document.getElementById("keys-things").addEventListener("nx-choose", (event) => {
    window.opened.push(event.detail.value);
    event.stopPropagation();
  });
}"""

#: Takes the window of `LAY_SHELF` away again.
LIFT_SHELF = "() => document.getElementById('keys-shelf')?.remove()"

#: Makes the window of `LAY_SHELF` as wide as the number given.
WIDEN = "(width) => { document.getElementById('keys-shelf').style.width = width + 'px'; }"

#: Gives the keyboard to the thing of the test's shelf whose name is given.
FOCUS_ON = """(label) => document.querySelector(`#keys-things nx-thing[label="${label}"]`)
  .focus()"""

#: The thing that holds the keyboard: its name, its place among the shelf's
#: things from 0, where it is drawn, and how many things stand in the first
#: row as the shelf is laid out now. Null where no thing holds it.
FOCUSED = """() => {
  const thing = document.activeElement?.closest("nx-thing");
  if (!thing) return null;
  const all = [...thing.parentElement.querySelectorAll(":scope > nx-thing")];
  const top = all[0].getBoundingClientRect().top;
  const rect = thing.getBoundingClientRect();
  return {
    label: thing.getAttribute("label"),
    index: all.indexOf(thing),
    left: rect.left, top: rect.top,
    across: all.filter((each) => each.getBoundingClientRect().top === top).length,
  };
}"""

#: Whether the thing that holds the keyboard lies wholly inside what its
#: scroller shows, how far that scroller has scrolled, and how far the desk
#: itself has, which must stay nothing. Both rectangles are the viewport's,
#: so they compare with each other whatever size the desk is drawn at; the
#: view has no border and no bar of the browser's, so its rectangle is what it
#: shows.
IN_VIEW = """() => {
  const thing = document.activeElement;
  const view = thing.closest("nx-scroller").view;
  const own = thing.getBoundingClientRect();
  const shown = view.getBoundingClientRect();
  return {
    inside: own.top >= shown.top && own.bottom <= shown.bottom,
    scrolled: view.scrollTop,
    desk: document.scrollingElement.scrollTop + document.scrollingElement.scrollLeft,
  };
}"""

#: How the thing that holds the keyboard is drawn: its own outline, and the
#: one around its name.
FOCUSED_LOOK = """() => {
  const thing = getComputedStyle(document.activeElement);
  const name = getComputedStyle(document.activeElement.querySelector(".name"));
  return {
    own: thing.outlineStyle,
    style: name.outlineStyle, width: name.outlineWidth, color: name.outlineColor,
  };
}"""

#: Whether the thing of the test's shelf whose name is given is chosen.
CHOSEN = """(label) => document.querySelector(`#keys-things nx-thing[label="${label}"]`)
  .hasAttribute("chosen")"""

#: Opens the File Viewer.
OPEN_FILES = "() => document.querySelector('nx-window[name=files]').open()"

#: Which band of the File Viewer holds the keyboard: `keep`, `path` or
#: `contents`, or null where the keyboard is outside the viewer.
BAND = """() => {
  const thing = document.activeElement?.closest("#file-viewer nx-thing");
  if (!thing) return null;
  return ["keep", "path", "contents"].find((band) => thing.parentElement.classList.contains(band));
}"""

#: Which bands of the File Viewer hold a thing the keyboard may stand on, in
#: the order they are drawn.
BANDS_WITH_THINGS = """() => ["keep", "path", "contents"].filter((band) =>
  document.querySelector(`#file-viewer .${band} > nx-thing:not([disabled])`))"""

#: Gives the keyboard to the File Viewer's close button.
FOCUS_FILES_CLOSE = "() => document.querySelector('nx-window[name=files] .titlebar .close').focus()"

#: Gives the keyboard to the thing in the File Viewer's contents whose value is
#: given.
FOCUS_CONTENT = """(value) => document.querySelector(
  `#file-viewer .contents > nx-thing[value="${value}"]`).focus()"""

#: How many steps the File Viewer's path has.
PATH_STEPS = "() => document.querySelectorAll('#file-viewer .path > nx-thing').length"


def press(page, *keys):
    """Presses each key in turn on whatever holds the keyboard.

    @param page the desk.
    @param keys the keys, as Playwright's keyboard names them.
    """
    for key in keys:
        page.keyboard.press(key)


def test_the_arrows_follow_the_rows_the_shelf_wraps_into(desk, settle):
    """Right passes the grayed thing by, Down goes to the thing under the one
    the keyboard is on, and after the window is made narrower Down goes by
    the new rows."""
    desk.evaluate(LAY_SHELF, [THINGS, WIDE])
    settle()
    desk.evaluate(FOCUS_ON, "Thing 1")

    press(desk, "ArrowRight")
    assert desk.evaluate(FOCUSED)["label"] == "Thing 3"
    press(desk, "ArrowLeft")
    first = desk.evaluate(FOCUSED)
    assert first["label"] == "Thing 1"
    across = first["across"]

    press(desk, "ArrowDown")
    below = desk.evaluate(FOCUSED)
    assert below["index"] == across
    assert below["left"] == first["left"] and below["top"] > first["top"]

    desk.evaluate(WIDEN, NARROW)
    settle()
    desk.evaluate(FOCUS_ON, "Thing 1")
    narrower = desk.evaluate(FOCUSED)["across"]
    press(desk, "ArrowDown")
    rewrapped = desk.evaluate(FOCUSED)
    desk.evaluate(LIFT_SHELF)

    assert narrower < across, "the narrower window holds as many across as before"
    assert rewrapped["index"] == narrower
    assert rewrapped["left"] == first["left"] and rewrapped["top"] > first["top"]


def test_the_thing_the_keyboard_reaches_is_scrolled_into_view(desk, settle):
    """End goes to the last thing, below what the window shows, and the shelf
    scrolls until it is in view while the desk stays where it is."""
    desk.evaluate(LAY_SHELF, [THINGS, WIDE])
    settle()
    desk.evaluate(FOCUS_ON, "Thing 1")

    press(desk, "End")
    shown = desk.evaluate(IN_VIEW)
    last = desk.evaluate(FOCUSED)["label"]
    press(desk, "Home")
    back = desk.evaluate(IN_VIEW)
    desk.evaluate(LIFT_SHELF)

    assert last == "Thing %d" % THINGS
    assert shown["inside"] and shown["scrolled"] > 0
    assert back["inside"] and back["scrolled"] == 0
    assert shown["desk"] == 0 and back["desk"] == 0


def test_space_chooses_enter_opens_and_escape_does_nothing(desk, settle):
    """Space chooses the thing as one click does, Enter raises `nx-choose`
    as a double click does, and Escape leaves the thing and the choice as they
    were."""
    desk.evaluate(LAY_SHELF, [THINGS, WIDE])
    settle()
    desk.evaluate(FOCUS_ON, "Thing 4")

    press(desk, "Space")
    chosen = desk.evaluate(CHOSEN, "Thing 4")
    press(desk, "Enter")
    opened = desk.evaluate("() => window.opened")
    press(desk, "Escape")
    after = desk.evaluate(FOCUSED)["label"], desk.evaluate(CHOSEN, "Thing 4")
    desk.evaluate(LIFT_SHELF)

    assert chosen
    assert opened == ["/4"]
    assert after == ("Thing 4", True)


def test_the_thing_the_keyboard_is_on_wears_the_ring_round_its_name(desk, settle):
    """A black ring a pixel wide around the name, and none of the browser's
    around the thing."""
    desk.evaluate(LAY_SHELF, [THINGS, WIDE])
    settle()
    desk.evaluate(FOCUS_ON, "Thing 1")
    press(desk, "ArrowRight")
    look = desk.evaluate(FOCUSED_LOOK)
    desk.evaluate(LIFT_SHELF)

    assert look["own"] == "none"
    assert (look["style"], look["width"], look["color"]) == ("solid", "1px", "rgb(0, 0, 0)")


def test_tab_goes_from_band_to_band_of_the_file_viewer(desk, settle):
    """From the window's close button, Tab stops once in each band that holds
    a thing, in the order they are drawn, and then leaves the viewer."""
    desk.evaluate(OPEN_FILES)
    settle()
    bands = desk.evaluate(BANDS_WITH_THINGS)
    desk.evaluate(FOCUS_FILES_CLOSE)

    visited = []
    for _ in range(len(bands) + 1):
        press(desk, "Tab")
        visited.append(desk.evaluate(BAND))

    assert "contents" in bands
    assert visited == bands + [None]


def test_enter_on_a_folder_opens_it_and_the_keyboard_stays_in_the_contents(desk, settle):
    """Enter on Apps shows what Apps holds in place of the root's contents,
    and the keyboard is on a thing of the new contents. Space on the first
    step of the path goes back, and the keyboard stays on the path."""
    desk.evaluate(OPEN_FILES)
    settle()
    desk.evaluate(FOCUS_CONTENT, "/Apps")

    press(desk, "Enter")
    desk.wait_for_function("(steps) => %s() === steps" % PATH_STEPS, arg=2, timeout=OPEN_MS)
    settle()
    inside = desk.evaluate(BAND)

    press(desk, "Shift+Tab")
    assert desk.evaluate(BAND) == "path"
    press(desk, "Home", "Space")
    desk.wait_for_function("(steps) => %s() === steps" % PATH_STEPS, arg=1, timeout=OPEN_MS)
    settle()

    assert inside == "contents"
    assert desk.evaluate(BAND) == "path"
