/* The Config Editor: the machine somebody is building, until they save it. */

import { t, writeWords } from "../strings.js";
import { Capability, offers, whenCapabilitiesChange } from "./capabilities.js";
import { drawTheDimensionBoards, fillWithBanks, fillWithChoices, fillWithFittings, fillWithScale } from "./fittings.js";
import { editOnWhatIsRunning } from "./machines.js";
import { DSP_WORDS, KIND_NOTES, SOCKET_WORDS, bankNotes, noteFor, switchNote } from "./notes.js";
import { wasTaken } from "./outcome.js";
import { byId, explain, show, theWindow } from "./page.js";
import { askPanelFor } from "./panels.js";
import { Saved, ask, tell } from "./service.js";
import { refresh } from "./status.js";
import { Needs, allowed, hold, holdTheControls } from "./system.js";
import { drawMachines } from "./viewer.js";
import { EDITOR, chipsOf, cpuOf, fitted, machineArt, nameOf, say, screenOf } from "./words.js";

/** @typedef {import("../answers.js").DimensionRomAnswer} DimensionRomAnswer */
/** @typedef {import("../answers.js").MachineDescription} MachineDescription */
/** @typedef {import("../answers.js").MachineEntry} MachineEntry */
/** @typedef {import("../answers.js").Offers} Offers */
/** @typedef {import("../answers.js").SavedConfiguration} SavedConfiguration */
/** @typedef {import("../answers.js").SettledAnswer} SettledAnswer */
/** @typedef {import("./notes.js").Switch} Switch */

/**
 * A machine the service has settled, as the editor's controls hold it: the
 * configuration it handed back, with the clock and the total memory as its
 * description of that machine gives them.
 * @typedef {SavedConfiguration & {memory: number}} Settled
 */

/**
 * What the editor asks the service about. A control that is left out is
 * answered with what the machine has.
 * @typedef {Partial<Settled>} Draft
 */

/** What the editor is showing: the controls, and nothing derived.
 *
 *  Whatever is not known is left out of the question rather than filled in here,
 *  so a fresh window is answered with the service's own idea of a machine and
 *  there is no second copy of that here.
 *  @type {Draft} */
let drafting = {};

/** Which controls the service writes afresh whenever the machine type or a
 *  board changes, so that changing one of those sends none of them. Named here
 *  rather than at each cell, because a control this forgets to name is one that
 *  quietly carries a value from the machine that has been left behind.
 *  @type {(keyof Settled)[]} */
const FOLLOWS_THE_MACHINE = ["mhz", "dsp", "dsp_memory", "banks"];

/** How much memory a NeXTdimension board gets when it is first put in, which is
 *  what the catalog's machines with a board carry. Changed from there in its
 *  own group, so this decides only where somebody starts. */
const DIMENSION_DEFAULT_MEMORY = 32;

/** Where the bundled NeXTdimension ROM is read and restored. */
const DIMENSION_ROM = "/api/dimension-rom";

/** Where the service is asked what machine a draft settles as. */
const SETTLED = "/api/machine/settled";

/** What the editor shows one of at a time, and what each is called, in the order
 *  a machine is put together: what it is, what runs in it, what it remembers,
 *  what it draws with, and what is plugged into it. Every group in the markup
 *  carries one of these names, which the page test holds it to. */
const SUBJECTS = {
  machine: "editor.subject.machine",
  processor: "editor.subject.processor",
  memory: "editor.subject.memory",
  graphics: "editor.subject.graphics",
  fitted: "editor.subject.fitted",
};

/** Which of them is showing. Kept here rather than read back off the markup, so
 *  a redraw after a change leaves somebody where they were rather than sending
 *  them to the first subject. */
let showing = Object.keys(SUBJECTS)[0];

/** Which saved configuration is being written over, or null where what comes out
 *  of this is a new one. A System machine cannot be changed, so editing one
 *  leaves this null and saving asks for a name.
 *  @type {string | null} */
let replacing = null;

/** The answer to the newest question about the draft, which is what Save keeps,
 *  so saving posts what was shown rather than asking again for something that
 *  may meanwhile read differently. Null from the moment a question is asked
 *  until its answer arrives, and after a question that got none, which is what
 *  stops Save keeping the machine the controls have just moved away from.
 *  Set only through `setTheAnswer`, which switches Save with it.
 *  @type {SettledAnswer | null} */
let drafted = null;

