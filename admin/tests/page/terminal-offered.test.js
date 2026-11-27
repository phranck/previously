/**
 * The Terminal on a backend that has one and on one that has not, as the
 * status says it in `capabilities`: the kernel's admin answers
 * `{"terminal": false}`, and the Python service `{"terminal": true}`.
 *
 * Where there is no terminal, Terminal.app is not among the applications,
 * the window that came back open says so instead of putting up the login
 * prompt, and typing a login opens no socket. The tests run in order on one
 * page, because what the backend offers is the page's state, and each one
 * changes what the status says, as a backend that changes under the page
 * does.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never, settled } from "./page.js";

/** Terminal.app as both backends list it in the tree. */
const TERMINAL = {
  name: "Terminal.app", label: "app.terminal", icon: "Terminal",
  path: "/Apps/Terminal.app", kind: "application", opens: "terminal", version: "1.0.1",
};

/** Grab.app, which needs nothing of the backend and is offered everywhere. */
const GRAB = {
  name: "Grab.app", label: "app.grab", icon: "Grab", path: "/Apps/Grab.app",
  kind: "application", opens: "grab", version: "1.0.3",
};

/** The tree as GET /api/files answers it, on either backend. */
const TREE = {
  name: "Previously", icon: "home", path: "/", kind: "folder", writable: true,
  entries: [{
    name: "Apps", icon: "folder", path: "/Apps", kind: "folder", writable: false,
    entries: [GRAB, TERMINAL],
  }],
};

/**
 * A status as GET /api/status answers it, with what the backend offers.
 * @param {{terminal: boolean, setup: boolean}} capabilities - Its member.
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

/** What the kernel's admin answers: no terminal, and no installer requests. */
const NATIVE = statusWith({ terminal: false, setup: [] });

/** What the Python service answers: both. */
const PYTHON = statusWith({ terminal: true, setup: ["install", "update", "remove", "fetch", "forget"] });

/** What the status says now, which each test sets. */
let status = NATIVE;

/** Every address a socket was opened to, in order. */
const opened = [];

/** Every socket opened, so a test can see which were closed. */
const sockets = [];

/** A socket that records that it was opened and closed and says nothing. */
class RecordedSocket {
  static OPEN = 1;
  readyState = 0;
  closed = false;
  binaryType = "blob";
  onopen = null;
  onmessage = null;
  onclose = null;

  /** @param {string} address - Where the page opened it. */
  constructor(address) {
    opened.push(address);
    sockets.push(this);
  }

  /** Takes what the page says and keeps nothing. */
  send() {}

  /** Records that the page closed it. */
  close() {
    this.closed = true;
  }
}

globalThis.WebSocket = /** @type {typeof WebSocket} */ (/** @type {unknown} */ (RecordedSocket));
mock.timers.enable({ apis: ["setInterval"] });

answering(async (route) => {
  if (route.startsWith("/api/files")) return json(TREE);
  if (route.startsWith("/api/status")) return json(status);
  return never();
});

layThePage();
const { defineTheTerminal } = await import("../../interface/terminal.js");
const { TERMINAL: TERMINAL_ROUTE } = await import("../../interface/app/service.js");
const viewer = await import("../../interface/app/viewer.js");
const { applications, watchTheApplications } = await import("../../interface/app/dock.js");
const { wireTerminal } = await import("../../interface/app/shell.js");
const { refresh } = await import("../../interface/app/status.js");
const { t } = await import("../../interface/strings.js");
defineTheTerminal();

const terminalWindow = /** @type {import("../../interface/nextstep.js").NxWindow} */ (
  document.querySelector('nx-window[name="terminal"]'));
const session = /** @type {import("../../interface/terminal.js").NxTerminal} */ (
  document.getElementById("session"));

/** Everything the page wrote into the terminal view, in order. */
const written = [];
session.write = (data) => written.push(String(data));

/* The window comes back open, as the desk restores a window that was open
   when the page was last left, before anything is wired or answered. */
terminalWindow.open();
watchTheApplications();
viewer.watchWhatIsOffered();
wireTerminal();
await viewer.drawMachines();

/**
 * Types into the terminal view as somebody at the keyboard would.
 * @param {string} data - What was typed.
 */
function type(data) {
  session.dispatchEvent(new CustomEvent("nx-typed", { bubbles: true, detail: { data } }));
}

/** @returns {string[]} What the Apps folder offers, by path. */
function offered() {
  return applications().map((application) => application.path);
}

test("before anything has answered, a window that came back open shows nothing and offers no Terminal", () => {
  assert.deepEqual(written, []);
  assert.deepEqual(offered(), [GRAB.path]);
});

test("on a backend without a terminal the window says so, the launcher is gone, and typing opens nothing", async () => {
  status = NATIVE;
  await refresh();

  assert.deepEqual(written, [t("terminal.unsupported")]);
  assert.deepEqual(offered(), [GRAB.path]);
  assert.equal(viewer.find(viewer.root, TERMINAL.path), null, "the File Viewer still holds Terminal.app");
  type("root\r");
  assert.deepEqual(opened, []);

  terminalWindow.close();
  viewer.open(TERMINAL.path);
  assert.equal(terminalWindow.hidden, true, "a double click on its path opened the Terminal");
});

test("once the backend says it has a terminal, the launcher is back and a login opens the socket", async () => {
  status = PYTHON;
  await refresh();

  assert.deepEqual(offered(), [GRAB.path, TERMINAL.path]);
  viewer.open(TERMINAL.path);
  await settled();
  assert.equal(terminalWindow.hidden, false, "the Terminal did not open");
  assert.equal(written.at(-1), "\r\n" + t("terminal.login"));

  type("root\r");
  assert.equal(opened.length, 1);
  assert.ok(opened[0].endsWith(TERMINAL_ROUTE), opened[0]);
});

test("a backend that loses its terminal ends the session and says so in the window", async () => {
  status = NATIVE;
  await refresh();

  assert.equal(sockets[0].closed, true, "the session stayed open");
  assert.equal(written.at(-1), t("terminal.unsupported"));
  assert.deepEqual(offered(), [GRAB.path]);
  type("root\r");
  assert.equal(opened.length, 1, "a socket was opened without a terminal");
});
