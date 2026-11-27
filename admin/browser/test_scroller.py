"""NeXT's scroller, held to what there actually is to scroll.

A knob says there is more than the view shows. One that stays when there is
nothing more, or does not come when there is, is a scroller telling the reader
something false, and nothing short of a browser laying the page out can see it.
"""

#: What the scroller of the language list in Preferences says against what its
#: view holds: how far the content runs past the view, and whether the knob is
#: shown.
LIST = """() => {
  const scroller = document.querySelector("nx-window[name=preferences] nx-scroller.languages");
  const view = scroller.view;
  return { over: view.scrollHeight - view.clientHeight,
           shown: !scroller.bars.down.knob.hidden };
}"""

#: Opens Preferences at the height it is given, in the desk's pixels.
OPEN_SHORT = """(height) => {
  const window_ = document.querySelector("nx-window[name=preferences]");
  window_.open();
  window_.style.height = height + "px";
}"""

#: Picks the module of Preferences it is given by its `value`, as a click on
#: its cell does.
PICK = """(module) => {
  document.querySelector(`nx-window[name=preferences] .module[value=${module}]`).click();
}"""

#: Adds a copy of every row of the language list, as many times as it is
#: given, each copy marked `data-copy` so `REMOVE_COPIES` finds it.
ADD_COPIES = """(times) => {
  const list = document.querySelector("#languages");
  const rows = [...list.children];
  for (let round = 0; round < times; round += 1) {
    for (const row of rows) {
      const copy = row.cloneNode(true);
      copy.dataset.copy = "";
      list.append(copy);
    }
  }
}"""

#: Removes every row `ADD_COPIES` added.
REMOVE_COPIES = """() => {
  for (const copy of document.querySelectorAll("#languages > [data-copy]")) copy.remove();
}"""

#: A Preferences window as short as the desk lets it be, so the language
#: list's view is as small as it gets. Measured in Playwright's WebKit: the
#: window stops at 375, its list's view is 142 tall and the six languages take
#: 90 of it, so they fit and three times as many run past it.
SHORT = 300

#: How many copies of the six languages run the list past its view: eighteen
#: more rows of 15, 360 in all against a view of 142.
COPIES = 3


def look(desk, settle):
    """Waits for the list's scroller to hear of a change and reads it.

    @param desk the page, on the desk, with Preferences open.
    @param settle the fixture of that name, which waits for the scroller to
        hear of the change.
    @returns dict, what `LIST` reads once the list has settled.
    """
    settle()
    return desk.evaluate(LIST)


def test_the_knob_follows_what_the_list_holds(desk, settle):
    """Rows added to a list change how much there is to scroll without
    changing the size of the scroller, and rows taken away while the list's
    module is not shown change it while the scroller has no size at all. The
    knob has to follow all the same, both ways."""
    desk.evaluate(OPEN_SHORT, SHORT)
    desk.evaluate(PICK, "localization")
    languages = look(desk, settle)
    assert languages["over"] <= 0, "the six languages should fit a window this short"
    assert not languages["shown"], "a knob came with nothing to scroll"

    desk.evaluate(ADD_COPIES, COPIES)
    longer = look(desk, settle)
    assert longer["over"] > 0, "the copies should run past a window this short"
    assert longer["shown"], "the knob did not come with the content"

    desk.evaluate(PICK, "notifications")
    settle()
    desk.evaluate(REMOVE_COPIES)
    desk.evaluate(PICK, "localization")
    again = look(desk, settle)
    assert again["over"] <= 0
    assert not again["shown"], "the knob stayed after its content went"
