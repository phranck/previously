/**
 * The Software module of Preferences on a backend that has a software catalog
 * and on one that has not, as the status says it in `capabilities`: the
 * kernel's admin answers `{"software": true}`, and the Python service
 * `{"software": false}`.
 *
 * Where there is no catalog, the module has no cell in Preferences, the module
 * kept in this browser gives way to Localization without being forgotten, and
 * nothing asks GET /api/software. The tests run in order on one page, because
 * what the backend offers is the page's state, and each one changes what the
 * status says, as a backend that changes under the page does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never } from "./page.js";

/** Where the page reads the catalog, `Software.Keep` in `service.js`. */
const CATALOG = "/api/software";

/** A catalog with nothing in it, as the kernel's admin answers one. */
const EMPTY_CATALOG = {
  entries: [], removed: [], groups: [], systems: [], booted: null, room: null, download: null,
};

/** Where Preferences keeps the module that is up, `MODULE_KEY` in
 *  `preferences.js`. */
const MODULE_KEY = "previously:module";

/**
 * A status as GET /api/status answers it, with what the backend offers.
 * @param {boolean} software - Whether the backend has the catalog.
 * @returns {object} The status: a machine that is set up and stopped.
 */
function statusWith(software) {
  return {
    running: false, held: false, console_active: true, uptime_seconds: null,
    boot: "the-boot", configuration: null, error: "not read in this test",
    file: { changed_at: null, newer_than_the_machine: false, written_by_us: true },
    ready: { emulator: true, system: true, configuration: true, set_up: true },
    capabilities: { terminal: false, software, setup: [] },
  };
}

/** What the status says now, which each test sets. */
let status = statusWith(false);

/** Every time the page asked for the catalog. */
let catalogAsked = 0;

answering(async (route) => {
  if (route.startsWith("/api/status")) return json(status);
  if (route.startsWith(CATALOG)) {
    catalogAsked += 1;
    return json(EMPTY_CATALOG);
  }
  return never();
});

layThePage();
/* The Software module was up when the page was last left. The desk starts
   with nothing remembered, so this is written once it is laid. */
localStorage.setItem(MODULE_KEY, JSON.stringify("software"));
const { wirePreferences } = await import("../../interface/app/preferences.js");
const { refresh } = await import("../../interface/app/status.js");
wirePreferences();

/** @returns {HTMLElement} The Software module's cell in the row. */
function softwareCell() {
  return /** @type {HTMLElement} */ (
    document.querySelector("nx-window[name='preferences'] .module[value=software]"));
}

/** @returns {string | null} The module whose cell is chosen. */
function chosenModule() {
  return document.querySelector("nx-window[name='preferences'] .module[chosen]")
    ?.getAttribute("value") ?? null;
}

test("before anything has answered, the Software module is not offered and the catalog not asked", () => {
  assert.equal(softwareCell().hidden, true);
  assert.equal(chosenModule(), "localization");
  assert.equal(document.getElementById("software-page")?.hidden, true);
  assert.equal(catalogAsked, 0);
});

test("on a backend without a catalog the module stays away, and what is kept is not forgotten", async () => {
  status = statusWith(false);
  await refresh();

  assert.equal(softwareCell().hidden, true);
  assert.equal(chosenModule(), "localization");
  assert.equal(catalogAsked, 0, "the page asked a backend without a catalog for it");
  assert.equal(JSON.parse(localStorage.getItem(MODULE_KEY) ?? "null"), "software");
});

test("once the backend says it has a catalog, the module is offered and the kept one is up again", async () => {
  status = statusWith(true);
  await refresh();

  assert.equal(softwareCell().hidden, false);
  assert.equal(chosenModule(), "software");
  assert.equal(document.getElementById("software-page")?.hidden, false);
  assert.ok(catalogAsked > 0, "the catalog was not asked for");
});

test("a backend that loses its catalog takes the module away again", async () => {
  status = statusWith(false);
  await refresh();

  assert.equal(softwareCell().hidden, true);
  assert.equal(chosenModule(), "localization");
  assert.equal(document.getElementById("software-page")?.hidden, true);
});
