/* Everything this interface asks the service, and what it says back. */

import { t } from "../strings.js";
import { PASSWORD_REQUIRED, readingRefused, signInFor } from "./session.js";
import { endOperation, refresh, setBusy } from "./status.js";

/** @typedef {import("../answers.js").GetAnswers} GetAnswers */
/** @typedef {import("../answers.js").PostAnswers} PostAnswers */
/** @typedef {import("../answers.js").PasswordNotGiven} PasswordNotGiven */

/** What the service names a screenshot it filed, so the viewer can be redrawn
 *  without asking for the whole tree to find out whether it should be. */
const KEPT_HEADER = "X-Previously-Kept";

/** Where a shell session comes from. Not a POST like everything that changes
 *  the machine, because what comes back is a connection rather than an answer,
 *  and what guards it is this machine's own SSH server rather than anything
 *  here. */
const TERMINAL = "/api/terminal";

/** What the buttons ask the service to do, by the route that does it. */
const Kiosk = /** @type {const} */ ({
  Start: "/api/kiosk/start",
  Stop: "/api/kiosk/stop",
  Restart: "/api/kiosk/restart",
});

/** And what the board itself can be asked. Separate from the emulator's,
 *  because these two take the whole machine with them. */
const Board = /** @type {const} */ ({
  Reboot: "/api/pi/reboot",
  PowerOff: "/api/pi/poweroff",
});

/** What can be asked about the configurations somebody saved. Not one of these
 *  touches the running machine: keeping a configuration and running one are two
 *  different acts, and the second is /api/machine.
 *
 *  Keep is the Config Editor's, which is the one window that puts a
 *  configuration together. The other two are in the context menu on a saved
 *  machine. */
const Saved = /** @type {const} */ ({
  Keep: "/api/machine/save",
  Rename: "/api/machine/rename",
  Remove: "/api/machine/remove",
});

/** What can be asked about the software catalog. The first three change the
 *  list of what can be and Lookup reads what an address says about one, all
 *  from the Software module of Preferences. Download has the Pi download an
 *  entry's CD image, from its Info window or the File Viewer. */
const Software = /** @type {const} */ ({
  Keep: "/api/software",
  Remove: "/api/software/remove",
  Restore: "/api/software/restore",
  Lookup: "/api/software/lookup",
  Download: "/api/software/download",
});

/** How long an operation may take before the page stops waiting for the
 *  answer. Longer than the longest change of machine, which is
 *  LONGEST_SECONDS in change.py: a machine that comes up blank and is put
 *  back. So the reason the service gives always arrives rather than being cut
 *  off by the browser. */
const OPERATION_TIMEOUT_MS = 240000;

/** How long a reading may take before the page stops waiting for it and
 *  treats it as no contact. The Python service gives each program it runs for
 *  a reading 5 s (`TIMEOUT_SECONDS` in `kiosk.py`, `pi.py` and `setup.py`), and
 *  no reading of it waits on the network, so twice that lets a slow answer
 *  still arrive. A board that has gone away, such as one that is restarting,
 *  never answers, and the page says it has lost contact this long after
 *  asking instead of staying on the last thing it heard. */
const READ_TIMEOUT_MS = 10000;

/** The status lines the page reads a meaning into. Every other one is read
 *  only for the reason in its body.
 *
 *  - `BadRequest`, 400: what was sent cannot be used, such as a password
 *    outside the rule.
 *  - `Forbidden`, 403: refused, and the reason in the body says why. Without
 *    a reason, as the Python service refuses, it is the password that is
 *    missing.
 *  - `TooManyRequests`, 429: the password was got wrong too often lately. */
const Status = /** @type {const} */ ({
  BadRequest: 400,
  Forbidden: 403,
  TooManyRequests: 429,
});

/**
 * The reason an answer's body names.
 * @param {unknown} body - The body, parsed.
 * @returns {string | null} The reason, such as `password.required`, or null
 *   where the body names none, which is how the Python service refuses: with
 *   an `error` and no reason.
 */
function reasonIn(body) {
  return body && typeof body === "object" && "reason" in body
    && typeof body.reason === "string" ? body.reason : null;
}

/**
 * Reads the reason out of an answer to something sent.
 * @param {Response} answer - What the service answered. Read from a copy, so
 *   the caller can still read the answer itself.
 * @returns {Promise<string | null>} The reason, or null where the body is not
 *   JSON or names none.
 */
