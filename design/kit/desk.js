const SVG_NS = "http://www.w3.org/2000/svg";
const STORE = "nextstep-workspace:v4";

/* --- what the desk remembers -------------------------------------------- */

/**
 * What the desk keeps about one element, under that element's name. Each
 * element writes the keys it uses and reads them back, so every key may be
 * missing.
 * @typedef {object} Remembered
 * @property {boolean} [open] - A window: whether it is open.
 * @property {number} [x] - A window or the menu: its left edge.
 * @property {number} [y] - A window or the menu: its top edge.
 * @property {number} [w] - A window: its width.
 * @property {number} [h] - A window: its height.
 * @property {string} [front] - The desk: the name of the window in front, or
 *   "" where the desk itself is.
 * @property {Record<string, number>} [places] - The dock: which slot each tile
 *   stands in, by the tile's name.
 */

/** @returns {Record<string, Remembered>} Everything saved about the desk, or
 *  an empty record. */
function readState() {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {}; }
  catch { return {}; }
}

/**
 * Writes one element's state, leaving every other one untouched.
 * @param {string} name - What the element calls itself.
 * @param {Remembered} state - The keys to merge in.
 */
function remember(name, state) {
  const all = readState();
  all[name] = { ...(all[name] ?? {}), ...state };
  localStorage.setItem(STORE, JSON.stringify(all));
}

/** @param {string} name @returns {Remembered} That element's saved state. */
function recall(name) {
  return readState()[name] ?? {};
}

/* --- how large the desk is drawn -----------------------------------------

   Everything here is measured off NeXTSTEP at its own 1120 by 832: a tile is
   68, a menu row is 20, the type is 12. On the screen that machine had, that
   is what those things were. On a 32 inch panel it is small, and the answer is
   to draw the same desk larger rather than to pick new numbers, which would
   be a second set of measurements and the end of every one of them being the
   original's.

   CSS zoom, because it is the one thing that scales a layout rather than a
   picture of one: the pointer lands where it looks, a window measures what it
   is, and the dock stays against the edge. Any multiplier is allowed. The
   icons are bitmaps, so a step that is neither whole nor half draws their
   pixels across fractions of a screen pixel, and that is accepted here.
   Which steps are offered is the interface's to say, in app/size.js. */

/** How large the desk is drawn, as a multiplier. */
function deskScale() {
  return Number(getComputedStyle(document.body).zoom) || 1;
}

/**
 * Draws the desk at that size.
 * @param {number} scale - A multiplier, such as 1, 1.25 or 2.
 *
 * Drawing larger leaves less room: at twice the size a desk 1200 across is
 * 600 wide in the units a window's own position is written in, and a window
 * at 700 is then off the screen with no way back to it. So everything is
 * gathered in afterwards.
 */
function setDeskScale(scale) {
  document.body.style.zoom = String(scale);
  gatherWindows();
}

/**
 * Brings any window that is off the desk back onto it, as far as
 * `heldOnTheDesk()` holds a window carried there, and makes any that is
 * larger than the desk as large as the desk, starting at its edge, which is
 * what keeps its resize bar where a pointer can reach it. A fixed window has
 * no bar and keeps its size.
 */
function gatherWindows() {
  for (const window_ of document.querySelectorAll("nx-window")) {
    if (window_.hidden) continue;
    let changed = false;
    if (!window_.hasAttribute("fixed")) {
      const held = window_.sizeOnDesk(window_.offsetWidth, window_.offsetHeight);
      if (held.width < window_.offsetWidth) {
        window_.style.width = held.width + "px";
        window_.style.left = "0px";
        changed = true;
      }
      if (held.height < window_.offsetHeight) {
        window_.style.height = held.height + "px";
        window_.style.top = "0px";
        changed = true;
      }
    }
    const { left, top } = heldOnTheDesk(window_.offsetLeft, window_.offsetTop);
    if (left !== window_.offsetLeft || top !== window_.offsetTop) {
      window_.style.left = left + "px";
      window_.style.top = top + "px";
      changed = true;
    }
    if (changed) window_.save?.();
  }
}

/* --- the two units, and the three doors between them ---------------------

   A pointer answers in the viewport's pixels, and so does
   getBoundingClientRect. Everything the desk is laid out in answers in its
   own: offsetLeft, style.left, clientHeight and a transform are all in the
   pixels an element has before zoom multiplies them.

   At twice the size a hand that traveled 100 viewport pixels has moved a
   window 50 of its own, so one cannot be subtracted from the other. There are
   three ways a viewport number reaches this desk, and each of them is a
   function below: a pointer, an element's rectangle, and the size of the
   window itself. Nothing past them divides by anything. */

