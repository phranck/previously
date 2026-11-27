/* The panels that ask before something changes, and the one that signs in. */

import { NxAsk } from "../nextstep.js";
import { t } from "../strings.js";
import { byId } from "./page.js";
import { Status, ask, isForWantOfThePassword, reasonOf, send } from "./service.js";
import { Art, say } from "./words.js";

/** @typedef {import("../nextstep.js").Question} Question */
/** @typedef {import("../answers.js").SessionAnswer} SessionAnswer */
/** @typedef {import("../answers.js").Said} Said */

/** What the kernel's admin names a claim that did not bring the code its
 *  screen shows, or brought another one. */
const CLAIM_CODE_REFUSED = "claim.code-refused";

/**
 * The one word and the one assumption every panel needs, put in front of what
 * the caller says.
 * @param {Question} question - As the kit's ask takes it.
 * @returns {Question} The same, with the safe button named and the acting one
 *   treated as dangerous until the caller says otherwise.
 *
 * The kit holds no words of its own, so they are named here and nowhere else.
 * Only the safe button has a word that fits everywhere, because Cancel says
 * the same thing whatever was asked. The acting button never does: its label
 * is the verb naming what it will do, so every caller names it and there is no
 * default to fall back to. A panel whose acting button said Yes would be one
 * whose text has to be read before it can be answered.
 *
 * Dangerous by default, which turns the kit's own default round, and the kit
 * is the one following the chapter. The reason is what these panels are for:
 * of the twenty, fourteen stop a running machine or take something away that
 * does not come back, and a panel is put up here precisely because something
 * is about to be lost. Written the other way round, a panel added later and
 * not thought about would answer the Return key, and the failure would be
 * silent and irreversible. This way it costs a click that was not needed.
 */
function worded(question) {
  return { cancel: t("button.cancel"), dangerous: true, ...question };
}

/**
 * Puts a question.
 * @param {Question} question
 * @returns {Promise<boolean>} Whether the acting button was pressed.
 */
function askPanel(question) {
  return byId("ask", NxAsk).ask(worded(question));
}

/**
 * Puts a question that needs something typed.
 * @param {Question} question
 * @returns {Promise<string|null>} What was typed, or null.
 */
function askPanelFor(question) {
  return byId("ask", NxAsk).askFor(worded(question));
}

/**
 * The lines of a panel that have something to say.
 * @param {(string | false | null | undefined)[]} parts - Each line, or
 *   nothing where a line does not apply.
 * @returns {string[]} The lines there are, in their order.
 */
function linesOf(parts) {
  /** @type {string[]} */
  const lines = [];
  for (const part of parts) if (part) lines.push(part);
  return lines;
}

/**
 * Puts whichever question about the password this machine is due.
 * @param {string} [why] - A first line saying what prompted it.
 * @returns {Promise<boolean>} Whether this browser may now change something.
 *
 * Three states and one entry point, because whoever reaches this wants to get
 * past it rather than to know which of the three they are in. A machine nobody
 * has claimed asks for a password to set, one that is claimed asks for the
 * password it has, and a browser that is already signed in is offered a new
 * one, which is how a password is changed without going near the Pi.
 */
async function askForPassword(why) {
  const state = await ask("/api/session");
  if (state === null) return false;
  if (state.signed_in) return chooseThePassword(why ?? "", "ask.password.change", state);
  return claimOrSignIn(why, state);
}

/**
 * Asks for a session, for something the service refused without one.
 * @param {string} why - A first line saying what prompted it.
 * @returns {Promise<boolean>} Whether a session exists now.
 *
 * Unlike `askForPassword` it never offers a new password. The refusal is the
 * service's word that this request carried no session, whatever
 * `GET /api/session` says a moment later, so the panel asks for the password
 * even then. Taking `signed_in` at its word instead would read again into the
 * same refusal, which is the loop this exists to prevent.
 */
async function askForASession(why) {
  const state = await ask("/api/session");
  if (state === null) return false;
  return claimOrSignIn(why, state);
}

/**
 * Asks for a password to set on a machine nobody has claimed, and for the one
 * it has otherwise.
 * @param {string | undefined} why - A first line saying what prompted it.
 * @param {SessionAnswer} state - What /api/session answered.
 * @returns {Promise<boolean>} Whether a session exists now.
 */
function claimOrSignIn(why, state) {
  return state.claimed ? signIn(why)
    : chooseThePassword(why ?? "", "ask.password.unclaimed", state);
}

/**
 * The sentence for what the service refused with, where it names a reason.
 * @param {Response} answer - What the service answered.
 * @param {string} otherwise - What to say where it names none, as the Python
 *   service refuses.
 * @returns {Promise<string>} The catalog's sentence for the reason, or
 *   `otherwise`.
 */
