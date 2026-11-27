/**
 * nx-menu: one menu, whose entries change with the application in front.
 *
 * Every entry is in the markup and says which application it belongs to, and
 * the menu shows the ones of one owner. An entry the page has taken away
 * stays away whoever is in front.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { lay } from "./desk.js";

const MARKUP = `<nx-menu name="main" title="Workspace" x="0" y="0">
  <nx-menu-item opens="info" key="i">Info</nx-menu-item>
  <nx-menu-item away>About NeXTcube</nx-menu-item>
  <nx-menu-item for="viewer" key="o">Open</nx-menu-item>
  <nx-menu-item for="viewer" key="w">Close</nx-menu-item>
</nx-menu>`;

/** @returns {string[]} The words on the entries that are showing. */
function showing(menu) {
  return [...menu.querySelectorAll("nx-menu-item")]
    .filter((entry) => !entry.hidden)
    .map((entry) => entry.firstChild.nextSibling.textContent.trim());
}

test("it shows the entries of one owner and none of the others", () => {
  const menu = lay(MARKUP);

  menu.showFor("viewer", "File Viewer");

  assert.deepEqual(showing(menu), ["Open", "Close"]);
  assert.equal(menu.querySelector(":scope > .title").textContent, "File Viewer");
});

test("the workspace owns the entries that name no owner", () => {
  const menu = lay(MARKUP);

  menu.showFor("", "Workspace");

  assert.deepEqual(showing(menu), ["Info"]);
});

test("the foot of the menu is drawn on the last entry that shows", () => {
  const menu = lay(MARKUP);

  menu.showFor("", "Workspace");
  const marked = [...menu.querySelectorAll("nx-menu-item[last]")];

  assert.equal(marked.length, 1);
  assert.equal(marked[0].getAttribute("opens"), "info");
});

test("an entry with a letter is pressed by that letter", () => {
  const menu = lay(MARKUP);
  menu.showFor("", "Workspace");
  let pressed = 0;
  menu.querySelector('nx-menu-item[key="i"]').addEventListener("click", () => { pressed += 1; });

  dispatchEvent(new KeyboardEvent("keydown", { key: "i" }));

  assert.equal(pressed, 1);
});

test("a letter two applications share presses the entry of the one in front", () => {
  /* Every application's Quit carries the same letter, and the menu holds all
     of them. The first one in the markup belongs to Grab. */
  const menu = lay(`<nx-menu name="main" title="Workspace" x="0" y="0">
    <nx-menu-item for="grab" key="q">Quit</nx-menu-item>
    <nx-menu-item for="terminal" key="q">Quit</nx-menu-item>
  </nx-menu>`);
  menu.showFor("terminal", "Terminal");
  const pressed = [];
  for (const entry of menu.querySelectorAll("nx-menu-item")) {
    entry.addEventListener("click", () => pressed.push(entry.getAttribute("for")));
  }

  dispatchEvent(new KeyboardEvent("keydown", { key: "q" }));

  assert.deepEqual(pressed, ["terminal"]);
});

/* --- the keyboard ------------------------------------------------------- */

/** A menu with an entry greyed, one taken away and one of another owner, so
 *  the keyboard has three entries it may stand on: Info, Files and Log. */
const KEYS_MARKUP = `<nx-menu name="main" title="Workspace" x="0" y="0">
  <nx-menu-item opens="info">Info</nx-menu-item>
  <nx-menu-item disabled>Grayed</nx-menu-item>
  <nx-menu-item away>Away</nx-menu-item>
  <nx-menu-item>Files</nx-menu-item>
  <nx-menu-item>Log</nx-menu-item>
  <nx-menu-item for="viewer">Open</nx-menu-item>
</nx-menu>`;

/** A thing that is right clicked, its context menu with its middle entry
 *  greyed, and a field somewhere else on the desk. */
const CONTEXT_MARKUP = `<button id="thing">Thing</button>
<input id="elsewhere">
<nx-menu name="thing-menu" context title="Thing">
  <nx-menu-item>Open</nx-menu-item>
  <nx-menu-item disabled>Copy</nx-menu-item>
  <nx-menu-item>Delete</nx-menu-item>
</nx-menu>`;

/**
 * Presses a key where the keyboard is, as the browser hands it on.
 * @param {string} key - The key, as `KeyboardEvent.key` names it.
 * @param {EventTarget} [target] - What holds the keyboard, the focused
 *   element unless another is named.
 */
function press(key, target = document.activeElement) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** @returns {string} The words on an entry, after its picture. */
function words(entry) {
  return entry.firstChild.nextSibling.textContent.trim();
}

/** @returns {Element} The entry of `menu` whose words are `said`. */
function entry(menu, said) {
  return [...menu.querySelectorAll("nx-menu-item")].find((each) => words(each) === said);
}

/** @returns {Promise<void>} Once what the menu observes about its entries has
 *  been answered, which a MutationObserver does after the change. */
function settled() {
  return new Promise((resolve) => setTimeout(resolve));
}

