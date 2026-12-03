# The kit the web admin tool is built from

The interface that configures Previous from a browser, as one source per component, plus the tools that fetch the pictures it uses and the draft it is all shown in.

`mockup-nextstep.html` is that draft: a NeXTSTEP workspace where machines and disks are things you pick up and drop on one another. It opens in a browser with no server and no build step, because `build.py` writes the whole kit into it, pictures and faces included, on every run.

Two other drafts were tried and not taken up, one showing the back of the cube and one an instrument that answers whether the machine is running. They are in this repository's history rather than beside this file.

## Where the pictures come from

The NeXTSTEP draft draws nothing itself but the boards the Info window wears, which NeXTSTEP has no picture of, the four edges its surfaces are built from, and the icon a PNG file wears. Its own mark is the Previously website's. Its icons are the original files out of a NeXTSTEP 3.3 disk image, and its window buttons and dock marks are cut from a screenshot of the running system, because NeXTSTEP drew those in PostScript and they exist as no file at all.

Eleven tools do that work:

| Tool | What it does |
|---|---|
| `ufs.py` | Reads a NeXT UFS filesystem: 4.3BSD FFS, big endian, behind a `dlV3` disk label. |
| `nxtiff.py` | Decodes NeXT's TIFFs, which no current library reads: two bits per sample, alpha in its own plane, and a second copy of each picture at four bits per color channel. |
| `extract.py` | Pulls the icons out of the image and the controls out of the screenshot, into `../admin/web/parts/`, and the chime a notification plays out of the image, into `../admin/web/sounds/`. |
| `bootpicture.py` | Cuts the machine out of a boot screen and makes an icon of it. |
| `makepng.py` | Draws the icon a PNG file wears on NeXT's own TIFF sheet, because NeXTSTEP has none for a format that came later. |
| `boards.py` | Draws the four Raspberry Pi boards the Info window and Activity Monitor show. |
| `edges.py` | Draws the sunken, the raised and the grooved edge in the grays `kit/base.css` declares. |
| `controls.py` | Cuts NeXTSTEP's switch and radio button, off and on, a scroller knob's dimple, the scroller's arrows and a slider's knob out of the three grabs of Preferences in `grabs/`, and a browser's folder arrow on a plain and on a chosen row out of the grab of Edit's Open panel there, into `../admin/web/parts/`. |
| `signs.py` | Draws the information sign and the warning triangle a notification wears beside the Workspace's stop sign, and paints the triangle into a PNG file from the same shapes. |
| `mark.py` | Fetches the Previously mark, the icon of its tab and the pictures shown while the Pi starts and shuts down from the website, and writes the admin's copies into `../admin/web/parts/` and `../admin/packaging/`. |
| `wordmark.py` | Draws the wordmark, the name as every place shows it as a mark, out of Bitcount Grid Single. |
| `fonts.py` | Fetches TeX Gyre Heros, which the interface is set in, and Inconsolata, which code and the Terminal are set in, and writes them with their licenses into `../admin/web/fonts/`. |
| `build.py` | Puts the kit together, writes the two files the admin serves, and bakes the pictures and those faces into the mockup as data URIs so it stays one file. |

**Every picture the admin shows lives in `../admin/web/parts/`, and nowhere else.** That is the folder the admin serves them from, and a package is built out of `admin/` alone. Every tool here writes into it, apart from the boot picture `mark.py` puts beside the package build, and `build.py` bakes the mockup from it, as it bakes the faces from `../admin/web/fonts/`. The folder is committed, so the draft works without running any of this. Run it again when a picture needs to change:

```bash
python3 extract.py ~/nextstep/NS33_2GB.dd screenshot.png
python3 build.py
```

`extract.py` needs two things that are not in this repository. The first is a NeXTSTEP 3.3 disk image, which the paper PAP-023 says where to get. The second is a screenshot of NeXTSTEP 3.3 at its own resolution of 1120 by 832, because the pixel bounds in `extract.py` are that screenshot's and nothing else will line up.

## The two machines

