#!/bin/sh
# Builds pixel-exact.so in Debian trixie, the system the Pi runs, so it links
# against the same SDL3 as the Previous it is loaded into. In a container of
# the host's own processor: on an arm64 Mac or an arm64 runner that is the
# Pi's, and anywhere else it is a build that only shows the source compiles,
# which packaging/build.py refuses to package.
#
#     display/build.sh
#
# Every input is fixed, so two builds from one checkout compile the same
# source with the same compiler against the same headers. The image is named by
# the digest of its index, which holds an image for each processor, so the
# container is still the host's own. apt reads the Debian snapshot that image
# was made from, which the image names in its own sources, so every package and
# everything it needs comes as it was then. The packages the build asks for are
# named at their version in that snapshot, and apt fails where one is not there.
# To move to newer ones, take the digest of debian:trixie's index, the snapshot
# its sources name, and the versions in that snapshot, all three together.
#
# The library is left beside its source, where packaging/build.py takes it.
set -eu

# debian:trixie by the digest of its index, as Docker Hub served it on
# 2026-11-17. Its images were made from the snapshot SNAPSHOT.
IMAGE="debian:trixie@sha256:9c6e381421d0f48d1b8133e573f33c185ee16cbf505eda9c4a8a4791b25ea8a6"
# The snapshot of Debian and of its security archive the image names in
# /etc/apt/sources.list.d/debian.sources.
SNAPSHOT="20261104T212339Z"
# What the build needs, at its version in SNAPSHOT, the same for arm64 and
# amd64. libc6-dev is the version of the libc6 the image holds.
PACKAGES="gcc=4:14.2.0-1 make=4.4.1-2 pkg-config=1.8.1-4 libc6-dev=2.41-12+deb13u4 libsdl3-dev=3.2.10+ds-1"

display="$(cd "$(dirname "$0")" && pwd)"

# The snapshot's Release files say until when they are valid, and that date is
# long past for a snapshot, so apt is told not to check it. Their signatures
# are still checked against the image's keyring.
docker run --rm -e DEBIAN_FRONTEND=noninteractive -e SNAPSHOT="$SNAPSHOT" -e PACKAGES="$PACKAGES" \
    -v "$display:/display" "$IMAGE" sh -ec '
    cat > /etc/apt/sources.list.d/debian.sources <<SOURCES
Types: deb
URIs: http://snapshot.debian.org/archive/debian/$SNAPSHOT
Suites: trixie trixie-updates
Components: main
Signed-By: /usr/share/keyrings/debian-archive-keyring.pgp
Check-Valid-Until: no

Types: deb
URIs: http://snapshot.debian.org/archive/debian-security/$SNAPSHOT
Suites: trixie-security
Components: main
Signed-By: /usr/share/keyrings/debian-archive-keyring.pgp
Check-Valid-Until: no
SOURCES
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends $PACKAGES > /dev/null
    make -C /display clean pixel-exact.so
'
