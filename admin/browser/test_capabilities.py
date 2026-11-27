"""The Terminal and the Installer's requests, offered only where the backend has them.

The service behind these tests is the Python one, which has both. The kernel's
admin is made out of it with `page.route()`: every status and every setup
passes through with `capabilities` written over, as the kernel's admin answers
it, so the page sees what it sees on a Pi running the kernel. What the routes
answer can change while the page is open, as a backend that changes under it
does.
"""

import urllib.parse

import pytest

from conftest import ROUTES_FINISH, WINDOW, open_the_desk

#: What a kernel's admin answers as `capabilities` where it registers neither
#: GET /api/terminal nor POST /api/setup, as on a NeXT without Ethernet,
#: whose Terminal has no SLiRP to reach Telnet through (`TerminalRoutes`).
NATIVE = {"terminal": False, "setup": []}

#: What the kernel's admin answers where its POST /api/setup takes the fetch
#: of a system, which is the one job it takes (`DiskRoutes::SetupJobs()`),
#: and the NeXT has no Ethernet.
FETCHING = {"terminal": False, "setup": ["fetch"]}

#: What the Python service answers: the Terminal, and every job the
#: Installer asks for.
PYTHON = {"terminal": True, "setup": ["install", "update", "remove", "fetch", "forget"]}

#: The routes whose answers carry `capabilities`, as `page.route()` matches
#: them.
CARRYING = ("**/api/status", "**/api/setup")

#: Where the Terminal opens its socket.
TERMINAL_ROUTE = "/api/terminal"

#: Where the Installer sends its requests.
SETUP_ROUTE = "/api/setup"

#: Terminal.app and Grab.app as the tree lists them, the second needing
#: nothing of the backend.
TERMINAL_APP = "/Apps/Terminal.app"
GRAB_APP = "/Apps/Grab.app"

#: The Installer's buttons that send POST /api/setup.
REQUEST_BUTTONS = ("installer-install", "installer-update", "installer-remove",
                   "installer-fetch", "installer-forget")

#: What the Terminal says where the backend has no terminal, and what the
#: Installer says where it takes no requests, in English, which is what the
#: browser reads.
NO_TERMINAL = "[no terminal: this machine offers no shell session]"
NO_REQUESTS = ("This machine takes no installation requests. Nothing can be "
               "installed, updated, downloaded or removed from this window.")

#: The Installer's tab of the systems, in English.
SYSTEMS_TAB = "Systems"

#: The login prompt the Terminal puts up where there is a terminal.
LOGIN = "login:"

#: How long a window may take to open and draw what the service said, and the
#: page to hear a status the routes changed, in milliseconds. Longer than the
#: five seconds between two statuses.
WAIT_MS = 15_000

#: What the Terminal's view shows, as text.
TERMINAL_TEXT = "() => document.querySelector('#session .xterm-rows')?.innerText ?? ''"

#: Whether the Terminal's view shows a text.
TERMINAL_SHOWS = ("(text) => (document.querySelector('#session .xterm-rows')?.innerText ?? '')"
                  ".includes(text)")

#: Whether the Installer's emulator group says a text, and whether it says
#: anything else.
INSTALLER_SAYS = ("(text) => document.getElementById('installer-emulator-note')"
                  "?.textContent === text")
INSTALLER_SAYS_OTHER = ("(text) => document.getElementById('installer-emulator-note')"
                        "?.textContent !== text")

#: Opens a window of the desk by its name.
OPEN_WINDOW = "(name) => document.querySelector(`nx-window[name=${name}]`).open()"

#: The system the Installer is asked to fetch, one the service's card lacks.
FETCHED = "nextstep-2.2"

#: What POST /api/setup answers in `Backend.answer()` to a fetch, so the test
#: leaves no request for the helper: taken, as the kernel's admin answers it.
FETCH_TAKEN = {"ok": True, "reason": "setup.asked", "job": "fetch"}