The pictures of the NeXTcube and the NeXTstation come from somewhere else again, because NeXTSTEP holds no drawing of either. The boot ROM does: while it tests the hardware it puts up a panel with the NeXT cube on the left and the machine on the right, and which machine that is follows from the configuration.

Previous can write the emulated framebuffer itself, which is what makes those pictures usable. Ctrl+Alt+G grabs it at the machine's own 1120 by 832 in NeXT's four grays, unscaled, and leaves `next_screen_NNN.png` in the directory `szPrintToFileName` names in the `[Printer]` section of its configuration. On a Pi that Previously set up, that is `~/.cache/previously`. Grabbing once a second through a boot catches the panel, and `bootpicture.py` finds the machine inside it and reduces it to an icon:

```bash
python3 bootpicture.py next_screen_021.png ../admin/web/parts/nextstation.png
```

Nothing in it is fixed to one screenshot. The panel is found by its own gray, and the machine by the gap that separates it from the text, so the same call works for either.

## The faces

Every face the admin sets text in is served from `../admin/web/fonts/`, so the interface looks the same in every browser on every machine. A face named from the machine, such as Helvetica, is a different face wherever the page is opened. `../admin/tests/test_kit.py` fails when a rule draws in a face the stylesheets do not ship.

The interface is set in [TeX Gyre Heros](https://www.gust.org.pl/projects/e-foundry/tex-gyre/heros), drawn smoothed. A window's title is the exception: NeXTSTEP drew it in one bit, so the kit turns smoothing off for it where the browser lets a page do that, which WebKit and Chromium on macOS do. NeXT set its interface in Helvetica, and GUST, who make TeX Gyre Heros, offer it as a replacement for Helvetica. `fonts.py` takes the Regular and the Bold from GUST's 2.004 release, checks each against its sum, and writes them into `../admin/web/fonts/` as the release's OpenType files, unchanged. The two tables a browser reads the line from already agree in each face, so nothing in them needs to change. The license goes beside them as `GUST-FONT-LICENSE.txt`.

NeXT's Terminal was set in Ohlfs, a face Keith Ohlfs drew for NeXTSTEP and only ever as bitmaps. The Terminal here, a text field, and the code in a document are set in [Inconsolata](https://github.com/googlefonts/Inconsolata), the outline face closest to it. At 16 pixels its cell is Ohlfs's 8 by 16, its capitals are Ohlfs's 10 pixels, and its zero is slashed as Ohlfs's is. It carries hinting, so it is drawn sharp at every size the desk is drawn at.

`fonts.py` takes Inconsolata's Regular and Bold from the 3.000 release, checks each against its sum, and writes them into `../admin/web/fonts/` as TrueType, as the release has them. The license goes beside them as `OFL.txt`, because the SIL Open Font License lets the faces travel with software only together with it.

```bash
python3 fonts.py
python3 build.py
```

The files are committed, so nothing has to run for the interface to be set in them. Run it again to move to a later release, which means changing that family's archive and its sums together.

It changes one thing in Inconsolata on the way, in metrics rather than in outlines. A font states its line in three tables and a browser picks one of them by platform, and Inconsolata's three disagree: two give a line of 16.8 pixels at the Terminal's size and the third gives 23.3. All three are set to one em, which at 16 pixels is the 16 a row of this interface is. That is also why nothing states the cell: whatever needs it reads it off the face as `1ch` and `1lh`.

## The board's picture

The Info window and Activity Monitor wear the circuit board the service runs on beside their readings: a Raspberry Pi 4, a Raspberry Pi 5, a Compute Module 4 or a Compute Module 5. Any other board wears the Pi 5. `boards.py` draws all four into `../admin/web/parts/` as `board-pi4.svg`, `board-pi5.svg`, `board-cm4.svg` and `board-cm5.svg`, in a gray a shade darker than the NeXTstation's. Each part sits where it sits on the real board, measured off Raspberry Pi's illustration of the Pi 4 and off photographs of the other three. NeXT's logo sits on each processor's lid, out of `next-logo.svg`, and the processor is drawn a few pixels larger than its place on the board so the logo has room.

Every board is drawn on the grid of pixels it is shown at, 72 by 48, and every edge but the logo's falls between two pixels. At that size or at any whole multiple of it, nothing but the logo is smoothed. The logo is NeXT's own as a vector, so it stays sharp at whatever size the board is drawn at.

The files are served as they are, so the browser draws them at the display's own resolution, and `build.py` bakes them into the mockup like the bitmaps. The website at previous.li draws its hero, its mark and its icons from `board-pi5.svg` on `main`. Run both again whenever a board changes:

```bash
python3 boards.py
python3 build.py
```

## The signs

A notification wears a picture for its level. NeXTSTEP 3.3 holds exactly one picture of a state, the Workspace's stop sign in `WM.app/English.lproj/stop.tiff`, and `extract.py` takes it out as `stop.png` for an error. Nothing in the image is named after information or a warning, so `signs.py` draws those two as the road signs that go with the stop sign: the blue information sign and the warning triangle with rounded corners. They take the stop sign's canvas of 61 by 48, its place in it, its red, its light gray inner line and its black and white edge, and go into `../admin/web/parts/` as `sign-info.svg` and `sign-alert.svg`. `../admin/tests/test_signs.py` fails when a file no longer matches what `signs.py` draws.

The warning triangle goes in as `sign-alert.png` as well, painted from the same shapes with no browser, because the bare metal fork's F12 mockup and its kernel draw a notification's sign pixel for pixel from a file and can't draw the triangle's round corners from the SVG as a browser does. `signs.py` paints it with the rules WebKit draws the SVG by, measured on all 2928 pixels: a fill takes the pixels whose middle lies inside it or on its edge, a stroke wider than a pixel and joined round takes every pixel it comes nearer to than half its width, and the inner line a pixel wide takes one pixel a row. `test_signs.py` fails as well when the PNG file no longer matches what `signs.py` paints.

```bash
python3 signs.py
python3 build.py
```

## The edges

NeXTSTEP lit its surfaces from the top left, and almost every edge in it is two lines of its grays: a sunken field, a raised button, and the groove around a titled group. A slider's trough is the exception, a slot with one black line on the top and left and one white line on the bottom and right. `edges.py` draws each as a small picture into `../admin/web/parts/`, as `edge-sunken.svg`, `edge-raised.svg`, `edge-groove.svg` and `edge-slot.svg`, and `kit/base.css` lays it round a box as a border image two pixels wide over a border of one.

They are pictures because a border and an inset shadow beside it come apart in WebKit. It rounds a border's width down to whole device pixels and draws the shadow from the unrounded edge, so at 125%, 150% and 175% the background shows between the two lines. A border image draws both from the outer edge of the box. `../admin/tests/test_edges.py` fails when a rule puts a border and an inset shadow on the same side again, and when a picture no longer matches what `edges.py` draws. Run it again whenever a gray in `kit/base.css` changes:

```bash
python3 edges.py
python3 build.py
```

## The mark

The mark the About Previously panel shows is the website's, drawn by `site/logo.py` in phranck/previous.li: NeXT's cube with the circuit board in place of the N. `mark.py` fetches its `site/logo.png` from `main` and writes it 192 pixels tall into `../admin/web/parts/Previously.png`, four times the 48 an icon is drawn at. It also copies the website's `site/favicon.ico` into `../admin/web/parts/favicon.ico`, which the admin's page names as the icon of its tab, and its `site/splash-<board>.png` and `site/splash-shutdown-<board>.png` into `../admin/packaging/`, the pictures the package shows while the Pi starts and while it shuts down. There is a pair for every board in the admin's `hardware.BOARDS`, and `splash.stems()` names them. They sit beside the package build rather than among the parts, because the admin does not show them. `site/splash.py` draws them at the size and in the colors they are shown in, so they are copied byte for byte. Run it again whenever the website's mark or those pictures change:

```bash
python3 mark.py
python3 build.py
```

## The wordmark

Wherever the name stands as a mark, it is "PREVIOUSLY" in capitals, in Google's [Bitcount Grid Single](https://fonts.google.com/specimen/Bitcount+Grid+Single), each letter at a weight of its own (#786). The face builds every letter from one round dot on a grid of 5 by 6, and its weight sets how large the dot is: at 400 it fills its cell, at 220 a little over half of it. The P stands at 400 and each next letter 20 lighter, down to 220 for the Y, so the word thins out from left to right. I and O are white and each letter further out is 10 darker out of 255.

`wordmark.py` takes the face from Google's fonts repository at the commit it was measured at, checks it against its sum, and writes the ten letters as paths into `../admin/web/parts/wordmark.svg`, so nothing that shows the mark needs the face. The drawing is one unit to a dot, 59 by 6. The bare metal kernel draws it on its boot screen at 3 pixels to a dot, and the website takes it from `main` as it takes the boards. Run it again when the face or the run of weights changes:

```bash
python3 wordmark.py
```

## The kit

`kit/` is the interface, one source per part. Each part holds its element and its styles beside each other, `window.js` next to `window.css`, and `build.py` puts them together into the two files the admin serves and into this draft. So a part is edited in one place and cannot drift from itself.

```bash
python3 build.py            # or: make -C ../admin kit
```

`build.py` carries the list of parts, in the order they go together. That one list decides the order of the stylesheet, the order of the definitions, the `customElements.define` call at the foot of the script, and the overview comment at its head. Adding a part means adding a line to it.

The two files it writes, `../admin/interface/nextstep.css` and `../admin/interface/nextstep.js`, say at the top that they are generated. `../admin/tests/test_kit.py` fails when either has been edited by hand, which is what makes one source safe to rely on.

What the parts do is tested in `../admin/tests/kit/`, against the script `build.py` wrote, so a change to a part is tested once `make kit` has run. Those tests put the elements on a document in Node and read back what they made of their markup: a scroller drives the view it wraps, an opened window comes to the front, the menu shows one owner's entries, a tile lands only on a free slot and leaves the dock only where it may, a shelf's arrows go by its rows, and a row of lamps lights as far as its share reaches. `make -C ../admin check` runs them with everything else. What only a browser shows, such as what a key pressed on the keyboard reaches, is tested in `../admin/browser/`, which `make -C ../admin browser` runs in headless WebKit and `check` leaves out.

What is not in the kit is what only one application has. The admin keeps that in `../admin/interface/app.css`, and this draft keeps its own beside the marks in the file.

## What the interface is built from

The NeXTSTEP draft is a set of custom elements that plug into one another:

```html
<nx-window name="disks" title="Platten" x="172" y="366" w="300" h="220">
  <nx-scroller>
    <nx-shelf>
      <nx-thing icon="winchester" label="NeXTSTEP 3.3" chosen></nx-thing>
    </nx-shelf>
  </nx-scroller>
</nx-window>
```

`nx-window` builds its own title bar, close button and resize bar, and remembers where it is, how big it is and whether it is open. It never grows past the desk's edges, so its resize bar stays within reach, and one remembered larger than the desk comes back as large as the desk. `fixed` takes the resize bar away, `flush` lets content run to the frame, `drop` makes it a target for dragging, and `closed` starts it shut. The close button is the browser's own button. The kit holds no words, so the page names every close button through `nameTheCloseButtons()`, before the kit builds its windows and again when the language changes.

`nx-scroller` is the only rule in the stylesheet that hands out `overflow`. Anything that can scroll therefore sits inside one and wears NeXT's own scroller on its left, and the browser's native scrollbar cannot appear.

`nx-viewer` is the File Viewer: a shelf that keeps what is dropped on it, a line of status, the path as a row of icons with an arrow between each pair, and the contents of the last step. It is given what to show and says what was chosen, so it serves machines and directories alike. Each of its three bands is a list the keyboard reaches, and the page names them through `shelf-label`, `path-label` and `contents-label`, because the kit holds no words of its own.

The last two bands sit in scrollers, and each says which scrollers it has. The path only ever grows sideways, so it has the one along its foot; the contents have both. A trough is there whether or not there is anything to scroll, because in the original it is part of the view rather than something that appears when it is needed.

The rest: `nx-menu` with `nx-menu-item`, `nx-dock` with `nx-tile`, `nx-floor` for the tiles that are not in the dock, `nx-shelf` with `nx-thing`, `nx-slider` for a value on a scale, `nx-leds` for a share drawn as a row of lamps, `nx-popup` for one of several choices whose list comes up while its button is held, and `nx-portrait`, `nx-row` and `nx-field` for panels. They use the light DOM rather than a shadow root, so one stylesheet and one set of design tokens reach all of them.

## How the keyboard works

Menus, pop-up lists, shelves, the File Viewer's path, the dock, the floor and a window's close button take the keyboard as well as the pointer, and none of them draws the browser's own focus ring. `kit/keys.js` holds what they share: a control made of several items is one stop in the Tab order, Tab comes back to the item the keyboard last stood on, and a grayed or hidden item is passed by.

The main menu is one stop in the Tab order. The arrows move through the entries that can be used and wrap around at the ends, Home and End go to the first and the last, and Enter or Space presses the entry. A context menu takes the keyboard when it comes up, and Escape, Tab or a chosen entry takes it away and gives the keyboard back to what held it before. A pop-up's button brings its list up on Enter, Space or an arrow key, in the same place as for the pointer, and the list stays up until a key or a click chooses or leaves. The entry the keyboard is on is drawn as the one under the pointer is.

An attention panel, `nx-ask`, takes the keyboard when it comes up and gives it back to what held it before when it is answered. Where nothing held it, the next Tab starts at the top of the page.

A row of choice cells, a selection list and a column of cells that act are one stop each. What a group is for is its `choosing` attribute in the markup, and `wireTheChoices()` in `kit/choices.js` reads it once the page is up. `each` makes every cell a button that is pressed or not, as a board is seated or not. `one-of` makes the row a radio group, as a machine is of one type. `page` makes it a list of tabs, each showing one page of the window. `row` makes a list a list box. `press` makes every cell a button with no state, as a memory bank moves on to its next size. The arrows go to the item nearest that way and choose nothing, because a choice changes the machine or the whole interface. Space and Enter choose, as a click does, and an item that is `disabled` is passed by. Whoever draws the items writes `chosen` alone, and the role and the state follow it. An item that carries a `value` keeps the keyboard when its group is drawn again. A cell wears the kit's ring around it, and a row of a list and a module of Preferences wear it inside their edge.

A shelf, the File Viewer's path, the dock and the floor answer the keyboard as they answer the pointer. Space does what one click does and Enter what a double click does. The context menu key does what a right click does, and so does Shift with F10, which is how a keyboard without that key asks, every Mac keyboard among them. In the File Viewer's contents, Space chooses a thing and Enter opens it. A thing's context menu comes up at the thing and offers what carrying it does: every thing can be put on the shelf, and an application can be put in the dock, on the free slot nearest its head. On the File Viewer's shelf one click acts, so Space visits the thing. On the path, Space goes back to that step. A shelf wraps its things into as many rows as its width allows, so its arrows go by where the things are drawn when the key is pressed: Left and Right stay in the row, and Up and Down go to the thing nearest the same column in the row above or below. The path and the floor are one row each and the dock is one column, so their arrows step to the next item along it. None of them wraps around at the ends. An arrow with nothing that way is left to the browser, which scrolls with it. Home and End go to the first and the last item. The item the keyboard reaches is scrolled into view inside its scroller, and the desk itself never moves. A thing the keyboard is on wears the kit's black ring around its name, so it is told apart from the white of the chosen thing. A tile wears the ring inside its bevel, because the tiles touch and the dock stands against the edge of the screen.

A window comes to the front when the keyboard comes into it. Its close button wears the ring in white, which is what the black bar writes its title in. Safari passes buttons by on Tab unless Option is held or its settings say to stop at every item, so the close button is reached with Option and Tab, as every button in a panel is. A window closed while the keyboard is in it gives the keyboard back to what held it when the window came up. Where that is gone, the keyboard goes to the main menu, which is always on the desk.

Option with F7 starts moving the window the keyboard is in, and Option with F8 starts resizing it, as GNOME has it with Alt. A window that cannot be resized has no resize mode. In either mode an arrow moves the window, or its right and bottom edge, by one pixel, and Shift with an arrow by ten. Return keeps where it went, and Escape puts it back. Any other key ends the mode as Return does and then does what it does, and so does a press of the pointer. The window wears a white ring while the mode lasts, and the keyboard stays where it was in the window. The keyboard holds a window to the desk as the pointer does, and so does a page that loads, so enough of its title bar stays on the desk to take hold of again and a window comes back where it was left (`heldOnTheDesk()` in `kit/desk.js`).

## How a tile behaves

NeXT wrote down why, so it is written down here. A tile acts on a double click and a single click does nothing, because a tile is moved by dragging it and a click that acted would fire whenever somebody began a drag and thought better of it. The File Viewer works the same way, one click to choose and two to open.

The three marks in the lower left corner of a tile say the application is **not** running, and they go when it starts. That is the direction the OpenStep guidelines give and the direction the running system shows: Mail, Librarian and the console carry them while the Workspace and the clock do not.

An application that is running and is not in the dock puts its tile on the floor of the screen instead, from the left corner rightwards, and takes it away again when it stops. `nx-floor` is that floor. The tile is the dock's own, because `Workspace.app/tile.tiff` is a plain 64 by 64 gray square with the icon on it and no lettering.

An application joins the dock when its icon is dragged from the File Viewer, or its tile from the floor, onto a free slot. Over a free slot, the ghost of its icon stands faded in that slot. An occupied slot shows nothing and takes nothing, and only an `nx-thing` carrying `dockable` is taken at all. The dock then raises `nx-dock` with the application and the slot, and the page builds the tile and hands it to `take`.

A tile leaves the dock when it is carried off the column and let go. While it is carried, a dimmed copy stands in its slot, and that copy goes the moment letting go would take the tile out. A tile whose application is running stays unless Command is held, and the Workspace tile never moves. The dock raises `nx-undock` for a tile that left. This is what the [NeXTSTEP User's Guide](https://bitsavers.org/pdf/next/NeXTSTEP_User_Guide_1994.pdf) describes on pages 60 and 61. A tile whose application is no longer there, such as the Terminal on a backend that stops offering one, is taken out with `withdraw` instead. The dock keeps its slot and raises nothing, so the page hands the same application back with `take` and it returns to where it stood.

The keyboard carries a tile by the same rules. Enter starts the application, as a double click does, and Space does nothing, as a single click does nothing. Option with Up or Down carries the tile to the next free slot that way, and the dock remembers it there. Delete or Backspace takes the tile out of the dock, and Command has to be held as well for a tile whose application is running. The keyboard then goes to the tile below, or to the one above where there is none. The Workspace tile answers neither.

The dock has as many slots as fit the height of the window. In a window too short for every tile, a tile that finds no free slot on the screen stands on the first free slot below it, and it comes back onto the screen when the window is tall enough again.

## A note on the icons and the faces

The pictures in `../admin/web/parts/` are NeXT's, and NeXT's assets belong to Apple. They stay, and this repository can carry them: that was weighed and decided in #8 on 14 September 2026.

Fourteen are read out of the Workspace Manager's own bundle in a NeXTSTEP 3.3 disk image, and eight more out of Terminal.app, Preferences.app, Installer.app, Grab.app and Preview.app in the same image. Three are cut from a screenshot of the running system, because NeXTSTEP drew its window buttons and dock marks in PostScript and they exist as no file at all. Two come from the boot ROM, through the emulator's own grab, and the color machine is the machine icon with its screen lit.

The four circuit boards in `board-*.svg` are this repository's own, apart from the logo on their processors, which is NeXT's. So are the four edges in `edge-*.svg`. `Previously.png` is the website's mark, which is NeXT's cube logo with a circuit board in place of the N.

The tools are ours and hold none of it. `extract.py`, `bootpicture.py`, `ufs.py` and `nxtiff.py` know how to read a NeXT filesystem, a NeXT TIFF and a NeXT screen, which is a description of formats rather than a copy of anything.

The faces are not NeXT's. TeX Gyre Heros is published under the GUST Font License, which is in `../admin/web/fonts/GUST-FONT-LICENSE.txt` beside its two files, and Inconsolata under the SIL Open Font License 1.1, which is in `../admin/web/fonts/OFL.txt` beside its two.