/**
 * A place on the desk, in the units the desk is laid out in.
 * @typedef {{x: number, y: number}} DeskPoint
 */

/**
 * A rectangle on the desk, in the same units. A DOMRect's shape, so it goes
 * wherever one went.
 * @typedef {{left: number, top: number, width: number, height: number}} DeskRect
 */

/**
 * A size on the desk, in the same units.
 * @typedef {{width: number, height: number}} DeskSize
 */

/**
 * @param {number} length - A viewport measurement.
 * @returns {number} The same length as the desk writes it.
 */
function onDesk(length) {
  return length / deskScale();
}

/**
 * @param {MouseEvent} event - A pointer event, or a drag event, which reports
 *   where the pointer is in the same way.
 * @returns {DeskPoint} Where the pointer is.
 */
function deskPoint(event) {
  return { x: onDesk(event.clientX), y: onDesk(event.clientY) };
}

/**
 * @overload
 * @param {Element} element
 * @returns {DeskRect}
 */
/**
 * @overload
 * @param {Element | null | undefined} element
 * @returns {DeskRect | null}
 */
/**
 * Where an element is, on the desk.
 * @param {Element | null} [element] - Anything drawn there.
 * @returns {DeskRect | null} Where it is, or null where there is no element.
 *
 * What draws a picture of something moving puts that picture against the
 * viewport, and anything put there is still a child of the body and carries
 * the desk's zoom. A rect taken straight off an element would be scaled a
 * second time by it.
 */
function deskRect(element) {
  const rect = element?.getBoundingClientRect?.();
  if (!rect) return null;
  return {
    left: onDesk(rect.left), top: onDesk(rect.top),
    width: onDesk(rect.width), height: onDesk(rect.height),
  };
}

/** @returns {DeskSize} How much room there is for windows, in the units a
 *  window's own left and top are written in, which zoom does not change. */
function deskRoom() {
  return { width: onDesk(innerWidth), height: onDesk(innerHeight) };
}

/**
 * The element of one kind an event happened in, such as the nx-thing under a
 * click.
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {Event} event - What happened.
 * @param {Tag} tag - Which kind.
 * @returns {HTMLElementTagNameMap[Tag] | null} The nearest one around where it
 *   happened, or null where it happened in none, or not in an element at all.
 */
function closestTo(event, tag) {
  return event.target instanceof Element ? event.target.closest(tag) : null;
}

/**
 * Points an element at one of the pictures build.py baked into the stylesheet.
 * @param {HTMLElement} el
 * @param {string} name - The picture's name, which is its file's stem.
 */
function showArt(el, name) {
  el.style.backgroundImage = "var(--" + name + ")";
}


/**
 * Puts a picture from an address where an icon would be, whole and centered.
 * @param {HTMLElement} el - What carries it.
 * @param {string} address - Where the picture is: a path on this host or a
 *   data address.
 *
 * Written as a CSS string, so a quote or a backslash in the address is a
 * character of it rather than the end of it.
 */
function showPicture(el, address) {
  el.style.backgroundImage = "url(" + JSON.stringify(address) + ")";
  el.classList.add("picture");
}

/**
 * Runs a pointer gesture and reports the result when it ends.
 * @template Start
 * @param {HTMLElement} handle - Where the gesture starts.
 * @param {(point: DeskPoint, start: Start, event: PointerEvent) => void} onMove -
 *   Given where the pointer is now, and the event that said so, which is what
 *   carries the keys held down.
 * @param {(point: DeskPoint) => Start} onStart - Whatever the mover needs to
 *   know about the moment the gesture began, given the same.
 * @param {(start: Start, event: PointerEvent) => void} [onEnd] - Given what
 *   onStart returned, which by then carries whatever the moves wrote into it,
 *   and the event that ended it: a pointerup, or a pointercancel where the
 *   browser took the pointer away.
 *
 * The pointer is converted here, so what a gesture hands on is already in the
 * units of the element it moves and nothing downstream has to know the desk
 * can be drawn larger.
 */
