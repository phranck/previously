#!/usr/bin/env python3
"""Checks that an image finds its own partitions on whatever it was written to.

    python3 image/boot_check.py CARD ROOT

CARD is the unpacked image and ROOT its root partition, mounted with the boot
partition at boot/firmware. image/derive.sh runs this on every image before it
compresses it, and a problem stops the build.

The same image goes onto an SD card, a USB stick or an NVMe drive, and the
kernel calls the disk mmcblk0, sda or nvme0n1 accordingly. Only the partition
table's disk identifier stays the same, so the kernel's command line and fstab
name each partition by PARTUUID, which is that identifier and the partition's
number. Raspberry Pi OS's initramfs grows the root at the first boot only where
it is the second partition (scripts/local-premount/resize_early), so the root
has to stay there.
"""

import pathlib
import re
import struct
import sys

#: Where an MBR keeps the disk identifier, as four bytes, least significant
#: first, and where its four partition entries start and how long each is.
DISK_ID_AT = 440
ENTRIES_AT = 446
ENTRY_BYTES = 16
#: Where an entry keeps the partition's type.
TYPE_AT = 4

#: The partition pi-gen makes the boot partition and its type, FAT32 with LBA.
BOOT_PARTITION = 1
BOOT_TYPE = 0x0C
#: The partition pi-gen makes the root and its type, Linux.
ROOT_PARTITION = 2
ROOT_TYPE = 0x83

#: The boot files and the setup's copy of the command line, inside ROOT.
CMDLINE = "boot/firmware/cmdline.txt"
CMDLINE_COPY = "boot/firmware/cmdline.txt.previously.backup"
FSTAB = "etc/fstab"
#: Where fstab mounts each partition.
MOUNTS = {"/boot/firmware": BOOT_PARTITION, "/": ROOT_PARTITION}

#: What waits for the root's disk, which on USB appears later than a card does.
ROOT_WAIT = "rootwait"

#: How the program is called, which it says where it is called otherwise.
USAGE = "usage: python3 image/boot_check.py CARD ROOT"

#: A device node that holds on one kind of disk only.
DEVICE_NODE = re.compile(r"/dev/(mmcblk|sd[a-z]|nvme)")


def partuuid(disk_id, number):
    """@param disk_id - str, the disk identifier as eight hex digits.
    @param number - int, the partition's number.
    @returns str, how fstab and the command line name the partition."""
    return "PARTUUID=%s-%02d" % (disk_id, number)


def partition_table(card):
    """Reads the disk identifier and the partitions' types off an MBR.

    @param card - pathlib.Path of the unpacked image.
    @returns (str, dict): the disk identifier as eight hex digits, and each
      partition's type by its number, for the partitions that have one.
    """
    with open(card, "rb") as reading:
        sector = reading.read(ENTRIES_AT + 4 * ENTRY_BYTES)
    disk_id = "%08x" % struct.unpack_from("<I", sector, DISK_ID_AT)[0]
    types = {}
    for index in range(4):
        kind = sector[ENTRIES_AT + index * ENTRY_BYTES + TYPE_AT]
        if kind:
            types[index + 1] = kind
    return disk_id, types


def command_line_problems(name, text, disk_id):
    """@param name - str, the file the line came from, for the messages.
    @param text - str, what the file holds.
    @param disk_id - str, the disk identifier.
    @returns list of str, what keeps this line from booting off any disk."""
    arguments = text.split()
    roots = [argument for argument in arguments if argument.startswith("root=")]
    wanted = "root=" + partuuid(disk_id, ROOT_PARTITION)
    problems = []
    if roots != [wanted]:
        problems.append("%s names the root as %s rather than %s"
                        % (name, " ".join(roots) or "nothing", wanted))
    if ROOT_WAIT not in arguments:
        problems.append("%s does not wait for the root (%s)" % (name, ROOT_WAIT))
    if len(text.strip().splitlines()) > 1:
        problems.append("%s holds more than the one line the kernel reads" % name)
    return problems


def fstab_problems(text, disk_id):
    """@param text - str, what fstab holds.
    @param disk_id - str, the disk identifier.
    @returns list of str, each partition fstab does not name by PARTUUID."""
    sources = {}
    for line in text.splitlines():
        fields = line.split()
        if len(fields) >= 2 and not fields[0].startswith("#"):
            sources[fields[1]] = fields[0]
    problems = []
    for mount, number in MOUNTS.items():
        wanted = partuuid(disk_id, number)
        if sources.get(mount) != wanted:
            problems.append("fstab mounts %s from %s rather than %s"
                            % (mount, sources.get(mount, "nothing"), wanted))
    return problems


def problems(card, root):
    """Everything that keeps an image from starting off any disk.

    @param card - pathlib.Path of the unpacked image.
    @param root - pathlib.Path where its root partition is mounted, with the
      boot partition at boot/firmware.
    @returns list of str, empty where it starts off any disk.
    """
    disk_id, types = partition_table(card)
    found = []
    for number, kind in ((BOOT_PARTITION, BOOT_TYPE), (ROOT_PARTITION, ROOT_TYPE)):
        if types.get(number) != kind:
            found.append("partition %d is of type %s rather than 0x%02x"
                         % (number, "0x%02x" % types[number] if number in types
                            else "none", kind))
    files = {CMDLINE: True, CMDLINE_COPY: False, FSTAB: True}
    for name, required in files.items():
        path = root / name
        if not path.exists():
            if required:
                found.append("%s is missing" % name)
            continue
        text = path.read_text(encoding="utf-8")
        if DEVICE_NODE.search(text):
            found.append("%s names a device node only one kind of disk has" % name)
        if name == FSTAB:
            found.extend(fstab_problems(text, disk_id))
        else:
            found.extend(command_line_problems(name, text, disk_id))
    return found


def main(argv=None):
    """@param argv - list of str after the program's name, or None for the
      command line.
    @returns int, the exit status: 0 where the image starts off any disk."""
    arguments = sys.argv[1:] if argv is None else argv
    if len(arguments) != 2:
        print(USAGE, file=sys.stderr)
        return 2
    card, root = (pathlib.Path(argument) for argument in arguments)
    found = problems(card, root)
    for problem in found:
        print("boot_check: %s" % problem, file=sys.stderr)
    if not found:
        print("boot_check: %s names its partitions by PARTUUID %s"
              % (card.name, partition_table(card)[0]))
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
