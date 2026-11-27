/* The Installer: what is on this Pi, and what can be put on it.
 *
 * What NeXT called the application that puts things on a machine and takes
 * them off again. Here there are two kinds of thing: the emulator, which is a
 * package and a handful of steps around it, and a system, which is a two
 * gigabyte disk that arrives as an archive of a few tens of megabytes.
 *
 * The work is none of this window's. It asks the service, the service leaves a
 * request, and a program running as root does it and says how far it has got.
 * So what is drawn here comes from the Pi on every look, and a reload shows
 * the same thing a moment later.
 *
 * Asking for something is a POST to /api/setup, which takes the jobs the
 * backend names (`capabilities.js`). A button whose job it does not name is
 * not there and sends nothing, while the list of systems, the copies and
 * starting a system that is on the card stay, because they stand on routes
 * of their own.
 */

import { t } from "../strings.js";
import { Capability, SetupJob, heardCapabilities, offers, takes, whenCapabilitiesChange } from "./capabilities.js";
import { fillWithChoices } from "./fittings.js";
import { activateTheSystem, fetchTheSystem, forgetTheSystem, installTheEmulator, removeTheEmulator, updateTheEmulator } from "./jobs.js";
import { wasTaken } from "./outcome.js";
import { byId, explain, show, theWindow } from "./page.js";
import { fillTheTrough, howFar } from "./progress.js";
import { ask, tell } from "./service.js";
import { isSignedOut, mayPoll } from "./session.js";
import { Needs, helperIs, hold, holdTheControls } from "./system.js";
import { say, sized } from "./words.js";

/** @typedef {import("../answers.js").SetupAnswer} SetupAnswer */
/** @typedef {import("../answers.js").SetupProgress} SetupProgress */
/** @typedef {import("../answers.js").EmulatorPackage} EmulatorPackage */
/** @typedef {import("../answers.js").SystemOffer} SystemOffer */

/** Where the Installer asks and tells. One address for both, because what
 *  comes back from asking is what the window shows anyway. */
const SETUP = "/api/setup";

/** The buttons whose press asks the service for one of SetupJob, by their
 *  id, with the job each asks for: the emulator's Install, Update and Remove,
 *  and a system's Download and Remove. Activate is not among them, because
 *  starting a system is POST /api/disk, which every backend has. */
const REQUEST_BUTTONS = Object.freeze({
  "installer-install": SetupJob.Emulator,
  "installer-update": SetupJob.Newest,
  "installer-remove": SetupJob.Away,
  "installer-fetch": SetupJob.Fetch,
  "installer-forget": SetupJob.Forget,
});

/** How often the Installer looks. Faster than the desk's own poll, because a
 *  download says something new every second and this is a window somebody sits
 *  and watches. Asked only while the window is open or something is running,
 *  and only every fourth time while neither is true. */
const WATCHING_MS = 500;
const EVERY_FOURTH = 4;

/** The last thing /api/setup said, so the window can be drawn again in another
 *  language without asking for it. @type {SetupAnswer | null} */
let setupState = null;

/** Which system is chosen in the list, by identifier, or null.
 *  @type {string | null} */
let chosenSystem = null;

/** What the Installer shows one of at a time, and what each is called. Two
 *  subjects in one window, because the emulator is a package and a system is a
 *  two gigabyte disk: they belong together and want to be apart.
 *  @type {Record<string, string>} */
const INSTALLER_TABS = {
  emulator: "installer.emulator.title",
  systems: "installer.systems",
};

/** Which of them is showing. Kept here rather than read back off the markup,
 *  so a redraw while something is installing leaves somebody where they
 *  were. */
let showingInTheInstaller = Object.keys(INSTALLER_TABS)[0];

/** Whether something has been asked for and the helper has not started yet.
 *
 *  The request is written into a file and a path unit starts the program that
 *  reads it, so for a moment after the answer comes back the newest thing the
 *  Pi has to say is still about the run before. Without this the window
 *  answers a press with the last run's "Finished". */
let waitingForTheHelper = false;

