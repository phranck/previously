/* Whether the service reads to this browser, and the one sign-in that is put
 * up when it does not.
 *
 * The Python service reads to anybody and wants the password only for a
 * change. The kernel's admin keeps every reading behind a session as well
 * (P059), and refuses one without it with `password.required`. Which of the
 * two is answering cannot be read off `GET /api/session` beforehand: a browser
 * that is not signed in reads from one and is refused by the other. So the
 * refusal decides, and this is the one place that hears it.
 *
 * Every poll on the page asks `mayPoll` before it asks the service, so a
 * refusal stops all of them at once rather than each one walking into it again
 * every few seconds.
 */

import { t } from "../strings.js";
import { askForASession, askForPassword } from "./panels.js";

/** What the service names a request it refuses for want of a session. */
const PASSWORD_REQUIRED = "password.required";

/**
 * Where this page stands with the service's session.
 *
 * - `Reading`: the service answers what the page reads, with a session or
 *   because it needs none. The polls run. The page starts here, and the first
 *   refusal says otherwise.
 * - `Asking`: a reading was refused for want of a session and the sign-in is
 *   up. Nothing polls, and a second refusal puts up no second panel.
 * - `Declined`: the sign-in was dismissed. Nothing polls until somebody acts:
 *   opening a window or pressing a button reads or sends something, and a
 *   refusal of that puts the sign-in up again.
 */
const Session = /** @type {const} */ ({
  Reading: "reading",
  Asking: "asking",
  Declined: "declined",
});

/** Where the page stands now, one of Session. Session.Reading to begin with.
 *  @type {typeof Session[keyof typeof Session]} */
let state = Session.Reading;

/** The password panel that stands, as the promise of its answer, or null
 *  where none does. Every way to a panel goes through it, so a refused
 *  reading, a refused button and the menu's entry never put up two.
 *  @type {Promise<boolean> | null} */
let standing = null;

/** What to read again once a session exists, in the order it was given.
 *  @type {(() => void)[]} */
const readAgain = [];

/**
 * Whether a poll may ask the service now.
 * @returns {boolean} True while the page is `Reading`, false while the
 *   sign-in stands or was dismissed.
 */
function mayPoll() {
  return state === Session.Reading;
}

/**
 * Whether what the page shows is missing for want of a session rather than
 * for want of contact.
 * @returns {boolean} True while the page is `Asking` or `Declined`.
 */
function isSignedOut() {
  return state !== Session.Reading;
}

/**
 * Says what to read again once a session exists.
 * @param {() => void} again - Called after a sign-in that the page needed,
 *   once per sign-in. A poll needs none of this, because it runs again on its
 *   own once `mayPoll` says it may; this is for what is read once, such as
 *   the tree and the update settings.
 */
function whenSignedIn(again) {
  readAgain.push(again);
}

/**
 * Puts up a password panel unless one stands, and hears how it ended.
 * @param {() => Promise<boolean>} question - Puts the panel up.
 * @returns {Promise<boolean>} Whether a session exists now. Where a panel
 *   stands already, its answer.
 */
function oneAtATime(question) {
  standing ??= question().then((accepted) => {
    standing = null;
    if (accepted) opened();
    return accepted;
  });
  return standing;
}

/** Goes back to reading after a sign-in, and reads again what was missed,
 *  where the page had stopped. */
function opened() {
  if (state === Session.Reading) return;
  state = Session.Reading;
  for (const again of readAgain) again();
}

/**
 * Asks for a session, for something that was refused without one.
 * @param {string} why - A first line saying what prompted it.
 * @returns {Promise<boolean>} Whether a session exists now.
 */
function signInFor(why) {
  return oneAtATime(() => askForASession(why));
}

/**
 * Puts the menu's question about the password: a sign-in, a claim, or a new
 * password for a browser that is signed in.
 * @returns {Promise<boolean>} Whether this browser may now change something.
 */
function askAboutThePassword() {
  return oneAtATime(() => askForPassword());
}

/**
 * Hears that the service refused a reading for want of a session.
 *
 * Stops every poll at once and puts the sign-in up, once: a refusal while it
 * stands changes nothing. Dismissed, the page stays signed out until a
 * refusal comes from somebody acting.
 */
function readingRefused() {
  if (state === Session.Asking) return;
  state = Session.Asking;
  signInFor(t("ask.password.to-read")).then((accepted) => {
    if (!accepted) state = Session.Declined;
  });
}

export {
  PASSWORD_REQUIRED,
  Session,
  mayPoll,
  isSignedOut,
  whenSignedIn,
  signInFor,
  askAboutThePassword,
  readingRefused,
};
