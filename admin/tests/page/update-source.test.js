/**
 * The Raspberry Pi window on a machine with nowhere to look for updates, as
 * the kernel's admin answers for one: a 200 whose `reason` is
 * `update.no-source`. The window says so, and nothing polls the route, since
 * the answer would be the same every time.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never, settled } from "./page.js";

/** What the kernel answers GET /api/update with where it has no source. */
const NO_SOURCE = {
  installed: "a939f9a", published: null, newer: false, progress: null,
  reason: "update.no-source",
};

/** How far the clock is moved: a hundred rounds of the window's fastest poll. */
const MANY_ROUNDS_MS = 100 * 500;

/** Every reading of /api/update, with its query. */
const read = [];

mock.timers.enable({ apis: ["setInterval"] });

answering(async (route) => {
  if (!route.startsWith("/api/update")) return never();
  read.push(route);
  return json(NO_SOURCE);
});

const update = await import("../../interface/app/update.js");
const { t } = await import("../../interface/strings.js");

test("the window says there is nowhere to look, offers nothing, and polls nothing", async () => {
  layThePage();
  update.wireTheUpdate();
  /** @type {import("../../interface/nextstep.js").NxWindow} */
  (document.querySelector('nx-window[name="pi"]')).open();
  await settled();

  assert.equal(document.getElementById("pi-update-note")?.textContent, t("told.update.no-source"));
  assert.equal(document.getElementById("pi-update")?.hidden, true);
  assert.equal(/** @type {HTMLButtonElement} */ (document.getElementById("pi-notes")).disabled, true);

  const before = read.length;
  mock.timers.tick(MANY_ROUNDS_MS);
  await settled();
  assert.deepEqual(read.slice(before), []);
});
