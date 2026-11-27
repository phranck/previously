/**
 * nx-ask and the keys and the text it is answered with: a password comes back
 * as it was typed, every other answer trimmed, Return presses the acting button
 * only where the panel is not dangerous and never reaches a button as the
 * browser's own press, and Escape is the safe answer.
 *
 * happy-dom does not press a focused button for Return, so whether the browser
 * would is read off the key's event: a panel that takes Return calls
 * `preventDefault()`. `admin/browser/test_panels.py` presses the keys in a real
 * browser.
 *
 * Where typing goes while the panel asks for something typed is measured in
 * WebKit on 28 October 2026: a click on the panel's text moved the focus off
 * its field onto the body, and what was typed next went nowhere. That click is
 * the one somebody makes to bring the window forward after dropping an address
 * on it from another window.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { lay } from "./desk.js";

/** A panel's question, with a field to type into and both buttons. */
const QUESTION = { name: "Password", text: ["Type it."], confirm: "Use", cancel: "Cancel" };

/** What `stateOf()` answers for a promise that has not settled yet. */
const PENDING = "pending";

/** @returns {any} A panel on an empty desk. */
function panel() {
  return lay("<nx-ask></nx-ask>");
}

/** @returns {Promise<void>} Once a question that was asked stands. */
function opened() {
  return new Promise((resolve) => setTimeout(resolve));
}

/**
 * Presses a key where the keyboard is, as the browser hands it on.
 * @param {string} key - The key, as `KeyboardEvent.key` names it.
 * @param {object} [more] - More of the event, such as `isComposing`.
 * @returns {KeyboardEvent} The event, so a test can read whether it was taken.
 */
function press(key, more = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

/**
 * @param {Promise<unknown>} promise - An answer.
 * @returns {Promise<unknown>} What it settled with, or `PENDING` where it has
 *   not settled once everything already started has run.
 */
function stateOf(promise) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(PENDING)))]);
}

test("a password comes back as it was typed, spaces and all", async () => {
  for (const typed of ["  pass word  ", " leading", "trailing ", "        "]) {
    const shown = panel();
    const answer = shown.askFor({ ...QUESTION, secret: true, dangerous: false });
    await opened();
    shown.parts.entry.value = typed;
    shown.parts.acting.click();

    assert.equal(await answer, typed, JSON.stringify(typed));
  }
});

test("a password field left empty is no answer", async () => {
  const shown = panel();
  const answer = shown.askFor({ ...QUESTION, secret: true, dangerous: false });
  await opened();
  shown.parts.acting.click();

  assert.equal(await answer, null);
});

test("any other answer is trimmed, and one of spaces only is no answer", async () => {
  for (const [typed, expected] of [["  next5  ", "next5"], ["   ", null]]) {
    const shown = panel();
    const answer = shown.askFor({ ...QUESTION, dangerous: false });
    await opened();
    shown.parts.entry.value = typed;
    shown.parts.acting.click();

    assert.equal(await answer, expected, JSON.stringify(typed));
  }
});

test("Return in a dangerous panel presses nothing, on the field or on either button", async () => {
  const shown = panel();
  const answer = shown.askFor({ ...QUESTION, dangerous: true });
  await opened();

  for (const part of [shown.parts.entry, shown.parts.safe, shown.parts.acting]) {
    part.focus();
    assert.ok(press("Enter").defaultPrevented, part.className || part.dataset.answer);
    assert.ok(shown.hasAttribute("data-open"));
  }
  assert.equal(await stateOf(answer), PENDING);

  press("Escape");
  assert.equal(await answer, null);
});

test("Return in any other panel presses the acting button, and the browser presses nothing after it", async () => {
  const shown = panel();
  const first = shown.ask({ ...QUESTION, dangerous: false });
  const second = shown.ask({ ...QUESTION, dangerous: false });
  await opened();
  shown.parts.safe.focus();

  assert.ok(press("Enter").defaultPrevented);

  assert.equal(await first, true);
  await opened();
  assert.equal(await stateOf(second), PENDING);
  assert.ok(shown.hasAttribute("data-open"));
  press("Escape");
  assert.equal(await second, false);
});

