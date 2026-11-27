/**
 * The context menu of a thing in the File Viewer, asked for from the keyboard
 * with the context menu key, or Shift with F10, on the thing the keyboard is
 * on. It offers what carrying the thing does: every thing goes onto the
 * shelf, an application into the dock, and a picture has a menu of its own
 * with the shelf in it.
 *
 * The page is laid and wired once, as it is in a browser, and each test
 * moves the viewer to the folder it needs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never } from "./page.js";

const EDITOR = {
  name: "Config Editor.app", label: "app.config-editor", icon: "defaultAppIcon",
  path: "/Apps/Config Editor.app", kind: "application", opens: "editor",
};
const TERMINAL = {
  name: "Terminal.app", label: "app.terminal", icon: "Terminal",
  path: "/Apps/Terminal.app", kind: "application", opens: "terminal",
};
const PICTURE = {
  name: "Grab 1.tiff", icon: "TIFF", path: "/Pictures/Grab 1.tiff", kind: "picture",
  bytes: 1, changed: "2026-11-17T00:00:00+00:00",
};

/** The tree as GET /api/files answers it: Apps with the two applications
 *  above, and Pictures with the one picture. */
const TREE = {
  name: "Previously", icon: "home", path: "/", kind: "folder", writable: true,
  entries: [
    { name: "Apps", icon: "folder", path: "/Apps", kind: "folder", writable: false,
      entries: [EDITOR, TERMINAL] },
    { name: "Pictures", icon: "folder", path: "/Pictures", kind: "folder", writable: true,
      entries: [PICTURE] },
  ],
};

/** Where the page keeps the folder the viewer shows. */
const PLACE_KEY = "previously:place";

/** Where the page keeps what lies on the viewer's shelf. */
const KEPT_KEY = "previously:kept";

/** The context menu key, as `KeyboardEvent` takes it. */
const CONTEXT_MENU = { key: "ContextMenu" };

/** Shift with F10, which is how a keyboard without that key asks. */
const SHIFT_F10 = { key: "F10", shiftKey: true };

answering((route) => (route.startsWith("/api/files")
  ? Promise.resolve(json(TREE)) : never()));

layThePage();
const { heardCapabilities } = await import("../../interface/app/capabilities.js");
const { drawMachines, watchWhatIsOffered } = await import("../../interface/app/viewer.js");
const { watchTheApplications } = await import("../../interface/app/dock.js");
const { wireMachines } = await import("../../interface/app/machines.js");
watchTheApplications();
watchWhatIsOffered();
wireMachines();

/* A backend with a terminal, as the Python service is, so the Terminal is an
   application the tree offers. */
heardCapabilities({ capabilities: { terminal: true, setup: ["install", "update", "remove", "fetch", "forget"] } });

/**
 * Has the viewer show a folder, as a reload that finds it kept does.
 * @param {string} folder - Its path.
 */
async function standIn(folder) {
  localStorage.setItem(PLACE_KEY, JSON.stringify(folder));
  await drawMachines();
}

/** @returns {HTMLElement} The thing in the viewer's contents for a path. */
function thingFor(path) {
  return document.querySelector(`#file-viewer .contents nx-thing[value="${path}"]`);
}

/** @returns {HTMLElement} The context menu of that name. */
function menu(name) {
  return document.querySelector(`nx-menu[name="${name}"]`);
}

/** @returns {HTMLElement} One entry of a context menu, by its name. */
function entry(menuName, name) {
  return menu(menuName).querySelector(`nx-menu-item[name="${name}"]`);
}

/**
 * Puts the keyboard on a thing and presses a key there.
 * @param {HTMLElement} thing - The thing.
 * @param {KeyboardEventInit} key - The key, with whatever is held with it.
 */
function pressOn(thing, key) {
  thing.focus();
  thing.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...key }));
}

/** @returns {string[]} What this browser keeps on the viewer's shelf. */
function kept() {
  return JSON.parse(localStorage.getItem(KEPT_KEY) ?? "[]");
}

test("the context menu key on an application offers the dock, and the entry puts it on the first free slot", async () => {
  await standIn("/Apps");
  const dock = document.getElementById("dock");
  const terminal = thingFor(TERMINAL.path);
  const free = dock.firstFreeSlot;

  pressOn(terminal, CONTEXT_MENU);

  assert.ok(!menu("machine-menu").hidden, "the menu did not come up");
  assert.ok(menu("machine-menu").contains(document.activeElement), "the keyboard is not in the menu");
  const docking = entry("machine-menu", "dock");
  assert.ok(!docking.hidden && !docking.hasAttribute("disabled"), "the dock is not offered");

  docking.click();

  assert.ok(menu("machine-menu").hidden, "the menu stayed up");
  assert.equal(dock.slotOf(dock.querySelector(`nx-tile[value="${TERMINAL.path}"]`)), free);
  assert.ok(document.activeElement === terminal, "the keyboard did not come back to the Terminal");
});

test("an application already in the dock is offered it grayed, with Shift and F10 as well", async () => {
  await standIn("/Apps");

  pressOn(thingFor(EDITOR.path), SHIFT_F10);

  const docking = entry("machine-menu", "dock");
  assert.ok(!docking.hidden, "the entry is gone rather than grayed");
  assert.ok(docking.hasAttribute("disabled"), "the Config Editor is offered a second tile");
  menu("machine-menu").close();
});

test("a folder is offered the shelf and not the dock, and the entry puts it there", async () => {
  await standIn("/");

  pressOn(thingFor("/Apps"), CONTEXT_MENU);

  assert.ok(!menu("machine-menu").hidden, "a folder in the contents has no menu");
  assert.ok(entry("machine-menu", "dock").hidden, "a folder is offered the dock");
  const shelf = entry("machine-menu", "shelf");
  assert.equal(shelf.dataset.t, "menu.keep");

  shelf.click();

  assert.ok(kept().includes("/Apps"), "the folder is not on the shelf");
});

test("a picture's own menu offers the shelf beside Delete", async () => {
  await standIn("/Pictures");

  pressOn(thingFor(PICTURE.path), CONTEXT_MENU);

  assert.ok(!menu("picture-menu").hidden, "the picture's menu did not come up");
  assert.ok(menu("machine-menu").hidden, "the menu for everything else came up over it");
  const shelf = entry("picture-menu", "shelf");
  assert.equal(shelf.dataset.t, "menu.keep");

  shelf.click();

  assert.ok(menu("picture-menu").hidden, "the menu stayed up");
  assert.ok(kept().includes(PICTURE.path), "the picture is not on the shelf");
});
