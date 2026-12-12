#!/usr/bin/env python3
"""Names the images Previously's release builds for Raspberry Pi Imager,
measures each, and writes the OS list the Imager reads them from, with the
pictures beside it.

    python3 image/os_list.py matrix
    python3 image/os_list.py folder
    python3 image/os_list.py measure IMAGE --system S --machine M --into FACTS
    python3 image/os_list.py list FACTS... --into DIRECTORY

There is one image for every system and every machine in VARIANTS, each with
that system installed and previous.cfg describing that machine, so the Pi
boots into NeXTSTEP without a network. `matrix` names them for the workflow,
which builds each in a job of its own, measures it with `measure`, and puts it
on previous.li's mirror in the folder `folder` names. `list` gathers those
measurements into the list.

The images go to the mirror rather than onto a GitHub release, because they
hold NeXT's software and ROMs. The list holds neither, so the release attaches
it with the pictures, and `releases/latest/download/previously.rpi-imager-manifest`
is always the newest.

The Imager customises an image, which is how it sets the user, the hostname
and the Wi-Fi, only where a list says how (rpi-imager
doc/os_customisation_formats.md). It opens such a list when the file is
double-clicked, and reads one when it is started with `--repo <URL>`.

The list has each system as a category for each board, with the machines as
its `subitems`. The Imager shows a category only where one of its entries
carries a tag of the board chosen a step before (rpi-imager
filterOsListWithHWTags), so each board shows its own six systems with its own
drawing, the one the admin shows for it.

The list names the images of its own release rather than the newest ones, so
the digest it carries always belongs to the image it names. Which release that
is comes from `packaging/build.py`, which reads it out of the service.
"""

import argparse
import datetime
import hashlib
import importlib.util
import json
import lzma
import pathlib
import re
import subprocess
import sys
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
ADMIN = HERE.parent / "admin"
PACKAGING = ADMIN / "packaging"

sys.path.insert(0, str(ADMIN))
from previously import machines, systems  # noqa: E402

#: Where the admin keeps its drawing of each board, as `board-<name>.svg`, and
#: its picture of each kind of machine, as `<name>.png`: the interface's
#: pictures, in the submodule previously-admin.
PARTS = HERE.parent / "previously-admin" / "web" / "parts"

#: What the release attaches the list and each picture as, the same in every
#: release, so an address under releases/latest/download is always the newest.
#: The list carries the type Raspberry Pi Imager opens as its list with a
#: double click (rpi-imager src/main.cpp), so nobody needs a terminal, and the
#: same file works with --repo.
LIST = "previously.rpi-imager-manifest"
ICON = "previously-%s.png"

#: Where a file of a given release is on GitHub, by its tag and the file's name.
RELEASE_ASSET = "https://github.com/phranck/previously/releases/download/v%s/%s"

#: The folder on previous.li that holds a release's images, by its version.
#: The bare metal version keeps its own beside it, in `nextfiles/cards/bm`.
MIRROR_FOLDER = "nextfiles/cards/linux/v%s"

#: Where previous.li serves what is in the webspace's folder for the site.
MIRROR = "https://previous.li/"

#: What an image is called, by its system and machine.
IMAGE_NAME = "previously-%s-%s.img.xz"

#: The machines an image is made for, by their identifiers in machines.py, in
#: the order the Imager lists them.
MACHINES = ("nextcube-turbo", "nextcube-turbo-dimension", "nextstation",
            "nextstation-turbo", "nextstation-turbo-color")

#: The picture each kind of machine is shown with, by its name among PARTS.
MACHINE_PICTURES = {machines.NEXTCUBE: "nextcube",
                    machines.NEXTSTATION: "nextstation"}

#: The boards the images start on, by the tag Raspberry Pi's own list gives
#: each, and the name of its drawing among PARTS. In the order the Imager
#: lists them.
BOARDS = {"pi5-64bit": "pi5", "pi4-64bit": "pi4"}

#: How many pixels a side a board's picture is: the drawing at twice its
#: width, so its pixels stay square, in a square like the Imager's own pictures.
ICON_SIDE = 144

