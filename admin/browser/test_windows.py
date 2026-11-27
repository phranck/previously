"""A window's close button and the window's front, driven by a real keyboard.

happy-dom says where a window gives the keyboard when it closes. Only a
browser says that Tab reaches the close button at all, that Enter and Space on
it arrive as the click it closes on, that Tab into a window behind brings it to
the front, and how the button the keyboard is on is drawn on the black bar.

The tests lay windows of their own, with a button before them that opens the
first, so the Tab order between the two is the test's.

WebKit, as Safari does by default, passes every button by on Tab and stops at
fields and at what carries a tab index of its own. Option and Tab stop at
buttons too, so that is how a test reaches the close button, as a person in
Safari does unless Safari's settings say to stop at every item.
"""

#: The key that moves the keyboard on to the next stop, buttons included, as
#: Playwright's keyboard names Option and Tab.
TAB_TO_BUTTONS = "Alt+Tab"

#: Lays a button and two windows after it, the first closed. The button opens
#: the first window, which holds a field. The second is open and in front.
LAY_WINDOWS = """() => {
  document.body.insertAdjacentHTML("beforeend", `
    <button id="keys-opener"
            style="position: absolute; left: 300px; top: 100px; z-index: 70">Open</button>
    <nx-window name="keys-first" title="First" x="300" y="140" w="320" h="200" closed
               id="keys-first">
      <input id="keys-field" class="entry">
    </nx-window>
    <nx-window name="keys-second" title="Second" x="660" y="140" w="320" h="200" id="keys-second">
      <input id="keys-other" class="entry">
    </nx-window>`);
  const first = document.getElementById("keys-first");
  document.getElementById("keys-opener")
    .addEventListener("click", (event) => first.open(event.currentTarget));
  document.getElementById("keys-second").raise();
  document.getElementById("keys-opener").focus();
}"""

#: Takes what `LAY_WINDOWS` laid away again.
LIFT_WINDOWS = """() => {
  for (const id of ["keys-opener", "keys-first", "keys-second"]) {
    document.getElementById(id)?.remove();
  }
}"""

#: What holds the keyboard: an element's `id`, `close` and the window's name
#: for a window's close button, or null where nothing does.
HOLDING = """() => {
  const focused = document.activeElement;
  if (!focused || focused === document.body) return null;
  if (focused.matches("nx-window .titlebar .close")) {
    return "close " + focused.closest("nx-window").name;
  }
  return focused.id || focused.tagName;
}"""

#: Whether the window whose `id` is given is open, and whether it is in front.
STATE = """(id) => {
  const window_ = document.getElementById(id);
  return { open: !window_.hidden, front: !window_.hasAttribute("inactive") };
}"""

#: How the close button that holds the keyboard is drawn, and how much of the
#: title bar is left above and below it, against the ring's width and gap.
#: The rectangles are the viewport's and the ring is the stylesheet's, so the
#: room is divided by the size the desk is drawn at before the two are
#: compared.
CLOSE_LOOK = """() => {
  const button = document.activeElement;
  const bar = button.closest(".titlebar");
  const style = getComputedStyle(button);
  const scale = Number(getComputedStyle(document.body).zoom) || 1;
  const own = button.getBoundingClientRect();
  const strip = bar.getBoundingClientRect();
  const face = strip.bottom - parseFloat(getComputedStyle(bar).paddingBottom) * scale;
  return {
    style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor,
    ring: parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset),
    above: (own.top - strip.top) / scale, under: (face - own.bottom) / scale,
    border: style.borderTopWidth, name: button.getAttribute("aria-label"),
  };
}"""


def press(page, *keys):
    """Presses each key in turn on whatever holds the keyboard.

    @param page the desk.
    @param keys the keys, as Playwright's keyboard names them.
    """
    for key in keys:
        page.keyboard.press(key)


def test_the_close_button_closes_on_enter_or_space_and_gives_the_keyboard_back(desk):
    """The opener opens the first window on Enter, Option and Tab go from it
    to the window's close button, and Enter or Space there closes the window
    and gives the keyboard back to the opener."""
    desk.evaluate(LAY_WINDOWS)

    reached = []
    for closing in ("Enter", "Space"):
        press(desk, "Enter")
        assert desk.evaluate(STATE, "keys-first")["open"], closing
        press(desk, TAB_TO_BUTTONS)
        reached.append(desk.evaluate(HOLDING))
        press(desk, closing)
        assert not desk.evaluate(STATE, "keys-first")["open"], closing
        assert desk.evaluate(HOLDING) == "keys-opener", closing
    desk.evaluate(LIFT_WINDOWS)

    assert reached == ["close keys-first", "close keys-first"]


