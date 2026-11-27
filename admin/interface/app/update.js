/* Replacing this tool with the newest release, from the Raspberry Pi window.
 *
 * The one thing on this page that takes the page's own service away while it
 * runs. Everything else this interface asks for is done to the emulated machine
 * or to the board; this replaces the program answering the request, so half way
 * through there is nothing on the other end.
 *
 * What makes that watchable is where the record lives. The privileged helper
 * writes how far it has got into root's own runtime directory, which outlives
 * the service being stopped and started, so the page reads the same run before
 * and after and never has to hold the progress itself.
 */

import { t } from "../strings.js";
import { wasTaken } from "./outcome.js";
import { byId, show, theWindow } from "./page.js";
import { showTheReleaseNotes } from "./preview.js";
import { fillTheTrough, howFar } from "./progress.js";
import { ask, tell } from "./service.js";
import { mayPoll } from "./session.js";
import { Needs, helperIs, hold, holdTheControls } from "./system.js";
import { released, say } from "./words.js";

/** @typedef {import("../answers.js").UpdateAnswer} UpdateAnswer */
/** @typedef {import("../answers.js").UpdateReading} UpdateReading */
/** @typedef {import("../answers.js").GetAnswers} GetAnswers */
/** @typedef {import("../answers.js").SetupProgress} SetupProgress */

/** Where the update asks and tells. One address for both, because what comes
 *  back from asking is what the window shows anyway. */
const UPDATE = "/api/update";

/** How often to look while something is happening. The download is a quarter
 *  of a megabyte and the whole run is over in well under a minute, so the five
 *  second poll the rest of this window takes would show two frames of it. */
const WATCHING_MS = 500;

/** And how many of those to skip while nothing is. Every fourth, which is the
 *  window's own two seconds. */
const EVERY_FOURTH = 4;

/** How long the helper may take to start before the window says it has not. A
 *  path unit fires within a second of the request appearing, so anything past
 *  this is a machine whose helper is not there rather than one that is slow. */
const PATIENCE_MS = 30000;

/** The reason the kernel's admin puts into its answer to GET /api/update and
 *  GET /api/updates where the machine has nowhere to look for a release
 *  (`kReasonUpdateNoSource`). The answer is a 200 with every other field as
 *  usual: `published` null and `newer` false, `automatic` false. */
const NO_UPDATE_SOURCE = "update.no-source";

/** Whether the last answer of either route said that. False to begin with.
 *  Set again by every reading, so a machine that gains a source is believed
 *  the next time somebody opens the window. While it is true nothing polls
 *  /api/update: the answer would be the same. */
let noUpdateSource = false;

/**
 * Whether the machine has somewhere to look for updates, as far as the last
 * reading said.
 * @returns {boolean} False only after the service said it has none.
 */
function hasAnUpdateSource() {
  return !noUpdateSource;
}

/**
 * Reads one of the two update routes, and hears whether there is a source.
 * @template {"/api/update" | "/api/updates"} Route
 * @param {Route} route - Which.
 * @param {Record<string, string>} [query] - What to ask with, as `ask` takes it.
 * @returns {Promise<GetAnswers[Route] | null>} What it answered, or null where
 *   it refused or could not be reached. No answer leaves what was heard about
 *   the source as it stands.
 */
async function askAboutUpdates(route, query) {
  const answer = await ask(route, query);
  if (answer !== null) noUpdateSource = answer.reason === NO_UPDATE_SOURCE;
  return answer;
}

/** The last thing /api/update said, so the window can be drawn again in another
 *  language, and so a moment with no service still has something to show.
 *  @type {UpdateAnswer | null} */
let updateState = null;

/** Whether the request has been left and the helper has not started yet. The
 *  request goes into a file and a path unit starts the program that reads it, so
 *  for a moment after the answer comes back the newest thing the Pi has to say
 *  is still about the run before. */
let waitingForTheHelper = false;

/** Which run was showing when that request was left, by the moment it started,
 *  so the one that follows it can be told apart from it.
 *  @type {number | null} */
let theRunBefore = null;

/** When it was left, by this browser's clock, so waiting for ever is not one of
 *  the states this window has. */
let askedAt = 0;

/** Whether somebody pressed the button on this page.
 *
 *  What decides whether a finished run is reported at all. Whoever asked for it
 *  is owed the sentence saying it worked, and whoever opens this window tomorrow
 *  is owed what the state is now, while the record on the Pi says the same
 *  thing to both until the next boot. Never put back, because the page is not
 *  reloaded by the replacement: the service goes and comes back underneath it.
 */
let weAskedForOne = false;

