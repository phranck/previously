#!/bin/bash -e

# Install the admin package and run its setup helper. This is the base
# image, and image/derive.sh installs one system for one machine into each
# image made from it. The package runs the tool as the first user, pi until
# Raspberry Pi Imager renames them at the first boot, and
# previously-owner.service follows that rename. The workflow puts the package
# it built into files/ first.

install -m 644 files/previously_all.deb "${ROOTFS_DIR}/root/previously_all.deb"

on_chroot << EOF
apt-get install -y /root/previously_all.deb
rm /root/previously_all.deb
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/usr/lib/previously python3 -m previously.setup install
EOF