/** Which run was showing when that request was left, by the moment it started,
 *  so the one that follows it can be told apart from it.
 *  @type {number | null} */
let theRunBefore = null;

/** When that request was left, by this browser's clock, so waiting for ever is
 *  not one of the states this window has. */
let askedAt = 0;

/** How long the helper may take to start before the window says it has not.
 *  A path unit fires within a second of the file appearing, so anything past
 *  this is a machine whose helper is not there rather than one that is slow. */
const PATIENCE_MS = 30000;

/** What the window says while it waits: first that the Pi is being asked, and
 *  then whatever the service answered. It stands until the helper has
 *  something of its own to say, because a sentence that is wiped by the next
 *  draw is a sentence nobody reads. */
let whilstWaiting = "";

/** What the service said when it refused the last request, or "" where it
 *  took it. Kept apart from the sentence above, because a refused request
 *  never reaches the Pi, so the window stops waiting at once and the next draw
 *  would show the run before it in its place. */
let refusedWith = "";

/**
 * Asks the service what can be installed and what is happening, and draws it.
 *
 * Every figure is read now rather than remembered. What is free changes with
 * everything else on the machine, and a number from five minutes ago is what
 * lets an unpack stop half way through a disk image.
 */
async function refreshTheInstaller() {
  const state = await ask(SETUP);
  /* Taken in where the answer arrives rather than where it is drawn, because
     a window drawn again from what it kept would otherwise repeat an older
     word over a newer status. */
  if (state !== null) heardCapabilities(state);
  drawTheInstaller(state);
}

/**
 * Draws the whole window.
 * @param {SetupAnswer | null} state - What /api/setup answered, or null on no
 *   contact.
 */
function drawTheInstaller(state) {
  if (state === null) {
    /* Whether the service answers is the system's to say, from the status it
       asks for; one answer missing here is not a job of the helper's. One kept
       behind the password says so, as the info window does. */
    show("installer-caption", t(isSignedOut() ? "info.signed-out" : "info.no-contact"));
    return;
  }
  setupState = state;

  const here = state.systems.filter((system) => system.here);
  show("installer-emulator", emulatorLine(state.emulator));
  show("installer-count", t("installer.count",
                            { here: here.length, all: state.systems.length }));
  show("installer-room", sized(state.room));
  show("installer-emulator-note", whatTheButtonsDo(state.emulator));
  explain("installer-systems-note", t("installer.systems.note"));

  drawTheTabs();
  drawTheSystems(state.systems);
  drawWhatIsBeingInstalled(state.progress);
}

/**
 * Draws the row that chooses between the two subjects.
 *
 * The same raised cell every choice in this interface uses, and the groups
 * below are shown by the attribute the page marks them with, so the subjects
 * are named in one place.
 */
function drawTheTabs() {
  fillWithChoices("installer-tabs",
    Object.entries(INSTALLER_TABS).map(([subject, word]) => ({
      label: t(word),
      chosen: subject === showingInTheInstaller,
      choose: () => {
        showingInTheInstaller = subject;
        drawTheTabs();
      },
    })));

  for (const group of document.querySelectorAll(".installer-groups > [subject]")) {
    group.toggleAttribute(
      "away", group.getAttribute("subject") !== showingInTheInstaller);
  }
}

/**
 * What the readings say about the emulator.
 * @param {EmulatorPackage | null | undefined} emulator - What the service says:
 *   whether it is here, which
 *   version, and what the archive offers.
 * @returns {string} The version where there is one, because that is the fact
 *   somebody wants, and the bare word where there is not.
 */
function emulatorLine(emulator) {
  if (!emulator?.here) return t("installer.emulator.out");
  return emulator.version
    ? t("installer.emulator.in.version", { version: emulator.version })
    : t("installer.emulator.in");
}

/**
 * A line per button, so that what each one does is read rather than guessed.
 * @param {EmulatorPackage | null | undefined} emulator - What the service says
 *   about it.
 * @returns {string} The lines, one per button of the emulator's that is
 *   there, parted by newlines, which the stylesheet keeps; the one sentence
 *   saying that this machine takes no installation requests where it has none
 *   of the buttons; nothing where it has some, but none of the emulator's.
 *
 * Update is left out entirely where the archive has nothing newer, because a
 * button that would bring the same version is a button that does nothing. Its
 * line names the version it would bring, since that is the whole of why
 * somebody would press it.
 */