#: Whether the panel is up, and its acting button.
PANEL_UP = "() => document.getElementById('ask').hasAttribute('data-open')"
PANEL_YES = '#ask [data-answer="yes"]'

#: Whether a control is there and may be pressed. Takes its selector.
PRESSABLE = ("(selector) => { const control = document.querySelector(selector);"
             " return Boolean(control) && !control.hidden && !control.disabled; }")

#: The ids of the Installer's request buttons that are there.
BUTTONS_SHOWN = "(ids) => ids.filter((id) => !document.getElementById(id).hidden)"

#: Whether the Apps folder the File Viewer shows holds an application, by its
#: path, and whether it lacks one.
VIEWER_HOLDS = ("(path) => Boolean(document.querySelector("
                "`#file-viewer nx-thing[value=\"${path}\"]`))")
VIEWER_LACKS = "(path) => !document.querySelector(`#file-viewer nx-thing[value=\"${path}\"]`)"

#: Whether any of the Installer's request buttons is there.
ANY_BUTTON_SHOWN = "(ids) => ids.some((id) => !document.getElementById(id).hidden)"

#: The slot the Terminal is let go over in the dock. The dock has more slots
#: than that at `WINDOW`, and the Workspace and the Config Editor hold the
#: first two.
TERMINAL_SLOT = 4

#: Lets an application go over a slot of the dock, as a drag from the File
#: Viewer does. Takes `[path, slot]`.
DOCK = """([path, slot]) => document.getElementById("dock").dispatchEvent(
  new CustomEvent("nx-dock", { bubbles: true, detail: { value: path, slot } }))"""

#: Whether the dock has a tile for an application on a slot. Takes
#: `[path, slot]`.
DOCKED_AT = """([path, slot]) => Number(
  document.querySelector(`#dock nx-tile[value="${path}"]`)?.style.gridRow) === slot"""

#: Whether the dock lacks a tile for an application, by its path.
DOCK_LACKS = "(path) => !document.querySelector(`#dock nx-tile[value=\"${path}\"]`)"


class Backend:
    """What the routes answer as `capabilities`, and what the page asked.

    @ivar capabilities - The member written into every status and setup;
      `NATIVE` to begin with.
    @ivar sockets - The address of every WebSocket the page opened.
    @ivar requests - Every request the page sent, as (method, path).
    @ivar asked_to_set_up - The body of every POST /api/setup, none of which
      reaches the service.
    """

    def __init__(self):
        self.capabilities = dict(NATIVE)
        self.sockets = []
        self.requests = []
        self.asked_to_set_up = []

    def answer(self, route):
        """Passes a reading through with `capabilities` written over, answers
        POST /api/setup itself with `FETCH_TAKEN`, and passes anything else
        through as it is.

        @param route - The route `page.route()` hands over.
        """
        path = urllib.parse.urlparse(route.request.url).path
        if route.request.method == "POST" and path == SETUP_ROUTE:
            self.asked_to_set_up.append(route.request.post_data_json)
            return route.fulfill(json=FETCH_TAKEN)
        if route.request.method != "GET":
            return route.continue_()
        answered = route.fetch()
        body = answered.json()
        body["capabilities"] = dict(self.capabilities)
        return route.fulfill(response=answered, json=body)

    def asked(self, method, path):
        """@returns int - How many requests of this method went to this path."""
        return self.requests.count((method, path))


@pytest.fixture
def backend():
    """@returns Backend, answering as the kernel's admin until a test says otherwise."""
    return Backend()


