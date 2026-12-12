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

from previously import machines, server, systems

#: Where the image's own files live, beside the admin rather than inside it.
IMAGE = pathlib.Path(__file__).resolve().parent.parent.parent / "image"

#: The machines the issue names, in the order the Imager lists them.
OFFERED = ["nextcube-turbo", "nextcube-turbo-dimension", "nextstation",
           "nextstation-turbo", "nextstation-turbo-color"]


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


def compressed(tmp_path, held):
    """@returns pathlib.Path of HELD compressed with xz as the build does it."""
    path = tmp_path / "image.img.xz"
    path.write_bytes(lzma.compress(held))
    return path


def facts_for(variant):
    """What the measurement of one variant's image says, made up but distinct
    for each variant, so an entry showing another's figures is caught."""
    digest = hashlib.sha256(("%(system)s %(machine)s" % variant).encode()).hexdigest()
    return {"system": variant["system"], "machine": variant["machine"],
            "extract_size": 1000 + len(digest), "extract_sha256": digest,
            "image_download_size": 500}


@pytest.fixture
def every_fact(os_list):
    """@returns list of dict, the measurements of every variant the release builds."""
    return [facts_for(variant) for variant in os_list.variants()]


@pytest.fixture
def written(os_list, every_fact):
    """@returns dict, the list for every variant."""
    return os_list.listing(every_fact, OFFICIAL, "2026-12-12")


def leaves(written):
    """@returns list of (board tag, category, entry) for every image entry."""
    return [(entry["devices"][0], category, entry)
            for category in written["os_list"] for entry in category["subitems"]]


def test_the_release_builds_every_system_on_every_offered_machine(os_list):
    """Six systems and five machines, thirty images, each named once."""
    variants = os_list.variants()

    assert len(variants) == len(systems.CATALOGUE) * len(OFFERED) == 30
    assert {(variant["system"], variant["machine"]) for variant in variants} == {
        (system.identifier, machine)
        for system in systems.CATALOGUE for machine in OFFERED}
    assert len({variant["image"] for variant in variants}) == 30


def test_the_matrix_the_workflow_runs_is_the_list_of_variants(os_list, capsys):
    """The workflow takes its jobs from here, so the images it builds and the
    images the list names are one set."""
    os_list.main(["matrix"])

    assert json.loads(capsys.readouterr().out) == {"include": os_list.variants()}


def test_an_image_is_named_after_its_system_and_machine(os_list):
    assert os_list.image_name("nextstep-3.3", "nextcube-turbo") == \
        "previously-nextstep-3.3-nextcube-turbo.img.xz"


def test_each_board_sees_every_system_with_nextstep_3_3_first(written):
    """The Imager shows a category only where one of its entries carries a tag
    of the board chosen before (rpi-imager filterOsListWithHWTags), so each
    board gets its own six, with its own drawing beside them."""
    for tag in ("pi5-64bit", "pi4-64bit"):
        named = [category["name"] for category in written["os_list"]
                 if category["subitems"][0]["devices"] == [tag]]
        assert named[0] == "NeXTSTEP 3.3"
        assert sorted(named) == sorted(system.name for system in systems.CATALOGUE)


def test_a_system_lists_the_offered_machines_in_order(written):
    for category in written["os_list"]:
        assert [entry["name"] for entry in category["subitems"]] == [
            "%s on %s" % (category["name"], machines.find(machine).name)
            for machine in OFFERED]


def test_a_category_shows_the_drawing_of_its_board(os_list, written):
    for category in written["os_list"]:
        board = os_list.BOARDS[category["subitems"][0]["devices"][0]]
        assert category["icon"] == os_list.RELEASE_ASSET % (
            server.RELEASE, os_list.ICON % board)


def test_an_entry_shows_the_picture_of_its_kind_of_machine(os_list, written):
    for _, _, entry in leaves(written):
        cube = entry["name"].endswith(("NeXTcube Turbo",
                                       "NeXTcube Turbo with NeXTdimension"))
        assert entry["icon"] == os_list.RELEASE_ASSET % (
            server.RELEASE, os_list.ICON % ("nextcube" if cube else "nextstation"))


