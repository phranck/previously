#!/usr/bin/env python3
"""Writes the table of a release's parts, which its draft carries under its notes.

    python3 packaging/parts.py [--into FILE]

The parts are Previously and the admin interface, each with its number and,
against the release tag before, whether it changed. Previously's number is
`RELEASE` in `previously/server.py`, and the interface's is the one
`interface/version.js` holds in the submodule previously-admin at the commit
this tree pins. Both are read at HEAD and at the release tag before it, so
the table says what this release brings against the one a machine runs.
Without --into it prints the table.
"""

import argparse
import pathlib
import re
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
#: The root of this repository.
ROOT = HERE.parent.parent

#: The interface's part by the name a person reads in the admin's About panel.
#: The product's is `PRODUCT` in server.py.
INTERFACE_PART = "Admin Interface"

#: Where each number lives, by its path at a commit.
SERVER_FILE = "admin/previously/server.py"
INTERFACE_SUBMODULE = "previously-admin"
INTERFACE_FILE = "interface/version.js"

#: The product and its release in server.py, and the interface's release in
#: version.js.
PRODUCT_PATTERN = re.compile(r'^PRODUCT = "([^"]+)"$', re.M)
RELEASE_PATTERN = re.compile(r'^RELEASE = "([^"]+)"$', re.M)
INTERFACE_PATTERN = re.compile(r'^export const INTERFACE_VERSION = "([^"]+)";$', re.M)

#: A release's tag: `v` and three numbers, with no suffix.
RELEASE_TAG = re.compile(r"^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$")

#: The words of the table's last column.
CHANGED = "changed"
UNCHANGED = "unchanged"
NEW = "new"


def release_in(text, pattern=RELEASE_PATTERN):
    """@returns str or None, what PATTERN finds in TEXT, the content of
    server.py: its release, or with PRODUCT_PATTERN its product."""
    found = pattern.search(text or "")
    return found.group(1) if found else None


def interface_in(text):
    """@returns str or None, the interface's release in TEXT, the content of
    version.js, or None for no TEXT."""
    found = INTERFACE_PATTERN.search(text) if text is not None else None
    return found.group(1) if found else None


def git(folder, *arguments):
    """@returns subprocess.CompletedProcess, what git ARGUMENTS did in FOLDER."""
    return subprocess.run(["git", "-C", str(folder)] + list(arguments),
                          capture_output=True, text=True, check=False)


def file_at(folder, commit, path):
    """@returns str or None, PATH at COMMIT in the repository at FOLDER, or
    None where COMMIT has no such file.

    A COMMIT the repository lacks is an error rather than a missing file,
    because a table that called an interface new for want of its history
    would say something false.
    """
    if git(folder, "cat-file", "-e", commit + "^{commit}").returncode != 0:
        raise SystemExit("%s has no commit %s" % (folder, commit))
    shown = git(folder, "show", "%s:%s" % (commit, path))
    return shown.stdout if shown.returncode == 0 else None


def parts(commit):
    """@returns list of (str, str or None), the parts at COMMIT by name and
    number, a number None where COMMIT has none. The product is named as
    HEAD names it, whatever COMMIT calls it."""
    product = release_in(file_at(ROOT, "HEAD", SERVER_FILE), PRODUCT_PATTERN)
    release_ = release_in(file_at(ROOT, commit, SERVER_FILE))
    pinned = git(ROOT, "rev-parse", "--verify", "--quiet",
                 "%s:%s" % (commit, INTERFACE_SUBMODULE))
    interface = None
    if pinned.returncode == 0:
        interface = interface_in(file_at(ROOT / INTERFACE_SUBMODULE,
                                         pinned.stdout.strip(), INTERFACE_FILE))
    return [(product, release_), (INTERFACE_PART, interface)]


def previous_release(tags, release_):
    """@returns str or None, the highest release tag among TAGS below
    RELEASE_, such as `v1.12.6`. A prerelease's tag is no release tag."""
    numbered = [(tuple(int(number) for number in found.groups()), name)
                for name in tags for found in [RELEASE_TAG.match(name)] if found]
    below = [pair for pair in numbered
             if pair[0] < tuple(int(number) for number in release_.split("."))]
    return max(below)[1] if below else None


def table(now, before, before_tag):
    """@returns str, the Markdown table of the parts NOW, each CHANGED,
    UNCHANGED or NEW against the parts BEFORE at the tag BEFORE_TAG, NEW
    where BEFORE has no number for it. Without BEFORE_TAG, a first release,
    the table has no such column."""
    if before_tag is None:
        rows = ["| Part | Version |", "| --- | --- |"]
        rows += ["| %s | %s |" % part for part in now]
    else:
        rows = ["| Part | Version | Since %s |" % before_tag, "| --- | --- | --- |"]
        for (name, number), (_, earlier) in zip(now, before):
            rows.append("| %s | %s | %s |" % (
                name, number, NEW if earlier is None else
                UNCHANGED if earlier == number else CHANGED))
    return "\n".join(rows) + "\n"


def main():
    """Writes or prints the table for HEAD against the release tag before."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--into", type=pathlib.Path)
    asked = parser.parse_args()
    now = parts("HEAD")
    missing = [name for name, number in now if number is None]
    if missing:
        raise SystemExit("HEAD has no number for " + ", ".join(missing))
    tags = git(ROOT, "tag", "--merged", "HEAD", "--list", "v*").stdout.split()
    before_tag = previous_release(tags, now[0][1])
    written = table(now, parts(before_tag) if before_tag else None, before_tag)
    if asked.into:
        asked.into.write_text(written, encoding="utf-8")
    else:
        print(written, end="")


if __name__ == "__main__":
    main()
