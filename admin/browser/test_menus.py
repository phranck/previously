"""The menu, a context menu and a pop-up list, driven by a real keyboard.

happy-dom says what the elements do with a key event they are handed. Only a
browser says what a key pressed on the keyboard reaches: whether Tab lands in
the menu at all, whether Enter and Space on a button arrive as the click the
pop-up opens on, and how the entry the keyboard is on is drawn. Keys go in
through the driver's keyboard, as a person's would.

The page changes its own menu while it starts, because the application in
front decides which entries show. So apart from Tab reaching the page's menu,
the tests lay menus of their own, whose entries nothing else changes.
"""

#: How many times Tab may be pressed from the top of the page before the menu
#: must have taken the keyboard. The menu is the first thing on the desk, so
#: one press reaches it; the rest is room for whatever the browser puts first.
TAB_PRESSES = 6

#: How long a window may take to open, in milliseconds.
OPEN_MS = 2_000

#: The words on the entry the keyboard is on, or None where it is on no entry.
FOCUSED_WORDS = """() => {
  const entry = document.activeElement?.closest("nx-menu-item");
  return entry ? [...entry.childNodes].filter((node) => node.nodeType === 3)
    .map((node) => node.textContent.trim()).join("") : null;
}"""

#: Lays a menu of the test's own beside the page's: one greyed entry, one
#: taken away, and one that opens the Log window, so the keyboard may stand on
#: Info, Log and Files. And a context menu of its own, whose middle entry is
#: greyed.
LAY_MENUS = """() => {
  document.body.insertAdjacentHTML("beforeend", `
    <nx-menu name="keys" title="Keys" x="600" y="200" id="keys">
      <nx-menu-item>Info</nx-menu-item>
      <nx-menu-item disabled>Grayed</nx-menu-item>
      <nx-menu-item away>Away</nx-menu-item>
      <nx-menu-item opens="log">Log</nx-menu-item>
      <nx-menu-item>Files</nx-menu-item>
    </nx-menu>
    <nx-menu name="keys-context" context title="Thing" id="keys-context">
      <nx-menu-item>Open</nx-menu-item>
      <nx-menu-item disabled>Copy</nx-menu-item>
      <nx-menu-item>Delete</nx-menu-item>
    </nx-menu>`);
}"""

#: Takes the menus of `LAY_MENUS` away again.
LIFT_MENUS = """() => {
  document.getElementById("keys")?.remove();
  document.getElementById("keys-context")?.remove();
}"""

#: Gives the keyboard to the entry of a menu the test laid that has the words
#: given. Takes `[menu, words]`: the menu's `id` and the entry's words.
FOCUS_ON = """([menu, words]) => {
  [...document.getElementById(menu).querySelectorAll("nx-menu-item")]
    .find((entry) => entry.textContent.trim() === words).focus();
}"""

#: How the entry the keyboard is on is drawn: its outline, its background, and
#: the desk's white as the browser draws it.
FOCUSED_LOOK = """() => {
  const style = getComputedStyle(document.activeElement);
  const probe = document.createElement("div");
  probe.style.background = "var(--white)";
  document.body.append(probe);
  const white = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return { outline: style.outlineStyle, background: style.backgroundColor, white };
}"""

#: Whether the Log window is open.
LOG_OPEN = "() => !document.querySelector('nx-window[name=log]').hidden"

#: Puts a pop-up offering three versions on the desk, gives its button the
#: keyboard, and records every value it raises `nx-pick` with in
#: `window.picked`.
LAY_POPUP = """() => {
  const popup = document.createElement("nx-popup");
  popup.id = "versions";
  popup.style.position = "absolute";
  popup.style.left = "400px";
  popup.style.top = "300px";
  popup.style.zIndex = "70";
  document.body.append(popup);
  popup.offer([
    { value: "1.3.1", label: "1.3.1" },
    { value: "1.3.0", label: "1.3.0" },
    { value: "1.2.6", label: "1.2.6" },
  ], "1.3.1");
  window.picked = [];
  popup.addEventListener("nx-pick", (event) => window.picked.push(event.detail.value));
  popup.button.focus();
}"""

#: Whether the pop-up's list is up.
LIST_UP = "() => document.querySelector('.popup-list') !== null"

#: The value of the entry the keyboard is on in the pop-up's list.
FOCUSED_VALUE = "() => document.activeElement.dataset.value"

#: Every value the pop-up has raised `nx-pick` with, in order.
PICKED = "() => window.picked"


