/**
 * nx-viewer with the keyboard: the shelf, the path and the contents are one
 * stop for Tab each, and each answers the keys as the pointer is answered
 * there. One click on the shelf is an act, so Space is one there too, and a
 * step of the path is gone back to with Space as with one click.
 *
 * What the viewer shows is drawn anew whenever somebody goes somewhere, and
 * the keyboard stays in the band it was in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { lay } from "./desk.js";

/** A place three steps deep, with one thing kept on the shelf and three in
 *  the contents. */
const VIEW = {
  keeps: [{ label: "Kept", icon: "folder", value: "/Kept" }],
  path: [
    { label: "Previously", icon: "home", value: "/" },
    { label: "Machines", icon: "folder", value: "/Machines" },
    { label: "Cubes", icon: "folder", value: "/Machines/Cubes" },
  ],
  contents: [
    { label: "Turbo", icon: "cube", value: "/Machines/Cubes/Turbo" },
    { label: "Color", icon: "cube", value: "/Machines/Cubes/Color" },
    { label: "Plain", icon: "cube", value: "/Machines/Cubes/Plain" },
  ],
};

/** @returns {Element} The viewer, showing `VIEW`. */
function viewer() {
  const shown = lay("<nx-viewer></nx-viewer>");
  shown.show(VIEW);
  return shown;
}

/** @returns {Element} The thing in `band` whose name is `label`. */
function thing(band, label) {
  return band.querySelector(`nx-thing[label="${label}"]`);
}

/** @returns {string | null} The name of the thing that holds the keyboard. */
function focused() {
  return document.activeElement?.getAttribute("label") ?? null;
}

/**
 * Presses a key where the keyboard is, as the browser hands it on.
 * @param {string} key - The key, as `KeyboardEvent.key` names it.
 * @returns {KeyboardEvent} The event, so a test can read whether it was taken.
 */
function press(key) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  document.activeElement.dispatchEvent(event);
  return event;
}

/** @returns {Promise<void>} Once what the bands observe about their things
 *  has been answered, which a MutationObserver does after the change. */
function settled() {
  return new Promise((resolve) => setTimeout(resolve));
}

/** @returns {Array<object>} Every `name` event raised from now on. */
function heard(name) {
  const caught = [];
  document.addEventListener(name, (event) => caught.push(event.detail));
  return caught;
}

test("the shelf, the path and the contents are one stop for Tab each", async () => {
  const shown = viewer();
  await settled();

  const stops = [...shown.querySelectorAll("nx-thing")].filter((each) => each.tabIndex === 0);

  assert.deepEqual(stops.map((each) => each.getAttribute("label")), ["Kept", "Cubes", "Turbo"]);
  assert.equal(shown.path.getAttribute("role"), "listbox");
  assert.equal(shown.path.getAttribute("aria-orientation"), "horizontal");
});

test("Space on a thing kept on the shelf visits it, as one click does", async () => {
  const shown = viewer();
  await settled();
  const visits = heard("nx-visit");
  thing(shown.keep, "Kept").focus();

  assert.ok(press(" ").defaultPrevented);

  assert.deepEqual(visits, [{ value: "/Kept" }]);
});

test("Left and Right walk the path, and Space goes back to a step", async () => {
  const shown = viewer();
  await settled();
  const steps = heard("nx-path");
  thing(shown.path, "Cubes").focus();

  assert.ok(press("ArrowLeft").defaultPrevented);
  assert.equal(focused(), "Machines");
  press(" ");
  assert.deepEqual(steps, [{ index: 1, value: "/Machines" }]);

  press("ArrowRight");
  assert.equal(focused(), "Cubes");
  /* The path is one row and does not wrap around, so the last step has
     nothing to its right, and Up and Down are the band's to scroll with. */
  for (const key of ["ArrowRight", "ArrowUp", "ArrowDown"]) {
    assert.ok(!press(key).defaultPrevented, key);
    assert.equal(focused(), "Cubes", key);
  }
  press("Home");
  assert.equal(focused(), "Previously");
});

test("contents shown anew keep the keyboard, on the same thing where it is still there", async () => {
  const shown = viewer();
  await settled();
  thing(shown.contents, "Color").focus();

  shown.show({ ...VIEW, contents: VIEW.contents.slice(1) });
  await settled();
  assert.equal(focused(), "Color");
  assert.ok(shown.contents.contains(document.activeElement));

  shown.show({ ...VIEW, contents: [{ label: "Other", icon: "cube", value: "/Other" }] });
  await settled();
  assert.equal(focused(), "Other");
});

test("a path drawn anew keeps the keyboard on where you are", async () => {
  const shown = viewer();
  await settled();
  thing(shown.path, "Machines").focus();

  shown.show({ ...VIEW, path: VIEW.path.slice(0, 2), contents: [] });
  await settled();

  assert.equal(focused(), "Machines");
  assert.ok(shown.path.contains(document.activeElement));
});

test("each band is named as its attribute says, before the viewer is built and after", () => {
  const shown = lay('<nx-viewer shelf-label="Shelf" path-label="Path"></nx-viewer>');

  assert.equal(shown.keep.getAttribute("aria-label"), "Shelf");
  assert.equal(shown.path.getAttribute("aria-label"), "Path");
  assert.equal(shown.contents.hasAttribute("aria-label"), false);

  shown.setAttribute("contents-label", "Contents");
  shown.setAttribute("shelf-label", "Ablage");
  shown.removeAttribute("path-label");

  assert.equal(shown.contents.getAttribute("aria-label"), "Contents");
  assert.equal(shown.keep.getAttribute("aria-label"), "Ablage");
  assert.equal(shown.path.hasAttribute("aria-label"), false);
});

test("contents shown anew while the keyboard is elsewhere leave it there", async () => {
  const shown = viewer();
  await settled();
  thing(shown.keep, "Kept").focus();

  shown.show({ ...VIEW, contents: VIEW.contents.slice(1) });
  await settled();

  assert.equal(focused(), "Kept");
});
