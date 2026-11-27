"""The real service and a real browser, for what only a browser can show.

Layout is the browser's, so a scroller that reads the wrong size or misses a
change can only be caught in one. These run in Playwright's WebKit, the engine
Safari uses, without a window. Nothing comes up on the screen, and a key
pressed reaches the page whatever is in front there. They run against the
service itself, started here with a home and a state directory of its own
under the test's temporary directory.

They drive a browser, so they are not part of `make check`. `make browser`
installs the WebKit build and runs them, and they skip where Playwright is not
installed.
"""

import pathlib
import socket
import subprocess
import sys
import time
import urllib.request

import pytest

from previously import discs, systems

sync_api = pytest.importorskip("playwright.sync_api")

#: This directory's parent, `admin/`, which the service is started in.
ADMIN = pathlib.Path(__file__).resolve().parent.parent

#: The size of the page each test sees, in CSS pixels. Large enough that the
#: desk lays out as on a desktop rather than a phone.
WINDOW = {"width": 1700, "height": 1150}

#: How long the service may take to answer after it is started, in seconds.
START_SECONDS = 15

#: How long one look at whether the service answers may take, in seconds.
PROBE_SECONDS = 1

#: How long to wait between two looks at whether the service answers, in
#: seconds.
POLL_SECONDS = 0.2

#: How long the service may take to stop once it is told to, in seconds.
STOP_SECONDS = 10

#: The greeting of a new desk, a panel that is up.
GREETING = "nx-ask[data-open]"

#: How long a new desk's greeting may take to come up, in milliseconds. It
#: comes up once the service has said which version it is, so after the page
#: has loaded.
GREETING_MS = 10_000

#: The lamp the Info window draws for every status the service answers. Once it
#: is there, the desk has done what it does with its first status, which on
#: this service, with nothing installed, is to open the Installer, so the main
#: menu is the Installer's (`offerTheInstaller()` in `interface/app/status.js`).
FIRST_STATUS = "#info-state .lamp"

#: How long a new desk's first status may take to be drawn once the page has
#: loaded, in milliseconds. The page asks for it as it wakes, and the service
#: answers at once, so this only bounds a machine under load.
STATUS_MS = 10_000

#: The question the page asks about the machine, as Playwright routes it.
STATUS_ROUTE = "**/api/status"

#: How a fixture removes its routes before it closes its context, as
#: Playwright's `unroute_all()` takes it: once every handler call that is
#: running has finished, so none of them reads a response the closing context
#: has thrown away.
ROUTES_FINISH = "wait"

#: The main menu's stop in the Tab order, the one entry of it the keyboard
#: reaches by Tab.
MENU_STOP_ITEM = 'nx-menu[name=menu] > nx-menu-item[tabindex="0"]'

#: Gives the keyboard to the main menu's stop in the Tab order.
FOCUS_MENU = "() => document.querySelector('%s').focus()" % MENU_STOP_ITEM

#: How long a window of the desk takes to open and lay itself out, in seconds,
#: so that every scroller in it has heard of the size it got.
SETTLE_SECONDS = 0.6


