/* What the machine is doing, and the three buttons that change it. */

import { t, writeTitle, writeWords } from "../strings.js";
import { heardCapabilities } from "./capabilities.js";
import { drawTheMenu } from "./menu.js";
import { isAStatus } from "./outcome.js";
import { byId, show, theWindow } from "./page.js";
import { askPanel } from "./panels.js";
import { drawPi } from "./pi.js";
import { Kiosk, READ_TIMEOUT_MS, ask, operate } from "./service.js";
import { askAboutThePassword, isSignedOut } from "./session.js";
import { Needs, begin, end, heard, hold, standsSwitchedOff } from "./system.js";
import { markCurrent } from "./viewer.js";
import { Art, NOTHING, changedLine, cpuOf, machineArt, modelOf, nameOf, say, screenOf, since, writtenLine } from "./words.js";

/** @typedef {import("../answers.js").StatusAnswer} StatusAnswer */
/** @typedef {import("../answers.js").Said} Said */
/** @typedef {import("../nextstep.js").NxMenuItem} NxMenuItem */

/**
 * Draws the state of the machine into the info window.
 * @param {StatusAnswer | null} status - What /api/status answered, or an
 *   outcome that carries it, or null. Only an answer that has just arrived,
 *   because what it says the backend offers is taken in as the newest word.
 *
 * And hands it to the system's state, which every control that changes
 * something follows, in this window and in every other, and what it says the
 * backend offers to `capabilities.js`.
 */
function drawStatus(status) {
  const state = byId("info-state");
  lastStatus = status;
  drawWhatThisMachineIs(status);

  if (status === null) {
    /* Nothing can be asked of a machine that is not answering, and while it
       restarts it will not answer for a minute or two. A machine that answers
       and keeps its readings behind the password is a different thing, and
       saying it is unreachable would send somebody to look at the network. */
    const signedOut = isSignedOut();
    state.replaceChildren(document.createTextNode(
      t(signedOut ? "state.signed-out" : "state.unreachable")));
    show("info-caption", t(signedOut ? "info.signed-out" : "info.no-contact"));
    heard(null, signedOut);
    return;
  }

  /* The lamp carries the state as a shape as well as a color, because color
     alone asks the reader to compare two small squares. */
  const lamp = document.createElement("span");
  lamp.className = "lamp";
  if (!status.running) lamp.style.background = "var(--dark)";

  /* Three states, not two. Held down means somebody switched it off from here
     and nothing will start it again; stopped without a hold means it went away
     on its own, which is a different thing and worth saying differently. */
  /* Four states, and the fourth is the one a fresh machine is in. A Pi with
     nothing installed is not stopped and not switched off: there is nothing
     there to be either, and saying "stopped" would read as a fault. */
  const isNew = status.ready?.set_up === false;
  let words = t("state.stopped");
  if (status.running) words = t("state.running", { since: since(status.uptime_seconds) });
  else if (isNew) words = t("state.not-set-up");
  else if (status.held) words = t("state.held");
  /* The file has been written since this machine started, so it holds a
     machine nobody has tried. It marks the machine in the shelf, and the file
     line below says it in words, because a texture explains nothing on its
     own. */
  const untried = Boolean(status.file?.newer_than_the_machine);
  state.replaceChildren(lamp, document.createTextNode(" " + words));

  /* "kommt zurück" is done when it is back, and the note should not still be
     saying it. So a note is kept until the machine is in a different state
     than it was when the note was written, and then it goes. */
  const nowState = `${status.running}/${status.held}/${status.configuration?.catalogue}`;
  if (noteState === JUST_WRITTEN) {
    noteState = nowState;
  } else if (noteState !== null && noteState !== nowState) {
    show("kiosk-note", "");
    noteState = null;
  }

  heard(status);
  /* What the backend offers rides along with every status, so a backend that
     changes under the page is believed at the next one. */
  heardCapabilities(status);

  /* A machine with nothing on it says so and is offered the one thing that can
     be done with it. Before the console, because that one is also missing on a
     fresh Pi and "switching on will do nothing" is true and unhelpful: there is
     nothing to switch on yet. */
  if (isNew) {
    show("kiosk-note", t("note.not-set-up"));
    offerTheInstaller();
  } else if (!status.console_active) {
    /* Without the console session there is nothing waiting to start the
       emulator again, so switching it on would report success and do nothing.
       Saying so here is the only place that failure becomes visible. */
    show("kiosk-note", t("note.no-console"));
  }

  const machine = status.configuration;
  if (!machine) {
    show("info-caption", t(isNew ? "info.not-set-up" : "info.unreadable"));
    const empty = ["info-cpu", "info-ram", "info-screen", "info-disk",
                   "info-file", "info-written"];
    for (const id of empty) show(id, NOTHING);
    show("file-note", "");
    return;
  }

  show("info-caption", nameOf(machine));
  markCurrent(machine.catalogue, untried);

  show("info-file", changedLine(status.file));
  show("info-written", writtenLine(status.file));
  /* Only on a clear no. A status without the file says nothing about who
     wrote it, and the note would then claim a change nobody made. */
  show("file-note", status.file?.written_by_us === false ? t("note.changed-outside") : "");
  show("info-cpu", cpuOf(machine));
  show("info-ram", t("machine.memory", { mb: machine.memory_mb }));
  show("info-screen", screenOf(machine));
  show("info-disk", machine.disk ?? t("info.no-disk"));

  /* The same picture the boot ROM puts up while it tests this machine. Color
     plays no part in it: a NeXTstation Color stands in the same case as a gray
     one, and the line above says which tube is in it. */
  runningArt = machineArt(machine.enclosure);
  byId("info-icon").style.backgroundImage = `var(--${runningArt})`;
}

