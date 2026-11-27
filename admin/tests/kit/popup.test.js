/**
 * nx-popup: a button labeled with what is chosen, and the list that comes up
 * while it is held.
 *
 * happy-dom lays nothing out, so where the pointer is let go is said by
 * standing in for `elementFromPoint`, which is what the element asks.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { lay } from "./desk.js";

const VERSIONS = [
  { value: "1.3.1", label: "1.3.1" },
  { value: "1.3.0", label: "1.3.0" },
  { value: "1.2.6", label: "1.2.6" },
];

/** @returns {any} A pop-up on the desk, offering the three versions. */
function popup(value) {
  const element = /** @type {any} */ (lay("<nx-popup></nx-popup>"));
  element.offer(VERSIONS, value);
  return element;
}

/**
 * Holds the button down and lets go over an item.
 * @param {any} element - The pop-up.
 * @param {string|null} over - The value of the item let go over, or null for
 *   letting go somewhere else.
 * @returns {string[]} What `nx-pick` carried, each time it was raised.
 */
function holdAndLetGo(element, over) {
  const picked = [];
  element.addEventListener("nx-pick", (event) => picked.push(event.detail.value));
  element.button.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));

  const item = over === null ? null
    : document.querySelector(`.popup-list nx-menu-item[data-value="${over}"]`);
  const asked = document.elementFromPoint;
  document.elementFromPoint = () => item;
  try {
    dispatchEvent(new PointerEvent("pointerup", { button: 0 }));
  } finally {
    document.elementFromPoint = asked;
  }
  return picked;
}

test("the button says what is chosen", () => {
  assert.equal(popup("1.3.0").label.textContent, "1.3.0");
});

test("a value that is not offered leaves the first chosen", () => {
  assert.equal(popup("9.9.9").value, "1.3.1");
});

test("holding the button brings up every choice, with the chosen one lit", () => {
  const element = popup("1.3.0");

  element.button.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
  const items = [...document.querySelectorAll(".popup-list nx-menu-item")];

  assert.deepEqual(items.map((item) => item.textContent), ["1.3.1", "1.3.0", "1.2.6"]);
  assert.deepEqual(items.map((item) => item.hasAttribute("lit")), [false, true, false]);
  dispatchEvent(new PointerEvent("pointerup", { button: 0 }));
});

test("letting go over another choice picks it, once", () => {
  const element = popup("1.3.1");

  const picked = holdAndLetGo(element, "1.2.6");

  assert.deepEqual(picked, ["1.2.6"]);
  assert.equal(element.value, "1.2.6");
  assert.equal(element.label.textContent, "1.2.6");
});

test("letting go over the chosen one or anywhere else changes nothing", () => {
  const element = popup("1.3.1");

  assert.deepEqual(holdAndLetGo(element, "1.3.1"), []);
  assert.deepEqual(holdAndLetGo(element, null), []);
  assert.equal(element.value, "1.3.1");
});

test("the list goes when the button is let go", () => {
  holdAndLetGo(popup("1.3.1"), null);

  assert.equal(document.querySelector(".popup-list"), null);
});

test("with nothing to choose between the button does nothing", () => {
  const element = /** @type {any} */ (lay("<nx-popup></nx-popup>"));
  element.offer([{ value: "1.3.1", label: "1.3.1" }]);

  element.button.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));

  assert.equal(element.button.disabled, true);
  assert.equal(document.querySelector(".popup-list"), null);
});

/* --- the keyboard ------------------------------------------------------- */

/**
 * Presses a key where the keyboard is, as the browser hands it on.
 * @param {string} key - The key, as `KeyboardEvent.key` names it.
 */
