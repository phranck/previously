/**
 * A reading the service never answers ends as no contact, once its time limit
 * has passed. A board that is restarting answers nothing, and a page that
 * waited for it would go on showing the last thing it heard.
 *
 * The clock is the test's: `setTimeout` is mocked, and `AbortSignal.timeout`,
 * which no mocked clock moves, is stood in for by one that ends on that clock.
 * The service is a `fetch` that waits until its signal ends it, as a
 * browser's does.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers";

import { answering, layThePage } from "./page.js";

/** What a test reads, as `ask` takes it. */
const ROUTE = "/api/status";

/** What a promise that has not settled yet is said to be, by `stateOf`. */
const PENDING = "pending";

layThePage();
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

const { READ_TIMEOUT_MS, ask } = await import("../../interface/app/service.js");

/**
 * What became of a promise by the time every callback already due has run.
 * @param {Promise<unknown>} promise - The promise.
 * @returns {Promise<unknown>} What it settled with, or `PENDING` where it has
 *   not settled yet.
 */
async function stateOf(promise) {
  let state = PENDING;
  promise.then((value) => { state = value; });
  await new Promise((resolve) => setImmediate(resolve));
  return state;
}

test("a reading that is never answered waits until its limit, and not longer", async () => {
  const reading = ask(ROUTE);

  mock.timers.tick(READ_TIMEOUT_MS - 1);
  assert.equal(await stateOf(reading), PENDING);

  mock.timers.tick(1);
  assert.equal(await stateOf(reading), null);
});
