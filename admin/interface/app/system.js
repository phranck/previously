/* What the whole system is doing, and therefore what can be done from here.
 *
 * Restarting NeXTSTEP, changing the machine, restarting the board and replacing
 * this tool all change what every window may offer, not only the one they were
 * started from. So the state is held here, once, and every control that changes
 * something says what it needs and is switched from here whenever the state
 * moves. A window deciding for itself is how a machine could be double clicked
 * in the File Viewer while the About window was in the middle of a change.
 */

import { t } from "../strings.js";
import { show } from "./page.js";

/** What a control needs before it can be used. */
const Needs = /** @type {const} */ ({
  /** Contact with the service and nothing under way: everything that changes
   *  the machine, its disks, the board or this tool. */
  Quiet: "quiet",
  /** Contact with the service and an emulator that is running: a picture of
   *  its screen. */
  Screen: "screen",
  /** Contact with the service and nothing more: keeping a configuration or
   *  taking a picture away, which touch neither the machine nor the board. */
  Contact: "contact",
});

/** One of Needs. @typedef {typeof Needs[keyof typeof Needs]} Need */

/** Whether the last status arrived. False until the first one has, because
 *  nothing is known about a system that has not answered yet. */
let reachable = false;

/** Whether the emulator was running at the last status. */
let running = false;

/** Whether a status from the board's current boot has shown the NeXT running.
 *  False until one has, and again at every status from another boot. */
let ranThisBoot = false;

/** Whether the last status showed the NeXT switched off on its own: not
 *  running and not held off by the admin, after it ran on this boot. That is
 *  the NeXT behind Previous's Switched Off message. A NeXT that has not run on
 *  this boot, such as one waiting to be set up, shows no such message. False
 *  until a status has said so, and kept while no status arrives. */
let switchedOff = false;

/** What this page has set going and is waiting for, or null. An operation
 *  that lasts until the board is back carries the boot it was started on.
 *  `announced` is true for one the page started on its own reading of the
 *  status, because the kernel said the board is about to restart or switch
 *  off or because contact was lost while the NeXT stood switched off, and
 *  false for one started from this page. A status from the boot it was
 *  started on that announces nothing ends one that was announced.
 *  @type {{words: string, untilBack: boolean, boot: string | null, announced: boolean} | null} */
let operation = null;

/** Which boot of the board the last status came from, or null before one has
 *  said.
 *  @type {string | null} */
let boot = null;

/** What the busy lines say for each announcement the status member `power`
 *  can make, by its value, as catalog keys. They are the words the Raspberry
 *  Pi window's own two buttons start their operations with (`board.js`), so a
 *  restart reads the same whoever asked for it. `null`, or no member at all as
 *  the Python service sends it, announces nothing.
 *  @type {Record<string, string>} */
const ANNOUNCED = {
  restart: "busy.board-restart",
  off: "busy.board-poweroff",
};

/** What the busy lines say, as a catalog key, when contact is lost while the
 *  NeXT stands switched off. Restart Previously and Power Off Previously in the
 *  Switched Off message take the board away at once, before any status can
 *  announce it, so the page cannot tell the two apart and says what is true of
 *  both. */
const LOST_WHILE_SWITCHED_OFF = "busy.board-restart-or-off";

/** What to do once the board answers from another boot than the last status
 *  did, in the order it was given. Empty to begin with; `app.js` hands it what
 *  the open windows read again.
 *  @type {(() => void)[]} */
const backAgain = [];

/** Which jobs of the privileged helper are under way, by the window that
 *  watches them. The helper takes one job at a time whoever asked for it.
 *  @type {Record<string, boolean>} */
const helping = {};

/** Every control that changes something, with what it needs and the condition
 *  of its own beside that.
 *  @type {{selector: string, needs: Need, own: () => boolean}[]} */
const held = [];

/**
 * Puts a control under the system's state.
 * @param {string} selector - Where it is, as querySelector takes it.
 * @param {Need} needs - One of Needs.
 * @param {() => boolean} [own] - What the control itself asks on top, such as
 *   an emulator that is running before it can be stopped. Read every time the
 *   controls are drawn, so it answers about now.
 */
function hold(selector, needs, own = () => true) {
  held.push({ selector, needs, own });
}

/**
 * Whether something needing that may be done now.
 * @param {Need} needs - One of Needs.
 * @returns {boolean}
 */
function may(needs) {
  return whyNot(needs) === "";
}

/**
 * Why something needing that may not be done now.
 * @param {Need} needs - One of Needs.
 * @returns {string} The sentence for it, or "" where it may.
 */
function whyNot(needs) {
  if (!reachable) return t("hold.away");
  if (needs === Needs.Contact) return "";
  if (operation) return t("hold.working");
  if (Object.values(helping).some(Boolean)) return t("hold.helper");
  if (needs === Needs.Screen && !running) return t("grab.idle");
  return "";
}

/**
 * Lets an action go ahead, or says in a note why it cannot.
 * @param {Need} needs - One of Needs.
 * @param {string} note - The note of the window it was asked from.
 * @returns {boolean} Whether to go ahead.
 *
 * For the actions that are reached by a gesture rather than by a button, such
 * as a double click in the File Viewer or an entry of its context menu: a
 * button is held off, and a gesture has to be refused where it lands.
 */
function allowed(needs, note) {
  const why = whyNot(needs);
  if (why) {
    show(note, why);
    refused.set(note, needs);
  }
  return !why;
}

