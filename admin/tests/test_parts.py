"""The table of a release's parts that its draft carries under its notes.

`packaging/parts.py` writes it: Previously and the admin interface, each with
its number and, against the release tag before, whether it changed. A release
that names the wrong interface sends somebody looking for a change in the
wrong place, so the numbers are held against where each one lives.
"""

import importlib.util
import pathlib
import re

import pytest

from previously import server

#: Where the packaging lives, beside the service rather than inside it.
PACKAGING = pathlib.Path(__file__).resolve().parent.parent / "packaging"

#: The interface's own file of its number, in the submodule at the root.
INTERFACE_VERSION = PACKAGING.parent.parent / "previously-admin" / "interface" / "version.js"


@pytest.fixture(scope="module")
def parts():
    """`packaging/parts.py`, imported by path, since it is a script beside the
    package rather than a module of it."""
    spec = importlib.util.spec_from_file_location("parts", PACKAGING / "parts.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_server_py_gives_the_release(parts):
    assert parts.release_in('RELEASE = "1.12.6"\n') == "1.12.6"
    assert parts.release_in("") is None


def test_version_js_gives_the_interfaces_release(parts):
    assert parts.interface_in('export const INTERFACE_VERSION = "1.1.0";\n') == "1.1.0"
    assert parts.interface_in(None) is None


def test_this_checkout_names_its_parts_where_they_live(parts):
    """The release from server.py, the interface's from the commit HEAD pins,
    which a checkout has checked out."""
    named = parts.parts("HEAD")
    assert [name for name, _ in named] == [server.PRODUCT, parts.INTERFACE_PART]
    assert named[0][1] == server.RELEASE
    if INTERFACE_VERSION.exists():
        wanted = re.search(r'"([^"]+)"', INTERFACE_VERSION.read_text(encoding="utf-8")).group(1)
        assert named[1][1] == wanted


def test_the_release_before_is_the_highest_release_tag_below_this_one(parts):
    tags = ["v1.9.0", "v1.10.0", "v1.12.6", "v1.12.7-rc.1", "other"]
    assert parts.previous_release(tags, "1.12.7") == "v1.12.6"
    assert parts.previous_release(tags, "1.12.6") == "v1.10.0"
    assert parts.previous_release(tags, "1.9.0") is None


def test_the_table_says_which_parts_changed(parts):
    now = [("Previously", "1.12.7"), ("Admin Interface", "1.1.0")]
    before = [("Previously", "1.12.6"), ("Admin Interface", None)]
    assert parts.table(now, before, "v1.12.6") == (
        "| Part | Version | Since v1.12.6 |\n"
        "| --- | --- | --- |\n"
        "| Previously | 1.12.7 | changed |\n"
        "| Admin Interface | 1.1.0 | new |\n")
    assert parts.table(now, now, "v1.12.6").endswith("| Admin Interface | 1.1.0 | unchanged |\n")


def test_a_first_release_lists_its_parts_alone(parts):
    now = [("Previously", "1.12.7"), ("Admin Interface", "1.1.0")]
    assert parts.table(now, None, None) == (
        "| Part | Version |\n"
        "| --- | --- |\n"
        "| Previously | 1.12.7 |\n"
        "| Admin Interface | 1.1.0 |\n")
