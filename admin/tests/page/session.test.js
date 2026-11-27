/**
 * A service that keeps every reading behind a session, as the kernel's admin
 * does (P059). The page has to ask for the password once and stop asking the
 * service until a session exists, rather than polling into the same refusal
 * every few seconds and never saying why.
 *
 * The page is started the way a browser starts it, and the polls run on a
 * mocked `setInterval`, so the test moves the clock instead of waiting for it.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { startThePage } from "./boot.js";
import { json, never, settled } from "./served.js";

/** What the kernel answers a reading without a session with. */
const REFUSED_STATUS = 403;
const REFUSED = { ok: false, reason: "password.required" };

/** The password this test's machine has. */
const PASSWORD = "the right password";

/** How many rounds of every poll the clock is moved by: the slowest poll on
 *  the page, the notifications', several times over. */
const MANY_ROUNDS_MS = 10 * 30000;

/** The routes anybody may read without a session. */
const PUBLIC = new Set(["/api/session", "/api/health"]);

/** Whether this browser holds a session. */
let signedIn = false;

/** Every route the page read that needs a session, in order. */
const read = [];

mock.timers.enable({ apis: ["setInterval"] });

const { NxAsk } = await import("../../interface/nextstep.js");
const { t } = await import("../../interface/strings.js");

/** Every panel the page put up, by its name. */
const panels = [];
const putUp = NxAsk.prototype.ask;
NxAsk.prototype.ask = function counted(question) {
  panels.push(question.name);
  return putUp.call(this, question);
};

await startThePage(null, async (route, options = {}) => {
  if (!route.startsWith("/api/")) return never();
  const path = route.split("?")[0];
  if (options.method === "POST") {
    if (path !== "/api/session") return never();
    signedIn = JSON.parse(options.body).password === PASSWORD;
    return signedIn ? json({ ok: true }) : json({ ok: false, reason: "password.refused" }, REFUSED_STATUS);
  }
  if (path === "/api/session") {
    return json({ claimed: true, signed_in: signedIn, smallest: 8, largest: 128 });
  }
  if (PUBLIC.has(path)) return never();
  read.push(path);
  return signedIn ? never() : json(REFUSED, REFUSED_STATUS);
});

/** @returns {HTMLElement} The panel. */
function panel() {
  return /** @type {HTMLElement} */ (document.getElementById("ask"));
}

/** @returns {number} How often the sign-in was put up. */
function signIns() {
  return panels.filter((name) => name === t("ask.password.title")).length;
}

/** Answers whatever panel stands with the button that acts. */
async function confirm() {
  /** @type {HTMLButtonElement} */ (panel().querySelector('[data-answer="yes"]')).click();
  await settled();
}

test("a refused reading puts up the sign-in once, and nothing polls behind it", async () => {
  await settled();
  /* A first visit is greeted with what this tool is, and the sign-in waits
     its turn behind that panel rather than drawing over it. */
  if (panels[0] !== t("ask.password.title")) await confirm();

  assert.equal(signIns(), 1);
  assert.equal(panel().hasAttribute("data-open"), true);
  assert.equal(panel().querySelector(".name")?.textContent, t("ask.password.title"));

  const before = read.length;
  mock.timers.tick(MANY_ROUNDS_MS);
  await settled();

  assert.deepEqual(read.slice(before), []);
  assert.equal(signIns(), 1);
  assert.equal(document.getElementById("info-state")?.textContent?.trim(), t("state.signed-out"));
});

test("a dismissed sign-in leaves the service alone until somebody acts", async () => {
  /** @type {HTMLButtonElement} */ (panel().querySelector('[data-answer="no"]')).click();
  await settled();

  const before = read.length;
  mock.timers.tick(MANY_ROUNDS_MS);
  await settled();
  assert.deepEqual(read.slice(before), []);
  assert.equal(signIns(), 1);

  /* Opening a window is somebody acting, and what it reads is refused, so
     the sign-in is put up again. */
  /** @type {import("../../interface/nextstep.js").NxWindow} */
  (document.querySelector('nx-window[name="installer"]')).open();
  await settled();
  assert.equal(signIns(), 2);
});

test("signing in starts the polls again", async () => {
  const entry = /** @type {HTMLInputElement} */ (panel().querySelector(".entry"));
  entry.value = PASSWORD;
  const signingIn = read.length;
  await confirm();

  assert.equal(signedIn, true);
  assert.equal(panel().hasAttribute("data-open"), false);
  assert.ok(read.slice(signingIn).includes("/api/status"));

  const polled = read.length;
  mock.timers.tick(MANY_ROUNDS_MS);
  await settled();
  assert.ok(read.slice(polled).includes("/api/status"));
});
