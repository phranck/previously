/**
 * nx-shelf and nx-thing with the keyboard: a shelf is one stop for Tab, the
 * arrows follow the things as they are laid out at the moment the key is
 * pressed, Space does what one click does and Enter what a double click does,
 * and a thing that is grayed is passed by.
 *
 * happy-dom lays nothing out, so every thing is given the place a browser
 * would put it at, in rows that wrap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { lay, measure } from "./desk.js";

/** Five things, the second grayed, on a shelf of the kind the File Viewer
 *  shows a folder's contents on. */
const MARKUP = `<nx-shelf>
  <nx-thing icon="folder" label="One" value="/One"></nx-thing>
  <nx-thing icon="folder" label="Two" value="/Two" disabled></nx-thing>
  <nx-thing icon="folder" label="Three" value="/Three"></nx-thing>
  <nx-thing icon="folder" label="Four" value="/Four"></nx-thing>
  <nx-thing icon="folder" label="Five" value="/Five"></nx-thing>
</nx-shelf>`;

/** How wide one thing is drawn, which is the step from one column to the
 *  next: `--tile` in base.css. */
const TILE_WIDTH = 128;

/** How tall one thing is drawn, with a name on one line. */
const TILE_HEIGHT = 86;

/** The step from one row to the next: a thing and the gap under it. */
const ROW_STEP = 100;

/** Where the first thing starts, which is the shelf's padding. */
const SHELF_PAD = 8;

/** Which button a right click is, as `MouseEvent.button` numbers it. */
const RIGHT_BUTTON = 2;

/**
 * Lays the things out in rows of so many, the way the grid of a shelf that
 * wide wraps them, in the order they are in the markup.
 * @param {Element} shelf - The shelf.
 * @param {number} columns - How many fit across it.
 * @param {() => number} [scrolledBy] - How far the shelf has scrolled down,
 *   which moves every thing up by as much. Nothing, by default.
 */
function wrapInto(shelf, columns, scrolledBy = () => 0) {
  for (const [index, thing] of [...shelf.querySelectorAll("nx-thing")].entries()) {
    const left = SHELF_PAD + (index % columns) * TILE_WIDTH;
    const top = SHELF_PAD + Math.floor(index / columns) * ROW_STEP;
    measure(thing, {
      getBoundingClientRect: () =>
        ({ left, top: top - scrolledBy(), width: TILE_WIDTH, height: TILE_HEIGHT }),
    });
  }
}

/** @returns {Element} The thing whose name is `label`. */
function thing(label) {
  return document.querySelector(`nx-thing[label="${label}"]`);
}

/** @returns {string | null} The name of the thing that holds the keyboard. */
function focused() {
  return document.activeElement?.getAttribute("label") ?? null;
}

/**
 * Presses a key where the keyboard is, as the browser hands it on.
 * @param {string} key - The key, as `KeyboardEvent.key` names it.
 * @param {KeyboardEventInit} [held] - The keys held with it, such as
 *   `{ shiftKey: true }`. None, by default.
 * @returns {KeyboardEvent} The event, so a test can read whether it was taken.
 */
function press(key, held = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...held });
  document.activeElement.dispatchEvent(event);
  return event;
}

/** @returns {Promise<void>} Once what the shelf observes about its things has
 *  been answered, which a MutationObserver does after the change. */
function settled() {
  return new Promise((resolve) => setTimeout(resolve));
}

test("a shelf and its things say what they are", () => {
  const shelf = lay(MARKUP);

  assert.equal(shelf.getAttribute("role"), "listbox");
  assert.equal(thing("One").getAttribute("role"), "option");
  assert.equal(thing("One").getAttribute("aria-selected"), "false");
  assert.equal(thing("Two").getAttribute("aria-disabled"), "true");
  assert.equal(thing("One").getAttribute("aria-disabled"), "false");

  shelf.choose(thing("Three"));
  assert.equal(thing("Three").getAttribute("aria-selected"), "true");
});

test("a shelf is one stop for Tab, on its chosen thing or else its first usable one", async () => {
  let shelf = lay(MARKUP);
  await settled();
  const stops = () => [...shelf.querySelectorAll("nx-thing")]
    .filter((each) => each.tabIndex === 0).map((each) => each.getAttribute("label"));

  assert.deepEqual(stops(), ["One"]);

  shelf = lay(MARKUP.replace('label="Four"', 'label="Four" chosen'));
  await settled();
  assert.deepEqual(stops(), ["Four"]);
});

test("the arrows go to the nearest thing that way, as the shelf is laid out", async () => {
  const shelf = lay(MARKUP);
  wrapInto(shelf, 3);
  await settled();
  thing("One").focus();

  const visited = [];
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
    assert.ok(press(key).defaultPrevented, key);
    visited.push(focused());
  }

  /* Two is grayed, so Right passes it by. Down from Three goes to the thing
     nearest it in the row below, and Up from Four to the one above it. */
  assert.deepEqual(visited, ["Three", "Five", "Four", "One"]);
});

test("an arrow with nothing that way is left to the browser", async () => {
  const shelf = lay(MARKUP);
  wrapInto(shelf, 3);
  await settled();

  thing("Three").focus();
  assert.ok(!press("ArrowRight").defaultPrevented, "Right at the end of a row was taken");
  assert.equal(focused(), "Three");

  thing("One").focus();
  assert.ok(!press("ArrowUp").defaultPrevented, "Up in the first row was taken");
  thing("Four").focus();
  assert.ok(!press("ArrowDown").defaultPrevented, "Down in the last row was taken");
  assert.equal(focused(), "Four");
});