@pytest.fixture
def page(service, browser, backend):
    """The desk on a first visit, its status and setup answered as `backend` says.

    @returns the page, `WINDOW` in size.

    The routes are in place before the page loads, so the very first status
    already carries what the backend offers. The page asks for its status
    every five seconds, so one can be in `Backend.answer()` when the test
    ends. The routes go, once every answer running has finished, before the
    context closes, which would otherwise throw away the response that answer
    is reading.
    """
    context = browser.new_context(viewport=WINDOW)
    try:
        opened = context.new_page()
        for pattern in CARRYING:
            opened.route(pattern, backend.answer)
        opened.on("websocket", lambda socket: backend.sockets.append(socket.url))
        opened.on("request", lambda request: backend.requests.append(
            (request.method, urllib.parse.urlparse(request.url).path)))
        open_the_desk(opened, service)
        yield opened
        opened.unroute_all(behavior=ROUTES_FINISH)
    finally:
        context.close()


def open_the_apps(page):
    """Opens the File Viewer on the Apps folder, as a double click does."""
    page.evaluate(OPEN_WINDOW, "files")
    page.dblclick('#file-viewer nx-thing[value="/Apps"]')
    page.wait_for_function(VIEWER_HOLDS, arg=GRAB_APP, timeout=WAIT_MS)


def test_the_kernels_admin_gets_no_terminal_and_no_installer_requests(page, backend):
    """Its Installer keeps the systems and Activate, and nothing asks for a
    route it lacks."""
    open_the_apps(page)
    assert not page.evaluate(VIEWER_HOLDS, TERMINAL_APP), "Terminal.app is in the File Viewer"

    page.evaluate(OPEN_WINDOW, "installer")
    page.wait_for_function(INSTALLER_SAYS, arg=NO_REQUESTS, timeout=WAIT_MS)
    assert page.evaluate(BUTTONS_SHOWN, list(REQUEST_BUTTONS)) == []
    page.click("#installer-tabs >> text=%s" % SYSTEMS_TAB)
    assert page.is_visible("#installer-activate"), "Activate went with the requests"
    assert page.locator("#installer-systems .system").count() > 0

    assert backend.sockets == []
    assert backend.asked("POST", SETUP_ROUTE) == 0
    assert backend.asked("GET", TERMINAL_ROUTE) == 0


def test_the_kernels_admin_that_fetches_offers_download_and_asks_for_the_fetch(page, backend):
    """Download is the one button there, and pressing it, once the panel is
    answered, sends the fetch of the system chosen, as `DiskRoutes` takes it
    (`interface/admin-disks/disk_routes_test.cpp`)."""
    backend.capabilities = dict(FETCHING)
    page.reload()
    page.evaluate(OPEN_WINDOW, "installer")
    page.wait_for_function(ANY_BUTTON_SHOWN, arg=list(REQUEST_BUTTONS), timeout=WAIT_MS)
    assert page.evaluate(BUTTONS_SHOWN, list(REQUEST_BUTTONS)) == ["installer-fetch"]

    page.click("#installer-tabs >> text=%s" % SYSTEMS_TAB)
    page.click('#installer-systems .system[value="%s"]' % FETCHED)
    page.wait_for_function(PRESSABLE, arg="#installer-fetch", timeout=WAIT_MS)
    page.click("#installer-fetch")
    page.wait_for_function(PANEL_UP, timeout=WAIT_MS)
    with page.expect_request(lambda request: request.method == "POST" and urllib.parse.urlparse(
            request.url).path == SETUP_ROUTE, timeout=WAIT_MS):
        page.click(PANEL_YES)

    assert backend.asked_to_set_up == [{"do": "fetch", "system": FETCHED}]


def test_the_python_service_gets_both(page, backend):
    """The same page with the member as the Python service answers it."""
    backend.capabilities = dict(PYTHON)
    page.reload()
    open_the_apps(page)
    page.wait_for_function(VIEWER_HOLDS, arg=TERMINAL_APP, timeout=WAIT_MS)

    page.evaluate(OPEN_WINDOW, "installer")
    page.wait_for_function(ANY_BUTTON_SHOWN, arg=list(REQUEST_BUTTONS), timeout=WAIT_MS)
    assert page.text_content("#installer-emulator-note") != NO_REQUESTS

    page.evaluate(OPEN_WINDOW, "terminal")
    page.wait_for_function(TERMINAL_SHOWS, arg=LOGIN, timeout=WAIT_MS)