/** Which question about the draft is the current one. Every click asks one, and
 *  an answer that arrives after a newer question was asked is dropped rather
 *  than drawn over it. */
let asking = 0;

/** The last ROM metadata answer. Undefined until the first answer arrives, null
 *  where the service could not provide one.
 *  @type {DimensionRomAnswer | null | undefined} */
let dimensionRom;

/** Which ROM metadata request is current, so an answer for a machine that was
 *  left cannot be drawn over the one now in the window. */
let askingForRom = 0;

/** Whether a restore is on its way, which keeps a second press from sending
 *  another one. */
let installingDimensionRom = false;

/**
 * Opens the editor on a machine.
 * @param {MachineEntry | MachineDescription | null | undefined} machine - An
 *   entry of the tree, or what /api/status says is configured now, or nothing
 *   where the file could not be read. Both carry the same facts, because one
 *   function describes them.
 * @param {Element} [asker] - What was used to open it, so its icon can travel
 *   to the floor of the screen.
 *
 * A configuration of somebody's own is edited in place, and one of the eleven is
 * the starting point for a new one. That is the whole difference between the two
 * sets, and it is decided here by which folder the machine came from.
 */
function editConfiguration(machine, asker) {
  if (machine?.kind === "machine") {
    replacing = machine.set === "user" ? machine.id : null;
    /* The configuration a tree entry carries beside the words a person reads,
       which is the same shape saving takes. The description alone would not do:
       it leaves out everything two machines do not differ by in words, and its
       `kind` says what sort of entry this is rather than what machine it is. */
    drafting = { ...machine.configuration };
  } else {
    replacing = null;
    drafting = whatTheDescriptionSays(machine);
  }

  dimensionRom = undefined;
  installingDimensionRom = false;
  drawTheDimensionRom(undefined);
  refreshTheDimensionRom();

  drawTheTitle();
  theWindow(EDITOR)?.open(asker);
  drawTheDraft();
}

/**
 * As much of a machine as a description holds.
 * @param {MachineDescription | null | undefined} machine - What /api/status
 *   says is configured now, which is a description rather than a
 *   configuration, or nothing.
 * @returns {Draft} What can be read off it.
 *
 * For the machine that is running while being none of the ones this tool
 * knows. What a description does not carry is left out rather than guessed, so
 * the service answers those with what that machine has.
 */
function whatTheDescriptionSays(machine) {
  return {
    kind: machine?.kind,
    turbo: Boolean(machine?.turbo),
    colour: Boolean(machine?.colour),
    mhz: machine?.mhz,
    memory: machine?.memory_mb,
  };
}

/** Puts the name of what is being edited in the title bar.
 *
 *  A configuration of one's own is a document and is titled with its name, the
 *  way the Preview window is titled with the picture's. One that has no name yet
 *  is titled with the application's, because what is being made is new. */
function drawTheTitle() {
  theWindow(EDITOR)
    ?.rename(replacing ?? t("app.config-editor"));
}

/** Asks the service what the draft is, and draws the answer. */
async function drawTheDraft() {
  /** @type {Record<string, string>} */
  const asked = {};
  for (const [control, value] of Object.entries(drafting)) {
    if (value === undefined) continue;
    if (typeof value === "boolean") {
      /* As "1" and "0", because a query string carries text and a flag that is
         absent has to read as off rather than as a word. */
      asked[control] = value ? "1" : "0";
    } else if (Array.isArray(value)) {
      /* The memory banks and the boards, each in one field, in the order they
         sit in. */
      asked[control] = value.join(",");
    } else {
      asked[control] = String(value);
    }
  }

  const mine = ++asking;
  /* The answer before this one is about the machine the controls have just
     moved away from, so Save has nothing to keep until this one arrives. */
  setTheAnswer(null);
  const answer = await ask(SETTLED, asked);
  /* A click while this was on its way asked a newer question, and that one's
     answer is the one the window belongs to. */
  if (mine !== asking) return;
  if (!answer) {
    show("editor-note", t("note.no-service"));
    return;
  }

  setTheAnswer(answer);
  /* What came back may differ from what was asked for, because Previous refuses
     some of it. The draft follows the answer, so the next question is asked
     about the machine that actually exists. */
  drafting = settledOf(answer);

  redrawTheEditor();
}