test("when the shelf wraps differently, the arrows follow the new rows", async () => {
  const shelf = lay(MARKUP);
  wrapInto(shelf, 3);
  await settled();
  thing("One").focus();
  press("ArrowDown");
  assert.equal(focused(), "Four");

  /* The window was made narrower, and two things fit across it now. */
  wrapInto(shelf, 2);
  thing("One").focus();
  press("ArrowDown");
  assert.equal(focused(), "Three");
  press("ArrowRight");
  assert.equal(focused(), "Four");
  assert.ok(!press("ArrowRight").defaultPrevented, "Four is at the end of its row now");
});

test("Home and End go to the first and the last thing the keyboard may stand on", async () => {
  const shelf = lay(MARKUP.replace('label="Five" value="/Five"', 'label="Five" value="/Five" disabled'));
  wrapInto(shelf, 3);
  await settled();
  thing("Three").focus();

  press("End");
  assert.equal(focused(), "Four");
  press("Home");
  assert.equal(focused(), "One");
});

test("Space chooses as one click does, and Enter opens as a double click does", async () => {
  const shelf = lay(MARKUP);
  await settled();
  const chosen = [];
  shelf.addEventListener("nx-choose", (event) => chosen.push(event.detail.value));
  thing("Three").focus();

  assert.ok(press(" ").defaultPrevented, "Space scrolled the shelf as well");
  assert.ok(thing("Three").hasAttribute("chosen"));
  assert.equal(thing("Three").getAttribute("aria-selected"), "true");
  assert.deepEqual(chosen, []);

  assert.ok(press("Enter").defaultPrevented);
  assert.deepEqual(chosen, ["/Three"]);
});

test("the tab stop follows the keyboard", async () => {
  const shelf = lay(MARKUP);
  wrapInto(shelf, 3);
  await settled();
  thing("One").focus();

  press("ArrowRight");

  assert.equal(thing("Three").tabIndex, 0);
  assert.equal(thing("One").tabIndex, -1);
});

test("a thing grayed while it holds the keyboard hands it on", async () => {
  const shelf = lay(MARKUP);
  await settled();
  thing("Three").focus();

  thing("Three").setAttribute("disabled", "");
  await settled();

  assert.equal(focused(), "One");
  assert.deepEqual([...shelf.querySelectorAll("nx-thing")]
    .filter((each) => each.tabIndex === 0).map((each) => each.getAttribute("label")), ["One"]);
});

test("the thing the keyboard reaches is scrolled whole into its scroller, and nothing else is", async () => {
  lay(`<nx-scroller>${MARKUP}</nx-scroller>`);
  const shelf = document.querySelector("nx-shelf");
  let scrolled = 0;
  wrapInto(shelf, 3, () => scrolled);
  /* A view that shows a row and a half. The second row ends at 194 and the
     shelf's padding at 202, which is 52 and a half past it, at the fraction
     a desk drawn larger rounds to. */
  const shownHeight = 149.5;
  measure(shelf, {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: shownHeight }),
    clientHeight: shownHeight, clientWidth: 400,
  });
  Object.defineProperty(shelf, "scrollTop", {
    get: () => scrolled, set: (value) => { scrolled = value; }, configurable: true,
  });
  const desk = document.documentElement.scrollTop;
  await settled();
  thing("One").focus();

  press("End");

  /* With the padding under the last row, and rounded up, because a browser
     drops the fraction of a scroll offset and the thing's foot would stay a
     pixel outside the view. */
  assert.equal(scrolled, Math.ceil(SHELF_PAD + ROW_STEP + TILE_HEIGHT + SHELF_PAD - shownHeight));
  assert.equal(document.documentElement.scrollTop, desk);

  /* Home brings the first row back to where it stood before, padding and
     all. */
  press("Home");
  assert.equal(scrolled, 0);
});

test("Escape and the keys a shelf has no use for are left alone", async () => {
  lay(MARKUP);
  await settled();
  thing("One").focus();

  for (const key of ["Escape", "Tab", "a"]) {
    assert.ok(!press(key).defaultPrevented, key);
    assert.equal(focused(), "One", key);
  }
});

test("the context menu key and Shift with F10 do what a right click on the thing's middle does", async () => {
  const shelf = lay(MARKUP);
  wrapInto(shelf, 3);
  await settled();
  const asked = [];
  shelf.addEventListener("contextmenu", (event) => asked.push(
    { on: event.target.getAttribute("label"), x: event.clientX, y: event.clientY, button: event.button }));
  thing("Three").focus();

  assert.ok(press("ContextMenu").defaultPrevented, "the context menu key was left to the browser");
  assert.ok(press("F10", { shiftKey: true }).defaultPrevented, "Shift with F10 was left to the browser");
  assert.ok(!press("F10").defaultPrevented, "F10 alone was taken");

  /* Three is the third thing of the first row. */
  const middle = { x: SHELF_PAD + 2 * TILE_WIDTH + TILE_WIDTH / 2, y: SHELF_PAD + TILE_HEIGHT / 2 };
  const rightClick = { on: "Three", ...middle, button: RIGHT_BUTTON };
  assert.deepEqual(asked, [rightClick, rightClick]);
  assert.equal(focused(), "Three");
});
