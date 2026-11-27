"""The six catalogs, held against each other and against the code.

Six files answering the same question drift, and the way they drift is
invisible: a missing entry falls back to English, so the interface goes on
working and one line of it is in the wrong language. Nothing on the screen says
so. These tests are what says so.

They read the sources in `interface/lang/`, whatever shape the catalogs ship
in, and `test_web.py` holds what ships to those sources.
"""

import re

import pytest

from conftest import INTERFACE, LANGUAGES, catalogue, page_source

#: What fills a place in a sentence, such as `{machine}`.
PLACE = re.compile(r"\{(\w+)\}")

#: A string asked for by its own name, so `t("info.disk")`. What is built from
#: a value at the moment of asking is caught by the tests further down, which
#: come at it from the service's side.
LOOKUP = re.compile(r'\bt\(\s*"([^"]+)"')

#: How the service names what happened, one per answer it can give.
TOLD = re.compile(r'told\(\s*"([^"]+)"')

#: Which sentence the editor shows under the machine type group, by the number
#: Previous gives each type. The page keeps that table by hand, so it is read
#: here rather than derived.
KIND_NOTES = re.compile(r'^  (\d+): "(editor\.machine\.note\.[\w-]+)",$', re.M)


@pytest.fixture(scope="module")
def english():
    return catalogue("en")


def test_the_english_catalog_is_not_empty(english):
    """Every test below measures against English, so an English catalog that
    failed to parse would make all of them pass on nothing."""
    assert len(english) > 100


@pytest.mark.parametrize("language", [code for code in LANGUAGES if code != "en"])
def test_every_language_says_everything_english_says(language, english):
    other = catalogue(language)
    missing = sorted(set(english) - set(other))
    spare = sorted(set(other) - set(english))

    assert missing == [], f"{language} is missing these"
    assert spare == [], f"{language} has these and English does not"


@pytest.mark.parametrize("language", [code for code in LANGUAGES if code != "en"])
def test_every_sentence_has_the_same_places(language, english):
    """A place left out of one language drops the number or the name from that
    language alone, which is the kind of fault nobody sees until they read the
    interface in it."""
    other = catalogue(language)
    differ = {
        key: (sorted(PLACE.findall(english[key])), sorted(PLACE.findall(line)))
        for key, line in other.items()
        if key in english
        and sorted(PLACE.findall(english[key])) != sorted(PLACE.findall(line))
    }

    assert differ == {}


def test_the_markup_asks_for_strings_that_exist(english):
    """The interface's own labels, which carry a key and no words at all, so a
    key that is not in the catalog shows on the screen as itself."""
    markup = (INTERFACE / "index.html").read_text(encoding="utf-8")
    wanted = set(re.findall(r'data-t(?:-title)?="([^"]+)"', markup))

    assert sorted(wanted - set(english)) == []


def test_the_page_asks_for_strings_that_exist(english):
    """Every string the page looks up by name. Plurals are asked for without
    their ending, which the browser chooses, so both endings count as the key
    being there."""
    page = page_source()
    plurals = {key.rsplit(".", 1)[0] for key in english if key.endswith((".one", ".other"))}

    missing = [
        key for key in sorted(set(LOOKUP.findall(page)))
        if key not in english and key not in plurals
    ]

    assert missing == []


#: An answer the page finishes off with a value before looking it up, so the
#: catalog holds one sentence per value rather than one for the name. Each is
#: the name and the key of the value that follows it.
BUILT_FROM_A_VALUE = {
    "board.on-its-way": "action",
    "setup.asked": "job",
    "guest.still-shutting-down": "seconds",
    "machine.running": "lines",
    "machine.set-for-next-start": "lines",
    "disk.booting": "lines",
    "disc.inserted": "lines",
    "disc.ejected": "lines",
}


def test_every_answer_built_from_a_value_is_built_in_the_page(english):
    """A name the page looks up whole, where the catalog only holds it with
    something on the end, reaches the screen as `told.setup.asked`. That is
    what somebody saw the first time an installation was asked for."""
    page = page_source()
    said = page[page.index("function say("):page.index("\n}", page.index("function say("))]

    for reason in BUILT_FROM_A_VALUE:
        # Either the page finishes the key off itself, or the catalog answers
        # the bare name. One of the two, for every one of them.
        finished = f'"{reason}"' in said
        assert finished or f"told.{reason}" in english, reason


def test_every_answer_the_service_can_give_has_a_sentence(english):
    """The service sends a name for what happened. A name nothing can say is a
    name that reaches the screen as it is."""
    service = ""
    for name in ["kiosk.py", "change.py", "saved.py", "server.py", "setup.py"]:
        service += (INTERFACE.parent / "previously" / name).read_text(encoding="utf-8")

    for reason in sorted(set(TOLD.findall(service))):
        key = f"told.{reason}"
        assert key in english or any(other.startswith(key + ".") for other in english), key