/**
 * Makes an answer the one Save keeps, or leaves Save nothing to keep.
 * @param {SettledAnswer | null} answer - The answer to the newest question
 *   about the draft, or null while that question waits for its answer and
 *   after it got none.
 *
 * The button and the menu entry are switched here in the same step, so they
 * are grey for exactly as long as `isThereSomethingToSave` says no.
 */
function setTheAnswer(answer) {
  drafted = answer;
  holdTheControls();
}

/**
 * Whether Save has a machine to keep.
 * @returns {boolean} True once the newest question about the draft has its
 *   answer, false while it waits and after it got none. `wireEditor` holds
 *   the button and the menu entry to it, and `saveTheDraft` asks the same
 *   question through `drafted` itself.
 */
function isThereSomethingToSave() {
  return drafted !== null;
}

/**
 * The machine an answer describes, as the controls hold it.
 * @param {SettledAnswer} answer - What /api/machine/settled said.
 * @returns {Settled} Its configuration, with the clock and the total memory
 *   as the description gives them.
 *
 * Every control is carried on, the banks included, so a bank chosen on its own
 * is asked about again rather than being laid out afresh from the total the
 * next question would send. The total goes back in charge when a cell in its
 * group is pressed, which sends no banks at all.
 */
function settledOf(answer) {
  return { ...answer.configuration, mhz: answer.machine.mhz, memory: answer.machine.memory_mb };
}

/**
 * What a control holds now.
 * @template {keyof Settled} Control
 * @param {Control} control - Which one.
 * @param {Settled} settled - The machine the window shows.
 * @returns {Settled[Control]} What the draft says, which a press since the
 *   last answer may have changed already, or what the machine shows where the
 *   draft leaves it out.
 *
 * What a press builds on, so two presses before an answer arrives are two
 * steps rather than the same step twice: a bank pressed twice moves on two
 * sizes, and a board pressed twice is back where it was.
 */
function holding(control, settled) {
  return drafting[control] ?? settled[control];
}

/** Draws the window from the last answer, without asking for it again.
 *
 *  Every word in it is this page's, so a change of language is redrawn from what
 *  is already here rather than by asking the service what it just said. */
function redrawTheEditor() {
  drawTheDimensionRom(dimensionRom);
  if (!drafted) return;
  drawTheMachineInTheEditor(drafted.machine);
  drawTheChoices(drafted.offers, settledOf(drafted));
  drawWhatSavingWillDo();
}

/**
 * Draws what the drafted machine is, in the words the rest of the interface
 * uses for a machine.
 * @param {MachineDescription} machine - The facts, as config.describe answers
 *   them.
 */
function drawTheMachineInTheEditor(machine) {
  byId("editor-icon").style.backgroundImage = `var(--${machineArt(machine.enclosure)})`;
  show("editor-caption", nameOf(machine));
  show("editor-cpu", cpuOf(machine));
  show("editor-ram", t("machine.memory-banks",
                       { mb: machine.memory_mb, banks: fitted(machine.banks) }));
  show("editor-screen", screenOf(machine));
  show("editor-chips", chipsOf(machine));
}

/**
 * Draws the cells of every group from what the service says may be chosen, and
 * under each group the sentence about what is chosen there.
 * @param {Offers} offers - Its answer: the machine types, which boards may be
 *   seated, which clocks there are and which totals of memory.
 * @param {Settled} settled - The machine the answer is about, which is what
 *   each group shows as chosen.
 *
 * A group with nothing to offer is taken away rather than shown empty, which is
 * what Previous does with its own board options on a machine that takes none.
 *
 * The sentences are keyed by what is chosen, so a group of one choice shows the
 * one for its value and a group of switches shows one per switch for the state
 * it is in. What holds for every value of a group, such as the machine type
 * setting three other groups afresh, is one sentence appended to all of them.
 */
