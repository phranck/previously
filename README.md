<div align="center">

[![release](https://img.shields.io/github/v/release/phranck/previously?style=flat&color=e53935&label=release)](https://github.com/phranck/previously/releases)
[![build](https://img.shields.io/github/actions/workflow/status/phranck/previously/release.yml?style=flat&color=fb8c00&label=build)](https://github.com/phranck/previously/actions)
[![license](https://img.shields.io/github/license/phranck/previously?style=flat&color=f9a825)](https://layered.mit-license.org)
[![last commit](https://img.shields.io/github/last-commit/phranck/previously?style=flat&color=43a047)](https://github.com/phranck/previously/commits/main)
[![code size](https://img.shields.io/github/languages/code-size/phranck/previously?style=flat&color=1e88e5)](https://github.com/phranck/previously)
[![stars](https://img.shields.io/github/stars/phranck/previously?style=flat&color=8e24aa)](https://github.com/phranck/previously)

<img src="https://previous.li/site/shots/readme-hero.png" alt="A gray circuit board and the NeXT cube rushing at each other, each trailing a smear, with a pressed Merge button and the cursor that pressed it between them, over the name Previously and the line about a Raspberry Pi that boots directly into NeXTSTEP." width="860">

</div>

# Previously for Linux

Boot a Raspberry Pi 4 or 5 directly into NeXTSTEP or OPENSTEP. Each image includes Raspberry Pi OS Lite, the [Previous](https://previous.nextcommunity.net/) emulator and the Web Admin.

## Quick start

1. Install [Raspberry Pi Imager 2](https://www.raspberrypi.com/software/) and open the [Previously manifest](https://github.com/phranck/previously/releases/latest/download/previously.rpi-imager-manifest) in it.
2. Select your Pi and one of six systems, from NeXTSTEP 2.2 to OPENSTEP 4.2. NeXTSTEP 3.3 appears first.
3. Set the Pi’s hostname, username and password. Configure Wi-Fi if needed, then write the image to a microSD card or USB drive of at least 8 GB.
4. Boot the Pi from that drive. Your chosen system starts as a NeXTcube Turbo, even without a network connection.

## Web Admin

On the same network, open `http://<hostname>.local:8810` using the hostname you set in Imager. Choose a Web Admin password on your first visit. You can switch machines, manage disks and displays, and save configurations.

## Documentation

- [Running Previously](docs/running-it.md) covers first boot, updates, display scaling and SSH access.
- [Web Admin](admin/README.md) documents the admin service and its tools.
- [Measuring a boot](docs/measuring.md) explains how to measure startup time and CPU use.
- [previous.li](https://previous.li/) is the project website.

## Credits

Thanks to Andreas Grabher and all contributors to [Previous](https://previous.nextcommunity.net/).

The Web Admin uses icons from a NeXTSTEP 3.3 disk image and window buttons from a NeXTSTEP screenshot.

NeXT, NeXTSTEP, OPENSTEP and the NeXT cube logo are registered trademarks of Apple Computer, Inc. Raspberry Pi is a trademark of Raspberry Pi Ltd. Neither of them has anything to do with this project, and neither the marks nor the icons taken from a NeXTSTEP disk image are covered by the license below.

## License

This repository has been published under the [MIT](https://layered.mit-license.org) license.