function whatTheButtonsDo(emulator) {
  if (!offers(Capability.Setup)) return t("installer.no-requests");
  if (!emulator?.here) return takes(SetupJob.Emulator) ? t("installer.emulator.what.install") : "";
  /* Nothing at all about updating where there is nothing newer, because the
     button is not there either. A sentence explaining a button nobody can see
     is a sentence about nothing. */
  return [
    takes(SetupJob.Away) ? t("installer.emulator.what.remove") : "",
    emulator.newer && takes(SetupJob.Newest)
      ? t("installer.emulator.what.update", { version: emulator.newest })
      : "",
  ].filter(Boolean).join("\n");
}

/**
 * Draws the six systems, with the one chosen marked.
 * @param {SystemOffer[]} systems - What the service offers, each saying what it
 *   costs and whether it is already here.
 */
function drawTheSystems(systems) {
  byId("installer-systems").replaceChildren(
    ...systems.map((system) => {
      const row = document.createElement("div");
      row.className = "option system";
      /* So the keyboard stays on its system when the list is drawn again,
         which it is twice a second while the window is open. */
      row.setAttribute("value", system.identifier);
      row.toggleAttribute("chosen", system.identifier === chosenSystem);

      /* Whether it is already here, as a mark rather than as a word: NeXT's
         own Installer.app carried this one for exactly this question. The ones
         that are not here keep the space, so the names line up. */
      const mark = document.createElement("i");
      mark.className = "system-mark";
      mark.toggleAttribute("here", system.here);

      const name = document.createElement("span");
      name.textContent = system.name;

      /* Always, whether it is here or not. How large a system is belongs to
         the system, and whether it is here is a different fact with a column
         of its own. */
      const cost = document.createElement("span");
      cost.className = "system-cost";
      cost.textContent = sized(system.size);

      row.append(mark, name, cost);
      row.addEventListener("click", () => {
        chosenSystem = system.identifier;
        drawTheInstaller(setupState);
      });
      return row;
    }));
}

/**
 * Says what is being installed, how far it has got, and how it went.
 * @param {SetupProgress | null} progress - What the privileged helper wrote,
 *   or null where it has never run on this machine since it last started.
 *
 * The step is named in words out of the catalog, because the helper sends a
 * name rather than a sentence for the same reason everything else here does.
 * The trough is there while something is running and gone otherwise, since an
 * empty gauge is a window claiming to be busy.
 */