#: The customisation Raspberry Pi OS trixie is given in Raspberry Pi's own
#: list, which the images keep because they are Raspberry Pi OS Lite underneath.
INIT_FORMAT = "cloudinit-rpi"

#: Raspberry Pi's own list, which the Imager reads when nothing else is named.
#: The boards are taken from there, so the Imager shows them as it shows them
#: for Raspberry Pi OS.
OFFICIAL = "https://downloads.raspberrypi.com/os_list_imagingutility_v4.json"

#: How much of an image to unpack at a time while it is measured.
CHUNK_BYTES = 4 * 1024 * 1024


def release():
    """@returns str, the release this tree is, as `packaging/build.py` reads
    it out of the service."""
    spec = importlib.util.spec_from_file_location("build", PACKAGING / "build.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    return build.release()


def offered_systems():
    """@returns list of systems.System, the default first, which is the one
    the Imager shows on top, and the others oldest first."""
    default = systems.find(systems.DEFAULT)
    return [default] + [system for system in systems.CATALOGUE if system != default]


def image_name(system, machine):
    """@param system - str, the system's identifier in systems.py.
    @param machine - str, the machine's identifier in machines.py.
    @returns str, what that variant's image is called."""
    return IMAGE_NAME % (system, machine)


def variants():
    """@returns list of dict, every image the release builds, as `system`,
    `machine` and `image`, in the order the Imager lists them."""
    return [{"system": system.identifier, "machine": machine,
             "image": image_name(system.identifier, machine)}
            for system in offered_systems() for machine in MACHINES]


def folder():
    """@returns str, the folder of this release's images below MIRROR."""
    return MIRROR_FOLDER % release()


def unpacked(image):
    """What an image is once the Imager has unpacked it.

    @param image - pathlib.Path of the .img.xz.
    @returns (int, str): its size in bytes and its SHA-256 as hex, which is
      what the Imager checks what it wrote against.
    """
    digest = hashlib.sha256()
    size = 0
    with lzma.open(image) as reading:
        while True:
            chunk = reading.read(CHUNK_BYTES)
            if not chunk:
                break
            digest.update(chunk)
            size += len(chunk)
    return size, digest.hexdigest()


def measured(image, system, machine):
    """@param image - pathlib.Path of one variant's .img.xz.
    @param system - str, its system's identifier.
    @param machine - str, its machine's identifier.
    @returns dict, what `listing` takes for it."""
    size, digest = unpacked(image)
    return {"system": system, "machine": machine, "extract_size": size,
            "extract_sha256": digest, "image_download_size": image.stat().st_size}


def listing(facts, official, date):
    """The OS list for every variant.

    @param facts - list of dict, one measurement for each of `variants()`, as
      `measured` writes it.
    @param official - Raspberry Pi's own list, as JSON reads it.
    @param date - str, the release date as YYYY-MM-DD.
    @returns dict, what goes into LIST: each system as a category for each of
      BOARDS with its machines as subitems, and those boards as Raspberry Pi's
      own list describes them.
    @raises ValueError where a variant has no measurement, because a list that
      offers fewer images than the release builds hides a failed build.
    """
    by_variant = {(fact["system"], fact["machine"]): fact for fact in facts}
    missing = [variant["image"] for variant in variants()
               if (variant["system"], variant["machine"]) not in by_variant]
    if missing:
        raise ValueError("no measurement of %s" % ", ".join(missing))

    version = release()
    devices = [device for device in official["imager"]["devices"]
               if set(device.get("tags", ())) & set(BOARDS)]

    def entry(system, identifier, tag):
        machine = machines.find(identifier)
        fact = by_variant[(system.identifier, identifier)]
        return {
            "name": "%s on %s" % (system.name, machine.name),
            "description": "Raspberry Pi OS Lite with Previously %s and %s, set"
                           " up as a %s" % (version, system.name, machine.name),
            "icon": RELEASE_ASSET % (version, ICON % MACHINE_PICTURES[machine.kind]),
            "url": MIRROR + "%s/%s" % (
                folder(), image_name(system.identifier, identifier)),
            "extract_size": fact["extract_size"],
            "extract_sha256": fact["extract_sha256"],
            "image_download_size": fact["image_download_size"],
            "release_date": date,
            "init_format": INIT_FORMAT,
            "devices": [tag],
        }

    return {
        "imager": {"devices": devices},
        "os_list": [{
            "name": system.name,
            "description": "Raspberry Pi OS Lite with Previously %s and %s"
                           % (version, system.name),
            "icon": RELEASE_ASSET % (version, ICON % board),
            "subitems": [entry(system, machine, tag) for machine in MACHINES],
        } for tag, board in BOARDS.items() for system in offered_systems()],
    }


def squared(drawing):
    """A board's drawing in a square of ICON_SIDE pixels.

    @param drawing - str, the SVG as PARTS holds it.
    @returns str, the same SVG with only the size on its root changed. The
      viewBox stays, and SVG fits a viewBox into a box of another shape whole
      and in the middle unless told otherwise, so the drawing keeps its
      proportions with room above and below.
    """
    root = re.search(r"<svg[^>]*>", drawing).group(0)
    sized = re.sub(r'\bwidth="[^"]*"', 'width="%d"' % ICON_SIDE, root, count=1)
    sized = re.sub(r'\bheight="[^"]*"', 'height="%d"' % ICON_SIDE, sized, count=1)
    return drawing.replace(root, sized, 1)


def rendered(drawing, into):
    """Writes a squared drawing as a PNG, with rsvg-convert.

    @param drawing - pathlib.Path of the SVG.
    @param into - pathlib.Path of the PNG.
    """
    subprocess.run(["rsvg-convert", "--format", "png", "--output", str(into)],
                   input=squared(drawing.read_text(encoding="utf-8")).encode("utf-8"),
                   check=True)


def written_list(facts, into):
    """Writes LIST and every picture it names into a directory.

    @param facts - list of pathlib.Path, the measurements `measure` wrote.
    @param into - pathlib.Path of the directory.
    """
    into.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(OFFICIAL, timeout=60) as answer:
        official = json.load(answer)
    written = listing([json.loads(path.read_text(encoding="utf-8")) for path in facts],
                      official, datetime.datetime.now(datetime.timezone.utc).date().isoformat())
    text = json.dumps(written, indent=2) + "\n"
    (into / LIST).write_text(text, encoding="utf-8")
    for board in BOARDS.values():
        rendered(PARTS / ("board-%s.svg" % board), into / (ICON % board))
    for picture in MACHINE_PICTURES.values():
        (into / (ICON % picture)).write_bytes((PARTS / ("%s.png" % picture)).read_bytes())
    # Into the log as well, so a release says what it lists without anybody
    # downloading anything.
    print("wrote %s and its pictures into %s\n%s" % (LIST, into, text))


def main(argv=None):
    """Carries out one of the commands the module's docstring names.

    @param argv - list of str after the program's name, or None for the
      command line.
    @returns int, the exit status.
    """
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("matrix", help="the variants, as a workflow's matrix takes them")
    commands.add_parser("folder", help="where on the mirror this release's images go")
    measure = commands.add_parser("measure", help="measure one variant's image")
    measure.add_argument("image", type=pathlib.Path)
    measure.add_argument("--system", required=True, choices=list(systems.BY_IDENTIFIER))
    measure.add_argument("--machine", required=True, choices=list(MACHINES))
    measure.add_argument("--into", type=pathlib.Path, required=True)
    gather = commands.add_parser("list", help="write the list and its pictures")
    gather.add_argument("facts", type=pathlib.Path, nargs="+")
    gather.add_argument("--into", type=pathlib.Path, required=True)
    arguments = parser.parse_args(argv)

    if arguments.command == "matrix":
        print(json.dumps({"include": variants()}))
    elif arguments.command == "folder":
        print(folder())
    elif arguments.command == "measure":
        arguments.into.write_text(json.dumps(measured(
            arguments.image, arguments.system, arguments.machine)) + "\n",
            encoding="utf-8")
    else:
        written_list(arguments.facts, arguments.into)
    return 0


if __name__ == "__main__":
    sys.exit(main())