/** Whether the Installer has been put in front of somebody in this visit. Once
 *  per visit rather than once ever: a machine with nothing on it has nothing
 *  else to offer, so somebody coming back to the page is offered it again, and
 *  somebody who closed the window is left alone until they do. */
let offeredTheInstaller = false;

/**
 * Puts the Installer in front of somebody on a machine that has nothing on it.
 *
 * This is what a fresh installation opens into. Everything else in the
 * interface is about a machine that exists, and on a Pi where nothing has been
 * installed those windows have nothing to say: the honest answer is not an
 * empty Info window but the one window that can change that.
 */
function offerTheInstaller() {
  if (offeredTheInstaller) return;
  offeredTheInstaller = true;
  theWindow("installer")?.open();
}

/**
 * Draws the menu entry that says what the emulated machine is, or takes it
 * away.
 * @param {StatusAnswer | null} status - What /api/status answered, or null.
 *
 * It carries the machine's own name, so its words are written here rather than
 * taken from the catalog: `About NeXTcube Turbo`. On a Pi with nothing
 * installed there is no machine to be about, and an entry that opened a window
 * of em dashes would be a question with no answer, so it is not in the menu at
 * all.
 */
function drawWhatThisMachineIs(status) {
  const entry = /** @type {NxMenuItem | null} */ (
    document.querySelector('nx-menu-item[name="about"]'));
  if (!entry) return;

  const machine = status?.ready?.set_up ? status.configuration : null;
  if (machine) {
    /* The window says what the entry that opens it says. Two names for one
       window is two windows as far as anybody reading the screen is
       concerned. */
    const words = t("menu.about", { machine: modelOf(machine) });
    writeWords(entry, words);
    const window_ = theWindow("info");
    if (window_) writeTitle(window_, words);
  }

  /* `away` rather than `hidden`, because the menu owns that one: it hides
     every entry that belongs to another application each time the front
     window changes, and would put this one back. */
  const there = Boolean(machine);
  if (there === aboutIsThere) return;
  aboutIsThere = there;
  entry.toggleAttribute("away", !there);
  /* The menu works out what it shows when the front window changes, and this
     is neither, so it is asked again. */
  drawTheMenu();
}

/** Whether the entry about this machine is in the menu, so that the menu is
 *  drawn again when that changes and not twice a second when it does not.
 *  @type {boolean | null} */
let aboutIsThere = null;

/** The picture of the machine that is configured now, so a panel asking about
 *  it shows it rather than a generic computer. Set from every status. */
let runningArt = Art.Computer;

/** The last thing /api/status said, for the parts of the info window that are
 *  about the file rather than about a machine.
 *  @type {StatusAnswer | null} */
let lastStatus = null;

/** Written into noteState while a note is new and the state it describes has
 *  not been seen yet. */
const JUST_WRITTEN = Symbol("just written");