test("Escape is the safe answer, given once, and leaves the next question standing", async () => {
  const shown = panel();
  const first = shown.ask({ ...QUESTION, dangerous: true });
  const second = shown.ask({ ...QUESTION, dangerous: true });
  await opened();

  press("Escape");

  assert.equal(await first, false);
  await opened();
  assert.equal(await stateOf(second), PENDING);
  press("Escape");
  assert.equal(await second, false);
});

/**
 * A panel on an empty desk beside a button that can hold the keyboard.
 * @returns {{shown: any, held: HTMLButtonElement}} The panel and the button.
 */
function panelBesideAButton() {
  lay('<main><button id="held">Held</button><nx-ask></nx-ask></main>');
  return {
    shown: document.querySelector("nx-ask"),
    held: /** @type {HTMLButtonElement} */ (document.getElementById("held")),
  };
}

test("a panel that closes gives the keyboard back to what held it", async () => {
  const { shown, held } = panelBesideAButton();
  held.focus();
  const answer = shown.ask({ ...QUESTION, dangerous: true });
  await opened();
  assert.ok(shown.contains(document.activeElement), "the panel did not take the keyboard");

  press("Escape");

  assert.equal(await answer, false);
  /* Compared rather than handed to `assert.equal`, whose message for two
     elements that differ would print the whole of happy-dom's document. */
  assert.ok(document.activeElement === held, "the keyboard did not go back to the button");
});

test("where nothing held the keyboard, or what held it is gone, it leaves the panel", async () => {
  for (const before of ["nothing", "gone"]) {
    const { shown, held } = panelBesideAButton();
    if (before === "gone") held.focus();
    else document.activeElement?.blur();
    const answer = shown.ask({ ...QUESTION, dangerous: false });
    await opened();
    if (before === "gone") held.remove();

    shown.parts.acting.click();

    assert.equal(await answer, true);
    assert.ok(!shown.contains(document.activeElement), before);
  }
});

test("Return while an input method is still composing answers nothing", async () => {
  const shown = panel();
  const answer = shown.askFor({ ...QUESTION, dangerous: false });
  await opened();
  shown.parts.entry.focus();

  assert.ok(!press("Enter", { isComposing: true }).defaultPrevented);

  assert.equal(await stateOf(answer), PENDING);
  assert.ok(shown.hasAttribute("data-open"));
  press("Escape");
  assert.equal(await answer, null);
});

/** @returns {Promise<any>} A panel on the desk, asking for a password once the
 *  question stands. */
async function asking(field = true) {
  const panel = /** @type {any} */ (lay("<nx-ask></nx-ask>"));
  const question = { name: "Password", text: ["Type it."], confirm: "Set", cancel: "Cancel" };
  if (field) panel.askFor({ ...question, secret: true });
  else panel.ask(question);
  await opened();
  return panel;
}

/** @returns {boolean} Whether the panel's field holds the focus. Compared
 *  here rather than handed to assert as two elements, because a failing
 *  assertion prints both, and printing an element of the desk prints the
 *  whole desk, which takes longer than any test may. */
function fieldHasTheFocus(panel) {
  return document.activeElement === panel.parts.entry;
}

/** @returns {MouseEvent} A mouse press on that element, as dispatched. */
function pressOn(element) {
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
}

test("the field has the focus the moment the panel asks", async () => {
  const panel = await asking();

  assert.equal(fieldHasTheFocus(panel), true);
});

test("a press on the panel's text leaves the focus in the field", async () => {
  const panel = await asking();

  const event = pressOn(panel.parts.lines);

  assert.equal(event.defaultPrevented, true);
  assert.equal(fieldHasTheFocus(panel), true);
});

test("a press on a button is the button's", async () => {
  const panel = await asking();

  assert.equal(pressOn(panel.parts.safe).defaultPrevented, false);
});

test("coming back to the window puts the focus back into the field", async () => {
  const panel = await asking();
  panel.parts.entry.blur();

  dispatchEvent(new Event("focus"));

  assert.equal(fieldHasTheFocus(panel), true);
});

test("a panel without a field keeps nothing", async () => {
  const panel = await asking(false);

  assert.equal(pressOn(panel.parts.lines).defaultPrevented, false);
});