def test_a_backend_that_changes_under_the_page_is_followed(page, backend):
    """The status every few seconds and the setup each time the Installer
    asks say what is offered now."""
    open_the_apps(page)
    page.evaluate(OPEN_WINDOW, "installer")
    page.wait_for_function(INSTALLER_SAYS, arg=NO_REQUESTS, timeout=WAIT_MS)

    backend.capabilities = dict(PYTHON)
    page.wait_for_function(VIEWER_HOLDS, arg=TERMINAL_APP, timeout=WAIT_MS)
    page.wait_for_function(INSTALLER_SAYS_OTHER, arg=NO_REQUESTS, timeout=WAIT_MS)

    backend.capabilities = dict(NATIVE)
    page.wait_for_function(VIEWER_LACKS, arg=TERMINAL_APP, timeout=WAIT_MS)
    page.wait_for_function(INSTALLER_SAYS, arg=NO_REQUESTS, timeout=WAIT_MS)
    assert page.evaluate(BUTTONS_SHOWN, list(REQUEST_BUTTONS)) == []


def test_a_docked_terminal_leaves_the_dock_with_the_terminal_and_comes_back_to_its_slot(
        page, backend):
    """Put into the dock on a backend that has a terminal, the Terminal's tile
    goes when the backend stops offering one and comes back to the slot it
    was let go over when the backend offers it again."""
    backend.capabilities = dict(PYTHON)
    page.reload()
    open_the_apps(page)
    page.wait_for_function(VIEWER_HOLDS, arg=TERMINAL_APP, timeout=WAIT_MS)
    page.evaluate(DOCK, [TERMINAL_APP, TERMINAL_SLOT])
    assert page.evaluate(DOCKED_AT, [TERMINAL_APP, TERMINAL_SLOT])

    backend.capabilities = dict(NATIVE)
    page.wait_for_function(DOCK_LACKS, arg=TERMINAL_APP, timeout=WAIT_MS)

    backend.capabilities = dict(PYTHON)
    page.wait_for_function(DOCKED_AT, arg=[TERMINAL_APP, TERMINAL_SLOT], timeout=WAIT_MS)


def test_a_terminal_that_comes_back_open_opens_no_socket_without_a_terminal(page, backend, settle):
    """The desk restores the Terminal it was left with, and on the kernel's
    admin that window says there is no terminal, and a login typed into it
    goes nowhere."""
    backend.capabilities = dict(PYTHON)
    page.reload()
    page.evaluate(OPEN_WINDOW, "terminal")
    page.wait_for_function(TERMINAL_SHOWS, arg=LOGIN, timeout=WAIT_MS)

    backend.capabilities = dict(NATIVE)
    page.reload()
    page.wait_for_function(TERMINAL_SHOWS, arg=NO_TERMINAL, timeout=WAIT_MS)
    assert LOGIN not in page.evaluate(TERMINAL_TEXT)

    page.click("#session")
    page.keyboard.type("root")
    page.keyboard.press("Enter")
    settle()
    assert backend.sockets == []
    assert backend.asked("GET", TERMINAL_ROUTE) == 0


#: Asks for the status at once, without waiting for the answer.
ASK_FOR_THE_STATUS = "() => { fetch('/api/status'); }"


def test_a_desk_closed_with_a_status_on_its_way_leaves_no_error_behind(page):
    """The test ends with a status on its way to `Backend.answer()`, as the
    page's status every five seconds can be at the end of any test. The
    fixture lets the answer finish before it closes the desk. An answer the
    closing desk threw away would raise at the next call into Playwright,
    which is in the next test, so this one has to come before another."""
    page.evaluate(ASK_FOR_THE_STATUS)