async function reasonOf(answer) {
  try {
    return reasonIn(await answer.clone().json());
  } catch {
    return null;
  }
}

/**
 * Whether something sent was refused because the password is missing.
 * @param {Response} answer - What the service answered.
 * @param {string | null} reason - The reason it names, as `reasonOf` read it.
 * @returns {boolean} True for a 403 that names `password.required`, or that
 *   names no reason at all, which is how the Python service refuses. False for
 *   a 403 with another reason, such as `request.another-origin`, which a
 *   password would not change, and for every other status.
 */
function isForWantOfThePassword(answer, reason) {
  return answer.status === Status.Forbidden
    && (reason === null || reason === PASSWORD_REQUIRED);
}

/**
 * Fetches one of the service's answers.
 * @template {keyof GetAnswers} Route
 * @param {Route} route - The path, such as "/api/status".
 * @param {Record<string, string>} [query] - What to ask with, which goes onto
 *   the address.
 * @param {number} [limitMs] - How long the answer may take, in milliseconds.
 *   `READ_TIMEOUT_MS` by default.
 * @returns {Promise<GetAnswers[Route] | null>} The parsed answer, or null when
 *   the service cannot be reached, refused, or has not answered in full within
 *   `limitMs`, because a page that throws tells the reader less than one that
 *   says it has lost contact.
 *
 * A refusal for want of a session is handed to `session.js`, which stops the
 * polls and puts up the sign-in. Every other refusal is null like no contact.
 */
async function ask(route, query, limitMs = READ_TIMEOUT_MS) {
  const address = query ? `${route}?${new URLSearchParams(query)}` : route;
  try {
    const answer = await fetch(address, {
      cache: "no-store",
      signal: AbortSignal.timeout(limitMs),
    });
    const body = await answer.json();
    if (answer.ok) return body;
    if (reasonIn(body) === PASSWORD_REQUIRED) readingRefused();
    return null;
  } catch {
    return null;
  }
}

/**
 * Sends something to the service and reads its answer.
 * @param {string} route - The path.
 * @param {object} [body] - What to send, where the route takes something.
 * @returns {Promise<Response|null>} The answer, or null when the service
 *   cannot be reached.
 *
 * The session rides along in a cookie the browser sets and this page never
 * sees, so nothing here carries a secret and nothing here can leak one.
 */
async function send(route, body) {
  try {
    return await fetch(route, {
      method: "POST",
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(OPERATION_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
}

/**
 * Asks the service to do something, and asks for the password where it is
 * wanted.
 * @template {keyof PostAnswers} Route
 * @param {Route} route - Where to send it.
 * @param {object} [body] - What to send, where the route takes something.
 * @returns {Promise<PostAnswers[Route] | PasswordNotGiven | null>} What it
 *   answered, whatever the status, or what this says itself where nobody gave
 *   the password, or null on no contact.
 *
 * Only a 403 for want of the password asks for it: one that names
 * `password.required`, or one that names no reason at all, which is how the
 * Python service refuses. A 403 with another reason, such as
 * `request.another-origin`, is a refusal a password would not change, so it
 * is handed back to be said in words.
 */
async function tell(route, body) {
  let answer = await send(route, body);
  if (answer === null) return null;

  /* Refused for want of the password. Ask for it and do what was asked, rather
     than reporting a failure the reader would have to interpret. */
  if (isForWantOfThePassword(answer, await reasonOf(answer))) {
    const accepted = await signInFor(t("ask.password.needed"));
    if (!accepted) return { ok: false, reason: "password.not-given" };
    answer = await send(route, body);
    if (answer === null) return null;
  }

  try {
    return await answer.json();
  } catch {
    return null;
  }
}

/**
 * Runs one of the three operations and reports what came of it.
 * @param {typeof Kiosk[keyof typeof Kiosk]} route - One of Kiosk.
 * @param {string} working - What to say while it happens.
 */
async function operate(route, working) {
  setBusy(true, working);
  endOperation(await tell(route));
  refresh();
}

export {
  KEPT_HEADER,
  READ_TIMEOUT_MS,
  TERMINAL,
  Kiosk,
  Board,
  Saved,
  Status,
  reasonOf,
  isForWantOfThePassword,
  Software,
  ask,
  send,
  tell,
  operate,
};
