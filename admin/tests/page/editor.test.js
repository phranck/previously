/**
 * What the Config Editor draws from an answer, and what it asks when somebody
 * presses faster than the Pi answers.
 *
 * Every press asks the service what the machine is now, and the window is
 * drawn again only once it says. A second press before that answer builds on
 * the first, so a bank pressed twice moves on two sizes and a board pressed
 * twice is back where it was, as two presses on the machine itself would be.
 *
 * Save keeps the machine the newest answer settled, and nothing else. From a
 * press until its answer there is nothing to keep, so Save is off and refuses
 * where it is reached anyway, and a press while Save asks for a name makes
 * that name's machine one the window no longer shows. After a save the note
 * says what the service made of it, whether it kept the machine or refused.
 *
 * A NeXTdimension board that is in gets a group of its own for its memory,
 * built before it is on the page, and the rest of the window is drawn after it.
 *
 * The bundled ROM's group is there only on a backend whose status offers
 * `dimension_rom`, and a backend without it is never asked for the ROM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never, settled } from "./page.js";

/** A NeXTcube with neither board, as GET /api/machine/settled answers for it.
 *  Its third bank is empty and takes 1, 4 and 16 MB. */
const NEXTCUBE = {
  configuration: {
    kind: 1, turbo: false, mhz: 25, colour: false, dimensions: [0, 0, 0],
    banks: [4, 4, 0, 0], dsp: "plain", dsp_memory: 96, floppy: false,
    optical: true, ethernet: true, socket: "thin-wire", printer: false,
  },
  machine: {
    kind: 1, model: "NeXTcube", enclosure: "cube", turbo: false, colour: false,
    dimension: false, cpu: "68040", mhz: 25, memory_mb: 8, banks: [4, 4, 0, 0],
    rtc: "MC68HC68T1", scsi: "NCR53C90A", nbic: true,
  },
  offers: {
    kinds: [
      { kind: 0, model: "NeXT Computer" },
      { kind: 1, model: "NeXTcube" },
      { kind: 2, model: "NeXTstation" },
    ],
    turbo: true, colour: false, dimension_slots: [2, 4, 6],
    dimension_memory: [4, 16, 32, 64], clocks: [16, 20, 25, 33],
    memory: [8, 16, 32, 64],
    banks: [[4, 16], [0, 1, 4, 16], [0, 1, 4, 16], [0, 1, 4, 16]],
    dsps: ["none", "plain", "with-rom"], dsp_memory: [24, 96],
    floppy: true, optical: true, ethernet: true, printer: true,
    sockets: ["thin-wire", "twisted-pair"],
  },
};

/** The same NeXTcube with a board of 32 MB in its first NeXTdimension slot. */
const WITH_A_BOARD = {
  ...NEXTCUBE,
  configuration: { ...NEXTCUBE.configuration, dimensions: [32, 0, 0] },
  machine: { ...NEXTCUBE.machine, dimension: true },
};

/** What the service says about the bundled ROM when its file is on the card. */
const ROM_PRESENT = {
  name: "NeXTdimension ROM",
  file: "ND_step1_v43.BIN",
  path: "/roms/ND_step1_v43.BIN",
  bytes: 131072,
  sha256: "0123456789abcdef".repeat(8),
  source: "Previous 4.5 (r1858)",
  source_url: "https://example.com/Previous-4.5-r1858.zip",
  download: "/api/file/dimension-rom",
  present: true,
};

/** The same bundled ROM, with its file still to be restored. */
const ROM_ABSENT = { ...ROM_PRESENT, present: false };

/** The same NeXTcube with its Turbo board in, as the service settles it once
 *  the board's cell is pressed: the board brings the 33 MHz clock. */
const WITH_TURBO = {
  ...NEXTCUBE,
  configuration: { ...NEXTCUBE.configuration, turbo: true, mhz: 33 },
  machine: { ...NEXTCUBE.machine, turbo: true, mhz: 33 },
};