function drawTheChoices(offers, settled) {
  drawTheSubjects();

  fillWithChoices("editor-kinds", offers.kinds.map((kind) => ({
    label: kind.model,
    chosen: kind.kind === settled.kind,
    choose: () => changeTheMachine({ kind: kind.kind }),
  })));
  explain("editor-kinds-note",
    KIND_NOTES[settled.kind] ? t(KIND_NOTES[settled.kind]) : "",
    t("editor.machine.note.resets"));

  /** @type {[Switch, string][]} */
  const boards = [
    ["turbo", t("editor.turbo")],
    ["colour", t("editor.colour")],
  ];
  const seatable = boards.filter(([which]) => offers[which]);
  fillWithChoices("editor-boards", seatable.map(([which, label]) => ({
    label,
    chosen: settled[which],
    /* A board is seated or it is not, so its cell answers a second click by
       taking it out again. */
    choose: () => changeTheMachine({ [which]: !holding(which, settled) }),
  })));
  byId("editor-boards-group").hidden = !seatable.length;
  explain("editor-boards-note",
    ...seatable.map(([which]) => switchNote(which, settled)),
    t("editor.boards.note.resets"));

  fillWithScale("editor-clocks", t("editor.unit.mhz"),
    offers.clocks.map((mhz) => ({
      value: mhz, label: t("editor.mhz", { mhz }), tick: String(mhz),
    })),
    settled.mhz, (mhz) => change({ mhz }));
  explain("editor-clocks-note", noteFor("clock", settled.mhz));

  fillWithScale("editor-memory", t("editor.unit.mb"),
    offers.memory.map((mb) => ({
      value: mb, label: t("editor.megabytes", { mb }), tick: String(mb),
    })),
    /* The banks below may add up to a total the scale does not carry, and then
       the knob stands at the start rather than pretending to a step. */
    settled.memory,
    /* A total lays the banks out again, so whatever they were is let go. */
    (mb) => change({ memory: mb, banks: undefined }));
  /* Banks set one at a time can add up to a total no cell offers, and then the
     sentence says so rather than describing a cell nobody chose. */
  explain("editor-memory-note",
    offers.memory.includes(settled.memory)
      ? noteFor("memory", settled.memory)
      : t("editor.memory.note.by-hand", { mb: settled.memory }),
    t("editor.memory.note.lays-out"));

  fillWithBanks("editor-banks", offers.banks, settled);
  explain("editor-banks-note", ...bankNotes(offers.banks));

  fillWithChoices("editor-dsps", offers.dsps.map((dsp) => ({
    /* A chip this page has no word for is shown as the service named it, so a
       service that learns a fourth still draws a cell somebody can press. */
    label: DSP_WORDS[dsp] ? t(DSP_WORDS[dsp]) : dsp,
    chosen: dsp === settled.dsp,
    choose: () => change({ dsp }),
  })));
  explain("editor-dsps-note", noteFor("dsp", settled.dsp));

  fillWithChoices("editor-dsp-memory", offers.dsp_memory.map((kb) => ({
    label: t("editor.kilobytes", { kb }),
    chosen: kb === settled.dsp_memory,
    choose: () => change({ dsp_memory: kb }),
  })));
  byId("editor-dsp-memory-group").hidden = !offers.dsp_memory.length;
  explain("editor-dsp-memory-note", noteFor("dsp-memory", settled.dsp_memory));


  /* What the machine has, which is a drive or a port being there rather than
     anything in it. The same cells as the boards group: one press puts it in and
     the next takes it out. */
  const drives = fillWithFittings("editor-drives", offers, settled, [
    ["floppy", t("editor.floppy")],
    ["optical", t("editor.optical")],
  ]);
  explain("editor-drives-note", ...drives.map((which) => switchNote(which, settled)));
  const ports = fillWithFittings("editor-ports", offers, settled, [
    ["ethernet", t("editor.ethernet")],
    ["printer", t("editor.printer")],
  ]);
  explain("editor-ports-note", ...ports.map((which) => switchNote(which, settled)));

  fillWithChoices("editor-sockets", offers.sockets.map((socket) => ({
    label: SOCKET_WORDS[socket] ? t(SOCKET_WORDS[socket]) : socket,
    chosen: socket === settled.socket,
    choose: () => change({ socket }),
  })));
  byId("editor-socket-group").hidden = !offers.sockets.length;
  explain("editor-sockets-note", noteFor("socket", settled.socket));

  drawTheDimensionBoards(offers, settled);
}

/**
 * Draws the row of subjects and shows the one that is chosen.
 *
 * Eleven groups in one column is taller than the desk, so the window shows one
 * subject at a time. The row is the same raised cell every choice in this window
 * uses, which is what Preferences does with its modules, and the groups
 * themselves are shown by the stylesheet from the name on the row below it.
 */
