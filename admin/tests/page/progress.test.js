/**
 * What the Installer and the update say of a run of the helper: one going on,
 * with its trough filled as far as it has got and its words, and a request the
 * helper refused before its first step.
 *
 * A refused record is finished and failed and names no step, because none was
 * reached. A window that names the step it stopped at then names `null`, and
 * what reaches the screen is the key `setup.step.null`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, layThePage, never } from "./page.js";

/** A run going on, as setup.main writes it, at its second step of four
 *  unless a case says otherwise. */
const RUNNING = {
  do: "update-tool", system: null, machine: "nextcube-turbo", started_at: 1791800000,
  done: 2, of: 4, undone: [], changed: [], part: null,
  finished_at: null, ok: null, step: "fetch", failed: null,
};

/** Each case of a run going on, and how far its trough is filled: a step
 *  that says nothing of a part, half a download, a part of no size, and a
 *  last step done through. */
const CASES = [
  { name: "indeterminate", progress: { done: 1, part: null }, width: "0%" },
  { name: "partial", progress: { part: { done: 50, of: 100, doing: "fetching" } }, width: "38%" },
  { name: "empty", progress: { part: { done: 0, of: 0, doing: "fetching" } }, width: "25%" },
  { name: "completed", progress: { done: 4, part: { done: 100, of: 100, doing: "fetching" } }, width: "100%" },
];

/** A request refused before its first step: nobody owns the console, as
 *  setup.main writes it. */
const REFUSED = {
  do: "update-tool", system: null, machine: "nextcube-turbo", started_at: 1791800000,
  done: 0, of: 3, undone: [], changed: [], part: null,
  finished_at: 1791800001, ok: false, step: null,
  failed: { reason: "setup.no-owner" },
};

answering(() => never());

const installer = await import("../../interface/app/installer.js");
const update = await import("../../interface/app/update.js");
const { howFar } = await import("../../interface/app/progress.js");
const { t } = await import("../../interface/strings.js");

for (const { name, progress: differs, width } of CASES) {
  const progress = { ...RUNNING, ...differs };

  test(`the Installer fills its trough for a run going on: ${name}`, () => {
    layThePage();
    installer.drawTheInstaller({
      systems: [], default: "nextstep-3.3", needs: 0, room: null,
      emulator: { here: true, version: "4.3", newest: "4.3", newer: false },
      progress: { ...progress, do: "install" },
    });
    assert.equal(document.getElementById("installer-fill").style.width, width);
    assert.equal(document.getElementById("installer-caption").textContent, t("setup.step.fetch"));
    assert.equal(document.getElementById("installer-note").textContent, howFar(progress));
  });

  test(`the update fills its trough for a run going on: ${name}`, () => {
    layThePage();
    update.drawTheUpdate({ installed: "1.5.2", published: "1.5.3", newer: true, progress });
    assert.equal(document.getElementById("pi-update-fill").style.width, width);
    assert.equal(document.getElementById("pi-update-note").textContent,
                 `${t("setup.step.fetch")} ${howFar(progress)}`);
  });
}

test("the words name the step of how many, and what a part is doing", () => {
  assert.equal(howFar({ ...RUNNING, part: null }), t("installer.step", { done: 2, of: 4 }));
  assert.ok(howFar({ ...RUNNING, part: { done: 50, of: 100, doing: "fetching" } })
    .startsWith(`${t("installer.step", { done: 2, of: 4 })} `));
});

test("the Installer says a refused request was not started", () => {
  layThePage();

  installer.drawTheInstaller({
    systems: [], default: "nextstep-3.3", needs: 0, room: null,
    emulator: { here: true, version: "4.3", newest: "4.3", newer: false },
    progress: { ...REFUSED, do: "install" },
  });

  assert.equal(document.getElementById("installer-caption").textContent,
               t("installer.not-started"));
  assert.equal(document.getElementById("installer-note").textContent,
               t("told.setup.no-owner"));
});

test("the update says why without naming a step", () => {
  layThePage();

  update.drawTheUpdate({
    installed: "1.5.2", published: "1.5.3", newer: true, progress: REFUSED,
  });

  assert.equal(document.getElementById("pi-update-note").textContent,
               t("told.setup.no-owner"));
});
