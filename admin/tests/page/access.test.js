/**
 * The password panels against the kernel's admin (P059, P132): a claim that
 * needs the code the Pi's screen shows, and a 403 that is not about the
 * password at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, settled } from "./page.js";

/** The code this test's Pi shows on its screen. */
const CODE = "40712358";

/** What the kernel answers a refusal with. */
const FORBIDDEN = 403;

/** Every body the page sent, by route. */
const sent = [];

answering(async (route, options = {}) => {
  if (options.method !== "POST") {
    return route === "/api/session"
      ? json({ claimed: false, signed_in: false, smallest: 8, largest: 128 })
      : json({});
  }
  const body = options.body ? JSON.parse(options.body) : null;
  sent.push([route, body]);
  if (route === "/api/password") {
    return body.code === CODE ? json({ ok: true })
      : json({ ok: false, reason: "claim.code-refused" }, FORBIDDEN);
  }
  return json({ ok: false, reason: "request.another-origin" }, FORBIDDEN);
});

const { askForPassword } = await import("../../interface/app/panels.js");
const { tell } = await import("../../interface/app/service.js");
const { t } = await import("../../interface/strings.js");

/** @returns {HTMLElement} The panel. */
function panel() {
  return /** @type {HTMLElement} */ (document.getElementById("ask"));
}

/** @returns {string[]} The lines the panel says. */
function lines() {
  return [...panel().querySelectorAll(".lines p")].map((line) => line.textContent ?? "");
}

/**
 * Types into the panel and presses the acting button.
 * @param {string} typed
 */
async function answer(typed) {
  /** @type {HTMLInputElement} */ (panel().querySelector(".entry")).value = typed;
  /** @type {HTMLButtonElement} */ (panel().querySelector('[data-answer="yes"]')).click();
  await settled();
}

test("a claim the service refuses for want of the code asks for the code and sends it with the same password", async () => {
  layThePage();
  sent.length = 0;
  const claimed = askForPassword();
  await settled();

  await answer("a good long password");
  assert.ok(lines().includes(t("ask.password.code")));
  await answer("00000000");
  assert.ok(lines().includes(t("told.claim.code-refused")));
  await answer(CODE);

  assert.equal(await claimed, true);
  assert.deepEqual(sent, [
    ["/api/password", { password: "a good long password" }],
    ["/api/password", { password: "a good long password", code: "00000000" }],
    ["/api/password", { password: "a good long password", code: CODE }],
  ]);
});

test("a 403 for another reason is said in words rather than answered with the password panel", async () => {
  layThePage();
  sent.length = 0;
  const told = await tell("/api/kiosk/start");

  assert.deepEqual(told, { ok: false, reason: "request.another-origin" });
  assert.equal(panel().hasAttribute("data-open"), false);
  assert.deepEqual(sent.map(([route]) => route), ["/api/kiosk/start"]);
});
