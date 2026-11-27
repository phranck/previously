"""Choice cells and selection lists, driven by a real keyboard.

happy-dom says what a group does with a key event it is handed. Only a
browser says where an arrow goes, which is by where the cells are drawn, and
that a list drawn again twice a second keeps the keyboard on its row.
"""

#: Opens a window of the desk by its name.
OPEN_WINDOW = "(name) => document.querySelector(`nx-window[name=${name}]`).open()"

#: Gives the keyboard to the item of a group that is its stop in the Tab order.
#: Takes the group's selector.
FOCUS_THE_STOP = """(group) => document.querySelector(group)
  .querySelector(':scope > [tabindex="0"], :scope > .bank-row > [tabindex="0"]').focus()"""

#: What holds the keyboard: its `value`, its role, and whether it is chosen as
#: assistive technology hears it, or null where no item of a group holds it.
HOLDER = """() => {
  const item = document.activeElement;
  if (!item?.hasAttribute("value")) return null;
  return { value: item.getAttribute("value"), role: item.getAttribute("role"),
           chosen: item.getAttribute("aria-selected") ?? item.getAttribute("aria-checked") };
}"""

#: Preferences' row of modules, its cells of sizes, and its list of languages.
MODULES = "nx-window[name=preferences] .module-row"
SIZES = "#size-choices"
LANGUAGES = "#languages"

#: Shows the Monitor module of Preferences, as a click on its cell does. A
#: click by the script, because another window of the desk may stand over
#: the cell where a pointer would land.
SHOW_MONITOR = ("() => document.querySelector("
                "'nx-window[name=preferences] .module[value=monitor]').click()")

#: The Installer's row of subjects and its list of systems.
INSTALLER_TABS = "#installer-tabs"
SYSTEMS = "#installer-systems"

#: Gives the keyboard to the first system of a list. Takes the list's
#: selector.
FOCUS_FIRST_SYSTEM = "(list) => document.querySelector(list).querySelector('.system').focus()"

#: The size the desk is drawn at.
ZOOM = "() => document.body.style.zoom"

#: How long a window may take to open and draw what the service said, in
#: milliseconds.
WAIT_MS = 10_000

#: How long the Installer is left to draw its list again, in milliseconds:
#: three of its looks, which come every half second while it is open.
REDRAWS_MS = 1_500


def press(page, *keys):
    """Presses each key in turn on whatever holds the keyboard.

    @param page the desk.
    @param keys the keys, as Playwright's keyboard names them.
    """
    for key in keys:
        page.keyboard.press(key)


def test_the_arrows_walk_the_modules_and_enter_shows_one(desk):
    """The row of modules is a list of tabs. Right goes to Monitor without
    showing it, and Enter shows it."""
    desk.evaluate(OPEN_WINDOW, "preferences")
    desk.evaluate(FOCUS_THE_STOP, MODULES)
    start = desk.evaluate(HOLDER)

    press(desk, "ArrowRight")
    walked = desk.evaluate(HOLDER)
    press(desk, "Enter")
    shown = desk.evaluate(HOLDER)

    assert start == {"value": "localization", "role": "tab", "chosen": "true"}
    assert walked == {"value": "monitor", "role": "tab", "chosen": "false"}
    assert shown == {"value": "monitor", "role": "tab", "chosen": "true"}
    assert desk.is_visible("#sizes")


def test_space_on_a_size_draws_the_desk_at_it_and_keeps_the_keyboard_there(desk):
    """The sizes are a radio group. The keyboard arrives on the size in force,
    Right goes to the next, and Space draws the desk at it. The row is drawn
    again around the new size, and the keyboard stays on it."""
    desk.evaluate(OPEN_WINDOW, "preferences")
    desk.evaluate(SHOW_MONITOR)
    desk.evaluate(FOCUS_THE_STOP, SIZES)
    start = desk.evaluate(HOLDER)

    press(desk, "ArrowRight", "Space")

    assert start == {"value": "1.25", "role": "radio", "chosen": "true"}
    assert desk.evaluate(ZOOM) == "1.5"
    assert desk.evaluate(HOLDER) == {"value": "1.5", "role": "radio", "chosen": "true"}


