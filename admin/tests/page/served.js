/**
 * What the page is given: its own markup, its own files as the build wrote
 * them, and the answers a test writes for what it asks the service.
 *
 * Nothing here touches a document, so a test that starts the page the way a
 * browser does can use all of it before any element of the kit is defined.
 */
import { readFileSync } from "node:fs";

/** What the service serves the page out of, which is what `build_web.py`
 *  writes. */
const WEB = new URL("../../web/", import.meta.url);

/** The status the service answers a file it does not have with. */
const NOT_FOUND = 404;

/** What the service says beside that status, which is JSON like every answer
 *  of its own, as `_file` in `previously/server.py` writes it. So a page that
 *  read a refusal as a file would find something to read. */
const NOT_FOUND_BODY = { error: "not found" };

/** How long `settled` waits, which is longer than anything a test has already
 *  started takes to run once nothing it waits for is outstanding. */
const SETTLING_MS = 20;

/** A machine that is running, as `GET /api/status` describes one, on one boot
 *  of the board and with no restart or switching off announced. A test that
 *  wants another boot or an announcement spreads it and changes `boot` or
 *  `power`. */
export const RUNNING_STATUS = {
  running: true,
  held: false,
  console_active: true,
  uptime_seconds: 60,
  boot: "6f1c2a4e-0b8d-4c7e-9a51-3d2f8e7b6c10",
  power: null,
  file: { changed_at: 1791800000, newer_than_the_machine: false, written_by_us: true },
  ready: { emulator: true, system: true, configuration: true, set_up: true },
  configuration: {
    kind: 1, model: "NeXTcube", enclosure: "cube", turbo: true, colour: false,
    dimension: false, cpu: "68040", mhz: 33, memory_mb: 64, banks: [16, 16, 16, 16],
    rtc: "MCCS1850", scsi: "NCR53C90A", nbic: true, disk: "NeXTSTEP-3.3.dsk",
    catalogue: "nextcube-turbo",
  },
};

/** The boot a test's board comes back from a restart on, which is not the one
 *  `RUNNING_STATUS` carries. */
export const ANOTHER_BOOT = "9a0d5e3b-7c21-4f86-b4e2-1c8a6d0f5e97";

/** The page's own markup, the body of interface/index.html without its
 *  scripts: the modules under test are imported by the tests, and happy-dom
 *  refuses to load a script file. */
export const MARKUP = readFileSync(new URL("../../interface/index.html", import.meta.url), "utf-8")
  .split("<body>")[1].split("</body>")[0]
  .replace(/<script\b[\s\S]*?<\/script>/g, "");

/**
 * Answers a request for one of the page's files the way the service does.
 *
 * Out of `web/`, because that is what a browser is given. So a route the page
 * asks for and a file the build writes are held to each other here: where the
 * two part company, the page is told 404 exactly as it would be on the Pi.
 *
 * @param {string} route - What the page asked for, relative to the page, such
 *   as `lang/de.json`.
 * @returns {Response} The file with status 200, or `notFound()` where `web/`
 *   holds no such file.
 */
export function served(route) {
  try {
    return new Response(readFileSync(new URL(route, WEB)));
  } catch {
    return notFound();
  }
}

/** @returns {Response} What the service answers for a file it does not have:
 *  404, with a body of JSON that is not the file. */
export function notFound() {
  return json(NOT_FOUND_BODY, NOT_FOUND);
}

/**
 * @param {object} body - What to answer with, as JSON.
 * @param {number} [status] - The status line.
 * @returns {Response}
 */
export function json(body, status = 200) {
  return new Response(JSON.stringify(body),
                      { status, headers: { "Content-Type": "application/json" } });
}

/** @returns {Promise<never>} An answer that never comes, so nothing that waits
 *  for it draws over what a test is looking at. */
export function never() {
  return new Promise(() => {});
}

/** @returns {Promise<void>} Once everything already started has run. */
export function settled() {
  return new Promise((resolve) => setTimeout(resolve, SETTLING_MS));
}