def press(page, *keys):
    """Presses each key in turn on whatever holds the keyboard.

    @param page the desk.
    @param keys the keys, as Playwright's keyboard names them, such as
        `ArrowDown` or `Enter`.
    """
    for key in keys:
        page.keyboard.press(key)


def focused_words(page):
    """@returns str, the words on the menu entry the keyboard is on, or None."""
    return page.evaluate(FOCUSED_WORDS)


def focus_on(page, menu, words):
    """Gives the keyboard to one entry of a menu the test laid.

    @param page the desk.
    @param menu str, the menu's `id`.
    @param words str, the words on the entry.
    """
    page.evaluate(FOCUS_ON, [menu, words])


def test_tab_from_the_top_reaches_the_menu(desk):
    """Tab from the top of the page lands on an entry of the page's menu."""
    desk.evaluate("() => document.activeElement?.blur()")
    for _ in range(TAB_PRESSES):
        press(desk, "Tab")
        if focused_words(desk) is not None:
            break

    assert desk.evaluate("() => document.activeElement.getAttribute('role')") == "menuitem"
    assert desk.evaluate(
        "() => document.activeElement.closest('nx-menu').getAttribute('name')") == "menu"


def test_the_arrows_home_and_end_walk_the_usable_entries(desk):
    """The arrows step through the entries the keyboard may stand on and come
    round at the ends, and Home and End go to either end."""
    desk.evaluate(LAY_MENUS)
    focus_on(desk, "keys", "Info")

    visited = []
    for key in ("ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "Home", "End"):
        press(desk, key)
        visited.append(focused_words(desk))
    desk.evaluate(LIFT_MENUS)

    assert visited == ["Log", "Files", "Info", "Files", "Info", "Files"]


def test_the_entry_the_keyboard_is_on_is_white_and_has_no_ring(desk):
    """Drawn as the entry under the pointer is, in the desk's white, with no
    outline of the browser's."""
    desk.evaluate(LAY_MENUS)
    focus_on(desk, "keys", "Info")
    press(desk, "ArrowDown")
    look = desk.evaluate(FOCUSED_LOOK)
    desk.evaluate(LIFT_MENUS)

    assert look["outline"] == "none"
    assert look["background"] == look["white"]


def test_enter_presses_the_entry_and_opens_its_window(desk):
    """Enter on an entry that opens a window opens it, as a click does."""
    desk.evaluate(LAY_MENUS)
    focus_on(desk, "keys", "Log")
    press(desk, "Enter")

    desk.wait_for_function(LOG_OPEN, timeout=OPEN_MS)
    desk.evaluate(LIFT_MENUS)


def test_a_context_menu_takes_the_keyboard_and_gives_it_back(desk):
    """The context menu starts on its first entry, the arrows pass the greyed
    one by, and Escape or Tab takes the menu away and gives the keyboard back
    to what held it."""
    desk.evaluate(LAY_MENUS)
    for leaving in ("Escape", "Tab"):
        focus_on(desk, "keys", "Info")
        desk.evaluate("() => document.getElementById('keys-context').openAt(300, 300)")
        assert focused_words(desk) == "Open"
        press(desk, "ArrowDown")
        assert focused_words(desk) == "Delete"

        press(desk, leaving)

        assert desk.evaluate("() => document.getElementById('keys-context').hidden")
        assert focused_words(desk) == "Info", leaving
    desk.evaluate(LIFT_MENUS)


def test_the_keyboard_opens_a_pop_up_list_and_chooses_from_it(desk):
    """Space on the button brings the list up on the chosen version, the
    arrows move, and Enter chooses and gives the keyboard back to the button.
    Escape takes the list away without choosing."""
    desk.evaluate(LAY_POPUP)

    press(desk, "Space")
    assert desk.evaluate(LIST_UP)
    assert desk.evaluate(FOCUSED_VALUE) == "1.3.1"
    press(desk, "ArrowDown", "ArrowDown", "Enter")

    assert desk.evaluate(PICKED) == ["1.2.6"]
    assert not desk.evaluate(LIST_UP)
    assert desk.evaluate(
        "() => document.activeElement === document.querySelector('#versions').button")

    press(desk, "Enter")
    assert desk.evaluate(FOCUSED_VALUE) == "1.2.6"
    press(desk, "ArrowUp", "Escape")

    assert desk.evaluate(PICKED) == ["1.2.6"]
    assert not desk.evaluate(LIST_UP)
    desk.evaluate("() => document.querySelector('#versions').remove()")