async function complaintFor(answer, otherwise) {
  const reason = await reasonOf(answer);
  return reason ? say(/** @type {Said} */ ({ reason })) : otherwise;
}

/**
 * Asks for the password this machine has, until it is given or the panel is
 * dismissed.
 * @param {string} [why] - A first line saying what prompted it.
 * @returns {Promise<boolean>} Whether the service accepted it.
 */
async function signIn(why) {
  let complaint = why;

  for (;;) {
    const typed = await askPanelFor({
      name: t("ask.password.title"),
      text: linesOf([complaint, t("ask.password.sign-in")]),
      icon: Art.Computer,
      confirm: t("button.use"),
      secret: true,
      dangerous: false,
    });
    if (typed === null) return false;

    const answer = await send("/api/session", { password: typed });
    if (answer === null) return false;
    if (answer.ok) return true;
    /* A service that has been asked too often says so, because the next
       attempt will fail however right it is. Anything else that is not a
       wrong password, such as a locked password file, is said as the service
       names it. */
    if (answer.status === Status.Forbidden) complaint = t("ask.password.wrong");
    else if (answer.status === Status.TooManyRequests) complaint = t("ask.password.too-often");
    else complaint = await complaintFor(answer, t("ask.password.wrong"));
  }
}

/**
 * Asks for the one-time code a machine nobody has claimed shows on its screen.
 * @param {string} complaint - A first line saying why it is asked again, or
 *   empty the first time.
 * @returns {Promise<string|null>} What was typed, or null where the panel was
 *   dismissed.
 *
 * Shown as typed rather than hidden: it stands on the Pi's screen for anybody
 * in the room, and it is good for one claim.
 */
function askForTheCode(complaint) {
  return askPanelFor({
    name: t("ask.password.title"),
    text: linesOf([complaint, t("ask.password.code")]),
    icon: Art.Computer,
    confirm: t("button.use"),
    dangerous: false,
  });
}

/**
 * Asks for a password to set, until one is accepted or the panel is dismissed.
 * @param {string} why - A first line saying what prompted it, which is
 *   empty rather than absent where there is none. Not optional, because two
 *   required parameters follow it.
 * @param {string} what - Which sentence explains the question, by its key.
 * @param {SessionAnswer} state - What /api/session answered, which says how
 *   short a password may be. Read from the service rather than stated here,
 *   so the rule lives where it is enforced.
 * @returns {Promise<boolean>} Whether one was set.
 *
 * The kernel's admin claims a machine only with the code its screen shows
 * (P132), and the Python service knows no code. So the password goes alone
 * first, and the code is asked for where the service refuses for want of it,
 * then sent with the same password on every try after that.
 */
async function chooseThePassword(why, what, state) {
  let complaint = why;
  /** The code the screen shows, once somebody has typed it, null before.
   *  @type {string | null} */
  let code = null;

  for (;;) {
    const typed = await askPanelFor({
      name: t("ask.password.title"),
      text: linesOf([complaint, t(what),
                     t("ask.password.length", { least: state.smallest })]),
      icon: Art.Computer,
      confirm: t("button.use"),
      secret: true,
      dangerous: false,
    });
    if (typed === null) return false;

    let answer = await send("/api/password", code === null
      ? { password: typed } : { password: typed, code });
    if (answer === null) return false;
    let reason = await reasonOf(answer);
    while (reason === CLAIM_CODE_REFUSED) {
      /* The first time it is simply asked for. After that the code given was
         not the one on the screen. */
      code = await askForTheCode(code === null ? "" : t("told.claim.code-refused"));
      if (code === null) return false;
      answer = await send("/api/password", { password: typed, code });
      if (answer === null) return false;
      reason = await reasonOf(answer);
    }
    if (answer.ok) return true;
    /* Somebody else claimed this machine while the panel stood open, so what
       is due now is the password they chose rather than one of ours. */
    if (isForWantOfThePassword(answer, reason)) return signIn(t("ask.password.needed"));
    complaint = answer.status === Status.BadRequest ? tooShortOrTooLong(typed, state)
      : await complaintFor(answer, t("ask.password.not-kept"));
  }
}

/**
 * Says which end of the rule a refused password missed.
 * @param {string} typed - What was typed.
 * @param {SessionAnswer} state - What /api/session answered, which says how
 *   short and how long a password may be.
 * @returns {string} The sentence for it.
 *
 * Counted in characters as the service counts them, which is by code point,
 * so a password of emoji is measured the way it is judged.
 */
function tooShortOrTooLong(typed, state) {
  return [...typed].length > state.largest
    ? t("ask.password.too-long", { most: state.largest })
    : t("ask.password.too-short");
}

export {
  askPanel,
  askPanelFor,
  askForPassword,
  askForASession,
  linesOf,
  tooShortOrTooLong,
};