function drawWhatIsBeingInstalled(progress) {
  const gauge = byId("installer-gauge");

  /* Anything the Pi is still showing from before the request is the run
     before this one, so the window keeps saying it was asked rather than
     reading out that one's ending. */
  if (waitingForTheHelper
      && progress !== null && progress.started_at !== theRunBefore) {
    waitingForTheHelper = false;
  }
  if (waitingForTheHelper) {
    /* A path unit starts its service within a second of the file appearing, so
       a wait this long is a machine whose helper is not there rather than one
       that is slow. Saying so beats one word standing for ever. */
    const tooLong = Date.now() - askedAt > PATIENCE_MS;
    allowInstalling(tooLong);
    gauge.hidden = true;
    show("installer-caption",
         t(tooLong ? "installer.not-started" : "installer.asked"));
    show("installer-note",
         tooLong ? t("installer.not-started.why") : whilstWaiting);
    return;
  }

  const running = progress !== null && progress.finished_at === null;

  /* A request the service refused never reached the Pi, so the newest run
     there is still the one from before it. The refusal is the whole answer to
     the press and stands in that run's place until a run newer than it
     appears. A run going on was started somewhere else, and it is what the
     window shows. */
  if (running) refusedWith = "";
  if (refusedWith && (progress?.started_at ?? null) === theRunBefore) {
    allowInstalling(true);
    gauge.hidden = true;
    show("installer-caption", t("installer.not-started"));
    show("installer-note", refusedWith);
    return;
  }

  allowInstalling(!running);
  gauge.hidden = !running;

  if (!progress) {
    show("installer-caption", t("installer.idle"));
    show("installer-note", "");
    return;
  }

  const step = t(`setup.step.${progress.step}`);
  if (running) {
    /* The step's name above, and how far it has got below and in the bar. */
    show("installer-caption", step);
    show("installer-note", howFar(progress));
    fillTheTrough(byId("installer-fill"), progress);
    return;
  }

  if (progress.ok) {
    show("installer-caption", t("installer.done"));
    /* What the machine has now, in one sentence about the job. The steps it
       took are what somebody watched go past while it ran, and reading them
       back as a list afterwards tells them nothing they can act on. A run
       where every step found its work already done is right and is over in a
       second, and "Finished" on its own reads as nothing having happened. */
    show("installer-note", progress.changed?.length
      ? t(`installer.finished.${progress.do}`)
      : t("installer.nothing-to-do"));
    return;
  }

  /* A failure says which step it was and what was put back, in the words the
     rest of the interface uses rather than as a line of shell output. A
     request the helper refused before its first step names no step, and was
     not started, which is what the window says of a refusal by the service as
     well. */
  show("installer-caption", progress.step === null ? t("installer.not-started") : step);
  show("installer-note", [
    say(progress.failed),
    progress.undone?.length
      ? t("installer.undone", {
          steps: progress.undone.map((name) => t(`setup.step.${name}`)).join(", "),
        })
      : "",
  ].filter(Boolean).join(" "));
}

/**
 * Tells the system whether the helper is free, and draws the buttons again.
 * @param {boolean} allowed - False while something is being installed, because
 *   the helper takes one job at a time and a second request would be refused
 *   rather than queued. That holds for every window, so it goes to the
 *   system's state rather than to this window's buttons alone.
 */
function allowInstalling(allowed) {
  offerTheRequests();
  helperIs("installer", !allowed);
  holdTheControls();
}

/**
 * Shows each button that asks for something where the backend takes its job,
 * and takes it away where it does not.
 *
 * Away rather than disabled, because a button that can never work on this
 * machine is not one waiting for its moment. Update is not there either where
 * the archive has nothing newer, because a button that would bring the
 * version that is already here is a button that does nothing.
 */
function offerTheRequests() {
  for (const [id, job] of Object.entries(REQUEST_BUTTONS)) byId(id).hidden = !takes(job);
  byId("installer-update").hidden = !takes(SetupJob.Newest) || !setupState?.emulator?.newer;
}

/**
 * What a button that asks for something needs on top of the system's state.
 * @param {import("./capabilities.js").SetupJobName} job - The job it asks
 *   for, one of SetupJob.
 * @param {() => boolean} own - What the button itself asks, such as an
 *   emulator that is not here before it can be installed.
 * @returns {() => boolean} That, and a backend that takes the job, read
 *   every time the controls are drawn.
 */
function asking(job, own) {
  return () => takes(job) && own();
}

/** Whether the emulator is on this machine, as the last answer said. */
function emulatorIsHere() {
  return Boolean(setupState?.emulator?.here);
}

/** @returns {SystemOffer | undefined} The system chosen in the list, as the
 *  last answer has it. */
function theChosenSystem() {
  return setupState?.systems.find((system) => system.identifier === chosenSystem);
}

/** Puts the six buttons under the system's state, each with what it asks on
 *  top of that, and the five that ask the service for something under a
 *  backend that takes their job as well. */
function holdTheButtons() {
  hold("#installer-install", Needs.Quiet, asking(SetupJob.Emulator, () => !emulatorIsHere()));
  hold("#installer-remove", Needs.Quiet, asking(SetupJob.Away, emulatorIsHere));
  hold("#installer-update", Needs.Quiet, asking(SetupJob.Newest, emulatorIsHere));
  hold("#installer-fetch", Needs.Quiet, asking(SetupJob.Fetch, () => {
    const chosen = theChosenSystem();
    return Boolean(chosen && !chosen.here);
  }));
  hold("#installer-forget", Needs.Quiet, asking(SetupJob.Forget, () => Boolean(theChosenSystem()?.here)));
  /* A system that is not on the card cannot be started, and neither can the
     one the machine is already running. */
  hold("#installer-activate", Needs.Quiet,
       () => {
         const chosen = theChosenSystem();
         return Boolean(chosen?.here && !chosen.booting);
       });
}

