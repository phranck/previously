/**
 * The Installer on a backend that takes all of its requests, some, or none,
 * as `capabilities.setup` in the setup and the status lists them: the
 * kernel's admin names `fetch` or nothing, and the Python service every job.
 *
 * A button whose job is not named is not there, and nothing is sent for it
 * even where it is asked for. Where nothing is taken the window says why,
 * while the list of systems and Activate, which starts a system through POST
 * /api/disk, stay. The tests run in order on one page with the Installer
 * open, because what the backend offers is the page's state.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never, settled } from "./page.js";

/** The buttons that send POST /api/setup, by id, in the order of `SetupJob`. */
const REQUEST_BUTTONS = [
  "installer-install", "installer-update", "installer-remove",
  "installer-fetch", "installer-forget",
];

/**
 * A setup as GET /api/setup answers it.
 * @param {{terminal: boolean, setup: string[]} | undefined} capabilities - Its
 *   member, or undefined for an older Python service, which names none.
 * @returns {object} The setup: the emulator here with something newer to
 *   install, one system on the card, nothing running.
 */
function setupWith(capabilities) {
  return {
    systems: [
      { identifier: "nextstep-3.3", name: "NeXTSTEP 3.3", size: 60508875, unpacked: 2012774400, here: true, booting: true },
      { identifier: "openstep-4.2", name: "OPENSTEP 4.2", size: 75010299, unpacked: 2012774400, here: false, booting: false },
    ],
    default: "nextstep-3.3",
    emulator: { here: true, version: "4.3", newest: "4.4", newer: true },
    needs: 2512774400,
    room: 8000000000,
    progress: null,
    ...(capabilities ? { capabilities } : {}),
  };
}

/**
 * A status as GET /api/status answers it.
 * @param {{terminal: boolean, setup: string[]}} capabilities - Its member.
 * @returns {object} The status: a machine that is set up and stopped.
 */
function statusWith(capabilities) {
  return {
    running: false, held: false, console_active: true, uptime_seconds: null,
    boot: "the-boot", configuration: null, error: "not read in this test",
    file: { changed_at: null, newer_than_the_machine: false, written_by_us: true },
    ready: { emulator: true, system: true, configuration: true, set_up: true },
    capabilities,
  };
}

/** The member as a kernel's admin without the fetch of a system answers it. */
const NONE = { terminal: false, setup: [] };

/** The member as the Python service answers it. */
const BOTH = { terminal: true, setup: ["install", "update", "remove", "fetch", "forget"] };

/** The member as the kernel's admin answers it: the fetch of a system alone. */
const FETCH_ONLY = { terminal: false, setup: ["fetch"] };

/** What the setup and the status say now, which each test sets. */
let setup = setupWith(NONE);
let status = statusWith(NONE);

/** Every POST the page sent, by its route. */
const posted = [];

mock.timers.enable({ apis: ["setInterval"] });

answering(async (route, options) => {
  if (/** @type {{method?: string}} */ (options ?? {}).method === "POST") {
    posted.push(route);
    return json({ ok: true, reason: "setup.asked", job: "install", ...setup });
  }
  if (route.startsWith("/api/setup")) return json(setup);
  if (route.startsWith("/api/status")) return json(status);
  return never();
});

layThePage();
const installer = await import("../../interface/app/installer.js");
const { SetupJob } = await import("../../interface/app/capabilities.js");
const { refresh } = await import("../../interface/app/status.js");
const { t } = await import("../../interface/strings.js");

installer.wireTheInstaller();
const installerWindow = /** @type {import("../../interface/nextstep.js").NxWindow} */ (
  document.querySelector('nx-window[name="installer"]'));

/** @returns {string[]} The ids of the request buttons that are there. */
function requestButtonsShown() {
  return REQUEST_BUTTONS.filter((id) => !document.getElementById(id)?.hidden);
}

/** @returns {string} What the emulator's group says about its buttons. */
function emulatorNote() {
  return document.getElementById("installer-emulator-note")?.textContent ?? "";
}

test("on a backend that takes no requests, the five buttons are gone, the window says why, and nothing is sent", async () => {
  await refresh();
  installerWindow.open();
  await settled();

  assert.deepEqual(requestButtonsShown(), []);
  assert.equal(emulatorNote(), t("installer.no-requests"));
  assert.equal(document.getElementById("installer-activate")?.hidden, false, "Activate went with them");
  assert.equal(document.querySelectorAll("#installer-systems .system").length, 2, "the list of systems went with them");

  await installer.askTheInstaller(SetupJob.Emulator);
  assert.deepEqual(posted, []);
});

test("once the setup says requests are taken, the buttons are back and a request is sent", async () => {
  setup = setupWith(BOTH);
  await installer.refreshTheInstaller();

  assert.deepEqual(requestButtonsShown(), REQUEST_BUTTONS);
  assert.notEqual(emulatorNote(), t("installer.no-requests"));

  await installer.askTheInstaller(SetupJob.Newest);
  assert.deepEqual(posted, [installer.SETUP]);
});

test("a status that says requests are no longer taken takes the buttons away while the window is open", async () => {
  status = statusWith(NONE);
  setup = setupWith(NONE);
  await refresh();

  assert.deepEqual(requestButtonsShown(), []);
  assert.equal(emulatorNote(), t("installer.no-requests"));
  await installer.askTheInstaller(SetupJob.Away);
  assert.deepEqual(posted, [installer.SETUP], "a request went to a backend that takes none");
});

test("on a backend that takes the fetch of a system alone, Download is the one button, and only its request is sent", async () => {
  setup = setupWith(FETCH_ONLY);
  await installer.refreshTheInstaller();

  assert.deepEqual(requestButtonsShown(), ["installer-fetch"]);
  assert.equal(emulatorNote(), "", "a line about an emulator button that is not there");

  await installer.askTheInstaller(SetupJob.Emulator);
  assert.deepEqual(posted, [installer.SETUP], "a job the backend does not name was sent");
  await installer.askTheInstaller(SetupJob.Fetch, "openstep-4.2");
  assert.deepEqual(posted, [installer.SETUP, installer.SETUP]);
});

test("a setup that names no capabilities, as an older Python service answers, takes requests", async () => {
  setup = setupWith(undefined);
  await installer.refreshTheInstaller();

  assert.deepEqual(requestButtonsShown(), REQUEST_BUTTONS);
});