/** Where the editor asks what a draft settles as. */
const SETTLE_ROUTE = "/api/machine/settled";

/** Where Save sends the configuration it keeps. */
const SAVE_ROUTE = "/api/machine/save";

/** Where the bundled NeXTdimension ROM is read and restored. */
const ROM_ROUTE = "/api/dimension-rom";

/** The name these tests give a configuration when Save asks for one. */
const NAME = "Mine";

/** The status a service answers with where it cannot do what it was asked. */
const SERVICE_UNAVAILABLE = 503;

/** The status the service refuses a save with (`_save_configuration` in
 *  `admin/previously/server.py`). */
const CONFLICT = 409;

/** Why the service kept a configuration, which the page says as
 *  `told.saved.kept`. */
const KEPT = "saved.kept";

/** Why the service refuses a name another configuration has, which the page
 *  says as `told.saved.name-taken`. */
const NAME_TAKEN = "saved.name-taken";

/** @returns {Response} What a service answers where it cannot do what it was
 *  asked: `SERVICE_UNAVAILABLE`, with a body naming no reason the page knows. */
function unavailable() {
  return json({ error: "not available" }, SERVICE_UNAVAILABLE);
}

answering(() => never());

const editor = await import("../../interface/app/editor.js");
const { t } = await import("../../interface/strings.js");
const { wireTheChoices } = await import("../../interface/nextstep.js");
const system = await import("../../interface/app/system.js");
const { heardCapabilities } = await import("../../interface/app/capabilities.js");

/**
 * What the status says the backend offers, as the kernel's admin and the
 * Python service differ in it.
 * @param {boolean} rom - Whether the backend has the bundled ROM.
 * @returns {{capabilities: object}} The member as /api/status carries it.
 */
function backendWith(rom) {
  return { capabilities: { terminal: false, software: false, dimension_rom: rom, setup: [] } };
}

/**
 * The service as a test holds it: every machine question after the first waits
 * until the test answers it, and whatever Save sends is kept.
 * @typedef {object} HeldService
 * @property {URLSearchParams[]} asked - What each held machine question asked,
 *   in the order the page asked them.
 * @property {((answer: Response) => void)[]} answers - What answers each of
 *   them, by the same index.
 * @property {object[]} saved - Every body `SAVE_ROUTE` was sent, in order.
 * @property {number} romAsked - How often `ROM_ROUTE` was asked.
 */

/**
 * Opens the editor on a NeXTcube, answers its first machine question and its ROM
 * question, and from then on holds every machine question until the test answers
 * it with `settle` or `fail`.
 * @param {object} [answer] - What the service settles the machine as at first.
 * @param {object | null} [rom] - What the service says about the ROM, or null
 *   where that request fails.
 * @param {string | null} [refusal] - Why the service refuses every save, such
 *   as `NAME_TAKEN`, or null, the default, where it keeps each one as `KEPT`.
 * @param {boolean} [hasTheRom] - Whether the backend offers the ROM, which it
 *   does by default.
 * @returns {Promise<HeldService>} The held questions, filled in as they are
 *   asked, and what Save sent. Every other route the page asks, such as the
 *   tree and the status a save reads again, is never answered. `romAsked`
 *   counts the ROM questions.
 */
async function openWithQuestionsHeld(
  answer = NEXTCUBE, rom = ROM_PRESENT, refusal = null, hasTheRom = true,
) {
  layThePage();
  editor.wireEditor();
  system.heard({ running: false });
  heardCapabilities(backendWith(hasTheRom));
  /** @type {HeldService} */
  const service = { asked: [], answers: [], saved: [], romAsked: 0 };
  let answered = false;
  answering((route, options = {}) => {
    const url = new URL(route, "http://next.local");
    if (url.pathname === ROM_ROUTE) {
      service.romAsked += 1;
      return Promise.resolve(rom === null ? unavailable() : json(rom));
    }
    if (url.pathname === SAVE_ROUTE) {
      const body = JSON.parse(options.body);
      service.saved.push(body);
      return Promise.resolve(refusal === null
        ? json({ ok: true, reason: KEPT, name: body.name })
        : json({ ok: false, reason: refusal, name: body.name }, CONFLICT));
    }
    if (url.pathname !== SETTLE_ROUTE) return never();
    if (!answered) {
      answered = true;
      return Promise.resolve(json(answer));
    }
    service.asked.push(url.searchParams);
    return new Promise((resolve) => service.answers.push(resolve));
  });
  /* As the File Viewer hands the machine over. */
  editor.editConfiguration({
    kind: "machine", set: "system", id: "nextcube", name: "NeXTcube",
    path: "/Machines/System/NeXTcube", configuration: answer.configuration,
  });
  await settled();
  return service;
}

