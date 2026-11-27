/**
 * Preview shows what was chosen last, whatever order the answers come back in.
 *
 * Every answer here is held back until the test lets it go, so a test can let
 * the later request's answer arrive first. The title, the chosen release, what
 * is drawn and what is kept for a reload all have to belong to the request made
 * last, and an answer that arrives after the window was closed changes nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, settled } from "./page.js";

/** A request the page made and whose answer the test has not let go yet. */
/** @typedef {{ address: string, give: (answer: Response) => void }} Held */

/** Every request still waiting for its answer, oldest first. @type {Held[]} */
let held = [];

answering((address) => new Promise((give) => { held.push({ address: String(address), give }); }));

/**
 * Lets the answer to one waiting request go.
 * @param {string} part - Something the request's address holds, such as
 *   `name=Two.png` or `version=2.0`; the oldest waiting request that holds it
 *   is answered.
 * @param {Response} answer - What it is answered with.
 * @returns {Promise<void>} Once everything the answer starts has run.
 */
async function letGo(part, answer) {
  const at = held.findIndex((request) => request.address.includes(part));
  assert.notEqual(at, -1, `nothing waits for ${part}`);
  const [request] = held.splice(at, 1);
  request.give(answer);
  await settled();
}

/** @returns {Response} A picture, as the service sends a kept one. */
function picture() {
  return new Response("picture", { headers: { "Content-Type": "image/png" } });
}

/**
 * @param {string} version - The release.
 * @returns {Response} The notes of that release, as `/api/update/notes` sends
 *   them, with both releases listed.
 */
function notesOf(version) {
  return json({
    version,
    notes: `Notes of ${version}`,
    versions: [{ first: "2.0", last: "2.0" }, { first: "1.0", last: "1.0" }],
    installed: null,
    newer: [],
    since: false,
  });
}

layThePage();
const { shownPictures } = await import("../../interface/app/grab.js");
const { showInPreview, showTheReleaseNotes, showTheNotesAgain, wirePreview } = await import("../../interface/app/preview.js");
wirePreview();

/** @returns {any} The Preview window. */
function preview() {
  return document.querySelector('nx-window[name="preview"]');
}

/** @returns {string} The window's title. */
function title() {
  return preview().querySelector(".title")?.textContent ?? "";
}

/** @returns {string | null} The name of the picture Preview draws, or null. */
function drawn() {
  return shownPictures["preview-picture"]?.name ?? null;
}

/** @returns {string} The notes Preview shows. */
function notes() {
  return document.getElementById("preview-document").textContent;
}

/** @returns {string | null} The release the list beside the notes has chosen. */
function chosenRelease() {
  return document.querySelector("#preview-releases [chosen]")?.textContent ?? null;
}

/** @returns {any} What Preview keeps for a reload, or null. */
function kept() {
  return JSON.parse(localStorage.getItem("previously.preview") ?? "null");
}

/** Closes the window and forgets what is waiting, so each test starts alike. */
async function start() {
  preview().close();
  held = [];
  await settled();
}

test("of two pictures answered in reverse order, the one chosen last is shown", async () => {
  await start();
  showInPreview({ kind: "picture", name: "One.png" });
  showInPreview({ kind: "picture", name: "Two.png" });

  await letGo("name=Two.png", picture());
  await letGo("name=One.png", picture());

  assert.equal(drawn(), "Two.png");
  assert.equal(title(), "Two.png");
  assert.equal(kept()?.name, "Two.png");
});

test("of two releases answered in reverse order, the notes chosen last are shown", async () => {
  await start();
  showTheReleaseNotes("1.0");
  showTheReleaseNotes("2.0");

  await letGo("version=2.0", notesOf("2.0"));
  await letGo("version=1.0", notesOf("1.0"));

  assert.equal(notes(), "Notes of 2.0");
  assert.match(title(), /2\.0/);
  assert.equal(chosenRelease(), "2.0");
  assert.equal(kept()?.version, "2.0");
});

test("notes chosen after a picture stay when the picture arrives later", async () => {
  await start();
  showInPreview({ kind: "picture", name: "One.png" });
  showTheReleaseNotes("2.0");

  await letGo("version=2.0", notesOf("2.0"));
  await letGo("name=One.png", picture());

  assert.equal(drawn(), null);
  assert.equal(notes(), "Notes of 2.0");
  assert.equal(document.getElementById("preview-picture-view").hidden, true);
  assert.equal(kept()?.kind, "notes");
});

test("a picture chosen after notes stays when the notes arrive later", async () => {
  await start();
  showTheReleaseNotes("2.0");
  showInPreview({ kind: "picture", name: "Two.png" });

  await letGo("name=Two.png", picture());
  await letGo("version=2.0", notesOf("2.0"));

  assert.equal(drawn(), "Two.png");
  assert.equal(title(), "Two.png");
  assert.equal(notes(), "");
  assert.equal(document.getElementById("preview-notes").hidden, true);
  assert.equal(kept()?.kind, "picture");
});

test("a failed answer to an earlier choice changes nothing", async () => {
  await start();
  showInPreview({ kind: "picture", name: "One.png" });
  showInPreview({ kind: "picture", name: "Two.png" });

  await letGo("name=Two.png", picture());
  await letGo("name=One.png", new Response("", { status: 500 }));

  assert.equal(drawn(), "Two.png");
  assert.equal(document.getElementById("preview-note").textContent, "");
});

test("an answer that arrives after the window was closed changes nothing", async () => {
  await start();
  showInPreview({ kind: "picture", name: "One.png" });
  showTheReleaseNotes("2.0");
  preview().close();

  await letGo("version=2.0", notesOf("2.0"));

  assert.equal(preview().hidden, true);
  assert.equal(notes(), "");
  assert.equal(kept(), null);
  await letGo("name=One.png", picture());
  assert.equal(drawn(), null);
});

test("a window opened again after a close shows what is chosen then", async () => {
  await start();
  showInPreview({ kind: "picture", name: "One.png" });
  preview().close();
  showInPreview({ kind: "picture", name: "Two.png" });

  await letGo("name=Two.png", picture());
  await letGo("name=One.png", picture());

  assert.equal(preview().hidden, false);
  assert.equal(drawn(), "Two.png");
});

test("a change of language asks again for the release chosen last, not the one still shown", async () => {
  await start();
  showTheReleaseNotes("1.0");
  await letGo("version=1.0", notesOf("1.0"));
  showTheReleaseNotes("2.0");

  showTheNotesAgain();

  assert.deepEqual(held.map((request) => request.address.includes("version=2.0")), [true, true]);
  await letGo("version=2.0", notesOf("2.0"));
  await letGo("version=2.0", notesOf("2.0"));
  assert.equal(notes(), "Notes of 2.0");
  assert.equal(chosenRelease(), "2.0");
});