function gesture(handle, onMove, onStart, onEnd) {
  handle.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    /* Without this the browser starts its own text selection under the
       pointer, and dragging a window paints half the desk blue. */
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const start = onStart(deskPoint(event));

    /* A pointer reports faster than the screen redraws, so the moves are
       coalesced into one update per frame. Everything beyond the last one in
       a frame is work whose result is painted over before anybody sees it. */
    /** @type {PointerEvent | null} */
    let latest = null;
    let frame = 0;

    const apply = () => {
      frame = 0;
      if (latest) onMove(deskPoint(latest), start, latest);
    };

    const move = (/** @type {PointerEvent} */ moveEvent) => {
      latest = moveEvent;
      if (!frame) frame = requestAnimationFrame(apply);
    };

    const finish = (/** @type {PointerEvent} */ endEvent) => {
      /* Both endings are taken off, because only the one that fired goes by
         itself, and the other would end the next gesture a second time. */
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", finish);
      /* The last position has to land before anything saves it, so a frame
         still owed is run now rather than canceled. */
      if (frame) {
        cancelAnimationFrame(frame);
        apply();
      }
      onEnd?.(start, endEvent);
    };

    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", finish, { once: true });
    handle.addEventListener("pointercancel", finish, { once: true });
  });
}

/** How much of something carried about the desk stays on it across, at the
 *  least, in the desk's pixels: enough of a window's or the menu's title bar
 *  left of the right edge to take hold of again, and to keep it from going
 *  wholly behind the dock. */
const HELD_ACROSS_PX = 90;

/** How much stays on the desk down, at the least: above the bottom edge, a
 *  little more than a title bar's 21 pixels, so the bar a window is carried
 *  by stays whole on the screen. */
const HELD_DOWN_PX = 24;

/**
 * Where something carried about the desk may stand, which is where the
 * pointer, the keyboard and a page that loads all hold a window and the menu.
 * @param {number} left - Where its left edge would go, in the desk's pixels.
 * @param {number} top - Where its top edge would go.
 * @returns {{left: number, top: number}} The same, never past the top or left
 *   edge, and with `HELD_ACROSS_PX` and `HELD_DOWN_PX` of it still on the desk.
 */
function heldOnTheDesk(left, top) {
  const room = deskRoom();
  return {
    left: Math.max(0, Math.min(left, room.width - HELD_ACROSS_PX)),
    top: Math.max(0, Math.min(top, room.height - HELD_DOWN_PX)),
  };
}

/**
 * Moves an element by its handle, and settles it where it was let go.
 *
 * While the gesture runs the element is moved with a transform, which the
 * compositor can do without laying the page out again. Its left and top are
 * written once, at the end, so everything that reads them afterwards sees a
 * plain position and knows nothing about how it got there.
 *
 * @param {HTMLElement} element - What moves.
 * @param {HTMLElement} handle - What is grabbed.
 * @param {object} [hooks]
 * @param {() => void} [hooks.onGrab] - Called as the gesture begins.
 * @param {() => void} [hooks.onSettled] - Called once the position is written.
 */
function draggable(element, handle, { onGrab, onSettled } = {}) {
  gesture(handle,
    (point, start) => {
      const held = heldOnTheDesk(point.x - start.grabX, point.y - start.grabY);
      start.left = held.left;
      start.top = held.top;
      element.style.transform =
        `translate(${start.left - start.fromLeft}px, ${start.top - start.fromTop}px)`;
    },
    (point) => {
      onGrab?.();
      const fromLeft = element.offsetLeft;
      const fromTop = element.offsetTop;
      return {
        grabX: point.x - fromLeft, grabY: point.y - fromTop,
        fromLeft, fromTop, left: fromLeft, top: fromTop,
      };
    },
    (start) => {
      element.style.transform = "";
      element.style.left = start.left + "px";
      element.style.top = start.top + "px";
      onSettled?.();
    });
}

/* --- the desk is not a document ------------------------------------------

   A right click here opens what the thing under the pointer offers, or
   nothing. The browser's own menu is about a document: reload it, save the
   picture, look at the source. None of that is about a machine or a window,
   and NeXTSTEP never put anything of the sort on a desk.

   Refused for the whole desk, including the fields and anything a terminal
   will hold, because one rule that holds everywhere is the only kind a person
   can rely on. What has a menu of its own opens it from its own handler. */
addEventListener("contextmenu", (event) => event.preventDefault());

/* --- the desk does not hold text -----------------------------------------

   user-select says a selection may not begin inside an element. It does not
   stop a browser that begins one anyway, and a drag across a shelf then leaves
   every label it passed highlighted in the browser's own blue.

   Refused here rather than in a stylesheet, because this holds whatever the
   browser makes of the property. A terminal is the exception: reading
   something out of it is the point of having one. */