def free_port():
    """@returns int, a port nothing on this machine is listening on."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


@pytest.fixture(scope="session")
def service(tmp_path_factory):
    """The service, serving the built interface, until the session ends.

    @returns str, the address it answers on.

    Every path it reads or writes is under one temporary directory, so it
    touches nothing of this machine's, and it is told which by a configuration
    file rather than by anything it would not also read on a Pi.
    """
    root = tmp_path_factory.mktemp("service")
    home = root / "home"
    for place in (".config/previous", ".config/previously", "nextstep",
                  "Previously/Documents/Pictures"):
        (home / place).mkdir(parents=True, exist_ok=True)
    # A disk and a disc, so the File Viewer holds what it holds on a machine
    # that is set up. Disks and Discs are left out of it until something is
    # in them, and an empty file is enough for the service to list either.
    disks = home / "nextstep"
    (disks / systems.disk_name(systems.find(systems.DEFAULT))).touch()
    discs.folder(disks).mkdir()
    (discs.folder(disks) / "tools.iso").touch()
    port = free_port()
    config = root / "config.ini"
    config.write_text("\n".join([
        "[service]",
        "address = 127.0.0.1",
        "port = %d" % port,
        "previous_config = %s" % (home / ".config/previous/previous.cfg"),
        "machines_file = %s" % (home / ".config/previously/machines.json"),
        "documents = %s" % (home / "Previously"),
        "disks = %s" % (home / "nextstep"),
        "state_directory = %s" % (root / "state"),
        "runtime_directory = %s" % (root / "run"),
        "setup_directory = %s" % (root / "setup"),
        "password_file = %s" % (root / "state" / "password"),
        ""]), encoding="utf-8")
    for place in ("state", "run", "setup"):
        (root / place).mkdir()

    started = subprocess.Popen(
        [sys.executable, "-c",
         "import pathlib, sys\n"
         "from previously import terminal\n"
         "from previously.password import Password\n"
         "from previously.server import serve\n"
         "from previously.settings import Settings\n"
         "settings = Settings.load(pathlib.Path(sys.argv[1]))\n"
         "with terminal.Helper() as helper:\n"
         "    serve(settings, Password(settings.password_file), helper)\n",
         str(config)],
        cwd=ADMIN, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    address = "http://127.0.0.1:%d/" % port
    try:
        deadline = time.monotonic() + START_SECONDS
        while True:
            try:
                urllib.request.urlopen(address + "api/health", timeout=PROBE_SECONDS)
                break
            except OSError:
                if time.monotonic() > deadline or started.poll() is not None:
                    pytest.fail("the service did not start on %s" % address)
                time.sleep(POLL_SECONDS)
        yield address
    finally:
        started.terminate()
        started.wait(timeout=STOP_SECONDS)


@pytest.fixture(scope="session")
def browser():
    """Playwright's WebKit, headless, until the session ends.

    @returns the browser, in which each test opens a context of its own.

    `make browser` installs the WebKit build the installed Playwright drives.
    Where it is missing, the launch fails and says how to install it.
    """
    with sync_api.sync_playwright() as playwright:
        engine = playwright.webkit.launch(headless=True)
        try:
            yield engine
        finally:
            engine.close()


def hold_the_status(context):
    """Holds every question about the machine's status a context's pages ask,
    until it is let go.

    @param context - A browser context, before its page is opened.
    @returns a function of no arguments that lets every held question go on to
        the service and every later one through at once.

    A request Playwright holds is not answered until it is continued, so the
    page goes on without its status for exactly as long as the test says.
    """
    held = []
    let_go = []

    def hold(route):
        """Holds the question, or lets it through once the hold is over.

        @param route the request the page made, held until it is continued.
        """
        if let_go:
            route.continue_()
        else:
            held.append(route)

    def release():
        """Ends the hold and lets every held question go on."""
        let_go.append(True)
        for route in held:
            route.continue_()

    context.route(STATUS_ROUTE, hold)
    return release


def wait_for_the_first_status(page):
    """Waits until a new desk has drawn its first status and done what it
    does with it, which opens the Installer on this service.

    @param page - The desk, loaded.
    """
    page.wait_for_selector(FIRST_STATUS, state="attached", timeout=STATUS_MS)


def open_the_desk(page, address, release=None):
    """Loads the desk on a first visit, closes the panel that greets it, and
    waits until the desk has drawn its first status.

    @param page - A page of a context of its own, so the storage the desk
      remembers its windows in starts empty.
    @param address - Where the service answers.
    @param release - What `hold_the_status()` returned where the context's
      status is held, which is called once the greeting is closed. None where
      nothing is held.

    A new desk greets its first visit with a panel, which takes the keyboard
    and comes up only once the service has answered with its version
    (`greetTheFirstVisit()` in `interface/app/about.js`). Its first status
    opens the Installer, which brings the Installer's main menu up, and on a
    machine under load that comes after the greeting, even after the greeting
    is closed. Both are awaited here, so no test meets the desk halfway
    through.
    """
    page.goto(address)
    page.wait_for_selector(GREETING, state="attached", timeout=GREETING_MS)
    page.evaluate("(greeting) => document.querySelector(greeting).close(true)", GREETING)
    if release:
        release()
    wait_for_the_first_status(page)


@pytest.fixture
def desk(service, browser):
    """The desk on a first visit, with nothing remembered from the last test.

    @returns the page, on the desk, `WINDOW` in size.

    Every test gets a context of its own, so the storage the desk remembers its
    windows in starts empty, and every page the test opens in that context
    shares it. The context is closed after the test, with every page in it.
    """
    context = browser.new_context(viewport=WINDOW)
    try:
        page = context.new_page()
        open_the_desk(page, service)
        yield page
    finally:
        context.close()


@pytest.fixture
def settle():
    """Waits for a window the test opened or changed to lay itself out.

    @returns a function of no arguments that waits `SETTLE_SECONDS`.
    """
    return lambda: time.sleep(SETTLE_SECONDS)