function drawTheSubjects() {
  fillWithChoices("editor-subjects",
    Object.entries(SUBJECTS).map(([subject, word]) => ({
      label: t(word),
      chosen: subject === showing,
      choose: () => showSubject(subject),
    })));

  /* Marked on each group rather than read off the row by the stylesheet, so
     that one rule hides them and nothing has to name the subjects a second
     time. */
  for (const group of document.querySelectorAll(".editor-groups > [subject]")) {
    group.toggleAttribute("away", group.getAttribute("subject") !== showing);
  }
}

/**
 * Shows one subject and leaves the machine alone.
 * @param {string} subject - One of SUBJECTS.
 *
 * Nothing is asked of the service for this: which groups are drawn is the
 * window's own business and the machine has not changed.
 */
function showSubject(subject) {
  showing = subject;
  drawTheSubjects();
}

/**
 * Changes one control and asks what that machine is now.
 * @param {Draft} what - The one that moved, and any it lets go of, which are
 *   given as undefined.
 */
function change(what) {
  drafting = { ...drafting, ...what };
  drawTheDraft();
}

/**
 * Changes what the machine itself is, and lets what follows from it follow
 * again.
 * @param {Draft} what - The machine type or the board that moved.
 *
 * Previous writes every one of FOLLOWS_THE_MACHINE afresh whenever one of those
 * two changes in its own dialog, and the service does the same. Sending the
 * values that were showing would carry a setting from the machine just left
 * behind, so a 40 MHz Nitro would stay at 40 through losing its turbo board.
 */
function changeTheMachine(what) {
  const afresh = Object.fromEntries(
    FOLLOWS_THE_MACHINE.map((control) => [control, undefined]));
  change({ ...afresh, ...what });
}

/** Says what the button will do, and puts that on the button. */
function drawWhatSavingWillDo() {
  const button = byId("editor-save");
  const key = replacing ? "button.save" : "button.save-as";
  button.dataset.t = key;
  writeWords(button, t(key));
  show("editor-note", replacing
    ? t("editor.over-this-one", { name: replacing })
    : t("editor.into-a-new-one"));
}

/** Asks what bundled ROM the service has, and whether its file is on the card.
 *
 *  A backend without the ROM (`Capability.DimensionRom`) is not asked, and the
 *  group is drawn empty and away, so an answer still on its way from before is
 *  dropped as well. */
async function refreshTheDimensionRom() {
  const mine = ++askingForRom;
  if (!offers(Capability.DimensionRom)) {
    drawTheDimensionRom(undefined);
    return;
  }
  const answer = await ask(DIMENSION_ROM);
  if (mine === askingForRom) drawTheDimensionRom(answer);
}

/**
 * Draws the ROM file and what can be done with it.
 * @param {DimensionRomAnswer | null | undefined} state - What the service said,
 *   null where it did not answer, or undefined while the first answer is on
 *   its way.
 *
 * Every fact and both addresses come from the service. Without an answer the
 * fields are empty and the actions are gone, rather than filled from what this
 * page expects the bundled ROM to be. The group is there only where the backend
 * offers the ROM.
 */
function drawTheDimensionRom(state) {
  dimensionRom = state;
  byId("editor-dimension-rom-group").hidden = !offers(Capability.DimensionRom);
  show("editor-dimension-rom-file", state?.file ?? "");
  show("editor-dimension-rom-path", state?.path ?? "");
  show("editor-dimension-rom-bytes", state ? String(state.bytes) : "");
  show("editor-dimension-rom-sha256", state?.sha256 ?? "");
  show("editor-dimension-rom-presence", state
    ? t(state.present ? "editor.dimension-rom.present" : "editor.dimension-rom.absent")
    : state === null ? t("info.no-contact") : "");
  show("editor-dimension-rom-note", state === null ? t("note.no-service") : "");

  const source = byId("editor-dimension-rom-source");
  source.hidden = !state;
  source.textContent = state?.source ?? "";
  if (state) source.setAttribute("href", state.source_url);
  else source.removeAttribute("href");

  byId("editor-dimension-rom-install", HTMLButtonElement).hidden =
    state?.present !== false;
  byId("editor-dimension-rom-download", HTMLButtonElement).hidden =
    state?.present !== true;
  holdTheControls();
}

/** Restores the bundled ROM and draws the metadata the service returns. */
async function installTheDimensionRom() {
  if (installingDimensionRom || dimensionRom?.present !== false) return;
  const mine = askingForRom;
  installingDimensionRom = true;
  holdTheControls();

  const answer = await tell(DIMENSION_ROM);
  if (mine !== askingForRom) return;
  installingDimensionRom = false;

  if (answer === null || !("present" in answer)) {
    drawTheDimensionRom(dimensionRom);
    show("editor-dimension-rom-note",
         answer === null ? t("note.no-service") : say(answer));
    return;
  }
  drawTheDimensionRom(answer);
}