/**
 * Asks what is installed, what is published and how a run is getting on.
 * @param {boolean} [check] - Whether to have the Pi ask GitHub again. True when
 *   somebody opens this window, and false for the poll that redraws it while
 *   it is open: an address may ask GitHub sixty times an hour, and a loop
 *   would spend that in twenty minutes.
 */
async function refreshTheUpdate(check) {
  drawTheUpdate(await askAboutUpdates(UPDATE, check ? { check: "1" } : undefined));
}

/**
 * Says there is nowhere to look for a release, and offers nothing.
 *
 * No version, no release notes and no button, because each of them is about a
 * release this machine cannot learn of.
 * @param {UpdateReading} state - What /api/update answered, whose `published`
 *   is null.
 */
function drawWithoutASource(state) {
  updateState = null;
  show("pi-newest", released(state.published));
  byId("pi-newest").toggleAttribute("newer", false);
  byId("pi-notes", HTMLButtonElement).disabled = true;
  byId("pi-update-gauge").hidden = true;
  offerTheUpdate(false, false);
  show("pi-update-note", t("told.update.no-source"));
}

/**
 * Draws the version line, the trough and the sentence under it.
 * @param {UpdateReading | null} state - What /api/update answered, or null on
 *   no contact or a refusal.
 */
function drawTheUpdate(state) {
  if (state?.reason === NO_UPDATE_SOURCE) return drawWithoutASource(state);
  if (state === null) {
    /* While a replacement is running, no contact is what a replacement looks
       like from here rather than a failure: the service is stopped and started
       by the package being installed. So the last reading is kept and the
       sentence says what is happening, and the poll carries on until the new
       service answers. */
    offerTheUpdate(false, replacing());
    if (replacing()) show("pi-update-note", t("pi.update.away"));
    return;
  }
  updateState = state;

  /* The release alone, because the build on the end of what the service reports
     is what apt orders packages by and says nothing to a reader. */
  show("pi-newest", released(state.published));
  /* And marked where it is not the version answering, so the line somebody is
     reading says so rather than only the button at the foot of the window. */
  byId("pi-newest")
    .toggleAttribute("newer", Boolean(state.newer));
  /* What that release says about itself can be read whenever there is a release
     to read about, whether it is newer than this one or not. */
  byId("pi-notes", HTMLButtonElement).disabled =
    state.published === null;
  drawWhatIsHappening(state);
}

/**
 * Says how a replacement is getting on, or what there is to do.
 * @param {UpdateAnswer} state - What /api/update answered.
 */
function drawWhatIsHappening(state) {
  const gauge = byId("pi-update-gauge");
  const progress = state.progress;

  /* Anything the Pi is still showing from before the request is the run before
     this one, so the window keeps saying it was asked rather than reading out
     that one's ending. */
  if (waitingForTheHelper && progress !== null
      && progress.started_at !== theRunBefore) {
    waitingForTheHelper = false;
  }
  if (waitingForTheHelper) {
    const tooLong = Date.now() - askedAt > PATIENCE_MS;
    offerTheUpdate(tooLong && state.newer, !tooLong);
    gauge.hidden = true;
    show("pi-update-note",
         t(tooLong ? "installer.not-started.why" : "pi.update.asked"));
    return;
  }

  const running = progress !== null && progress.finished_at === null;
  gauge.hidden = !running;
  offerTheUpdate(!running && state.newer, running);

  if (running) return drawHowFarItHasGot(progress);
  if (progress && !progress.ok) return drawWhyItStopped(progress);
  if (progress && weAskedForOne) {
    return show("pi-update-note",
                t("pi.update.done", { version: released(state.installed) }));
  }

  /* Nothing has been asked for. A newer release is what a notification says,
     and the line above names it and marks it, so the sentence speaks only
     where the release on offer is this one or is not known yet. */
  if (state.published === null) {
    return show("pi-update-note", t("pi.update.unknown"));
  }
  show("pi-update-note", state.newer ? "" : t("pi.update.current"));
}

/**
 * Fills the trough and says which step of how many.
 * @param {SetupProgress} progress - What the helper wrote.
 *
 * The step's name comes first, because this window has no caption of its own
 * to carry it. Only the download knows how far it is, and the step after it
 * is where the service goes away, which is the part nobody can see for
 * themselves.
 */
function drawHowFarItHasGot(progress) {
  show("pi-update-note", `${t(`setup.step.${progress.step}`)} ${howFar(progress)}`);
  fillTheTrough(byId("pi-update-fill"), progress);
}