def test_every_setting_the_editor_offers_has_a_sentence(english):
    """The note under a group is the sentence for what is chosen there, keyed
    by the value, so a value the service can offer and the catalog cannot
    speak about shows its key on the screen. The values come from the service's
    own tables, so a clock or a size added there arrives with its sentence or
    fails here."""
    from previously import machines

    offered = machines.offers(machines.find("nextcube"))
    page = page_source()
    kinds = {int(kind): key for kind, key in KIND_NOTES.findall(page)}

    assert set(kinds) == {entry["kind"] for entry in offered["kinds"]}

    wanted = set(kinds.values())
    for mhz in machines.CLOCKS + (machines.NITRO_MHZ,):
        wanted.add(f"editor.clock.note.{mhz}")
    totals = set(machines.TURBO_MEMORY) | set(machines.CUBE_MEMORY) | set(machines.NARROW_MEMORY)
    for total in totals:
        wanted.add(f"editor.memory.note.{total}")
    for dsp in machines.DSPS:
        wanted.add(f"editor.dsp.note.{dsp}")
    for kilobytes in machines.DSP_MEMORIES:
        wanted.add(f"editor.dsp-memory.note.{kilobytes}")
    for megabytes in machines.DIMENSION_MEMORY:
        wanted.add(f"editor.dimension-memory.note.{megabytes}")
    for socket in machines.ETHERNET_SOCKETS:
        wanted.add(f"editor.socket.note.{socket}")
    # A switch is anything the service answers with yes or no: the two boards,
    # the two drives, the network and the printer port.
    switches = [name for name, value in offered.items() if isinstance(value, bool)]
    assert len(switches) == 6, switches
    for switch in switches:
        wanted.add(f"editor.{switch}.note.in")
        wanted.add(f"editor.{switch}.note.out")

    assert sorted(wanted - set(english)) == []


def test_every_application_can_be_named_in_words(english):
    """An application is shown by its bundle and spoken of by its name, and the
    second of those is a key. One nothing can say reaches the screen as it
    is."""
    from previously import files

    wanted = {application.label for application in files.APPLICATIONS}

    assert sorted(wanted - set(english)) == []


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_about_panel_says_what_the_license_says(language):
    """Who holds the copyright is stated in `LICENSE`, and a browser cannot
    read that file. So the name is in the catalogs, and this is what stops
    the two drifting apart. The year is the current one, which the panel fills
    in when it opens, so every language has to leave a place for it."""
    licence = (INTERFACE.parent.parent / "LICENSE").read_text(encoding="utf-8")
    holder = re.search(r"^Copyright \(c\) (\d{4}) (.+)$", licence, re.M)

    assert holder, "LICENSE does not say who holds it"
    words = catalogue(language)

    assert "{year}" in words["about.copyright"], language
    assert "{holder}" in words["about.copyright"], language
    # The name alone, because the panel sets it as the mark is set and the
    # license sets it as a legal document does.
    assert holder.group(2).strip().lower() == words["about.holder"].lower(), language


def test_nothing_in_the_viewer_is_shown_by_a_key(english):
    """A viewer shows names, so a folder, a machine and the root are drawn as
    they are called. Only an application carries a key, and that one is for
    what it is called in words rather than for what stands under its picture.
    """
    from previously import files

    tree = files.tree()
    apps, documents, machines = tree["entries"]
    pictures = documents["entries"][0]
    system = machines["entries"][0]

    assert tree["name"] == "Previously"
    for folder in [tree, apps, documents, pictures, machines, system]:
        assert "label" not in folder or folder["label"] is None, folder["name"]
    assert system["entries"]
    assert all("label" not in machine for machine in system["entries"])
    assert all(entry["label"] for entry in apps["entries"])


def test_every_step_of_an_installation_can_be_named(english):
    """The privileged helper says which step it is on, by a name out of its own
    table. A step added there without a sentence beside it would show on the
    screen as `no-autologin`, which is nobody's language."""
    from previously import setup

    for name in sorted(setup.STEPS):
        assert f"setup.step.{name}" in english, name


def test_everything_a_step_can_be_doing_can_be_said(english):
    """One step can fetch, unpack and then move, and each takes minutes of its
    own. The helper sends a name for which of them is running, and a name
    nothing can say reaches the screen as itself."""
    from previously import setup

    for doing in setup.DOINGS:
        assert f"installer.doing.{doing}" in english, doing


def test_every_job_the_installer_can_ask_for_can_be_reported(english):
    """What came of asking is keyed by the job, because five different things
    are being reported and one sentence for all of them would say nothing."""
    from previously import setup

    for job in sorted(setup.JOBS):
        assert f"told.setup.asked.{job}" in english, job


def test_every_job_says_what_the_machine_has_when_it_finishes(english):
    """And what came of it afterwards, keyed by the job for the same reason.
    A job without one ends by showing `installer.finished.fetch` to whoever
    waited for it."""
    from previously import setup

    for job in sorted(setup.JOBS):
        assert f"installer.finished.{job}" in english, job


def test_every_job_is_made_of_steps_that_exist(english):
    """A job naming a step nothing implements is a run that stops in the
    middle, as root, on somebody's machine."""
    from previously import setup

    for job, steps in setup.JOBS.items():
        assert steps, job
        for name in steps:
            assert name in setup.STEPS, (job, name)