/**
 * Asks the service to install, update, remove or fetch something.
 * @param {import("./capabilities.js").SetupJobName} job - One of SetupJob.
 * @param {string} [system] - Which system, where the job needs one.
 *
 * Nothing waits for it to finish: the work takes minutes and happens on the Pi,
 * so what comes back is whether the request was taken, and the window follows
 * it from there. Nothing is sent at all to a backend that does not take the
 * job, whatever asked.
 */
async function askTheInstaller(job, system) {
  if (!takes(job)) return;
  waitingForTheHelper = true;
  theRunBefore = setupState?.progress?.started_at ?? null;
  askedAt = Date.now();
  whilstWaiting = t("installer.asking");
  refusedWith = "";
  drawWhatIsBeingInstalled(setupState?.progress ?? null);

  const answer = await tell(SETUP, { do: job, system: system ?? null });
  waitingForTheHelper = wasTaken(answer);

  if (answer === null) {
    /* Nothing was left for the helper, so the window and the system stop
       waiting for it. */
    drawWhatIsBeingInstalled(setupState?.progress ?? null);
    show("installer-note", t("note.no-service"));
    return;
  }
  /* What the service said, kept for as long as the window is waiting, because
     the draw that follows would otherwise wipe it before anybody reads it. */
  whilstWaiting = say(answer);
  if (!wasTaken(answer)) refusedWith = whilstWaiting;
  show("installer-note", whilstWaiting);
  if ("systems" in answer) heardCapabilities(answer);
  drawTheInstaller("systems" in answer ? answer : setupState);
  refreshTheInstaller();
}

/** Wires the Installer's six buttons and the look it takes on its own. */
function wireTheInstaller() {
  const window_ = theWindow("installer");
  if (!window_) return;

  holdTheButtons();
  byId("installer-install").addEventListener("click", installTheEmulator);
  byId("installer-update").addEventListener("click", updateTheEmulator);
  byId("installer-remove").addEventListener("click", removeTheEmulator);
  byId("installer-fetch").addEventListener("click", fetchTheSystem);
  byId("installer-forget").addEventListener("click", forgetTheSystem);
  byId("installer-activate").addEventListener("click", activateTheSystem);

  /* Opening it asks straight away, because a window that filled itself at the
     next poll would stand empty for a moment first. */
  window_.addEventListener("nx-open", refreshTheInstaller);

  /* Whether the backend takes requests arrives with the status as well, and
     the buttons and the sentence about them follow it at once. */
  whenCapabilitiesChange(() => {
    if (setupState) return drawTheInstaller(setupState);
    offerTheRequests();
    holdTheControls();
  });

  /* While the window is open, or while something is being installed with it
     closed: a run takes minutes and goes on whether anybody is watching, and
     what is on the screen when somebody comes back has to be true.

     Four times as often while something is happening. A run where every step
     finds its work already done is over in a second, and asking every two
     seconds would miss it entirely: somebody would press Install and see the
     window go from asked to finished with nothing in between, or nothing at
     all. */
  let ticks = 0;
  setInterval(() => {
    if (!mayPoll()) return;
    ticks += 1;
    const busy = waitingForTheHelper
      || (setupState?.progress && setupState.progress.finished_at === null);
    if (!busy && ticks % EVERY_FOURTH !== 0) return;
    if (!window_.hidden || busy) refreshTheInstaller();
  }, WATCHING_MS);

  if (!window_.hidden) refreshTheInstaller();
}

export {
  SETUP,
  setupState,
  chosenSystem,
  refreshTheInstaller,
  drawTheInstaller,
  drawTheTabs,
  askTheInstaller,
  wireTheInstaller,
};
