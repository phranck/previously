/* How far a run of the privileged helper has got, as the Installer and the
 * update both show it while it runs.
 *
 * The helper writes the same record for both (`SetupProgress`): which step of
 * how many, and for a step that knows, how much of how much it has done. Each
 * window says that in the same words and fills its trough the same way, and
 * keeps to itself what it shows around them, such as the step's name and when
 * the trough is there at all.
 */

import { t } from "../strings.js";
import { sized } from "./words.js";

/** @typedef {import("../answers.js").SetupProgress} SetupProgress */

/** A whole in per cent, as a trough's width is written: `100`. */
const WHOLE_PERCENT = 100;

/**
 * How much of a run is done.
 * @param {SetupProgress} progress - What the helper wrote of a run going on.
 * @returns {number} The share of the whole, from 0 to 1: the steps before this
 *   one, and as much of this one as it knows of. A step without a part, or
 *   with a part of no size, counts as just begun, and a part past its size as
 *   done.
 *
 * Two measures in one bar, because a download and an unpack are the steps that
 * take the minutes, and they are the ones that know how far they are.
 */
function shareDone(progress) {
  const through = progress.part?.of ? progress.part.done / progress.part.of : 0;
  return (progress.done - 1 + Math.min(1, through)) / progress.of;
}

/**
 * Says which step of how many, and what that step is doing at this moment and
 * how much of how much.
 * @param {SetupProgress} progress - What the helper wrote of a run going on.
 * @returns {string} The sentences, parted by a space; the step's alone where
 *   it says nothing of a part.
 *
 * One step can fetch, unpack and then move, and a bar on its own says none of
 * that.
 */
function howFar(progress) {
  return [
    t("installer.step", { done: progress.done, of: progress.of }),
    progress.part
      ? t(`installer.doing.${progress.part.doing}`, {
          done: sized(progress.part.done, true),
          of: sized(progress.part.of, true),
        })
      : "",
  ].filter(Boolean).join(" ");
}

/**
 * Fills a trough's bar as far as the run has got (`shareDone`).
 * @param {HTMLElement} fill - The bar inside the trough.
 * @param {SetupProgress} progress - What the helper wrote of a run going on.
 */
function fillTheTrough(fill, progress) {
  fill.style.width = `${Math.round(shareDone(progress) * WHOLE_PERCENT)}%`;
}

export { shareDone, howFar, fillTheTrough };