function press(key) {
  document.activeElement.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/**
 * Opens the list from the keyboard: the button holds it and is pressed, which
 * a browser reports as a click with no count of pointer presses, for Enter and
 * Space alike.
 * @param {any} element - The pop-up.
 * @returns {string[]} What `nx-pick` carries from now on, each time it is raised.
 */
function openWithKeys(element) {
  const picked = [];
  element.addEventListener("nx-pick", (event) => picked.push(event.detail.value));
  element.button.focus();
  element.button.click();
  return picked;
}

/** @returns {string | undefined} The value of the choice holding the keyboard. */
function focusedChoice() {
  return document.activeElement?.dataset?.value;
}

test("the button says it brings up a list, and whether the list is up", () => {
  const element = popup("1.3.0");
  assert.equal(element.button.getAttribute("aria-haspopup"), "listbox");
  assert.equal(element.button.getAttribute("aria-expanded"), "false");

  openWithKeys(element);

  assert.equal(element.button.getAttribute("aria-expanded"), "true");
  press("Escape");
});

test("pressing the button brings the list up with the chosen one holding the keyboard", () => {
  const element = popup("1.3.0");

  openWithKeys(element);
  const list = document.querySelector(".popup-list");
  const options = [...list.querySelectorAll("nx-menu-item")];

  assert.equal(list.getAttribute("role"), "listbox");
  assert.deepEqual(options.map((option) => option.getAttribute("role")), ["option", "option", "option"]);
  assert.deepEqual(options.map((option) => option.getAttribute("aria-selected")),
    ["false", "true", "false"]);
  assert.equal(focusedChoice(), "1.3.0");
  press("Escape");
});

test("an arrow on the button brings the list up as well", () => {
  const element = popup("1.3.1");
  element.button.focus();

  press("ArrowDown");

  assert.notEqual(document.querySelector(".popup-list"), null);
  assert.equal(focusedChoice(), "1.3.1");
  press("Escape");
});

test("the arrows move through the choices, lighting the one the keyboard is on", () => {
  const element = popup("1.3.1");
  openWithKeys(element);

  const visited = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "End", "Home"]) {
    press(key);
    visited.push(focusedChoice());
  }
  const lit = [...document.querySelectorAll(".popup-list nx-menu-item[lit]")];

  assert.deepEqual(visited, ["1.3.0", "1.2.6", "1.3.1", "1.2.6", "1.2.6", "1.3.1"]);
  assert.deepEqual(lit.map((item) => item.dataset.value), ["1.3.1"]);
  press("Escape");
});

test("Enter picks the choice, once, and gives the keyboard back to the button", () => {
  const element = popup("1.3.1");
  const picked = openWithKeys(element);

  press("End");
  press("Enter");

  assert.deepEqual(picked, ["1.2.6"]);
  assert.equal(element.value, "1.2.6");
  assert.equal(element.label.textContent, "1.2.6");
  assert.equal(document.querySelector(".popup-list"), null);
  assert.equal(document.activeElement, element.button);
  assert.equal(element.button.getAttribute("aria-expanded"), "false");
});

test("Space picks as Enter does", () => {
  const element = popup("1.3.1");
  const picked = openWithKeys(element);

  press("ArrowDown");
  press(" ");

  assert.deepEqual(picked, ["1.3.0"]);
});

test("Escape and Tab take the list away, change nothing and give the keyboard back", () => {
  for (const key of ["Escape", "Tab"]) {
    const element = popup("1.3.1");
    const picked = openWithKeys(element);

    press("ArrowDown");
    press(key);

    assert.deepEqual(picked, [], key);
    assert.equal(element.value, "1.3.1", key);
    assert.equal(document.querySelector(".popup-list"), null, key);
    assert.equal(document.activeElement, element.button, key);
  }
});

test("picking the chosen one with the keyboard changes nothing", () => {
  const element = popup("1.3.1");
  const picked = openWithKeys(element);

  press("Enter");

  assert.deepEqual(picked, []);
  assert.equal(document.querySelector(".popup-list"), null);
});

test("a list the keyboard brought up takes a click on a choice as well", () => {
  const element = popup("1.3.1");
  const picked = openWithKeys(element);

  document.querySelector('.popup-list nx-menu-item[data-value="1.2.6"]').click();

  assert.deepEqual(picked, ["1.2.6"]);
  assert.equal(document.querySelector(".popup-list"), null);
});

test("the keyboard going elsewhere takes the list away and stays where it went", () => {
  lay("<nx-popup></nx-popup><input id=\"elsewhere\">");
  const element = /** @type {any} */ (document.querySelector("nx-popup"));
  element.offer(VERSIONS, "1.3.1");
  const picked = openWithKeys(element);
  const elsewhere = document.getElementById("elsewhere");

  elsewhere.focus();

  assert.deepEqual(picked, []);
  assert.equal(document.querySelector(".popup-list"), null);
  assert.equal(document.activeElement, elsewhere);
});

test("with nothing to choose between the keyboard brings nothing up", () => {
  const element = /** @type {any} */ (lay("<nx-popup></nx-popup>"));
  element.offer([{ value: "1.3.1", label: "1.3.1" }]);
  element.button.focus();

  element.button.click();
  press("ArrowDown");

  assert.equal(document.querySelector(".popup-list"), null);
});
