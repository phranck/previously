/**
 * The page across a restart of the board, started the way a browser starts
 * it: the status poll waits for the poll before it, and a status from another
 * boot ends the restart and opens again what the open windows read.
 *
 * The polls run on a mocked `setInterval`, so the test moves the clock instead
 * of waiting for it, and every status the page asks for is the one the test
 * has put in place.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { startThePage } from "./boot.js";
import { ANOTHER_BOOT, RUNNING_STATUS, json, never, settled } from "./served.js";
import { Stream } from "./stream.js";

/** The routes the page has read, in order, without their queries.
 *  @type {string[]} */
const read = [];

/** How the next status the page asks for is answered. A machine that is
 *  running, on the boot `RUNNING_STATUS` carries, until a test says otherwise.
 *  @type {() => Promise<Response>} */
let answerTheStatus = async () => json(RUNNING_STATUS);

globalThis.EventSource = Stream;
mock.timers.enable({ apis: ["setInterval"] });

await startThePage(null, async (route) => {
  if (!route.startsWith("/api/")) return never();
  const path = route.split("?")[0];
  read.push(path);
  return path === "/api/status" ? answerTheStatus() : never();
});
await settled();

const { REFRESH_MS } = await import("../../interface/app/pi.js");
const { begin } = await import("../../interface/app/system.js");
const { t } = await import("../../interface/strings.js");

/**
 * How often the page has read one route.
 * @param {string} route - The route, without a query.
 * @returns {number}
 */
function readsOf(route) {
  return read.filter((path) => path === route).length;
}

/** @returns {string[]} What the busy lines say, without the empty ones. */
function busy() {
  return [...document.querySelectorAll(".busy")].map((line) => line.textContent)
    .filter(Boolean);
}

/**
 * Opens one of the page's windows, as a double click on its application does.
 * @param {string} name - What the markup calls it.
 */
function open(name) {
  /** @type {import("../../interface/nextstep.js").NxWindow} */
  (document.querySelector(`nx-window[name="${name}"]`)).open();
}

/** Moves the clock on by one round of the status poll, and lets what that
 *  started run. */
async function onePoll() {
  mock.timers.tick(REFRESH_MS);
  await settled();
}

test("a poll does not start while the poll before it is still waiting for its answer", async () => {
  /** @type {(answer: Response) => void} */
  let answer = () => {};
  answerTheStatus = () => new Promise((resolve) => { answer = resolve; });
  const before = readsOf("/api/status");

  await onePoll();
  assert.equal(readsOf("/api/status"), before + 1);
  await onePoll();
  await onePoll();
  await onePoll();
  assert.equal(readsOf("/api/status"), before + 1);

  answerTheStatus = async () => json(RUNNING_STATUS);
  answer(json(RUNNING_STATUS));
  await settled();
  await onePoll();
  assert.equal(readsOf("/api/status"), before + 2);
});

test("a status from another boot ends the restart and opens the Activity stream and the log again", async () => {
  open("activity");
  open("log");
  await settled();
  const stream = Stream.opened.at(-1);
  const streams = Stream.opened.length;
  const logReads = readsOf("/api/file/log");
  begin(t("busy.board-restart"), true);
  assert.notDeepEqual(busy(), []);

  answerTheStatus = async () => json({ ...RUNNING_STATUS, boot: ANOTHER_BOOT });
  await onePoll();

  assert.deepEqual(busy(), []);
  assert.equal(stream?.readyState, Stream.CLOSED);
  assert.equal(Stream.opened.length, streams + 1);
  assert.notEqual(Stream.opened.at(-1)?.readyState, Stream.CLOSED);
  assert.equal(readsOf("/api/file/log"), logReads + 1);
});
