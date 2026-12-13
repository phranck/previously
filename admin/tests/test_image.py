"""The images for Raspberry Pi Imager and the OS list it reads them from, held
against what the Imager asks of an entry and against the release that carries
them.

Nothing here reaches the network: an image is a few bytes compressed the way
the real ones are, and Raspberry Pi's own list is one written down here.
"""

import hashlib
import importlib.util
import json
import lzma
import pathlib
import re

import pytest

from previously import server, systems

#: Where the image's own files live, beside the admin rather than inside it.
IMAGE = pathlib.Path(__file__).resolve().parent.parent.parent / "image"


@pytest.fixture(scope="module")
def os_list():
    """`image/os_list.py`, imported by path, as `build` is in test_packaging."""
    spec = importlib.util.spec_from_file_location("os_list", IMAGE / "os_list.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


#: What Raspberry Pi's own list says about the two boards and one more, as the
#: Imager reads them from its `imager.devices`.
OFFICIAL = {"imager": {"devices": [
    {"name": "Raspberry Pi 5", "tags": ["pi5-64bit", "pi5-32bit"]},
    {"name": "Raspberry Pi 4", "tags": ["pi4-64bit", "pi4-32bit"]},
    {"name": "Raspberry Pi 3", "tags": ["pi3-64bit", "pi3-32bit"]},
]}}


def facts_for(system):
    """What the measurement of one system's image says, made up but distinct
    for each system, so an entry showing another's figures is caught."""
    digest = hashlib.sha256(system.encode()).hexdigest()
    return {"system": system, "extract_size": 1000 + len(system),
            "extract_sha256": digest, "image_download_size": 500 + len(system)}


@pytest.fixture
def every_fact(os_list):
    """@returns list of dict, the measurements of every image the release builds."""
    return [facts_for(variant["system"]) for variant in os_list.variants()]


@pytest.fixture
def entries(os_list, every_fact):
    """@returns list of dict, the entries the list carries."""
    return os_list.listing(every_fact, OFFICIAL, "2026-12-12")["os_list"]


def test_the_release_builds_one_image_for_each_system(os_list):
    """Six, each named once, NeXTSTEP 3.3 first and the others oldest first."""
    variants = os_list.variants()

    assert [variant["system"] for variant in variants] == [
        "nextstep-3.3", "nextstep-2.2", "nextstep-3.0", "nextstep-3.2",
        "openstep-4.0", "openstep-4.2"]
    assert len({variant["image"] for variant in variants}) == len(systems.CATALOGUE)


def test_the_matrix_the_workflow_runs_is_the_list_of_variants(os_list, capsys):
    """The workflow takes its jobs from here, so the images it builds and the
    images the list names are one set."""
    os_list.main(["matrix"])

    assert json.loads(capsys.readouterr().out) == {"include": os_list.variants()}


def test_an_image_is_named_after_its_system(os_list):
    assert os_list.image_name("nextstep-3.3") == "previously-nextstep-3.3.img.xz"


def test_each_board_sees_every_system_once_with_nextstep_3_3_first(entries):
    """The Imager shows only the entries whose devices carry a tag of the board
    chosen a step before (rpi-imager filterOsListWithHWTags), so each board
    gets an entry of its own for each system."""
    for tag in ("pi5-64bit", "pi4-64bit"):
        named = [entry["name"] for entry in entries if entry["devices"] == [tag]]
        assert named[0] == "NeXTSTEP 3.3"
        assert sorted(named) == sorted(system.name for system in systems.CATALOGUE)


def test_an_entry_says_it_starts_as_a_nextcube_turbo(entries):
    """The machine is switched later in the Web Admin, so the entry says which
    one the card starts as."""
    for entry in entries:
        assert "NeXTcube Turbo" in entry["description"]


def test_an_entry_shows_the_drawing_of_its_board(os_list, entries):
    for entry in entries:
        assert entry["icon"] == os_list.RELEASE_ASSET % (
            server.RELEASE, os_list.ICON % os_list.BOARDS[entry["devices"][0]])


def test_an_entry_points_at_its_image_on_the_mirror(entries):
    """On previous.li rather than on GitHub, because the image holds NeXT's
    software and ROMs, in the folder of the release that carries this list, so
    the digest in a list always belongs to the image it names."""
    for entry in entries:
        system = next(system for system in systems.CATALOGUE
                      if system.name == entry["name"])
        assert entry["url"] == (
            "https://previous.li/nextfiles/cards/linux/v%s/previously-%s.img.xz"
            % (server.RELEASE, system.identifier))


def test_an_entry_carries_the_measurement_of_its_own_image(os_list, entries,
                                                           every_fact):
    by_image = {os_list.image_name(fact["system"]): fact for fact in every_fact}
    for entry in entries:
        fact = by_image[entry["url"].rsplit("/", 1)[1]]
        assert entry["extract_size"] == fact["extract_size"]
        assert entry["extract_sha256"] == fact["extract_sha256"]
        assert entry["image_download_size"] == fact["image_download_size"]


def test_an_entry_has_every_field_the_imager_requires(entries):
    """The fields rpi-imager's schema notes list as required for an entry, and
    the customisation Raspberry Pi OS trixie itself is given, which is how the
    Imager sets the user, the hostname and the Wi-Fi."""
    for entry in entries:
        for field in ("name", "description", "icon", "url", "extract_size",
                      "extract_sha256", "image_download_size", "release_date",
                      "devices"):
            assert entry[field], field
        assert entry["release_date"] == "2026-12-12"
        assert entry["init_format"] == "cloudinit-rpi"
        assert "subitems" not in entry


def test_a_list_missing_an_image_is_refused(os_list, every_fact):
    """A release whose list offers fewer images than it builds would hide a
    failed build, so nothing is listed until every image is measured."""
    with pytest.raises(ValueError):
        os_list.listing(every_fact[1:], OFFICIAL, "2026-12-12")


def test_the_list_carries_the_boards_the_images_are_for_and_no_others(os_list,
                                                                      every_fact):
    """Taken from Raspberry Pi's own list by their tags, so the Imager shows
    them as it shows them for Raspberry Pi OS."""
    devices = os_list.listing(every_fact, OFFICIAL, "2026-12-12")["imager"]["devices"]

    assert [device["name"] for device in devices] == ["Raspberry Pi 5", "Raspberry Pi 4"]


def test_a_measurement_is_what_the_imager_checks_the_image_against(os_list, tmp_path):
    """The Imager checks what it wrote against the size and the digest of the
    image as it is unpacked, not as it was downloaded (rpi-imager
    doc/schema-notes.md)."""
    held = b"a disk image" * 1000
    image = tmp_path / "image.img.xz"
    image.write_bytes(lzma.compress(held))
    into = tmp_path / "facts.json"

    os_list.main(["measure", str(image), "--system", "nextstep-3.3",
                  "--into", str(into)])

    assert json.loads(into.read_text(encoding="utf-8")) == {
        "system": "nextstep-3.3", "extract_size": len(held),
        "extract_sha256": hashlib.sha256(held).hexdigest(),
        "image_download_size": image.stat().st_size}


def test_the_mirror_folder_is_the_one_the_entries_point_into(os_list, capsys, entries):
    os_list.main(["folder"])
    folder = capsys.readouterr().out.strip()

    for entry in entries:
        assert entry["url"] == "https://previous.li/%s/%s" % (
            folder, entry["url"].rsplit("/", 1)[1])


def test_a_picture_is_the_admins_own_drawing_of_its_board(os_list):
    """Every board the list names has its drawing in the admin, which is where
    the picture is made from rather than a second copy of it."""
    for board in os_list.BOARDS.values():
        assert (os_list.PARTS / ("board-%s.svg" % board)).is_file(), board


def test_a_picture_is_square_and_keeps_the_drawing_whole(os_list):
    """The drawing is wider than it is high, and the Imager's own pictures are
    square. Only the size changes, so the drawing keeps its proportions and
    stands in the middle, as SVG places a viewBox in a box of another shape."""
    drawing = (os_list.PARTS / "board-pi5.svg").read_text(encoding="utf-8")
    root = re.search(r"<svg[^>]*>", os_list.squared(drawing)).group(0)

    assert 'width="%d"' % os_list.ICON_SIDE in root
    assert 'height="%d"' % os_list.ICON_SIDE in root
    assert re.search(r'viewBox="0 0 72 48"', root)
    assert os_list.squared(drawing).replace(root, "") == drawing.replace(
        re.search(r"<svg[^>]*>", drawing).group(0), "")


def test_the_release_attaches_the_list_and_no_image(os_list):
    """The list is a file Raspberry Pi Imager opens with a double click, which
    it does for the type .rpi-imager-manifest (rpi-imager src/main.cpp), under
    one name in every release, so releases/latest/download names the newest.
    The images go to the mirror, never onto a GitHub release."""
    workflow = (IMAGE.parent / ".github" / "workflows" / "release.yml").read_text(
        encoding="utf-8")

    assert "os_list.py" in workflow
    assert os_list.LIST.endswith(".rpi-imager-manifest")
    assert ".img.xz" not in workflow