/**
 * Answers a held machine question and waits until the page has drawn it.
 * @param {HeldService} service - What `openWithQuestionsHeld` returned.
 * @param {number} index - Which question, counted from 0 in the order asked.
 * @param {object} answer - What the service settles that machine as.
 */
async function settle(service, index, answer) {
  service.answers[index](json(answer));
  await settled();
}

/**
 * Refuses a held machine question, as a service that cannot settle it does,
 * and waits until the page has taken the refusal in.
 * @param {HeldService} service - What `openWithQuestionsHeld` returned.
 * @param {number} index - Which question, counted from 0 in the order asked.
 */
async function fail(service, index) {
  service.answers[index](unavailable());
  await settled();
}

/**
 * Gives the name Save asks for, where it put up its panel, by typing `NAME`
 * and pressing the panel's acting button. Does nothing where no panel stands,
 * so a test can call it after every press of Save whether Save asked or not.
 */
async function nameIt() {
  await settled();
  const panel = document.getElementById("ask");
  if (!panel.hasAttribute("data-open")) return;
  /** @type {HTMLInputElement} */ (panel.querySelector(".entry")).value = NAME;
  /** @type {HTMLButtonElement} */ (panel.querySelector('[data-answer="yes"]')).click();
  await settled();
}

/** @returns {HTMLButtonElement} The editor's Save button, which the system
 *  switches off where Save can do nothing. */
function saveButton() {
  return /** @type {HTMLButtonElement} */ (document.getElementById("editor-save"));
}

/** @returns {Element} The menu's Save entry, which runs Save when pressed even
 *  where it is greyed, so pressing it tests the save's own refusal. */
function saveEntry() {
  return document.querySelector('nx-menu-item[name="editor-save"]');
}

/** @returns {HTMLElement} The cell that seats or removes the Turbo board,
 *  looked up afresh because every answer draws the cells again. */
function turboCell() {
  return document.querySelectorAll("#editor-boards .choice")[0];
}

/** @returns {string} What the editor's note says now. */
function note() {
  return document.getElementById("editor-note").textContent;
}

test("a bank pressed twice before the answer moves on two sizes", async () => {
  const { asked } = await openWithQuestionsHeld();
  const third = document.querySelectorAll("#editor-banks .bank")[2];

  third.click();
  third.click();

  assert.equal(asked.length, 2);
  assert.equal(asked[1].get("banks"), "4,4,4,0");
  /* A bank chosen on its own lets the total go, so the service adds it up. */
  assert.equal(asked[1].get("memory"), null);
});