/** What the machine looked like when the note under the readings was written,
 *  JUST_WRITTEN before that has been seen, and null where there is no note.
 *
 *  The note says what was last asked for, so it has said everything it has to
 *  say once the machine has moved on from the state it was written in.
 *  @type {string | symbol | null} */
let noteState = null;

/**
 * Starts or ends an operation on the emulated machine, and says what.
 * @param {boolean} busy
 * @param {string} words - While busy, what is happening, which every busy line
 *   on the page shows until the work ends. Afterwards, what came of it, which
 *   is a note under the readings and goes once the machine has moved on.
 *
 * The system's state holds every control that changes something off for as
 * long as it runs. A change of machine takes it down and brings it back, and
 * the statuses in between say nothing about whether the change is over.
 */
function setBusy(busy, words) {
  if (busy) begin(words);
  else end();
  show("kiosk-note", busy ? "" : words);
  noteState = !busy && words ? JUST_WRITTEN : null;
}

/**
 * Ends an operation on the machine with what the service said about it.
 * @param {Said | null} answer - What `tell` handed over, or null on no
 *   contact.
 *
 * The status rides along with every answer to a change of the machine, so it
 * is drawn at once rather than at the next poll. Only where it is there: a
 * refusal carries none, and drawing it would say the machine had stopped.
 */
function endOperation(answer) {
  setBusy(false, answer === null ? t("note.no-service") : say(answer));
  if (isAStatus(answer)) drawStatus(answer);
}

/**
 * The warning before the emulator goes away.
 *
 * Always asked and always worded the same, because Previous tells us nothing
 * about what the guest is doing. A warning that appeared only sometimes would
 * teach the reader that its absence means safe, which we cannot know.
 * @param {string} what - The wording on the acting button.
 * @returns {Promise<boolean>}
 */
function warn(what) {
  return askPanel({
    name: t("ask.stop.title"),
    text: [t("ask.stop.how"), t("ask.stop.loss")],
    icon: runningArt,
    confirm: what,
  });
}

/** Whether there is a machine to switch on at all, which a Pi with nothing
 *  installed does not have. */
function isSetUp() {
  return lastStatus?.ready?.set_up !== false;
}

/** Wires the three buttons and the menu's own way to the password. */
function wireButtons() {
  document.querySelector('nx-menu-item[name="password"]')
    ?.addEventListener("click", () => askAboutThePassword());

  hold("#kiosk-start", Needs.Quiet, () => !lastStatus?.running && isSetUp());
  hold("#kiosk-stop", Needs.Quiet, () => Boolean(lastStatus?.running));
  hold("#kiosk-restart", Needs.Quiet, () => Boolean(lastStatus?.running));

  byId("kiosk-start").addEventListener("click",
    () => operate(Kiosk.Start, t("busy.starting")));

  byId("kiosk-stop").addEventListener("click", async () => {
    if (await warn(t("button.power-off"))) operate(Kiosk.Stop, t("busy.stopping"));
  });

  byId("kiosk-restart").addEventListener("click", async () => {
    if (await warn(t("button.restart"))) operate(Kiosk.Restart, t("busy.restarting"));
  });
}

/** How long a status may take, in milliseconds, while the last one showed the
 *  NeXT switched off. Restart Previously in the Switched Off message takes the
 *  board away before any status can say so, and a Pi 4 answers from its new
 *  boot about 13 s later. A reading that went out into the restart with
 *  `READ_TIMEOUT_MS` (10 s) is then still waiting, gets its answer from the new
 *  boot, and the page never notices that the board was away. A status from the
 *  Pi takes well under a second, so this limit runs out only where the board
 *  is gone. A slow answer that runs past it starts the restart line, and the
 *  next status from the same boot ends it again (`heard` in `system.js`). */
const SWITCHED_OFF_READ_TIMEOUT_MS = 2000;

/** Fetches the status and draws it, and the board's readings where its window
 *  is open. A window nobody is looking at costs nothing. */
async function refresh() {
  drawStatus(await ask("/api/status", undefined,
    standsSwitchedOff() ? SWITCHED_OFF_READ_TIMEOUT_MS : READ_TIMEOUT_MS));

  const window_ = theWindow("pi");
  if (window_ && !window_.hidden) drawPi(await ask("/api/pi"));
}

export {
  SWITCHED_OFF_READ_TIMEOUT_MS,
  drawStatus,
  endOperation,
  lastStatus,
  setBusy,
  wireButtons,
  refresh,
};