test("the menu and its entries say what they are", () => {
  const menu = lay(KEYS_MARKUP);

  assert.equal(menu.getAttribute("role"), "menu");
  assert.equal(menu.getAttribute("aria-label"), "Workspace");
  assert.equal(entry(menu, "Info").getAttribute("role"), "menuitem");
  assert.equal(entry(menu, "Grayed").getAttribute("aria-disabled"), "true");
  assert.equal(entry(menu, "Info").getAttribute("aria-disabled"), "false");
});

test("an entry greyed later says so, and says so no longer once it is back", () => {
  const menu = lay(KEYS_MARKUP);
  const info = entry(menu, "Info");

  info.setAttribute("disabled", "");
  assert.equal(info.getAttribute("aria-disabled"), "true");
  info.removeAttribute("disabled");
  assert.equal(info.getAttribute("aria-disabled"), "false");
});

test("the menu is one stop for Tab, on its first entry the keyboard may stand on", async () => {
  const menu = lay(KEYS_MARKUP);
  menu.showFor("", "Workspace");
  await settled();

  const stops = [...menu.querySelectorAll("nx-menu-item")].filter((each) => each.tabIndex === 0);

  assert.deepEqual(stops.map(words), ["Info"]);
});

test("the arrows, Home and End move through the usable entries and round the ends", async () => {
  const menu = lay(KEYS_MARKUP);
  menu.showFor("", "Workspace");
  await settled();
  entry(menu, "Info").focus();

  const visited = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "Home", "End"]) {
    press(key);
    visited.push(words(document.activeElement));
  }

  assert.deepEqual(visited, ["Files", "Log", "Info", "Log", "Info", "Log"]);
});

test("the tab stop follows the keyboard", async () => {
  const menu = lay(KEYS_MARKUP);
  menu.showFor("", "Workspace");
  await settled();
  entry(menu, "Info").focus();

  press("ArrowDown");

  assert.equal(entry(menu, "Files").tabIndex, 0);
  assert.equal(entry(menu, "Info").tabIndex, -1);
});

test("Enter and Space press the entry that holds the keyboard", async () => {
  const menu = lay(KEYS_MARKUP);
  menu.showFor("", "Workspace");
  await settled();
  let pressed = 0;
  entry(menu, "Files").addEventListener("click", () => { pressed += 1; });
  entry(menu, "Files").focus();

  press("Enter");
  press(" ");

  assert.equal(pressed, 2);
});

test("an entry greyed or hidden while it holds the keyboard hands it on", async () => {
  const menu = lay(KEYS_MARKUP);
  menu.showFor("", "Workspace");
  await settled();
  const files = entry(menu, "Files");
  files.focus();

  files.setAttribute("disabled", "");
  await settled();
  assert.equal(words(document.activeElement), "Info");

  menu.showFor("viewer", "File Viewer");
  await settled();
  assert.equal(words(document.activeElement), "Open");
});

test("a context menu takes the keyboard when it comes up and Escape gives it back", () => {
  lay(CONTEXT_MARKUP);
  const thing = document.getElementById("thing");
  const menu = document.querySelector("nx-menu[context]");
  thing.focus();

  menu.openAt(10, 10);
  assert.equal(words(document.activeElement), "Open");
  press("ArrowDown");
  assert.equal(words(document.activeElement), "Delete");

  press("Escape");
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, thing);
});

test("Tab takes a context menu away and gives the keyboard back", () => {
  lay(CONTEXT_MARKUP);
  const thing = document.getElementById("thing");
  const menu = document.querySelector("nx-menu[context]");
  thing.focus();
  menu.openAt(10, 10);

  press("Tab");

  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, thing);
});

test("Enter on a context menu's entry presses it, and closing gives the keyboard back", () => {
  lay(CONTEXT_MARKUP);
  const thing = document.getElementById("thing");
  const menu = document.querySelector("nx-menu[context]");
  const pressed = [];
  entry(menu, "Delete").addEventListener("click", () => {
    pressed.push("Delete");
    menu.close();
  });
  thing.focus();
  menu.openAt(10, 10);

  press("End");
  press("Enter");

  assert.deepEqual(pressed, ["Delete"]);
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, thing);
});

test("the keyboard going elsewhere takes a context menu away and stays where it went", () => {
  lay(CONTEXT_MARKUP);
  const thing = document.getElementById("thing");
  const elsewhere = document.getElementById("elsewhere");
  const menu = document.querySelector("nx-menu[context]");
  thing.focus();
  menu.openAt(10, 10);

  elsewhere.focus();

  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, elsewhere);
});

test("a letter typed in a context menu presses nothing in the main menu", () => {
  lay(`${CONTEXT_MARKUP}
    <nx-menu name="main" title="Workspace" x="0" y="0">
      <nx-menu-item key="o">Open</nx-menu-item>
    </nx-menu>`);
  const main = document.querySelector("nx-menu:not([context])");
  main.showFor("", "Workspace");
  let pressed = 0;
  main.querySelector("nx-menu-item").addEventListener("click", () => { pressed += 1; });
  document.querySelector("nx-menu[context]").openAt(10, 10);

  press("o");

  assert.equal(pressed, 0);
});