test("a bank is a button named by its bank and its module, and Space moves it on and keeps the keyboard there", async () => {
  const service = await openWithQuestionsHeld();
  /* As the page does once its markup is in place. */
  wireTheChoices();
  const third = /** @type {HTMLElement} */ (document.querySelectorAll("#editor-banks .bank")[2]);
  const [name, module_] = (third.getAttribute("aria-labelledby") ?? "").split(" ")
    .map((id) => document.getElementById(id)?.textContent);

  assert.equal(third.getAttribute("role"), "button");
  assert.deepEqual([name, module_], [t("editor.bank", { bank: 2 }), t("editor.bank-empty")]);
  assert.equal(third.getAttribute("aria-describedby"), "editor-banks-note");

  third.focus();
  third.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
  assert.equal(service.asked[0].get("banks"), "4,4,1,0");

  await settle(service, 0, {
    ...NEXTCUBE,
    configuration: { ...NEXTCUBE.configuration, banks: [4, 4, 1, 0] },
    machine: { ...NEXTCUBE.machine, memory_mb: 9, banks: [4, 4, 1, 0] },
  });
  const drawnAgain = document.querySelectorAll("#editor-banks .bank")[2];
  /* Compared rather than handed to `assert.equal`, whose message for two
     elements that differ would print the whole of happy-dom's document. */
  assert.ok(drawnAgain !== third, "the banks were not drawn again");
  assert.ok(document.activeElement === drawnAgain, "the keyboard left the bank it pressed");
});

test("a board pressed twice before the answer is back where it was", async () => {
  const { asked } = await openWithQuestionsHeld();

  turboCell().click();
  turboCell().click();

  assert.equal(asked.length, 2);
  assert.equal(asked[0].get("turbo"), "1");
  assert.equal(asked[1].get("turbo"), "0");
});

test("a change cannot be saved as the machine before it", async () => {
  const service = await openWithQuestionsHeld();
  assert.equal(saveButton().disabled, false);

  turboCell().click();
  assert.equal(service.asked[0].get("turbo"), "1");
  saveButton().click();
  await nameIt();
  saveEntry().click();
  await nameIt();

  assert.deepEqual(service.saved, []);
  assert.equal(saveButton().disabled, true);
  assert.equal(saveEntry().hasAttribute("disabled"), true);

  await settle(service, 0, WITH_TURBO);
  assert.equal(saveButton().disabled, false);
  assert.equal(saveEntry().hasAttribute("disabled"), false);
  saveButton().click();
  await nameIt();
  assert.deepEqual(service.saved.map((body) => body.configuration), [WITH_TURBO.configuration]);
});

for (const order of [[0, 1], [1, 0]]) {
  test(`answers arriving as ${order.join(" then ")} save only the newest change`, async () => {
    const service = await openWithQuestionsHeld();
    /* In, then out again, so the newest answer is the machine without it. */
    turboCell().click();
    turboCell().click();
    /** Which held question is the newest, counted from 0 in the order asked. */
    const newest = 1;

    /** Whether the newest question has had its answer yet. */
    let newestAnswered = false;
    for (const index of order) {
      await settle(service, index, index === newest ? NEXTCUBE : WITH_TURBO);
      newestAnswered ||= index === newest;
      assert.equal(saveButton().disabled, !newestAnswered, `after answer ${index}`);
    }
    saveButton().click();
    await nameIt();

    assert.deepEqual(service.saved.map((body) => body.configuration), [NEXTCUBE.configuration]);
  });
}

test("quick changes save the last one, whatever order the answers take", async () => {
  const service = await openWithQuestionsHeld();
  turboCell().click();
  turboCell().click();
  turboCell().click();
  assert.deepEqual(service.asked.map((asked) => asked.get("turbo")), ["1", "0", "1"]);

  await settle(service, 0, WITH_TURBO);
  assert.equal(saveButton().disabled, true);
  await settle(service, 2, WITH_TURBO);
  assert.equal(saveButton().disabled, false);
  /* The machine without the board, arriving after the last question was
     answered, belongs to a question nobody is waiting for any more. */
  await settle(service, 1, NEXTCUBE);
  assert.equal(saveButton().disabled, false);
  saveButton().click();
  await nameIt();

  assert.deepEqual(service.saved.map((body) => body.configuration), [WITH_TURBO.configuration]);
});

test("a change the service could not settle leaves nothing to save", async () => {
  const service = await openWithQuestionsHeld();
  turboCell().click();
  await fail(service, 0);

  assert.equal(note(), t("note.no-service"));
  assert.equal(saveButton().disabled, true);
  saveEntry().click();
  await nameIt();
  assert.deepEqual(service.saved, []);
});