addEventListener("selectstart", (event) => {
  if (!(event.target instanceof Element && event.target.closest(".terminal"))) {
    event.preventDefault();
  }
});

/* --- the letters beside the menu entries ---------------------------------

   NeXTSTEP drew those for Command key shortcuts. Command and Control both
   belong to the browser here, so the letter acts on its own, and four
   conditions keep that from being a nuisance: nothing held down, nothing being
   typed into, no panel up, because a panel has a keyboard of its own and two
   answers to give with it, and no context menu or pop-up list holding the
   keyboard, because a key pressed there is meant for the column in front.

   A context menu is left out. Its entries act on whatever was right clicked,
   and a key press has nothing under the pointer.

   So is every entry the menu is not showing. The one menu holds every
   application's entries and shows those of the application in front, and two
   applications use the same letter: every Quit is a q. */
addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.querySelector("nx-ask[data-open]")) return;

  const focused = document.activeElement;
  if (focused?.matches("input, textarea, select")
      || (focused instanceof HTMLElement && focused.isContentEditable)) return;
  if (focused?.closest("nx-menu[context], .popup-list")) return;

  const pressed = event.key.toLowerCase();
  const item = [...document.querySelectorAll(
    "nx-menu:not([context]) nx-menu-item[key]:not([hidden])")]
    .find((entry) => entry.getAttribute("key")?.toLowerCase() === pressed);
  if (!(item instanceof HTMLElement) || item.hasAttribute("disabled")) return;

  event.preventDefault();
  item.click();
});

/**
 * Puts the front window back in front and every other one behind it.
 *
 * This runs over all the windows rather than inside any one of them, because
 * being in front is a statement about all of them together: a window can only
 * make itself active by making the others inactive, and at a load none of them
 * has done that yet. Without it every title bar is drawn active, which is a
 * desk NeXTSTEP never showed.
 *
 * Without a remembered name the last open window in the markup takes it, which
 * is the one a reader would call the frontmost.
 */
function restoreFront() {
  const windows = [...document.querySelectorAll("nx-window")];
  for (const window_ of windows) window_.setAttribute("inactive", "");
  const remembered = recall("desk").front;
  const open = windows.filter((window_) => !window_.hidden);
  const front = open.find((window_) => window_.name === remembered) ?? open.at(-1);
  front?.raise();
}


/**
 * Whether this browser had never been on this desk when the page loaded.
 *
 * The desk writes down where every window stands, so a store with nothing in
 * it is somebody arriving for the first time. Asked once, at load, rather than
 * whenever somebody wants to know: restoring the front window is itself
 * something worth writing down, so by the time the page is up the answer has
 * already changed.
 *
 * Read rather than kept as a flag of its own, because a second thing to write
 * down is a second thing that can disagree with the first.
 */
const DESK_WAS_NEW = Object.keys(readState()).length === 0;

/** @returns {boolean} Whether this is that browser's first visit. */
function deskIsNew() {
  return DESK_WAS_NEW;
}

/**
 * Hands the desk itself the front, which is what a press on it means.
 *
 * Every window goes inactive and none is raised, so the main menu belongs to
 * the workspace again. The event carries an empty name for the same reason:
 * there is no window in front, and whoever draws the menu reads that as the
 * workspace's own.
 *
 * NeXTSTEP activates an application when one of its windows is clicked, and
 * the desk is the Workspace's own surface. Without this it is the one thing
 * here that cannot be brought forward, and the way back to its menu is to
 * close somebody else's window.
 *
 * On the way down rather than on the click, because that is when the original
 * reorders windows, and a press that begins on the desk is the desk's however
 * far it is dragged afterwards.
 */
addEventListener("pointerdown", (event) => {
  if (event.target instanceof Element
      && event.target.closest("nx-window, nx-menu, nx-dock, nx-floor, nx-ask")) return;
  for (const window_ of document.querySelectorAll("nx-window")) {
    window_.setAttribute("inactive", "");
  }
  remember("desk", { front: "" });
  document.dispatchEvent(new CustomEvent("nx-front", { detail: { name: "" } }));
});

/* --- pictures of things moving -------------------------------------------

   Two of them, and both are pictures rather than the things themselves: an
   icon on its way to the floor of the screen, and the way from a folder to
   the place its contents will appear. Neither is asked about by anything: a
   caller says where from and where to, and waits for it to land.

   Both put their picture against the viewport, and both take their two places
   on the desk, which is what deskRect answers in. A caller reaching for
   getBoundingClientRect here would hand over the one unit that does not
   work. */

