/**
 * The Log window reads the current log when it opens and the older log when it
 * is chosen, and says so when the older log is not on the card.
 *
 * Nothing is read while the window is closed, and choosing a log reads that one
 * only, so the page never holds both at once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, settled } from "./page.js";

/** What the service answers for each file of the list, by route. A route that
 *  is not in here is not on the card. @type {Record<string, () => Response>} */
const FILES = {};

/** Every route the page asked for, oldest first. @type {string[]} */
let requested = [];

answering(async (route) => {
  requested.push(route);
  const answer = FILES[route];
  return answer ? answer() : json({ error: "not found" }, 404);
});

const CURRENT = "Nov  4 13:00:17 prvsly: the NeXT is asked to switch itself off\n";
const OLDER = "Nov  4 09:41:57 prvsly: the NeXT is asked to switch itself off\n";

FILES["/api/file/log"] = () => new Response(CURRENT);
FILES["/api/file/log-older"] = () => new Response(OLDER);

/** @returns {any} The Log window. */
function theWindow() {
  return document.querySelector('nx-window[name="log"]');
}

/** @returns {string} The text the window shows. */
function shown() {
  return document.getElementById("log-text").textContent;
}

layThePage();
const { t } = await import("../../interface/strings.js");
const { wireLog } = await import("../../interface/app/log.js");
wireLog();

test("nothing is read while the window is closed", () => {
  assert.equal(theWindow().hidden, true);
  assert.deepEqual(requested, []);
});

test("opening the window reads the current log", async () => {
  theWindow().open();
  await settled();

  assert.deepEqual(requested, ["/api/file/log"]);
  assert.equal(shown(), CURRENT);
});

test("choosing the older log reads that file, and only that one", async () => {
  requested = [];
  document.getElementById("log-older").click();
  await settled();

  assert.deepEqual(requested, ["/api/file/log-older"]);
  assert.equal(shown(), OLDER);
});

test("choosing the current log again reads it again", async () => {
  requested = [];
  document.getElementById("log-current").click();
  await settled();

  assert.deepEqual(requested, ["/api/file/log"]);
  assert.equal(shown(), CURRENT);
});

test("an older log that is not on the card says so where the log would stand, and that the window writes none", async () => {
  delete FILES["/api/file/log-older"];
  requested = [];
  document.getElementById("log-older").click();
  await settled();

  assert.equal(shown(), t("log.older-absent"));
  assert.equal(document.getElementById("log-note").textContent, "");
  assert.equal(document.getElementById("log-explain").hidden, true);
  assert.equal(document.getElementById("log-absent-note").hidden, false);
});

test("a log that is shown again brings the explanation back", async () => {
  requested = [];
  document.getElementById("log-current").click();
  await settled();

  assert.equal(shown(), CURRENT);
  assert.equal(document.getElementById("log-explain").hidden, false);
  assert.equal(document.getElementById("log-absent-note").hidden, true);
});

test("a log whose text comes after the other log was chosen does not write over it", async () => {
  /** Lets the older log's text arrive, which it does not until the test says so. */
  let giveText = () => {};
  FILES["/api/file/log-older"] = () => /** @type {Response} */ (/** @type {unknown} */ ({
    ok: true,
    status: 200,
    text: () => new Promise((resolve) => { giveText = () => resolve(OLDER); }),
  }));
  document.getElementById("log-older").click();
  await settled();
  document.getElementById("log-current").click();
  await settled();

  giveText();
  await settled();

  assert.equal(shown(), CURRENT);
  FILES["/api/file/log-older"] = () => new Response(OLDER);
});

test("a log that is read while the service is busy says so, and keeps no old text", async () => {
  FILES["/api/file/log"] = () => new Response("", { status: 503 });
  requested = [];
  document.getElementById("log-current").click();
  await settled();

  assert.equal(shown(), "");
  assert.notEqual(document.getElementById("log-note").textContent, "");
});

test("closing the window reads nothing", async () => {
  FILES["/api/file/log"] = () => new Response(CURRENT);
  theWindow().close();
  requested = [];
  await settled();

  assert.deepEqual(requested, []);
});