def test_enter_on_a_language_speaks_it_and_keeps_the_keyboard_on_its_row(desk):
    """The languages are a list box. Down goes to the next language without
    choosing it, and Enter has the interface speak it. The list is drawn again
    in that language, and the keyboard stays on its row."""
    desk.evaluate(OPEN_WINDOW, "preferences")
    desk.evaluate(FOCUS_THE_STOP, LANGUAGES)
    press(desk, "ArrowDown")
    walked = desk.evaluate(HOLDER)

    press(desk, "Enter")
    desk.wait_for_function(
        "(code) => document.querySelector(`#languages [value=${code}]`)"
        "?.getAttribute('aria-selected') === 'true'", arg=walked["value"], timeout=WAIT_MS)

    assert walked["role"] == "option" and walked["chosen"] == "false"
    assert desk.evaluate(HOLDER) == {"value": walked["value"], "role": "option", "chosen": "true"}


def test_the_installers_list_keeps_the_keyboard_on_its_row_while_it_is_drawn_again(desk):
    """The Installer draws its list of systems twice a second while it is open.
    The keyboard, put on a system with the arrows, stays on that system."""
    desk.evaluate(OPEN_WINDOW, "installer")
    desk.evaluate(FOCUS_THE_STOP, INSTALLER_TABS)
    press(desk, "ArrowRight", "Enter")
    desk.wait_for_selector(SYSTEMS + " .system", timeout=WAIT_MS)
    desk.evaluate(FOCUS_FIRST_SYSTEM, SYSTEMS)
    press(desk, "ArrowDown")
    walked = desk.evaluate(HOLDER)

    desk.wait_for_timeout(REDRAWS_MS)

    assert walked["role"] == "option"
    assert desk.evaluate(HOLDER) == walked


#: How the item that holds the keyboard is drawn: its outline's style, width
#: and color, and where it lies against the item's edge.
FOCUSED_LOOK = """() => {
  const style = getComputedStyle(document.activeElement);
  return [style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset];
}"""

#: The kit's ring: solid, a pixel wide, black.
RING = ["solid", "1px", "rgb(0, 0, 0)"]


def test_the_ring_stands_inside_a_module_and_a_row_and_outside_a_cell(desk):
    """A module's cells touch and a list's rows fill their scroller, so the
    ring stands inside them, the module's inside its raised edge. A cell of
    sizes has room around it, so the ring stands off it, as on a button."""
    desk.evaluate(OPEN_WINDOW, "preferences")
    looks = {}
    for group, arrow, name in ((MODULES, "ArrowRight", "module"),
                               (LANGUAGES, "ArrowDown", "row"),
                               (SIZES, "ArrowRight", "cell")):
        if group == SIZES:
            desk.evaluate(SHOW_MONITOR)
        desk.evaluate(FOCUS_THE_STOP, group)
        press(desk, arrow)
        looks[name] = desk.evaluate(FOCUSED_LOOK)

    assert looks == {"module": RING + ["-3px"], "row": RING + ["-2px"], "cell": RING + ["1px"]}


def test_the_accessibility_tree_hears_tabs_radios_and_options_with_their_names(desk):
    """What assistive technology reads off the browser's own tree, not off the
    attributes: the modules as tabs named for their module, the sizes as
    radios with the one in force checked, and the languages as options with
    the one in force selected. A hidden panel is not in the tree, so the
    languages are read while Localization is shown and the sizes once Monitor
    is."""
    desk.evaluate(OPEN_WINDOW, "preferences")
    trees = {"languages": desk.locator(LANGUAGES).aria_snapshot()}
    desk.evaluate(SHOW_MONITOR)
    trees |= {"modules": desk.locator(MODULES).aria_snapshot(),
              "sizes": desk.locator(SIZES).aria_snapshot()}

    assert trees["modules"].startswith("- tablist:")
    assert '- tab "Localization Preferences"\n' in trees["modules"]
    assert '- tab "Monitor Preferences" [selected]' in trees["modules"]
    assert trees["sizes"].startswith("- radiogroup:")
    assert '- radio "A 125%" [checked]' in trees["sizes"]
    assert trees["languages"].startswith("- listbox:")
    assert '- option "English" [selected]' in trees["languages"]