/** How long an icon takes to reach its place on the floor. Brisk, because it
 *  is a thing moving rather than an effect: long enough to be followed by the
 *  eye and short enough that anybody waits for it. */
const FLIGHT_MS = 260;

/** The same inside one window, where the way is a fraction as long. A hundred
 *  pixels crossed at the speed of half a screen reads as hesitant, so a short
 *  way is given a short time. */
const NEAR_FLIGHT_MS = 130;

/** How many rectangles the way is drawn with, and over how long. Few and
 *  fast: what is wanted is a run of outlines standing on the screen for a
 *  moment, not a box growing. */
const ZOOM_RECTANGLES = 8;
const ZOOM_MS = 200;

/** @returns {boolean} Whether the reader has asked for less movement. */
function stillness() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Sends a picture of an icon from one place to another.
 * @param {string} icon - Which picture.
 * @param {DeskRect} from - Where it starts.
 * @param {DeskRect} to - Where it lands.
 * @param {number} [howLong] - How long it takes, in milliseconds. The default
 *   is the way across the screen; a way inside one window is shorter and is
 *   given NEAR_FLIGHT_MS.
 * @returns {Promise<void>} Settled when it has landed.
 *
 * A transform and nothing else, so this costs the compositor and not the
 * layout. Where the reader has asked for less movement there is no flight at
 * all: the tile is simply there, which is what they asked for.
 */
function fly(icon, from, to, howLong = FLIGHT_MS) {
  if (stillness()) return Promise.resolve();

  const ghost = document.createElement("i");
  ghost.className = "art flying";
  showArt(ghost, icon);
  ghost.style.left = to.left + "px";
  ghost.style.top = to.top + "px";
  ghost.style.width = to.width + "px";
  ghost.style.height = to.height + "px";
  document.body.append(ghost);

  const across = (from.left + from.width / 2) - (to.left + to.width / 2);
  const down = (from.top + from.height / 2) - (to.top + to.height / 2);
  const smaller = to.width ? Math.max(0.2, from.width / to.width) : 1;

  const flight = ghost.animate([
    { transform: `translate(${across}px, ${down}px) scale(${smaller})` },
    { transform: "translate(0, 0) scale(1)" },
  ], { duration: howLong, easing: "ease-out" });

  return flight.finished.then(() => {}, () => {}).finally(() => ghost.remove());
}



/**
 * Draws the way from one place to another, as a run of rectangles.
 * @param {DeskRect} from - Where it starts, which is the mark around an icon.
 * @param {DeskRect} to - Where it ends, which is the box about to hold what
 *   was in that folder.
 * @returns {Promise<void>} Settled when they have gone.
 *
 * Several, and none of them is rubbed out: each is drawn at its own size a
 * moment after the last, so what stands on the screen is a run of nested
 * outlines from the icon to the band, and they all go together at the end.
 * That is what makes it read as a wave rather than as one box growing.
 *
 * Outlines rather than filled rectangles, because filled ones would be a
 * black flash across half the window.
 */
function zoom(from, to) {
  if (stillness()) return Promise.resolve();

  /** @type {HTMLElement[]} */
  const drawn = [];
  /** @type {Animation | null} */
  let last = null;
  for (let step = 1; step <= ZOOM_RECTANGLES; step += 1) {
    const part = step / ZOOM_RECTANGLES;
    const box = document.createElement("div");
    box.className = "zooming";
    box.style.left = between(from.left, to.left, part) + "px";
    box.style.top = between(from.top, to.top, part) + "px";
    box.style.width = between(from.width, to.width, part) + "px";
    box.style.height = between(from.height, to.height, part) + "px";
    box.style.opacity = "0";
    document.body.append(box);
    drawn.push(box);

    /* Turned on rather than faded in: a rectangle is there or it is not. */
    last = box.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 1,
      delay: (step - 1) * (ZOOM_MS / ZOOM_RECTANGLES),
      fill: "forwards",
    });
  }

  return (last ? last.finished : Promise.resolve())
    .then(() => {}, () => {})
    .finally(() => drawn.forEach((box) => box.remove()));
}

/**
 * @param {number} start
 * @param {number} end
 * @param {number} part - Where between them, from zero to one.
 * @returns {number} Rounded, because a rectangle drawn on half a pixel is a
 *   gray line rather than a black one.
 */
function between(start, end, part) {
  return Math.round(start + (end - start) * part);
}