/** Hands the ROM on the card to the browser to save. */
function downloadTheDimensionRom() {
  if (dimensionRom?.present !== true) return;
  const link = document.createElement("a");
  link.href = dimensionRom.download;
  link.download = dimensionRom.file;
  link.click();
}

/**
 * Saves what the editor is showing.
 *
 * A name is asked for once, when the configuration is a new one. Editing one of
 * your own writes it back under the name it already has, which is what there is
 * to do with it. The note then says what the service made of it: that it was
 * kept, why it was refused, or that the service could not be reached.
 */
async function saveTheDraft() {
  /** The answer Save was pressed on, which is what it keeps. Null where there
   *  is none, which the button is held from, and which this refuses by itself
   *  because the menu entry calls this whether it is greyed or not.
   *  @type {SettledAnswer | null} */
  const shown = drafted;
  if (!shown) return;
  if (!allowed(Needs.Contact, "editor-note")) return;

  let name = replacing;
  if (name === null) {
    name = await askPanelFor({
      name: t("ask.name.title"),
      text: [t("ask.rename.question")],
      icon: machineArt(shown.machine.enclosure),
      confirm: t("button.save"),
      dangerous: false,
    });
    if (name === null) return;
    /* The window can still be used while the panel asks, and a press in it
       asked about another machine, which is the one the window shows now. The
       name was given to the one before, so nothing is kept. */
    if (drafted !== shown) {
      show("editor-note", t("editor.changed-while-naming"));
      return;
    }
  }

  const answer = await tell(Saved.Keep, {
    name,
    configuration: shown.configuration,
    replacing,
  });
  if (!wasTaken(answer)) {
    show("editor-note", answer === null ? t("note.no-service") : say(answer));
    return;
  }

  /* It is a configuration of its own from now on, so saving again writes over
     it rather than asking for another name, and the window carries its name. */
  replacing = name;
  drawTheTitle();
  drawWhatSavingWillDo();
  drawMachines();
  refresh();
  /* Last, because drawWhatSavingWillDo() writes the same note, and the
     service's sentence is what somebody who pressed Save reads there. */
  show("editor-note", say(answer));
}

/** Wires the editor's button and its menu entry. Its tile in the dock is the
 *  dock's, and starts it the way the Apps folder does. */
function wireEditor() {
  /* Keeping a configuration touches neither the machine nor the board, so it
     needs the service and an answer about what the window shows. */
  hold("#editor-save", Needs.Contact, isThereSomethingToSave);
  hold('nx-menu-item[name="editor-save"]', Needs.Contact, isThereSomethingToSave);
  hold("#editor-dimension-rom-install", Needs.Contact,
       () => dimensionRom?.present === false && !installingDimensionRom);
  byId("editor-save").addEventListener("click", saveTheDraft);
  byId("editor-dimension-rom-install", HTMLButtonElement)
    .addEventListener("click", installTheDimensionRom);
  byId("editor-dimension-rom-download", HTMLButtonElement)
    .addEventListener("click", downloadTheDimensionRom);
  document.querySelector('nx-menu-item[name="editor-save"]')
    ?.addEventListener("click", saveTheDraft);
  /* The backend says whether it has the ROM after the page is wired, and an
     editor that is open then asks for it or lets the group go. A closed one
     asks again when it is opened. */
  whenCapabilitiesChange(() => {
    const window_ = theWindow(EDITOR);
    if (window_ && !window_.hidden) refreshTheDimensionRom();
  });
}

/**
 * Fills the editor where it came back open from the last visit.
 *
 * A window that was open when the page was left comes back open, and nothing
 * opened it, so nothing has decided what it holds. This runs once the first
 * status and the first tree are in, because what it shows then is the machine
 * that is set and whether that is one of the saved ones.
 */
function fillTheEditorIfItCameBackOpen() {
  const window_ = theWindow(EDITOR);
  if (window_ && !window_.hidden) editOnWhatIsRunning();
}

export {
  DIMENSION_DEFAULT_MEMORY,
  holding,
  editConfiguration,
  redrawTheEditor,
  change,
  wireEditor,
  fillTheEditorIfItCameBackOpen,
};