/**
 * Says which step stopped it and why, in words rather than as shell output.
 * @param {SetupProgress} progress - What the helper wrote.
 *
 * Always, whoever is reading. A failed replacement leaves the tool that is here
 * running, which is the safe direction and also the one nothing else on the page
 * would mention, so the reason stands until something else is asked for.
 *
 * A request the helper refused before its first step names no step, so the
 * reason stands alone.
 */
function drawWhyItStopped(progress) {
  show("pi-update-note", [
    progress.step === null ? "" : t(`setup.step.${progress.step}`),
    say(progress.failed),
  ].filter(Boolean).join(" "));
}

/**
 * Whether a replacement is under way as far as this page knows.
 * @returns {boolean}
 *
 * Read off the record rather than held as a flag of its own, because that record
 * is what decides it and this page is not the only thing that can start one.
 */
function replacing() {
  return waitingForTheHelper
    || Boolean(updateState?.progress
               && updateState.progress.finished_at === null);
}

/**
 * Shows the button or takes it away, and tells the system whether a run is on.
 * @param {boolean} offered - Whether there is something newer to put in place
 *   and nothing in the way of doing it.
 * @param {boolean} busy - Whether a run is going or about to: asked for, and
 *   the helper has not started yet but still may.
 *
 * Away rather than disabled where there is nothing newer, because a button that
 * would put the version already here back is a button that does nothing.
 * Disabled while a run is on, because the helper takes one job at a time and a
 * second request is refused rather than queued. That holds for every window,
 * so a run on is the system's state rather than this button's alone.
 */
function offerTheUpdate(offered, busy) {
  byId("pi-update").hidden = !updateState?.newer;
  updateIsFree = offered;
  helperIs("update", busy);
  holdTheControls();
}

/** Whether the last draw found nothing in the way of an update, which is what
 *  the button asks on top of the system's state. */
let updateIsFree = false;

/**
 * Asks the Pi to replace this tool with the newest release.
 *
 * Nothing waits for it to finish, and nothing could: the run stops the service
 * this request was sent to. What comes back says whether the request was taken,
 * and the window follows it from there.
 */
async function askForTheNewest() {
  waitingForTheHelper = true;
  weAskedForOne = true;
  theRunBefore = updateState?.progress?.started_at ?? null;
  askedAt = Date.now();
  show("pi-update-note", t("pi.update.asked"));
  offerTheUpdate(false, true);

  const answer = await tell(UPDATE);
  waitingForTheHelper = wasTaken(answer);

  if (answer === null) {
    /* Nothing was left for the helper, so nothing is about to run. */
    offerTheUpdate(Boolean(updateState?.newer), false);
    show("pi-update-note", t("note.no-service"));
    return;
  }
  if (!wasTaken(answer)) {
    /* Refused before anything started, which is the case worth saying at once:
       there is nothing newer, or the helper is already busy with something
       else. */
    show("pi-update-note", say(answer));
  }
  drawTheUpdate("published" in answer ? answer : updateState);
}

/** Wires the button and the look the window takes on its own. */
function wireTheUpdate() {
  const window_ = theWindow("pi");
  if (!window_) return;

  hold("#pi-update", Needs.Quiet, () => updateIsFree);
  byId("pi-update").addEventListener("click", askForTheNewest);
  /* Everything since the release that is here, as one document, which is what
     somebody deciding whether to press Update wants to read. */
  byId("pi-notes").addEventListener("click", () => showTheReleaseNotes(null, true));

  /* Opening it asks straight away, because a window that filled itself at the
     next poll would stand empty for a moment first, and this is also the one
     moment that has the Pi ask GitHub. A release published while somebody sits
     in front of this window therefore turns up when they close it and open it
     again, which is what keeps a window left open from spending the sixty
     requests an hour an address is allowed. */
  window_.addEventListener("nx-open", () => refreshTheUpdate(true));

  /* While the window is open, or while a replacement is running with it
     closed. The second matters more than it looks: the service goes away in the
     middle, and the page that comes back to it has to be able to say what
     happened rather than showing the state from before. */
  let ticks = 0;
  setInterval(() => {
    if (!mayPoll() || noUpdateSource) return;
    ticks += 1;
    const busy = replacing();
    if (!busy && ticks % EVERY_FOURTH !== 0) return;
    if (!window_.hidden || busy) refreshTheUpdate(false);
  }, WATCHING_MS);

  /* Open already, which is where the desk came back with it open. That is an
     opening too, so it asks. */
  if (!window_.hidden) refreshTheUpdate(true);
}

export {
  UPDATE,
  NO_UPDATE_SOURCE,
  askAboutUpdates,
  hasAnUpdateSource,
  refreshTheUpdate,
  drawTheUpdate,
  askForTheNewest,
  wireTheUpdate,
};
