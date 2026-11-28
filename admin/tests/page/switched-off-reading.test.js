/**
 * A status the page asks for while the NeXT stands switched off gives up
 * sooner than one asked for while it runs. Restart Previously in the Switched
 * Off message takes the board away before any status can say so, and a board
 * that is back before an unanswered reading has run out answers that reading
 * from its new boot, so the page would never say the board restarts.
 *
 * The clock is the test's, as in `reading.test.js`: `setTimeout` is mocked,
 * and `AbortSignal.timeout` is stood in for by one that ends on that clock.
 * The service draws the statuses the test hands the page and answers no
 * reading, as a board that has gone away answers none.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers";

import { RUNNING_STATUS as RUNNING, answering, layThePage } from "./page.js";

mock.timers.enable({ apis: ["setTimeout"] });

/**
 * A time limit that ends on the mocked clock, as `AbortSignal.timeout` ends on
 * the real one.
 * @param {number} milliseconds - How long until it ends.
 * @returns {AbortSignal} A signal that aborts that long from now.
 */
AbortSignal.timeout = (milliseconds) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), milliseconds);
  return controller.signal;
};

answering((route, options) => new Promise((_, refuse) => {
  options?.signal?.addEventListener("abort", () => refuse(options.signal.reason));
}));

const status = await import("../../interface/app/status.js");
const system = await import("../../interface/app/system.js");
const { READ_TIMEOUT_MS } = await import("../../interface/app/service.js");
const { t } = await import("../../interface/strings.js");

/** A NeXT that NeXTSTEP switched off on its own, as the status describes it
 *  while Previous shows its Switched Off message. */
const SWITCHED_OFF = { ...RUNNING, running: false, uptime_seconds: null };

/** @returns {string[]} What the busy lines say, without the empty ones. */
function busy() {
  return [...document.querySelectorAll(".busy")].map((line) => line.textContent)
    .filter(Boolean);
}

/** Lets every callback already due run, so a reading that has given up has
 *  been drawn. */
function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}

test("a status asked for while the NeXT stands switched off gives up after its own limit and says the Pi restarts or switches off", async () => {
  layThePage();
  system.end();
  status.drawStatus(RUNNING);
  status.drawStatus(SWITCHED_OFF);

  status.refresh();
  mock.timers.tick(status.SWITCHED_OFF_READ_TIMEOUT_MS - 1);
  await settle();
  assert.deepEqual(busy(), []);

  mock.timers.tick(1);
  await settle();
  assert.notDeepEqual(busy(), []);
  assert.ok(busy().every((line) => line === t("busy.board-restart-or-off")));
});

test("a status asked for while the NeXT runs waits for the reading limit", async () => {
  layThePage();
  system.end();
  status.drawStatus(RUNNING);

  status.refresh();
  mock.timers.tick(status.SWITCHED_OFF_READ_TIMEOUT_MS);
  await settle();
  assert.equal(document.getElementById("info-state").textContent.includes(t("state.unreachable")), false);

  mock.timers.tick(READ_TIMEOUT_MS - status.SWITCHED_OFF_READ_TIMEOUT_MS);
  await settle();
  assert.equal(document.getElementById("info-state").textContent.includes(t("state.unreachable")), true);
});