test("a change asked about while the name is typed saves nothing", async () => {
  const service = await openWithQuestionsHeld();
  saveButton().click();
  await settled();
  turboCell().click();
  await nameIt();

  assert.deepEqual(service.saved, []);
  assert.equal(note(), t("editor.changed-while-naming"));
});

test("a change answered while the name is typed saves nothing", async () => {
  const service = await openWithQuestionsHeld();
  saveButton().click();
  await settled();
  turboCell().click();
  await settle(service, 0, WITH_TURBO);
  await nameIt();

  assert.deepEqual(service.saved, []);
  assert.equal(note(), t("editor.changed-while-naming"));
  /* What the window shows now is settled, so Save is there for it. */
  assert.equal(saveButton().disabled, false);
});

test("Save keeps the machine the window shows, under the name given", async () => {
  const service = await openWithQuestionsHeld();
  saveButton().click();
  await nameIt();

  assert.deepEqual(service.saved,
                   [{ name: NAME, configuration: NEXTCUBE.configuration, replacing: null }]);
  /* A configuration of its own from now on, so Save writes over it. */
  assert.equal(saveButton().dataset.t, "button.save");
  /* The service's own sentence, drawn after the window took in the new name. */
  assert.equal(note(), t("told.saved.kept", { name: NAME }));
});

test("a refused save says why and leaves Save asking for a name", async () => {
  const service = await openWithQuestionsHeld(NEXTCUBE, ROM_PRESENT, NAME_TAKEN);
  saveButton().click();
  await nameIt();

  assert.equal(service.saved.length, 1);
  assert.equal(note(), t("told.saved.name-taken", { name: NAME }));
  /* Nothing was kept, so the next Save asks for a name again. */
  assert.equal(saveButton().dataset.t, "button.save-as");
});

test("a machine with a NeXTdimension board is drawn whole", async () => {
  await openWithQuestionsHeld(WITH_A_BOARD);
  const memory = document.querySelector("#editor-dimension-memory nx-slider");

  assert.ok(memory, "the board has no group for its memory");
  assert.deepEqual([...memory.querySelectorAll(".tick[chosen]")].map((tick) => tick.textContent),
                   ["32"]);
  /* What saving will do is drawn after the boards, so it is what a fault in
     them leaves undone. */
  assert.equal(document.getElementById("editor-note").textContent,
               t("editor.into-a-new-one"));
});

test("the ROM group shows the metadata and its source and download actions", async () => {
  await openWithQuestionsHeld(NEXTCUBE, ROM_PRESENT);
  const group = document.getElementById("editor-dimension-rom-group");
  const source = document.getElementById("editor-dimension-rom-source");

  assert.equal(group.getAttribute("subject"), "graphics");
  assert.equal(document.getElementById("editor-dimension-rom-file").textContent,
               ROM_PRESENT.file);
  assert.equal(document.getElementById("editor-dimension-rom-path").textContent,
               ROM_PRESENT.path);
  assert.equal(document.getElementById("editor-dimension-rom-bytes").textContent,
               String(ROM_PRESENT.bytes));
  assert.equal(document.getElementById("editor-dimension-rom-sha256").textContent,
               ROM_PRESENT.sha256);
  assert.equal(document.getElementById("editor-dimension-rom-presence").textContent,
               t("editor.dimension-rom.present"));
  assert.equal(source.textContent, ROM_PRESENT.source);
  assert.equal(source.getAttribute("href"), ROM_PRESENT.source_url);
  assert.equal(source.getAttribute("target"), "_blank");
  assert.equal(source.getAttribute("rel"), "noopener noreferrer");
  assert.equal(source.hidden, false);
  assert.equal(document.getElementById("editor-dimension-rom-install").hidden, true);
  assert.equal(document.getElementById("editor-dimension-rom-download").hidden, false);
});

