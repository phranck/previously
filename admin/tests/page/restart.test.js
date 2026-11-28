/**
 * How long the page waits for a restart of the board, on the page's own markup.
 *
 * The request that asks for the restart comes back long before the board goes
 * down, and a status that fails while the board is away says only that it is
 * away. So what tells the page the board is back is a status from another
 * boot. The kernel also says in every status that a restart or a switching off
 * is under way (`power`), whoever asked for it, and the page then waits the
 * same way.
 *
 * The restart is taken, the status the page asks for afterwards never comes,
 * and each test hands the page the statuses it wants it to have heard.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { ANOTHER_BOOT, RUNNING_STATUS as RUNNING, answering, json, layThePage, never, settled } from "./page.js";

answering(async (route, options) => (options?.method === "POST"
  ? json({ ok: true, reason: "board.on-its-way", action: "reboot" })
  : never()));

const status = await import("../../interface/app/status.js");
const board = await import("../../interface/app/board.js");
const system = await import("../../interface/app/system.js");
const { t } = await import("../../interface/strings.js");

/** @returns {string[]} What the busy lines say, without the empty ones. */
function busy() {
  return [...document.querySelectorAll(".busy")].map((line) => line.textContent)
    .filter(Boolean);
}

/** @returns {boolean} Whether the Raspberry Pi window's Restart button is held. */
function restartIsHeld() {
  return /** @type {HTMLButtonElement} */ (document.getElementById("pi-reboot")).disabled;
}

/** Restarts the board from the Raspberry Pi window, as somebody would, on a
 *  page with nothing under way. The system's state outlives one test, because
 *  the module holding it is imported once. */
async function restart() {
  system.end();
  document.getElementById("pi-reboot").click();
  await settled();
  document.querySelector('#ask [data-answer="yes"]').click();
  await settled();
}

test("a restart lasts while the board answers from the boot it was asked on", async () => {
  layThePage();
  status.drawStatus(RUNNING);
  board.wireBoard();

  await restart();
  status.drawStatus(RUNNING);

  assert.notDeepEqual(busy(), []);
});

test("a restart is over when the board answers from another boot, though no status failed", async () => {
  layThePage();
  status.drawStatus(RUNNING);
  board.wireBoard();

  await restart();
  status.drawStatus(RUNNING);
  status.drawStatus({ ...RUNNING, boot: ANOTHER_BOOT });

  assert.deepEqual(busy(), []);
});

test("a status that announces a restart starts the restart the Raspberry Pi window starts", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);

  status.drawStatus({ ...RUNNING, power: "restart" });

  assert.notDeepEqual(busy(), []);
  assert.ok(busy().every((line) => line === t("busy.board-restart")));
  assert.equal(restartIsHeld(), true);

  status.drawStatus({ ...RUNNING, boot: ANOTHER_BOOT });
  assert.deepEqual(busy(), []);
  assert.equal(restartIsHeld(), false);
});

test("a status that announces a switching off says the board switches off", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);

  status.drawStatus({ ...RUNNING, power: "off" });

  assert.notDeepEqual(busy(), []);
  assert.ok(busy().every((line) => line === t("busy.board-poweroff")));
});

test("an announcement the kernel takes back ends what it started", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus({ ...RUNNING, power: "off" });

  status.drawStatus(RUNNING);

  assert.deepEqual(busy(), []);
  assert.equal(restartIsHeld(), false);
});

/** A NeXT that NeXTSTEP switched off on its own, as the status describes it
 *  while Previous shows its Switched Off message: not running, and not held
 *  off by the admin. */
const SWITCHED_OFF = { ...RUNNING, running: false, uptime_seconds: null };

/** A boot of the board on which no status has shown the NeXT running. */
const A_BOOT_THE_NEXT_DID_NOT_RUN_ON = "2b7e9c41-5d0a-4f3e-8c16-a9f0d3e5b742";

/** What the status says on a test Pi, whose system disk the admin did not
 *  set up, so it does not count the machine as set up although NeXTSTEP runs. */
const NOT_SET_UP = { ...RUNNING.ready, system: false, set_up: false };

test("a lost contact after a status that showed the NeXT switched off says the Pi restarts or switches off", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);
  status.drawStatus(SWITCHED_OFF);

  status.drawStatus(null);

  assert.notDeepEqual(busy(), []);
  assert.ok(busy().every((line) => line === t("busy.board-restart-or-off")));
  assert.equal(restartIsHeld(), true);

  status.drawStatus({ ...RUNNING, boot: ANOTHER_BOOT });
  assert.deepEqual(busy(), []);
  assert.equal(restartIsHeld(), false);
});

test("a lost contact after the NeXT switched off on a machine the admin does not count as set up says the Pi restarts or switches off", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus({ ...RUNNING, ready: NOT_SET_UP });
  status.drawStatus({ ...SWITCHED_OFF, ready: NOT_SET_UP });

  status.drawStatus(null);

  assert.notDeepEqual(busy(), []);
  assert.ok(busy().every((line) => line === t("busy.board-restart-or-off")));

  status.drawStatus({ ...RUNNING, boot: ANOTHER_BOOT });
  assert.deepEqual(busy(), []);
});

test("a lost contact on a boot the NeXT has not run on says nothing of a restart", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus({ ...SWITCHED_OFF, boot: A_BOOT_THE_NEXT_DID_NOT_RUN_ON });

  status.drawStatus(null);

  assert.deepEqual(busy(), []);
});

test("a lost contact while the NeXT runs says nothing of a restart", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);

  status.drawStatus(null);

  assert.deepEqual(busy(), []);
});

test("a lost contact while the admin holds the NeXT off says nothing of a restart", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);
  status.drawStatus({ ...SWITCHED_OFF, held: true });

  status.drawStatus(null);

  assert.deepEqual(busy(), []);
});

test("the boot the contact was lost on answering again ends the restart the lost contact started", () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);
  status.drawStatus(SWITCHED_OFF);
  status.drawStatus(null);

  status.drawStatus(SWITCHED_OFF);

  assert.deepEqual(busy(), []);
  assert.equal(restartIsHeld(), false);
});

test("a status without the announcement leaves a restart asked for here standing", async () => {
  layThePage();
  status.drawStatus(RUNNING);
  board.wireBoard();

  await restart();
  /* The Python service sends no `power` at all. What is taken off announced
     nothing either, so the restart standing is the one asked for here. */
  const { power, ...withoutPower } = RUNNING;
  assert.equal(power, null);
  status.drawStatus(withoutPower);

  assert.notDeepEqual(busy(), []);
});

/* Last, because the sign-in it puts up stands for the rest of the file. */
test("a reading refused for want of a session after a status that showed the NeXT switched off says nothing of a restart", async () => {
  layThePage();
  board.wireBoard();
  system.end();
  status.drawStatus(RUNNING);
  status.drawStatus(SWITCHED_OFF);
  const session = await import("../../interface/app/session.js");

  session.readingRefused();
  status.drawStatus(null);

  assert.deepEqual(busy(), []);
});