/** The notes that say why something was refused, with what it needed, so each
 *  is taken away once that is possible again. Left standing, it would go on
 *  saying something is being changed after the change is over.
 *  @type {Map<string, Need>} */
const refused = new Map();

/**
 * Takes in what the service last said about the machine.
 * @param {{running: boolean, held?: boolean, boot?: string | null, power?: string | null} | null} status -
 *   What /api/status answered, or null where nothing did.
 * @param {boolean} [signedOut] - Whether a null status is missing for want of
 *   a session rather than for want of contact. False by default.
 *
 * An operation that takes the board away is over when the board answers from
 * another boot, and not before: its own request comes back long before the
 * board does. A status that failed in between is no sign of it, because a
 * reading that falls into the restart fails only for as long as the board is
 * away. A status from another boot than the last one also hands the page what
 * `whenBack` was given, whatever was under way, because a board that restarted
 * without a word from anybody ended the streams of the open windows as well.
 *
 * A status whose `power` announces a restart or a switching off starts the
 * operation for it, where nothing is under way, as the Raspberry Pi window's
 * own button would. A status from the same boot that announces nothing ends
 * an operation started that way, because the kernel took the request back.
 *
 * A lost contact after a status that showed the NeXT switched off starts the
 * operation for a restart or a switching off of the board, where nothing is
 * under way, because that is what the Switched Off message's own two entries
 * do. It ends like an announced one, so a contact that comes back from the
 * same boot ends it as well.
 */
function heard(status, signedOut = false) {
  reachable = status !== null;
  running = Boolean(status?.running);
  const backFrom = boot;
  if (status?.boot) {
    if (operation?.untilBack && operation.boot && status.boot !== operation.boot) {
      operation = null;
    }
    if (status.boot !== boot) ranThisBoot = false;
    boot = status.boot;
  }
  if (status) {
    followTheAnnouncement(status.power ?? null);
    ranThisBoot ||= status.running;
    switchedOff = ranThisBoot && !status.running && !status.held;
  } else if (!signedOut && switchedOff && !operation) {
    operation = { words: t(LOST_WHILE_SWITCHED_OFF), untilBack: true, boot, announced: true };
  }
  drawTheSystem();
  if (backFrom !== null && boot !== backFrom) {
    for (const again of backAgain) again();
  }
}

/**
 * Whether the last status showed the NeXT switched off on its own, as behind
 * Previous's Switched Off message.
 * @returns {boolean} True from such a status until one says otherwise, and
 *   while no status arrives in between.
 */
function standsSwitchedOff() {
  return switchedOff;
}

/**
 * Starts or ends the operation for what the status announces.
 * @param {string | null} power - The status member `power`: a key of
 *   `ANNOUNCED`, or null where nothing is announced.
 *
 * Draws nothing, because `heard` draws once it has taken in the whole status.
 */
function followTheAnnouncement(power) {
  const words = power === null ? undefined : ANNOUNCED[power];
  if (words && !operation) {
    operation = { words: t(words), untilBack: true, boot, announced: true };
  } else if (!words && operation?.announced && operation.boot === boot) {
    operation = null;
  }
}

/**
 * Says what to do once the board answers from another boot.
 * @param {() => void} again - Called once for every status whose `boot`
 *   differs from the one before it, after the system's state has taken that
 *   status in. Never for the first status the page hears, since there is no
 *   boot before it.
 */
function whenBack(again) {
  backAgain.push(again);
}

/**
 * Starts an operation: every control that changes something goes off, and
 * every window with a busy line says what is happening.
 * @param {string} words - What is happening.
 * @param {boolean} [untilBack] - Whether it lasts until the board answers from
 *   another boot, which is what a restart of the board does. A board that is
 *   switched off never does, and the operation then stands for as long as the
 *   page is open. False by default, for an operation that ends with `end()`.
 */
function begin(words, untilBack = false) {
  operation = { words, untilBack, boot, announced: false };
  drawTheSystem();
}

/** Ends the operation that is running, if any. */
function end() {
  operation = null;
  drawTheSystem();
}

/**
 * Says whether a job of the privileged helper is under way.
 * @param {string} watcher - The window that watches it.
 * @param {boolean} busy - Whether one is.
 */
function helperIs(watcher, busy) {
  if (Boolean(helping[watcher]) === busy) return;
  helping[watcher] = busy;
  drawTheSystem();
}

/** Draws every busy line and every held control from the state there is, and
 *  takes away every refusal that no longer holds. */
function drawTheSystem() {
  for (const line of document.querySelectorAll(".busy")) {
    line.textContent = operation?.words ?? "";
  }
  for (const [note, needs] of refused) {
    if (!may(needs)) continue;
    show(note, "");
    refused.delete(note);
  }
  holdTheControls();
}

/**
 * Switches every held control on or off.
 *
 * A button by its own `disabled`, and anything else by the attribute, which is
 * how the kit greys a menu entry. Exported so a control that turned itself off
 * for a moment, such as Grab's while it fetches, hands itself back here.
 */
function holdTheControls() {
  for (const { selector, needs, own } of held) {
    const control = document.querySelector(selector);
    if (!control) continue;
    const off = !may(needs) || !own();
    if (control instanceof HTMLButtonElement) control.disabled = off;
    else control.toggleAttribute("disabled", off);
  }
}

export {
  Needs,
  hold,
  may,
  allowed,
  heard,
  standsSwitchedOff,
  whenBack,
  begin,
  end,
  helperIs,
  holdTheControls,
};
