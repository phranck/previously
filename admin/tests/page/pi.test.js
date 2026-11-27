/**
 * The Raspberry Pi window says where the sound goes, out of the `sound` member
 * of /api/pi, and says it again with every poll while the window is open.
 *
 * Each test answers /api/pi with one sound state and runs `refresh`, which is
 * what the page's interval runs, so the row is drawn the way every other live
 * figure in the window is drawn.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answering, json, layThePage, never } from "./page.js";
import { notFound } from "./served.js";

/** The route the window's readings come from. */
const PI_ROUTE = "/api/pi";

/** The route the machine's status comes from, which `refresh` asks first. */
const STATUS_ROUTE = "/api/status";

/** A reading as the kernel's admin sends one, with no sound member yet. Each
 *  test puts its own sound state into it. */
const READING = {
  version: "1.4.0",
  model: "Raspberry Pi 4 Model B Rev 1.5",
  board: "pi4",
  uptime_seconds: 3600,
  temperature_c: 48.2,
  temperature_limit_c: 80,
  throttling: { raw: 0, now: [], since_boot: [] },
  emulator: null,
  crashes: null,
  sound: null,
  disk: null,
  memory: null,
};

/** A USB sound device's product name, as the kernel's log gives it. */
const USB_PRODUCT = "Behringer UMC202HD 192k";

/** The HDMI output the kernel names, which is the second of the board's two. */
const HDMI_NAME = "HDMI1";

/** What the kernel calls the headphone jack in its log. */
const JACK_NAME = "Headphone jack";

/** The sound state the next /api/pi answer carries. Each test sets it before
 *  it polls. @type {object | null} */
let sound = null;

/* The status is not what these tests look at, so it is not there, and the
   window is drawn as on a Pi whose status did not answer. */
answering(async (route) => {
  if (route === PI_ROUTE) return json({ ...READING, sound });
  if (route === STATUS_ROUTE) return notFound();
  return never();
});

const { refresh } = await import("../../interface/app/status.js");

/** @returns {any} The Raspberry Pi window. */
function theWindow() {
  return document.querySelector('nx-window[name="pi"]');
}

/**
 * Answers the next poll with a sound state, and polls.
 * @param {object | null} state - The `sound` member to answer with.
 * @returns {Promise<void>} Once the window is drawn from it.
 */
async function pollWith(state) {
  sound = state;
  await refresh();
}

/** @returns {string} What the sound row says, without the space after its
 *  lamp. */
function soundWords() {
  return document.getElementById("pi-sound").textContent.trim();
}

/** @returns {boolean} Whether the sound row's lamp is lit, which is the good
 *  case. */
function soundLampLit() {
  return document.querySelector("#pi-sound .lamp").style.background === "";
}

layThePage();
theWindow().open();

test("a USB sound device is named by its product, and says it is USB", async () => {
  await pollWith({ output: "usb", name: USB_PRODUCT });

  assert.equal(soundWords(), `${USB_PRODUCT}, USB`);
  assert.equal(soundLampLit(), true);
});

test("HDMI is named by the output that plays", async () => {
  await pollWith({ output: "hdmi", name: HDMI_NAME });

  assert.equal(soundWords(), HDMI_NAME);
  assert.equal(soundLampLit(), true);
});

test("the headphone jack is said in the page's own words", async () => {
  await pollWith({ output: "jack", name: JACK_NAME });

  assert.equal(soundWords(), "headphone jack");
  assert.equal(soundLampLit(), true);
});

test("no output says so, with the lamp out", async () => {
  await pollWith({ output: "none", name: "" });

  assert.equal(soundWords(), "no output");
  assert.equal(soundLampLit(), false);
});

test("a later poll draws the sound that plays then", async () => {
  await pollWith({ output: "hdmi", name: HDMI_NAME });
  await pollWith({ output: "usb", name: USB_PRODUCT });

  assert.equal(soundWords(), `${USB_PRODUCT}, USB`);

  await pollWith({ output: "none", name: "" });

  assert.equal(soundWords(), "no output");
});

test("a card the Linux service reports is drawn as it was", async () => {
  await pollWith({ card: "vc4-hdmi-0", playing: true });

  assert.equal(soundWords(), "vc4-hdmi-0, playing");
  assert.equal(soundLampLit(), true);
});

test("no sound member at all says there is no card, with the lamp out", async () => {
  await pollWith(null);

  assert.equal(soundWords(), "no card");
  assert.equal(soundLampLit(), false);
});
