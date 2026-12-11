#!/usr/bin/env python3
"""Fetches the pictures the Pi shows while it starts and while it shuts down.

They are drawn for the website at previous.li, by site/splash.py in
phranck/previous.li out of the hero's board and trail, already at the size and
in the colors they are shown in, and that is their one source. They go beside
this script, whose package build turns each into a TGA the package draws from,
so they are copied byte for byte. Run this again whenever the website's
pictures change.

    python3 admin/packaging/splashes.py
"""

import pathlib
import sys
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent

# Which pictures there are is the service's to say, one pair for every board
# it knows, so its module is read from beside this folder rather than
# installed.
sys.path.insert(0, str(HERE.parent))
from previously import splash  # noqa: E402

#: Where the website keeps its files on main.
WEBSITE = "https://raw.githubusercontent.com/phranck/previous.li/main/site/"

#: The pictures, a pair for every board the service knows.
SPLASHES = [stem + ".png" for stem in splash.stems()]


def downloaded(url):
    """@param url - str, where the file is.
    @returns bytes, the file at that address."""
    with urllib.request.urlopen(url) as answer:
        return answer.read()


def main():
    """Writes every one of SPLASHES beside this script."""
    for name in SPLASHES:
        (HERE / name).write_bytes(downloaded(WEBSITE + name))
    print("wrote %s into %s" % (" and ".join(SPLASHES), HERE))


if __name__ == "__main__":
    main()
