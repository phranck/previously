#!/bin/bash
#
# Makes one image for Raspberry Pi Imager out of the base image pi-gen built:
# the same card with SYSTEM installed and previous.cfg describing the
# NeXTcube Turbo the setup sets up where nobody chose a machine, so the Pi
# boots into NeXTSTEP without a network.
#
#   sudo image/derive.sh BASE.img.xz SYSTEM OUT.img.xz
#
# SYSTEM is an identifier from systems.py, and the setup refuses any other.
# Runs as root on an arm64 Linux machine, because the setup runs inside the
# card's own root in a chroot, the way pi-gen's stage ran it for the base
# image. image.yml runs it once for every system os_list.py names.
#
# The root partition grows first by what the setup asks to find free before
# it fetches a system, and shrinks afterwards to what its files take plus the
# margin pi-gen gives a root partition, so a card that has not yet grown its
# root at the first boot has the room Raspberry Pi OS Lite has. Before it is
# compressed, boot_check.py makes sure it starts from an SD card, a USB stick
# and an NVMe drive alike.

set -euo pipefail

if [ "$#" -ne 3 ]; then
	echo "usage: $0 BASE.img.xz SYSTEM OUT.img.xz" >&2
	exit 2
fi
base=$1
system=$2
out=$3

here="$(cd "$(dirname "$0")" && pwd)"

# The partition pi-gen makes the root, after the boot partition.
ROOT_PARTITION=2
# What a sector is in the partition table pi-gen writes: 512 bytes.
SECTOR_BYTES=512
# What the root grows by beyond the setup's own ROOM_BYTES: 512 MiB, for the
# packages' lists and logs the setup's other steps may write.
GROWTH_MARGIN_BYTES=$((512 * 1024 * 1024))
# pi-gen's export-image/prerun.sh: a root partition is what its files take,
# a fifth of that again and 200 MiB, rounded up to 8 MiB.
MARGIN_PERCENT=20
MARGIN_BYTES=$((200 * 1024 * 1024))
ALIGN_BYTES=$((8 * 1024 * 1024))
# How hard xz compresses, pi-gen's default for DEPLOY_COMPRESSION=xz: 6.
XZ_LEVEL=6

room=$(python3 -I -c \
	'import sys; sys.path.insert(0, sys.argv[1]); from previously import systems; print(systems.ROOM_BYTES)' \
	"$here/../admin")

work=$(mktemp -d)
card="$work/card.img"
root="$work/root"
loop=""

cleanup() {
	if mountpoint -q "$root" 2>/dev/null; then
		umount -R "$root" || umount -lR "$root"
	fi
	if [ -n "$loop" ]; then
		losetup -d "$loop" || true
	fi
	rm -rf "$work"
}
trap cleanup EXIT

attach() {
	loop=$(losetup --show -f -P "$card")
	partition="${loop}p${ROOT_PARTITION}"
	udevadm settle || true
}

detach() {
	losetup -d "$loop"
	loop=""
}

echo "Unpacking $base"
xz -d -T0 -c "$base" > "$card"

echo "Growing the root by $((room + GROWTH_MARGIN_BYTES)) bytes"
truncate -s "+$((room + GROWTH_MARGIN_BYTES))" "$card"
parted -s "$card" resizepart "$ROOT_PARTITION" 100%
attach
e2fsck -fy "$partition"
resize2fs "$partition"

echo "Installing $system"
mkdir -p "$root"
mount "$partition" "$root"
mount "${loop}p1" "$root/boot/firmware"
mount -t proc proc "$root/proc"
mount --bind /dev "$root/dev"
mount --bind /dev/pts "$root/dev/pts"
mount --bind /sys "$root/sys"
mount -t tmpfs tmpfs "$root/run"
mount -t tmpfs tmpfs "$root/tmp"
# The fetch needs a name server, and the card's own resolv.conf is the one
# Raspberry Pi OS writes at its first boot, so it comes back as it was.
resolv="$root/etc/resolv.conf"
kept="$work/resolv.conf"
if [ -e "$resolv" ] || [ -L "$resolv" ]; then
	cp -a "$resolv" "$kept"
fi
rm -f "$resolv"
cp -L /etc/resolv.conf "$resolv"
chroot "$root" env PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/usr/lib/previously \
	python3 -m previously.setup install "$system"
rm -f "$resolv"
if [ -e "$kept" ] || [ -L "$kept" ]; then
	cp -a "$kept" "$resolv"
fi
umount -R "$root"

echo "Shrinking the root to its files and pi-gen's margin"
e2fsck -fy "$partition"
block_bytes=$(dumpe2fs -h "$partition" 2>/dev/null | awk -F: '/^Block size/ {print $2+0}')
blocks=$(dumpe2fs -h "$partition" 2>/dev/null | awk -F: '/^Block count/ {print $2+0}')
free=$(dumpe2fs -h "$partition" 2>/dev/null | awk -F: '/^Free blocks/ {print $2+0}')
used=$(((blocks - free) * block_bytes))
wanted=$((used + used * MARGIN_PERCENT / 100 + MARGIN_BYTES))
wanted=$(((wanted + ALIGN_BYTES - 1) / ALIGN_BYTES * ALIGN_BYTES))
resize2fs "$partition" "$((wanted / 1024))K"
detach

start=$(sfdisk -J "$card" | python3 -I -c \
	'import json, sys; print(json.load(sys.stdin)["partitiontable"]["partitions"][int(sys.argv[1]) - 1]["start"])' \
	"$ROOT_PARTITION")
sectors=$((wanted / SECTOR_BYTES))
echo "$start,$sectors" | sfdisk --no-reread --no-tell-kernel -N "$ROOT_PARTITION" "$card"
truncate -s "$(((start + sectors) * SECTOR_BYTES))" "$card"

# The image as it ships, read only: an SD card, a USB stick and an NVMe drive
# give the kernel three names for the disk, and boot_check.py refuses an image
# that names its partitions in any way but the one all three share.
echo "Checking that it starts from any disk"
attach
mount -o ro,noload "$partition" "$root"
mount -o ro "${loop}p1" "$root/boot/firmware"
python3 -I "$here/boot_check.py" "$card" "$root"
umount -R "$root"
detach

echo "Compressing into $out"
xz -T0 "-$XZ_LEVEL" -c "$card" > "$out"
ls -l "$out"
