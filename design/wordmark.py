#!/usr/bin/env python3
"""Draws the wordmark, the product's name as every place shows it as a mark.

"PREVIOUSLY" in capitals, in Google's Bitcount Grid Single, each letter at a
weight of its own (issue 786 of the Linux edition): 400 for the P, falling by 20 to
220 for the Y. The face builds every letter from one dot on a grid, and the
weight sets how much of its cell the dot fills, so the word thins out from
left to right. I and O stand in white and each letter further out a little
darker, as phranck set it on the bare metal kernel's boot screen.

It writes admin/web/parts/wordmark.svg, the letters as paths, so nothing that
shows it needs the face. It is drawn one unit to a dot, 59 by 6, and every
edge of a full dot falls on a whole unit, so at a whole number of pixels to a
dot the heaviest letter is sharp and the lighter ones are smoothed as the face
draws them.

    python3 wordmark.py

It needs fontTools and the network, as fonts.py does.
"""

import hashlib
import io
import pathlib
import urllib.request

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = pathlib.Path(__file__).parent
DESTINATION = HERE.parent / "admin" / "web" / "parts" / "wordmark.svg"

#: The face as Google publishes it in its fonts repository, at the commit it
#: was measured at, and what the file has to be. A face arriving over the
#: network is a file from a machine nobody here owns.
FACE_URL = ("https://raw.githubusercontent.com/google/fonts/6ce172f74aa355ea43eb964fa4a91570a4d3064d/"
            "ofl/bitcountgridsingle/BitcountGridSingle%5BCRSV,ELSH,ELXP,slnt,wght%5D.ttf")
FACE_SUM = "f28e3429f64e9f27b32c6819a7f7b0d58164cf2716fdb9c3df8a5b35187d41a4"

WORDMARK = "PREVIOUSLY"

#: The weight of the first letter and how much lighter each next one is.
FIRST_WEIGHT = 400
WEIGHT_STEP = 20

#: The face's grid: a dot's cell in font units, how many cells tall a capital
#: is, and how many cells a letter takes with the room after it. The word is
#: as wide as its letters without the room after the last.
CELL = 100
CELLS_TALL = 6
CELLS_TO_A_LETTER = 6

#: The letters that stand in white, by their place in the word, and how much
#: darker, out of 255, each letter is for every place it stands from them.
WHITE = 255
WHITE_LETTERS = (4, 5)
DIMMING_STEP = 10

#: How many decimals a coordinate keeps, in dots: a ten-thousandth of a dot is
#: far below a pixel at any size the mark is shown at.
DECIMALS = 4


def download(url, expected):
    """Downloads one file and holds it to its sum.

    @param url - Where it is.
    @param expected - Its SHA-256, as hex.
    @returns bytes of the file.
    @raises SystemExit where what arrived is not what was measured.
    """
    with urllib.request.urlopen(url) as answer:
        body = answer.read()
    got = hashlib.sha256(body).hexdigest()
    if got != expected:
        raise SystemExit("%s is not the file this was written against:\n"
                         "  expected %s\n  got      %s" % (url, expected, got))
    return body


def weights():
    """Each letter's weight, from FIRST_WEIGHT falling by WEIGHT_STEP.

    @returns list of int, one for each letter of WORDMARK.
    """
    return [FIRST_WEIGHT - WEIGHT_STEP * index for index in range(len(WORDMARK))]


def grays():
    """Each letter's gray: WHITE at WHITE_LETTERS, DIMMING_STEP darker for each
    place further out.

    @returns list of int from 0 to 255, one for each letter of WORDMARK.
    """
    return [WHITE - DIMMING_STEP * min(abs(index - white) for white in WHITE_LETTERS)
            for index in range(len(WORDMARK))]


def number(value):
    """A coordinate as the file writes it, with no more decimals than it needs.

    @param value - float, in dots.
    @returns str.
    """
    text = ("%." + str(DECIMALS) + "f") % value
    return text.rstrip("0").rstrip(".") if "." in text else text


class PathPen(BasePen):
    """Writes a glyph as SVG path data, in dots, with the y axis pointing down.

    The face's curves are quadratic, and BasePen hands each one on as the
    cubic that draws it exactly, so the path holds only M, L, C and Z, which
    the bare metal kernel's build reads as well as a browser does. A segment
    that does not move is left out: the face's dots carry several.

    @param glyphs - The instance's glyph set, which the letters' components
        are drawn from.
    @param left - Where the letter begins, in font units.
    """

    def __init__(self, glyphs, left):
        super().__init__(glyphs)
        self.left = left
        self.parts = []

    def place(self, point):
        x, y = point
        return "%s %s" % (number((self.left + x) / CELL), number((CELLS_TALL * CELL - y) / CELL))

    def moved(self, *points):
        return any(point != self._getCurrentPoint() for point in points)

    def _moveTo(self, point):
        self.parts.append("M" + self.place(point))

    def _lineTo(self, point):
        if self.moved(point):
            self.parts.append("L" + self.place(point))

    def _curveToOne(self, first, second, end):
        if self.moved(first, second, end):
            self.parts.append("C" + " ".join(self.place(point) for point in (first, second, end)))

    def _closePath(self):
        self.parts.append("Z")


def letter_path(font, letter, index):
    """One letter's dots at its weight, as path data.

    @param font - bytes of the variable face.
    @param letter - The letter.
    @param index - Its place in the word, which sets where it stands.
    @returns str of path data.
    """
    variable = TTFont(io.BytesIO(font))
    # Every axis but the weight at the face's own default, as Google Fonts
    # serves it when only the weight is asked for.
    location = {axis.axisTag: axis.defaultValue for axis in variable["fvar"].axes}
    location["wght"] = weights()[index]
    instance = instantiateVariableFont(variable, location)
    glyphs = instance.getGlyphSet()
    pen = PathPen(glyphs, index * CELLS_TO_A_LETTER * CELL)
    glyphs[instance.getBestCmap()[ord(letter)]].draw(pen)
    return "".join(pen.parts)


def drawing(font):
    """The wordmark as the file holds it.

    @param font - bytes of the variable face.
    @returns str, the SVG document.
    """
    width = len(WORDMARK) * CELLS_TO_A_LETTER - 1
    lines = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" '
             'shape-rendering="geometricPrecision">' % (width, CELLS_TALL, width, CELLS_TALL)]
    for index, (letter, gray) in enumerate(zip(WORDMARK, grays())):
        lines.append('<path fill="#%02x%02x%02x" d="%s"/>' % (gray, gray, gray, letter_path(font, letter, index)))
    lines.append("</svg>")
    return "\n".join(lines) + "\n"


def main():
    DESTINATION.write_text(drawing(download(FACE_URL, FACE_SUM)), encoding="utf-8")
    print("wrote %s: %s at weights %s" % (DESTINATION, WORDMARK, weights()))


if __name__ == "__main__":
    main()