def test_an_entry_points_at_its_image_on_the_mirror(os_list, written):
    """On previous.li rather than on GitHub, because the image holds NeXT's
    software and ROMs, in the folder of the release that carries this list, so
    the digest in a list always belongs to the image it names."""
    for _, category, entry in leaves(written):
        system = next(system for system in systems.CATALOGUE
                      if system.name == category["name"])
        machine = next(machine for machine in OFFERED
                       if entry["name"].endswith(" on " + machines.find(machine).name))
        assert entry["url"] == (
            "https://previous.li/nextfiles/cards/linux/v%s/previously-%s-%s.img.xz"
            % (server.RELEASE, system.identifier, machine))


def test_an_entry_carries_the_measurement_of_its_own_image(os_list, written,
                                                           every_fact):
    by_image = {os_list.image_name(fact["system"], fact["machine"]): fact
                for fact in every_fact}
    for _, _, entry in leaves(written):
        fact = by_image[entry["url"].rsplit("/", 1)[1]]
        assert entry["extract_size"] == fact["extract_size"]
        assert entry["extract_sha256"] == fact["extract_sha256"]
        assert entry["image_download_size"] == fact["image_download_size"]


def test_an_entry_has_every_field_the_imager_requires(written):
    """The fields rpi-imager's schema notes list as required for an entry, and
    the customisation Raspberry Pi OS trixie itself is given, which is how the
    Imager sets the user, the hostname and the Wi-Fi."""
    for _, _, entry in leaves(written):
        for field in ("name", "description", "icon", "url", "extract_size",
                      "extract_sha256", "image_download_size", "release_date",
                      "devices"):
            assert entry[field], field
        assert entry["release_date"] == "2026-12-12"
        assert entry["init_format"] == "cloudinit-rpi"


def test_a_list_missing_an_image_is_refused(os_list, every_fact):
    """A release whose list offers fewer images than it builds would hide a
    failed build, so nothing is listed until every image is measured."""
    with pytest.raises(ValueError):
        os_list.listing(every_fact[1:], OFFICIAL, "2026-12-12")


def test_the_list_carries_the_boards_the_images_are_for_and_no_others(written):
    """Taken from Raspberry Pi's own list by their tags, so the Imager shows
    them as it shows them for Raspberry Pi OS."""
    assert [device["name"] for device in written["imager"]["devices"]] == [
        "Raspberry Pi 5", "Raspberry Pi 4"]


def test_a_measurement_is_what_the_imager_checks_the_image_against(os_list, tmp_path):
    """The Imager checks what it wrote against the size and the digest of the
    image as it is unpacked, not as it was downloaded (rpi-imager
    doc/schema-notes.md)."""
    held = b"a disk image" * 1000
    image = compressed(tmp_path, held)
    into = tmp_path / "facts.json"

    os_list.main(["measure", str(image), "--system", "nextstep-3.3",
                  "--machine", "nextstation", "--into", str(into)])

    assert json.loads(into.read_text(encoding="utf-8")) == {
        "system": "nextstep-3.3", "machine": "nextstation",
        "extract_size": len(held),
        "extract_sha256": hashlib.sha256(held).hexdigest(),
        "image_download_size": image.stat().st_size}


def test_the_mirror_folder_is_the_one_the_entries_point_into(os_list, capsys, written):
    os_list.main(["folder"])
    folder = capsys.readouterr().out.strip()

    for _, _, entry in leaves(written):
        assert entry["url"] == "https://previous.li/%s/%s" % (
            folder, entry["url"].rsplit("/", 1)[1])


def test_every_picture_is_one_the_admin_has(os_list):
    """The boards' drawings and the machines' pictures come from the admin,
    rather than a second copy of them."""
    for board in os_list.BOARDS.values():
        assert (os_list.PARTS / ("board-%s.svg" % board)).is_file(), board
    for picture in os_list.MACHINE_PICTURES.values():
        assert (os_list.PARTS / ("%s.png" % picture)).is_file(), picture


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
