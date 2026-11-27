/**
 * The power-off confirmation says that the Pi stays off until its power is
 * disconnected and restored. A restart does not need that warning.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { layThePage, settled } from "./page.js";

const board = await import("../../interface/app/board.js");

const WARNING = "The Pi stays off until its power is disconnected and restored.";

function layOut() {
  layThePage();
  board.wireBoard();
}

function questionText() {
  return document.querySelector("#ask").textContent;
}

test("the power-off confirmation names the manual power restoration", async () => {
  layOut();

  document.getElementById("pi-poweroff").click();
  await settled();

  assert.ok(questionText().includes(WARNING));
});

test("the restart confirmation does not carry the power-off warning", async () => {
  layOut();

  document.getElementById("pi-reboot").click();
  await settled();

  assert.ok(!questionText().includes(WARNING));
});
