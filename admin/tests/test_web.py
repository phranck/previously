"""What ships is what the sources say, and nothing of the workshop.

The three files in `web/` and the catalogs in `web/lang/` are generated, and a
generated file that somebody edits by hand is a change the next build throws
away without saying so. This is what says so, and it is also what holds the
promise the whole arrangement is for: the comments stay in `interface/` and
reach nobody's browser.
"""

import importlib.util
import json
import pathlib
import re
import subprocess

import pytest

from conftest import INTERFACE, LANGUAGES, catalogue
from previously.server import WEB_ROOT

#: The builder, loaded from where it lives rather than installed. It writes
#: nothing when it is imported.
BUILDER = INTERFACE.parent / "build_web.py"


@pytest.fixture(scope="module")
def build():
    spec = importlib.util.spec_from_file_location("build_web", BUILDER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def built(build, tmp_path_factory):
    """What the sources produce now, written somewhere of its own.

    Skipped where a tool the build runs is absent, the pinned esbuild in
    node_modules or node, because then there is nothing to compare with
    rather than something that differs.
    """
    for tool in build.TOOLS:
        if not build.available(tool):
            pytest.skip(f"{tool} is not on this machine")
    return build.build(tmp_path_factory.mktemp("web"))


@pytest.fixture(scope="module")
def markup():
    return (WEB_ROOT / "index.html").read_text(encoding="utf-8")


def test_the_builder_is_where_the_tests_look_for_it():
    assert BUILDER.is_file()


#: How package.json names one exact version: no range, so `npm install` can
#: never take a newer esbuild than the one the committed files were built with.
EXACT_VERSION = r"\d+\.\d+\.\d+"


def test_the_build_runs_the_esbuild_package_json_pins(build):
    """Another esbuild minifies into other bytes, so the build runs the one in
    node_modules, at the exact version package.json names."""
    manifest = json.loads((INTERFACE.parent / "package.json").read_text(encoding="utf-8"))
    pinned = manifest["devDependencies"]["esbuild"]

    assert re.fullmatch(EXACT_VERSION, pinned), pinned
    assert build.ESBUILD == INTERFACE.parent / "node_modules" / ".bin" / "esbuild"
    if not build.available("esbuild"):
        pytest.skip("npm ci has not run")
    answer = subprocess.run([build.need("esbuild"), "--version"],
                            capture_output=True, text=True, check=True)
    assert answer.stdout.strip() == pinned


@pytest.mark.parametrize("name", ["index.html", "previously.js", "previously.css"])
def test_what_is_served_is_what_the_sources_say(built, name):
    served = (WEB_ROOT / name).read_text(encoding="utf-8")

    assert served == built[name], "run make web"


def test_every_catalog_served_is_what_the_sources_say(build, built):
    """And nothing else is in their folder, so a catalog that has gone into
    the script is not left behind as a file nothing asks for."""
    folder = WEB_ROOT / build.CATALOGS
    served = {path.relative_to(WEB_ROOT).as_posix(): path.read_text(encoding="utf-8")
              for path in sorted(folder.iterdir())}

    assert served == {name: text for name, text in built.items()
                      if name.startswith(build.CATALOGS + "/")}, "run make web"


def test_the_sources_are_not_served(build):
    """The whole point. A comment here is a paragraph about a decision, and it
    belongs to whoever edits this rather than to whoever loads it."""
    for name in ["app.js", "strings.js", "terminal.js", "nextstep.js",
                 "nextstep.css", "app.css"]:
        assert not (WEB_ROOT / name).exists(), name
    assert list((WEB_ROOT / build.CATALOGS).glob("*.js")) == []


#: How long a sentence has to be before finding it in the script says which
#: catalog it came from. Shorter ones, such as "OK" or "MHz", read the same in
#: several languages or turn up inside the code itself.
SENTENCE = 40


def test_the_script_carries_english_and_no_other_language(built):
    """English is what every other language falls back to, so it is always
    there. Every other language is fetched by whoever reads it, and a script
    carrying them would give every browser five languages nobody reads."""
    script = built["previously.js"]
    english = catalogue("en")

    assert [line for line in english.values()
            if len(line) >= SENTENCE and line not in script] == []
    for language in LANGUAGES:
        if language == "en":
            continue
        own = [line for line in catalogue(language).values()
               if len(line) >= SENTENCE and line not in english.values()]
        assert own, language
        assert [line for line in own if line in script] == [], language


def test_every_other_language_is_a_file_of_its_own(build, built):
    """One file per language, saying exactly what its source says, on one
    line, because a browser reads it and nobody else does."""
    names = sorted(name for name in built if name.startswith(build.CATALOGS + "/"))

    assert names == sorted(f"{build.CATALOGS}/{language}.json"
                           for language in LANGUAGES if language != "en")
    for name in names:
        language = pathlib.PurePosixPath(name).stem
        assert json.loads(built[name]) == catalogue(language), language
        assert "\n" not in built[name], language


def test_nothing_served_carries_a_comment_of_ours(built):
    """One line in the markup says where the files came from, and the vendor's
    license survives in the stylesheet because it has to. Everything else that
    looked like a comment was a note to ourselves."""
    assert built["index.html"].count("<!--") == 1
    assert "Built by admin/build_web.py" in built["index.html"]

    # The kit's own header is the longest comment in the script, so its absence
    # is the whole file's.
    assert "The NeXTSTEP kit" not in built["previously.js"]
    assert "Generated by design/build.py" not in built["previously.css"]


def test_the_vendor_license_survives_being_bundled(built):
    """Its MIT notice is a condition of using it, so it cannot be minified away
    with the rest of the comments."""
    assert "@license MIT" in built["previously.css"]
    assert (WEB_ROOT / "vendor" / "LICENSE").is_file()


def test_the_library_names_no_map():
    """Each of the two arrives with a `sourceMappingURL` at its foot, naming a
    map that is not vendored with it. Left on, every page load with the
    console open asks for it and is told 404. Held here, because an upgrade
    brings the line back and nothing else would say so."""
    for name in ["xterm.js", "xterm-addon-fit.js"]:
        text = (WEB_ROOT / "vendor" / name).read_text(encoding="utf-8")
        assert "sourceMappingURL" not in text, name


#: Each vendored file of the library, and where the package that package.json
#: brings keeps the same file, which is the release its types are read from.
VENDORED = {
    "xterm.js": "@xterm/xterm/lib/xterm.js",
    "xterm-addon-fit.js": "@xterm/addon-fit/lib/addon-fit.js",
}


@pytest.mark.parametrize("name", sorted(VENDORED))
def test_the_library_is_the_release_its_types_come_from(name):
    """The checker reads the library's types out of node_modules, and the page
    runs the copy in web/vendor/. Two copies of one release drift the day one
    is upgraded without the other, and the types would then describe a library
    that does not ship. The copy is the package's own file with the line
    naming its map taken off, so that is what it is held to."""
    packaged = INTERFACE.parent / "node_modules" / VENDORED[name]
    if not packaged.is_file():
        pytest.skip("npm install has not run")
    theirs = re.sub(r"\n?//# sourceMappingURL=\S+\s*$", "",
                    packaged.read_text(encoding="utf-8"))
    ours = (WEB_ROOT / "vendor" / name).read_text(encoding="utf-8")

    assert ours.rstrip("\n") == theirs.rstrip("\n"), "package.json and web/vendor differ"


def test_the_page_names_an_icon_the_service_has(markup):
    """A page that names no icon has the browser ask for /favicon.ico by
    itself, and every load then puts a 404 in the console and leaves the tab
    without a mark. The page names the mark, and the file it names is served."""
    icons = re.findall(r'<link rel="icon" href="([^"]+)"', markup)

    assert icons == ["parts/favicon.ico"]
    assert (WEB_ROOT / icons[0]).is_file()


def test_the_page_asks_for_three_files(markup):
    """One stylesheet, the vendor library, and everything of ours."""
    assert re.findall(r'<link rel="stylesheet" href="([^"]+)"', markup) \
        == ["previously.css"]
    assert re.findall(r'<script src="([^"]+)"', markup) == [
        "vendor/xterm.js", "vendor/xterm-addon-fit.js", "previously.js"]


def test_the_library_is_loaded_before_what_uses_it(markup):
    """The terminal view is in our bundle and reaches for the library at the
    moment it is defined, so the order of those three tags is the page."""
    assert markup.index("vendor/xterm.js") < markup.index("previously.js")


def test_nothing_is_left_inline(markup):
    """`translate()` runs in the bundle, once the chosen catalog is here and
    before the kit defines anything, which is the one place it can run."""
    assert "<script>" not in markup


def test_the_bundle_keeps_itself_to_itself(built):
    """Wrapped in a function, so no name in it is a global. Nothing outside
    needs one: the elements register themselves and every listener is added in
    code."""
    assert built["previously.js"].startswith("(()=>{")


def test_no_class_carries_two_rule_blocks():
    """One name, one thing, and one block that says what it looks like.

    The two stylesheets are concatenated into one, so a class declared in two
    places is a class whose appearance depends on which block was read last.
    Nothing warns: the element simply takes the wrong size, and whoever finds
    the first block has no reason to look for a second.

    Found on 2026-09-28, when `.module` was both a tile in the Preferences row
    and a memory module in a bank. The bank's block came second and handed the
    Preferences tiles its `width: 100%`, so a row of square icons stretched
    into two bars as wide as the window.
    """
    block = re.compile(r"([^{}]+)\{[^{}]*\}", re.DOTALL)
    comment = re.compile(r"/\*.*?\*/", re.DOTALL)
    simple = re.compile(r"^\.[a-zA-Z][\w-]*$")

    seen = {}
    for sheet in sorted(INTERFACE.glob("*.css")):
        text = comment.sub("", sheet.read_text(encoding="utf-8"))
        for rule in block.finditer(text):
            for selector in rule.group(1).split(","):
                selector = selector.strip()
                if simple.match(selector):
                    seen.setdefault(selector, []).append(sheet.name)

    twice = {name: sheets for name, sheets in seen.items() if len(sheets) > 1}

    assert twice == {}, f"declared more than once: {twice}"


def test_the_names_inside_are_shortened(built):
    """Which is what minifying with the names mangled means, and the reason
    nothing outside may reach in."""
    for name in ["askForPassword", "drawTheChoices", "editConfiguration"]:
        assert name not in built["previously.js"], name