def test_tab_into_a_window_behind_brings_it_to_the_front(desk):
    """The first window opens behind the second, which is raised over it, and
    Tab from the opener into the first window's field brings the window to
    the front."""
    desk.evaluate(LAY_WINDOWS)
    press(desk, "Enter")
    desk.evaluate("() => document.getElementById('keys-second').raise()")
    behind = desk.evaluate(STATE, "keys-first")["front"]

    press(desk, "Tab")
    first = desk.evaluate(STATE, "keys-first")
    second = desk.evaluate(STATE, "keys-second")
    desk.evaluate(LIFT_WINDOWS)

    assert not behind
    assert first["front"] and not second["front"]


def test_the_close_button_wears_a_white_ring_that_fits_the_bar(desk):
    """The close button the keyboard is on wears a white ring a pixel wide, on
    a button with none of a panel button's edge, and the bar leaves exactly
    the ring and its gap above and below it. It is named in the page's words."""
    desk.evaluate(LAY_WINDOWS)
    press(desk, "Enter", TAB_TO_BUTTONS)
    look = desk.evaluate(CLOSE_LOOK)
    desk.evaluate(LIFT_WINDOWS)

    assert (look["style"], look["width"], look["color"]) == ("solid", "1px", "rgb(255, 255, 255)")
    assert look["border"] == "0px"
    assert look["above"] == look["ring"] and look["under"] == look["ring"]
    assert look["name"] == "Close"


#: Where the second window of `LAY_WINDOWS` stands and how large it is, in the
#: desk's pixels, and the ring it wears, as the stylesheet resolves it.
GEOMETRY = """() => {
  const window_ = document.getElementById("keys-second");
  const style = getComputedStyle(window_);
  return { left: window_.offsetLeft, top: window_.offsetTop,
           width: window_.offsetWidth, height: window_.offsetHeight,
           ring: [style.outlineStyle, style.outlineWidth, style.outlineColor] };
}"""

#: Gives the keyboard to the field in the second window.
FOCUS_THE_OTHER_FIELD = "() => document.getElementById('keys-other').focus()"

#: The ring a window wears while the keyboard moves or resizes it: solid, a
#: pixel wide, white.
ARRANGING_RING = ["solid", "1px", "rgb(255, 255, 255)"]


def test_option_f7_and_f8_move_and_resize_a_window_and_escape_puts_it_back(desk):
    """With the keyboard in a field of the second window, Option and F7 start
    moving it, an arrow moves it by a pixel and Shift with an arrow by ten,
    and Return keeps it there. Option and F8 move its right and bottom edge
    the same way, and Escape puts it back. The field keeps the keyboard and
    hears none of the arrows."""
    desk.evaluate(LAY_WINDOWS)
    desk.evaluate(FOCUS_THE_OTHER_FIELD)
    start = desk.evaluate(GEOMETRY)

    press(desk, "Alt+F7", "ArrowRight", "Shift+ArrowDown")
    moving = desk.evaluate(GEOMETRY)
    press(desk, "Enter")
    moved = desk.evaluate(GEOMETRY)

    press(desk, "Alt+F8", "Shift+ArrowRight", "ArrowDown")
    resizing = desk.evaluate(GEOMETRY)
    press(desk, "Escape")
    back = desk.evaluate(GEOMETRY)
    holder = desk.evaluate(HOLDING)
    typed = desk.evaluate("() => document.getElementById('keys-other').value")
    desk.evaluate(LIFT_WINDOWS)

    assert (moving["left"], moving["top"]) == (start["left"] + 1, start["top"] + 10)
    assert moving["ring"] == ARRANGING_RING
    assert (moved["left"], moved["top"]) == (moving["left"], moving["top"])
    assert moved["ring"][0] == "none"
    assert (resizing["width"], resizing["height"]) == (start["width"] + 10, start["height"] + 1)
    assert (back["width"], back["height"]) == (start["width"], start["height"])
    assert holder == "keys-other" and typed == ""