test("an absent ROM keeps its metadata and offers Install instead", async () => {
  await openWithQuestionsHeld(NEXTCUBE, ROM_ABSENT);

  assert.equal(document.getElementById("editor-dimension-rom-file").textContent,
               ROM_ABSENT.file);
  assert.equal(document.getElementById("editor-dimension-rom-presence").textContent,
               t("editor.dimension-rom.absent"));
  assert.equal(document.getElementById("editor-dimension-rom-install").hidden, false);
  assert.equal(document.getElementById("editor-dimension-rom-download").hidden, true);
});

test("Install posts no body and redraws from the answer", async () => {
  await openWithQuestionsHeld(NEXTCUBE, ROM_ABSENT);
  const sent = [];
  answering((route, options = {}) => {
    sent.push([route, options]);
    return Promise.resolve(json(ROM_PRESENT));
  });

  document.getElementById("editor-dimension-rom-install").click();
  await settled();

  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], ROM_ROUTE);
  assert.equal(sent[0][1].method, "POST");
  assert.equal(sent[0][1].body, undefined);
  assert.equal(document.getElementById("editor-dimension-rom-presence").textContent,
               t("editor.dimension-rom.present"));
  assert.equal(document.getElementById("editor-dimension-rom-install").hidden, true);
  assert.equal(document.getElementById("editor-dimension-rom-download").hidden, false);
});

test("Download hands the file route and its own name to the browser", async () => {
  await openWithQuestionsHeld(NEXTCUBE, ROM_PRESENT);
  const create = document.createElement.bind(document);
  let saved = null;
  document.createElement = (name, options) => {
    const element = create(name, options);
    if (name === "a") {
      element.click = () => {
        saved = { route: element.getAttribute("href"), name: element.download };
      };
    }
    return element;
  };

  try {
    document.getElementById("editor-dimension-rom-download").click();
  } finally {
    document.createElement = create;
  }

  assert.deepEqual(saved, { route: ROM_PRESENT.download, name: ROM_PRESENT.file });
});

test("a failed ROM request shows no invented metadata or actions", async () => {
  await openWithQuestionsHeld(NEXTCUBE, null);

  for (const field of ["file", "path", "bytes", "sha256"]) {
    assert.equal(document.getElementById(`editor-dimension-rom-${field}`).textContent, "");
  }
  const source = document.getElementById("editor-dimension-rom-source");
  assert.equal(source.textContent, "");
  assert.equal(source.getAttribute("href"), null);
  assert.equal(source.hidden, true);
  assert.equal(document.getElementById("editor-dimension-rom-presence").textContent,
               t("info.no-contact"));
  assert.equal(document.getElementById("editor-dimension-rom-note").textContent,
               t("note.no-service"));
  assert.equal(document.getElementById("editor-dimension-rom-install").hidden, true);
  assert.equal(document.getElementById("editor-dimension-rom-download").hidden, true);
});

test("a backend without the ROM shows no ROM group and is not asked for it", async () => {
  const service = await openWithQuestionsHeld(NEXTCUBE, ROM_PRESENT, null, false);

  assert.equal(document.getElementById("editor-dimension-rom-group").hidden, true);
  assert.equal(service.romAsked, 0, "the page asked a backend without the ROM for it");
  assert.equal(document.getElementById("editor-dimension-rom-install").hidden, true);
  assert.equal(document.getElementById("editor-dimension-rom-download").hidden, true);
});

test("an open editor asks for the ROM once the backend says it has one", async () => {
  const service = await openWithQuestionsHeld(NEXTCUBE, ROM_PRESENT, null, false);

  heardCapabilities(backendWith(true));
  await settled();

  assert.equal(document.getElementById("editor-dimension-rom-group").hidden, false);
  /* Every test wires the editor again, so each wiring asks once. */
  assert.ok(service.romAsked > 0, "the ROM was not asked for");
  assert.equal(document.getElementById("editor-dimension-rom-file").textContent,
               ROM_PRESENT.file);
});

test("the ROM group is away before the backend has said anything", () => {
  layThePage();

  assert.equal(document.getElementById("editor-dimension-rom-group").hidden, true);
});
