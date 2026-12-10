"""The admin interface held against this service.

The interface comes from the submodule `previously-admin` at a tag, and its own
tests hold it to itself: the markup to the page, the catalogs to each other,
what ships to its sources. What it cannot check is the other half of every
request, which is here. The service names an answer, a job, a step, a machine
type or an application, and the interface has to have a window, a sentence or a
field for each of them. A name only one side knows reaches the screen as
itself, or as nothing.

These tests read the interface's sources from the submodule and the service's
own tables, so a tag of the interface that falls behind this service fails here
before it is served.
"""

import re

import pytest

from conftest import ADMIN, INTERFACE, catalogue, page_source


@pytest.fixture(scope="module")
def page():
    return page_source()


@pytest.fixture(scope="module")
def markup():
    return (INTERFACE / "index.html").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def english():
    return catalogue("en")


#: What the editor reads off one entry of `offers.kinds`. That group is the one
#: place a cell takes its label from the service instead of from this page's own
#: words, because a machine type is named by the emulator. A catalog key such
#: as `software.kind.disc` has a dot in front of `kind` and is not one of these.
FROM_A_KIND = re.compile(r"(?<!\.)\bkind\.(\w+)")

#: What the Installer names as a job, which is one table in the page
#: (`SetupJob` in `app/capabilities.js`) written out one entry per line, and
#: marked `const` so the checker reads each value as the name it is rather than
#: as any string.
A_JOB = re.compile(
    r"^const SetupJob = (?:/\*\* @type \{const\} \*/ \()?\{(.*?)^\}\)?;", re.M | re.S)

#: How the service names what happened, one per answer it can give.
TOLD = re.compile(r'told\(\s*"([^"]+)"')

#: Which sentence the editor shows under the machine type group, by the number
#: Previous gives each type. The page keeps that table by hand, so it is read
#: here rather than derived.
KIND_NOTES = re.compile(r'^  (\d+): "(editor\.machine\.note\.[\w-]+)",$', re.M)


def test_every_application_opens_a_window_that_is_there(markup):
    """An application in the tree says which window it opens, and the page opens
    that one when its icon is double clicked. One naming a window the markup does
    not hold is an icon that answers with a panel saying it does not exist yet,
    which is the right answer for an application nobody has built and the wrong
    one for a typing mistake."""
    from previously import files

    windows = set(re.findall(r'<nx-window name="([^"]+)"', markup))
    opens = {application.opens for application in files.APPLICATIONS}

    assert sorted(opens - windows) == []


def test_every_application_opens_its_menu_with_an_entry_about_it(page, markup):
    """Where NeXTSTEP put Info. The entry carries the application's name in
    words, so it has no `data-t` and the page writes its sentence, for the same
    reason as the entry about this machine above."""
    from previously import files

    menu = markup[markup.index('<nx-menu name="menu"'):]
    menu = menu[:menu.index("</nx-menu>")]
    first = {}
    for entry in re.findall(r"<nx-menu-item\b[^>]*>", menu):
        owner = re.search(r'\bfor="([^"]+)"', entry)
        if owner:
            first.setdefault(owner.group(1), entry)

    for application in files.APPLICATIONS:
        entry = first.get(application.opens, "")
        assert 'name="about-app"' in entry, application.name
        assert "data-t=" not in entry, application.name
    assert 't("menu.about-app"' in page


def test_the_editor_reads_what_a_machine_type_actually_carries(page):
    """A cell in the machine type group is labeled with one field of an entry
    and marked as chosen by another, so an entry carrying neither draws a row of
    buttons with nothing written in them and nothing chosen."""
    from previously import machines

    wanted = set(FROM_A_KIND.findall(page))
    have = set(machines.offers(machines.find("nextcube"))["kinds"][0])

    assert wanted
    assert sorted(wanted - have) == []


def test_the_installer_holds_no_list_of_systems(page):
    """What can be installed is decided by what can be fetched, and a second
    copy of that list in the page is how the two come to disagree. The window
    draws whatever the service offers, and there are no six of anything in it.

    By identifier, which is what the page would have to hold to name one. A
    system's name turns up in a comment explaining what comes with the
    emulator, and a comment is not a copy of anything.
    """
    from previously import systems

    for system in systems.CATALOGUE:
        assert system.identifier not in page, system.identifier


def test_the_installer_asks_for_jobs_the_service_knows(page):
    """A name the service has no job for is refused, and the window would show
    that refusal rather than doing anything.

    One direction only. Two of the jobs are asked for by a route of their own
    rather than by name here, because copying a disk is started from the
    viewer, so the page naming fewer than the service knows is right.
    """
    from previously import setup

    table = A_JOB.search(page)
    assert table
    asked = set(re.findall(r'"([\w-]+)"', table.group(1)))

    assert asked
    assert asked <= set(setup.JOBS)


def test_every_answer_the_service_can_give_has_a_sentence(english):
    """The service sends a name for what happened. A name nothing can say is a
    name that reaches the screen as it is."""
    service = ""
    for name in ["kiosk.py", "change.py", "saved.py", "server.py", "setup.py"]:
        service += (ADMIN / "previously" / name).read_text(encoding="utf-8")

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