def test_every_word_the_board_can_report_has_a_sentence(english):
    """The four names for what a Raspberry Pi does to itself when the power or
    the temperature is not what it wants."""
    from previously import pi

    for name in set(pi.THROTTLING_NOW.values()) | set(pi.THROTTLING_SINCE_BOOT.values()):
        assert f"throttling.{name}" in english


#: One entry of the main menu, with whatever attributes it carries.
MENU_ITEM = re.compile(r"<nx-menu-item\b([^>]*)>")

#: What an entry says its letter and its words are called.
KEY_OF = re.compile(r'data-t-key="([^"]+)"')
WORDS_OF = re.compile(r'data-t="([^"]+)"')


#: Which application an entry belongs to, or nothing for the workspace's own.
OWNER_OF = re.compile(r'\bfor="([^"]+)"')


def menus():
    """@returns dict of owner to list of (letter key, words key or None).

    The main menu only, and one list per application whose entries live in it.
    A context menu's entries act on what was right clicked, and no key press
    reaches them.

    The main menu is one menu whose contents are replaced, so the letters have
    to be distinct within each application's set rather than across all of
    them: only one set is ever showing.
    """
    markup = (INTERFACE / "index.html").read_text(encoding="utf-8")
    menu = re.search(r'<nx-menu name="menu".*?</nx-menu>', markup, re.S)
    assert menu, "the main menu is not in the markup"

    found = {}
    for attributes in MENU_ITEM.findall(menu.group(0)):
        letter = KEY_OF.search(attributes)
        words = WORDS_OF.search(attributes)
        owner = OWNER_OF.search(attributes)
        assert letter, attributes
        found.setdefault(owner.group(1) if owner else "", []).append(
            (letter.group(1), words.group(1) if words else None))
    return found


def test_the_main_menu_has_entries_to_check():
    assert len(menus()[""]) >= 5
    assert len(menus()) > 1, "no application carries a menu of its own"


@pytest.mark.parametrize("language", LANGUAGES)
def test_no_two_menu_entries_share_a_letter(language):
    """The page acts on the first entry whose letter matches, so a letter used
    twice makes the second entry unreachable and says nothing about it. Within
    one application, because only one application's entries are ever up."""
    words = catalogue(language)
    for owner, entries in menus().items():
        letters = [words[key] for key, _ in entries if key in words]
        assert len(letters) == len(set(letters)), (owner, letters)


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_entry_about_this_machine_carries_a_letter_of_its_own_word(language):
    """Its words are the page's rather than the markup's, because they hold the
    machine's own name, so the test below skips it. This is that check, made
    where the sentence actually is."""
    words = catalogue(language)

    assert words["menu.about.key"] in words["menu.about"].lower(), language


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_entry_about_an_application_carries_a_letter_of_its_own_words(language):
    """Its words are the page's as well, because they hold the application's
    name in words. That name differs from one application to the next, so the
    letter comes from the words around it, which every application shares."""
    words = catalogue(language)
    around = words["menu.about-app"].replace("{app}", "").lower()

    assert words["menu.about-app.key"] in around, language


@pytest.mark.parametrize("language", LANGUAGES)
def test_every_menu_letter_is_in_the_word_beside_it(language):
    """A shortcut whose letter is not in its word is one nobody will guess,
    which is the thing this is for."""
    words = catalogue(language)
    for entries in menus().values():
        for key, shown in entries:
            if shown is None:
                continue
            assert key in words, key
            assert shown in words, shown
            assert words[key].lower() in words[shown].lower(), (
                key, words[key], words[shown])


#: The strings that speak of downloading something, by key: a system, by
#: the Installer, and Previous, by the Update.
DOWNLOAD_KEYS = [
    "button.fetch",
    "ask.fetch.title",
    "installer.doing.fetching",
    "told.setup.asked.fetch",
    "told.setup.cannot-fetch",
    "ask.forget.again",
    "ask.install.system",
    "installer.emulator.what.update",
]

#: What each language says for a download.
DOWNLOAD_WORD = {
    "en": r"download",
    "de": r"download|herunter",
    "sv": r"ladda|laddar|laddas|nedladdning",
    "fr": r"télécharg",
    "it": r"scaric",
    "es": r"descarg",
}

#: What the same job was called before it was called a download.
FETCH_WORD = {
    "en": r"fetch|\bbrings\b",
    "de": r"(?<!herunter)(?<!herunterge)laden\b|\bbringt\b",
    "sv": r"hämt",
    "fr": r"\bapporte\b",
    "it": r"\bporta\b",
    "es": r"\btrae\b",
}


@pytest.mark.parametrize("language", sorted(DOWNLOAD_WORD))
def test_a_download_is_called_a_download(language):
    """Whatever the interface downloads, a system or Previous, it says
    download in each language's words, as the software directory's button
    does."""
    words = catalogue(language)

    for key in DOWNLOAD_KEYS:
        assert re.search(DOWNLOAD_WORD[language], words[key], re.I), (key, words[key])
        assert not re.search(FETCH_WORD[language], words[key], re.I), (key, words[key])
