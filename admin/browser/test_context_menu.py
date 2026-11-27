"""A thing's context menu in the File Viewer, asked for with a real keyboard.

happy-dom says what the page does with a key event it is handed. Only a
browser says whether the keys reach the page at all, where the menu comes up
against the thing it is about, and that the keyboard comes back to the thing
once the menu has gone.
"""

#: Grab, an application the File Viewer holds in Apps on every backend, and
#: which is not in the dock on a new desk.
GRAB = "/Apps/Grab.app"

#: The folder the applications are in.
APPS = "/Apps"

#: Gives the keyboard to a thing in the File Viewer's contents. Takes its path.
FOCUS_THING = ("(path) => document.querySelector("
               "`#file-viewer .contents nx-thing[value=\"${path}\"]`).focus()")

#: A thing in the File Viewer's contents, by its path.
THING = '#file-viewer .contents nx-thing[value="%s"]'

#: The context menu for everything that is not a picture.
MENU = "nx-menu[name=machine-menu]"

#: Whether the menu is up.
MENU_UP = "() => !document.querySelector('nx-menu[name=machine-menu]').hidden"

#: What holds the keyboard: the `value` of a thing, the `name` of a menu
#: entry, and whether that entry is grayed.
HOLDER = """() => { const held = document.activeElement;
  return { thing: held?.getAttribute("value") ?? null, entry: held?.getAttribute("name") ?? null,
           grayed: held?.hasAttribute("disabled") ?? false }; }"""

#: Whether the menu's corner stands on the thing it is about, which is where
#: it comes up: at the thing's middle, as a right click there puts it. Takes
#: the thing's path.
MENU_ON_THE_THING = """(path) => {
  const thing = document.querySelector(`#file-viewer .contents nx-thing[value="${path}"]`)
    .getBoundingClientRect();
  const menu = document.querySelector("nx-menu[name=machine-menu]").getBoundingClientRect();
  return menu.left >= thing.left && menu.left <= thing.right
    && menu.top >= thing.top && menu.top <= thing.bottom;
}"""

#: The dock's first free slot, which an application put into it from the
#: menu lands on.
FIRST_FREE_SLOT = "() => document.getElementById('dock').firstFreeSlot"

#: The slot a tile stands on in the dock, or null where the dock has none for
#: that path. Takes the path.
DOCKED_AT = """(path) => { const dock = document.getElementById("dock");
  const tile = dock.querySelector(`nx-tile[value="${path}"]`);
  return tile ? dock.slotOf(tile) : null; }"""

#: How long the viewer may take to show a folder it was asked to open, in
#: milliseconds: the rectangles that run from the folder to the band, and the
#: drawing after them.
OPEN_MS = 10_000


def test_shift_f10_puts_an_application_into_the_dock_and_the_context_menu_key_finds_it_there(desk):
    """Shift with F10 on Grab brings its menu up at Grab with the keyboard on
    its first entry, which puts it into the dock. Return there puts it on the
    first free slot and gives the keyboard back to Grab. The context menu key
    brings the menu up again with the dock grayed, so the keyboard stands on
    the shelf, and Escape takes it away."""
    desk.evaluate(FOCUS_THING, APPS)
    desk.keyboard.press("Enter")
    desk.wait_for_selector(THING % GRAB, timeout=OPEN_MS)
    free = desk.evaluate(FIRST_FREE_SLOT)

    desk.evaluate(FOCUS_THING, GRAB)
    desk.keyboard.press("Shift+F10")
    desk.wait_for_function(MENU_UP)
    offered = desk.evaluate(HOLDER)
    where = desk.evaluate(MENU_ON_THE_THING, GRAB)
    desk.keyboard.press("Enter")
    docked = desk.evaluate(DOCKED_AT, GRAB)
    back = desk.evaluate(HOLDER)

    desk.keyboard.press("ContextMenu")
    desk.wait_for_function(MENU_UP)
    again = desk.evaluate(HOLDER)
    desk.keyboard.press("Escape")

    assert offered == {"thing": None, "entry": "dock", "grayed": False}
    assert where, "the menu came up away from Grab"
    assert docked == free
    assert back["thing"] == GRAB
    assert again == {"thing": None, "entry": "shelf", "grayed": False}
    assert not desk.evaluate(MENU_UP)
    assert desk.evaluate(HOLDER)["thing"] == GRAB
