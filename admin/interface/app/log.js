/* The Log window: the kernel's current log and the older log it moved aside at
 * its size limit, each read as text when it is chosen. Only the chosen log is
 * read, so the page holds no log that is not on the screen.
 */

import { t } from "../strings.js";
import { latestOnly } from "./latest.js";
import { askForPassword } from "./panels.js";
import { byId, targetName, theWindow } from "./page.js";

/** The window, as the markup names it. */
const LOG = "log";

/** The current log's route: the entry `log` of the service's list of files. */
const CURRENT_ROUTE = "/api/file/log";

/** The older log's route: the entry `log-older` of the service's list of files. */
const OLDER_ROUTE = "/api/file/log-older";

/** The route of the log the window shows; the current log at the start. */
let chosen = CURRENT_ROUTE;

/** The reads of the window. An answer that comes after a later read has
 *  started is dropped, so a slow log never writes over the one chosen after it. */
const reads = latestOnly();

/**
 * Reads one of the logs. A refusal for want of the password asks for it, and
 * reads again once it has been given.
 * @param {string} route - The file's route.
 * @returns {Promise<Response | null>} The answer, or null where the service
 *   cannot be reached.
 */
async function readLog(route) {
  try {
    let answer = await fetch(route, { cache: "no-store" });
    if (answer.status === 403 && await askForPassword(t("ask.password.needed"))) {
      answer = await fetch(route, { cache: "no-store" });
    }
    return answer;
  } catch {
    return null;
  }
}

/**
 * What the window says where a log cannot be shown.
 * @param {string} route - The file's route.
 * @param {Response | null} answer - What the service answered, or null.
 * @returns {string} The sentence, from the catalog.
 */
function noteFor(route, answer) {
  if (answer?.status === 503) return t("log.busy");
  return t("log.unreadable");
}

/**
 * Whether an answer says that the older log is not on the card. That is the
 * normal case, because the kernel moves a log aside only once it reaches its
 * size limit, so the window says it in the log's place and nothing harsher.
 * @param {string} route - The file's route.
 * @param {Response | null} answer - What the service answered, or null.
 * @returns {boolean} True for the older log's route answered with 404.
 */
function olderAbsent(route, answer) {
  return answer?.status === 404 && route === OLDER_ROUTE;
}

/**
 * Shows one of the logs, or the reason it cannot be shown.
 * @param {string} route - The file's route.
 */
async function showLog(route) {
  const current = reads.start();
  const answer = await readLog(route);
  if (!current()) return;
  const shown = answer?.ok === true;
  const absent = olderAbsent(route, answer);
  const text = shown ? await answer.text() : absent ? t("log.older-absent") : "";
  if (!current()) return;
  byId("log-text").textContent = text;
  byId("log-note").textContent = shown || absent ? "" : noteFor(route, answer);
  byId("log-explain").hidden = absent;
  byId("log-absent-note").hidden = !absent;
}

/**
 * Chooses which log the window shows, and reads it.
 * @param {string} route - The file's route.
 */
function choose(route) {
  chosen = route;
  byId("log-current").toggleAttribute("chosen", route === CURRENT_ROUTE);
  byId("log-older").toggleAttribute("chosen", route === OLDER_ROUTE);
  showLog(route);
}

/**
 * Reads the chosen log again, where the window is open. For a board that has
 * started again, whose log is a new one. Nothing is read while the window is
 * closed.
 */
function readTheLogAgain() {
  const window_ = theWindow(LOG);
  if (window_ && !window_.hidden) showLog(chosen);
}

/**
 * Reads the chosen log each time the window opens, and reads the one chosen
 * when a button is pressed. Nothing is read while the window is closed. Wired
 * once.
 */
function wireLog() {
  byId("log-current").addEventListener("click", () => choose(CURRENT_ROUTE));
  byId("log-older").addEventListener("click", () => choose(OLDER_ROUTE));
  document.addEventListener("nx-open", (event) => {
    if (targetName(event.target) === LOG) showLog(chosen);
  });
}

export { readTheLogAgain, wireLog };
