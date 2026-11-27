/**
 * Choosing among cells and rows: what each kind of group says to assistive
 * technology, one stop in the Tab order, Space and Enter choosing as a click
 * does, an item that is disabled never chosen, and the keyboard kept on an
 * item that is drawn again.
 *
 * happy-dom lays nothing out, so where the arrows go, which is by where the
 * items are drawn, is left to `admin/browser/test_choices.py`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { kit, lay } from "./desk.js";

/** @returns {Promise<void>} Once the group's observer has heard what changed. */
function heard() {
  return new Promise((resolve) => setTimeout(resolve));
}

/**
 * Lays a group of three cells and wires it.
 * @param {string} choosing - One of the kit's `Choosing`.
 * @param {string} [kind] - The class of its items, `choice` or `option`.
 * @returns {{group: HTMLElement, items: HTMLElement[], clicked: string[]}} The
 *   group, its items, and the value of every item clicked from now on.
 */
function groupOf(choosing, kind = "choice") {
  const group = lay(`<div choosing="${choosing}">
    <div class="${kind}" value="a" chosen>A</div>
    <div class="${kind}" value="b">B</div>
    <div class="${kind}" value="c" disabled>C</div>
  </div>`);
  kit.wireTheChoices(document.body);
  const clicked = [];
  group.addEventListener("click", (event) => clicked.push(event.target.getAttribute("value")));
  return { group, items: [...group.children], clicked };
}

/**
 * Presses a key on an item, as the browser hands it on.
 * @param {HTMLElement} item - Where the keyboard is.
 * @param {string} key - The key, as `KeyboardEvent.key` names it.
 * @returns {KeyboardEvent} The event, so a test can read whether it was taken.
 */
function press(item, key) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  item.dispatchEvent(event);
  return event;
}

test("each kind of group names its role, its items' role and the state chosen stands for", () => {
  const expected = [
    ["each", "group", "button", "aria-pressed"],
    ["one-of", "radiogroup", "radio", "aria-checked"],
    ["page", "tablist", "tab", "aria-selected"],
    ["row", "listbox", "option", "aria-selected"],
  ];
  for (const [choosing, groupRole, itemRole, state] of expected) {
    const { group, items } = groupOf(choosing);
    assert.equal(group.getAttribute("role"), groupRole, choosing);
    assert.deepEqual(items.map((item) => item.getAttribute("role")),
                     [itemRole, itemRole, itemRole], choosing);
    assert.deepEqual(items.map((item) => item.getAttribute(state)), ["true", "false", "false"], choosing);
    assert.equal(items[2].getAttribute("aria-disabled"), "true", choosing);
  }
});

test("a group of cells that act names them buttons and gives them no state", () => {
  const { group, items } = groupOf("press");

  assert.equal(group.getAttribute("role"), "group");
  for (const item of items) {
    assert.equal(item.getAttribute("role"), "button");
    assert.ok(!item.hasAttribute("aria-pressed") && !item.hasAttribute("aria-checked"));
  }
});

test("the state follows chosen as whoever draws the cells moves it", async () => {
  const { items } = groupOf("one-of");

  items[0].removeAttribute("chosen");
  items[1].setAttribute("chosen", "");
  await heard();

  assert.deepEqual(items.map((item) => item.getAttribute("aria-checked")), ["false", "true", "false"]);
});

test("the group is one stop in the Tab order, on the chosen item", () => {
  const { items } = groupOf("one-of");

  assert.deepEqual(items.map((item) => item.tabIndex), [0, -1, -1]);
});

test("Space and Enter choose by clicking, and a disabled item is never chosen", () => {
  const { items, clicked } = groupOf("row", "option");

  assert.ok(press(items[1], " ").defaultPrevented);
  assert.ok(press(items[0], "Enter").defaultPrevented);
  press(items[2], " ");
  press(items[2], "Enter");

  assert.deepEqual(clicked, ["b", "a"]);
});

test("an item drawn again keeps the keyboard where it carries the value of the one that held it", async () => {
  const { group, items } = groupOf("page");
  items[1].focus();
  await heard();

  const again = items.map((item) => {
    const copy = /** @type {HTMLElement} */ (item.cloneNode(true));
    copy.textContent = item.textContent + " again";
    return copy;
  });
  group.replaceChildren(...again);
  await heard();

  /* Compared rather than handed to `assert.equal`, whose message for two
     elements that differ would print the whole of happy-dom's document. */
  assert.ok(document.activeElement === again[1], "the keyboard left the cell it was on");
  assert.equal(again[1].getAttribute("role"), "tab");
});

test("a group is wired once, however often it is asked", () => {
  const { group, clicked } = groupOf("each");
  kit.wireTheChoices(document.body);
  kit.chooseAmong(group, "each");

  press(group.children[1], " ");

  assert.deepEqual(clicked, ["b"]);
});
