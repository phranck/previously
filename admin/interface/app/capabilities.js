/* What the backend answering this page offers it, as the backend says itself.
 *
 * The page is the same on the Python service and on the kernel's admin, and
 * four of the things it can show stand on a route only some backends have:
 * the Terminal on GET /api/terminal, the Installer's requests on POST
 * /api/setup, the software catalog on GET /api/software, and the bundled
 * NeXTdimension ROM on GET /api/dimension-rom. The member `capabilities` of
 * /api/status and /api/setup says whether this backend has the Terminal, the
 * catalog and the ROM, and which jobs its POST /api/setup takes, and nothing
 * that needs what it lacks is offered or asked for. Every other window, the
 * Installer's list of systems and its copies included, stands on routes both
 * backends have.
 */

/** @typedef {import("../answers.js").Capabilities} Capabilities */

/** What each capability is called, as the member of `capabilities` names it. */
const Capability = /** @type {const} */ ({
  /** The Terminal and the shell session it opens on GET /api/terminal. */
  Terminal: "terminal",
  /** The Installer's requests to POST /api/setup: installing, updating and
   *  removing the emulator, and fetching and removing a system. */
  Setup: "setup",
  /** The software catalog on GET /api/software, which the Software module of
   *  Preferences and the Software folder's Info window read. */
  Software: "software",
  /** The bundled NeXTdimension ROM on GET /api/dimension-rom, which the Config
   *  Editor's graphics subject shows and restores. */
  DimensionRom: "dimension_rom",
});

/** One of Capability. @typedef {typeof Capability[keyof typeof Capability]} CapabilityName */

/** What POST /api/setup may be asked to do, by the name the backend takes,
 *  which is also the name `capabilities.setup` lists it by. The Python
 *  service takes all five; the kernel's admin takes `fetch` alone. */
const SetupJob = /** @type {const} */ ({
  /** The emulator and everything around it, with a system where one is named. */
  Emulator: "install",
  /** The newest emulator in the archive. */
  Newest: "update",
  /** The emulator and everything around it, taken off again. */
  Away: "remove",
  /** A system's archive, fetched and unpacked onto the card. */
  Fetch: "fetch",
  /** A system's disk, taken off the card. */
  Forget: "forget",
});

/** One of SetupJob. @typedef {typeof SetupJob[keyof typeof SetupJob]} SetupJobName */

/** What the page keeps of an answer's `capabilities`: whether there is a
 *  Terminal, a software catalog and a bundled ROM, and the jobs POST
 *  /api/setup takes, none where it has no such route.
 *  @typedef {{terminal: boolean, software: boolean, dimension_rom: boolean, setup: string[]}} Heard */

/** The capabilities that are one switch each, every one of Capability but
 *  Setup, which is a list of jobs. */
const SWITCHES = /** @type {const} */ ([
  Capability.Terminal, Capability.Software, Capability.DimensionRom,
]);

/**
 * What an answer without `capabilities` offers: the Terminal and every job,
 * and neither the software catalog nor the bundled ROM.
 *
 * Only an older Python service answers without the member. The kernel's admin
 * serves the page it was built with, and every such admin writes the member
 * into each status and each setup, while the Python service has the Terminal
 * and the Installer's route on every machine it runs on and has never had the
 * catalog or the ROM. So the one backend that can leave the member out is one
 * that offers the Terminal and every job and neither of the others, and
 * reading its silence as "none" would take the Terminal and the Installer
 * away from it.
 * @type {Readonly<Capabilities>}
 */
const WITHOUT_THE_MEMBER = Object.freeze({
  terminal: true, software: false, dimension_rom: false, setup: Object.values(SetupJob),
});

/** The windows that are offered only with a capability, by the `name` of the
 *  nx-window, with the capability each needs. A window not named here needs
 *  none.
 *  @type {Readonly<Record<string, CapabilityName>>} */
const WINDOWS_NEEDING = Object.freeze({ terminal: Capability.Terminal });

/** What the last answer said, or null before any has. While it is null
 *  nothing that needs a capability is offered, because nothing is known about
 *  a backend that has not answered yet.
 *  @type {Heard | null} */
let heard = null;

/** Who is told when what is offered changes, in the order they asked.
 *  @type {(() => void)[]} */
const listeners = [];

/**
 * Takes in what a status or a setup answered about the backend.
 * @param {{capabilities?: Capabilities}} answer - What /api/status or
 *   /api/setup answered, or an outcome that carries either. An answer without
 *   the member offers what `WITHOUT_THE_MEMBER` says. Inside the object a
 *   switch of `SWITCHES` that is not `true` is one the backend lacks, and
 *   `setup` is the list of jobs it takes; anything but a list of names in it,
 *   `true` aside, which a service before the list answered for every job, is
 *   no job at all.
 *
 * Every listener is told once the first answer is in, and again whenever an
 * answer says something different from the one before, as a backend that
 * changes under the page does.
 */
function heardCapabilities(answer) {
  const said = answer.capabilities ?? WITHOUT_THE_MEMBER;
  const now = /** @type {Heard} */ ({ setup: jobsIn(said.setup) });
  for (const name of SWITCHES) now[name] = said[name] === true;
  const before = heard;
  const changed = before === null || before.setup.join(",") !== now.setup.join(",")
    || SWITCHES.some((name) => before[name] !== now[name]);
  heard = now;
  if (changed) for (const listener of listeners) listener();
}

/**
 * The jobs a member `setup` names.
 * @param {unknown} setup - What the member holds.
 * @returns {string[]} Its names, for a list; every job for `true`; none for
 *   anything else.
 */
function jobsIn(setup) {
  if (setup === true) return Object.values(SetupJob);
  return Array.isArray(setup) ? setup.filter((job) => typeof job === "string") : [];
}

/**
 * Whether the backend offers a capability, as far as the last answer said.
 * @param {CapabilityName} capability - One of Capability.
 * @returns {boolean} True only once an answer has said so, which for Setup is
 *   any job named; false before the first answer, and false where the
 *   backend lacks it.
 */
function offers(capability) {
  if (heard === null) return false;
  return capability === Capability.Setup ? heard.setup.length > 0 : heard[capability];
}

/**
 * Whether POST /api/setup takes a job, as far as the last answer said.
 * @param {SetupJobName} job - One of SetupJob.
 * @returns {boolean} True only once an answer has named it; false before the
 *   first answer, and false for a job the backend does not take.
 */
function takes(job) {
  return heard?.setup.includes(job) === true;
}

/**
 * Whether anything is known about the backend yet.
 * @returns {boolean} False until the first status or setup has arrived.
 */
function capabilitiesKnown() {
  return heard !== null;
}

/**
 * Whether a window is offered at all: shown among the applications, and
 * opened by them.
 * @param {string} name - The `name` of its nx-window, such as "terminal".
 * @returns {boolean} True for a window that needs no capability, and for one
 *   whose capability the backend offers; false otherwise, before the first
 *   answer included.
 */
function offersWindow(name) {
  const needs = WINDOWS_NEEDING[name];
  return needs === undefined || offers(needs);
}

/**
 * Asks to be told whenever what is offered changes.
 * @param {() => void} listener - Called after the change, with `offers`
 *   already answering for it. Never taken away, because every listener is a
 *   window of the page, which lasts as long as the page.
 */
function whenCapabilitiesChange(listener) {
  listeners.push(listener);
}

export {
  Capability,
  SetupJob,
  WITHOUT_THE_MEMBER,
  heardCapabilities,
  offers,
  takes,
  capabilitiesKnown,
  offersWindow,
  whenCapabilitiesChange,
};
