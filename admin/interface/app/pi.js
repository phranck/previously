/* The Raspberry Pi window, which is about the board rather than the machine. */

import { t } from "../strings.js";
import { byId, show, showState } from "./page.js";
import { NOTHING, boardArt, costOf, duration, named, released, when } from "./words.js";

/** @typedef {import("../answers.js").PiAnswer} PiAnswer */
/** @typedef {import("../answers.js").OutputSound} OutputSound */

/** How often the status is fetched. A machine whose job is to sit there does
 *  not repay a faster poll than this. */
const REFRESH_MS = 5000;

/** Every output the kernel names as the one its sound goes to, as the
 *  `output` of the `sound` member of /api/pi carries it. `Usb` is a USB sound
 *  device, `Hdmi` one of the board's HDMI outputs, `Jack` the headphone jack,
 *  and `None` that nothing plays. The Linux service sends no output and names
 *  a card instead. */
const SoundOutput = /** @type {const} */ ({
  Usb: "usb",
  Hdmi: "hdmi",
  Jack: "jack",
  None: "none",
});

/** What the sound row says for each output, given the name the kernel sends
 *  beside it. That name tells two USB devices apart by their product and the
 *  two HDMI outputs by theirs, so the row shows it for those. The jack's name
 *  is the English of the kernel's log and says nothing the output does not, and
 *  `None` comes with an empty one, so those two are said in the page's own
 *  words.
 *  @type {Record<OutputSound["output"], (name: string) => string>} */
const SOUND_OUTPUT_WORDS = {
  [SoundOutput.Usb]: (name) => t("pi.sound.output.usb", { name }),
  [SoundOutput.Hdmi]: (name) => t("pi.sound.output.hdmi", { name }),
  [SoundOutput.Jack]: () => t("pi.sound.output.jack"),
  [SoundOutput.None]: () => t("pi.sound.output.none"),
};

/**
 * What the sound row shows for what /api/pi says about the sound.
 * @param {PiAnswer["sound"]} sound - The kernel's output with its name, the
 *   Linux service's card with whether its stream plays, or null where the
 *   Linux service finds no card or the kernel reports no sound.
 * @returns {{well: boolean, words: string}} Whether the lamp is lit, and the
 *   words beside it. The lamp is out for null, for a card whose stream is
 *   closed, and for an output of `none`.
 */
function soundState(sound) {
  if (sound === null) return { well: false, words: t("pi.sound.none") };
  if ("output" in sound) {
    return {
      well: sound.output !== SoundOutput.None,
      words: SOUND_OUTPUT_WORDS[sound.output](sound.name),
    };
  }
  return {
    well: sound.playing,
    words: t(sound.playing ? "pi.sound.playing" : "pi.sound.silent", { card: sound.card }),
  };
}

/**
 * What stands under the board's picture, in this window and in Activity
 * Monitor alike.
 * @param {{model: string | null} | null} answer - What the service answered,
 *   carrying `model`, or null where it did not answer.
 * @returns {string} The board's model, or that the Pi cannot be reached.
 */
function modelOf(answer) {
  return answer === null ? t("state.unreachable") : (answer.model ?? NOTHING);
}

/**
 * Puts the drawing of the board the service runs on into a picture, in this
 * window and in Activity Monitor alike.
 * @param {string} id - The picture's id.
 * @param {{board: string | null} | null} answer - What the service answered,
 *   carrying `board`, or null where it did not answer. No answer leaves the
 *   picture as it stands, because a board that stops answering is still the
 *   board it was.
 */
function showBoard(id, answer) {
  if (answer === null) return;
  byId(id).style.backgroundImage = `var(--${boardArt(answer.board)})`;
}

/** The names of `vcgencmd get_throttled` that are about heat: the temperature
 *  limit, and the capped clock and throttling the board uses to keep its
 *  temperature down, which is the one cause Raspberry Pi's chapter on
 *  frequency management gives for them. */
const HEAT = ["frequency-capped", "throttled", "temperature-limit"];

/** The places after the point the supply voltage is shown with: hundredths
 *  of a volt, such as `5.06 V`. */
const SUPPLY_PLACES = 2;

/** The one name that is about the power supply. */
const POWER = ["under-voltage"];

/**
 * What the board did of some of the things `get_throttled` reports.
 * @param {PiAnswer["throttling"]} throttling - What the service read, or null.
 * @param {string[]} which - The names asked about.
 * @returns {string | null} Those happening now, or else those that happened
 *   since the start, in words, or null where none did.
 *
 * Two different things. Something happening now is a problem to act on, and
 * something that happened once may have been the moment a drive was plugged
 * in, which is worth knowing and not worth alarm.
 */
function happened(throttling, which) {
  if (!throttling) return null;
  const now = throttling.now.filter((name) => which.includes(name));
  if (now.length) return t("pi.now", { what: named(now) });
  const since = throttling.since_boot.filter((name) => which.includes(name));
  return since.length ? t("pi.since-boot", { what: named(since) }) : null;
}

/**
 * Draws what the board underneath is doing.
 * @param {PiAnswer | null} pi - What /api/pi answered, or null.
 */
function drawPi(pi) {
  show("pi-model", modelOf(pi));
  showBoard("pi-board", pi);
  /* Whether the buttons can be used is the system's state, which the status
     asked for at the same moment decides. */
  if (pi === null) return;

  show("pi-uptime", duration(pi.uptime_seconds));

  /* Where the board begins to slow itself down the reading stops being a
     number and becomes a warning. The service sends that limit, so this
     window marks the temperature a notification is raised for. What the
     board did about heat stands beside the reading. */
  const temperature = pi.temperature_c;
  const degrees = temperature === null ? NOTHING : `${temperature.toFixed(1)} °C`;
  const heat = happened(pi.throttling, HEAT);
  showState("pi-temp", temperature !== null && temperature < pi.temperature_limit_c && !heat,
    heat ? t("pi.reading.and", { reading: degrees, what: heat }) : degrees);

  /* A Pi 5 measures the voltage it is supplied with and a Pi 4 cannot, so the
     voltage stands in front of the state only where there is one. The Linux
     service sends no voltage at all. */
  if (!pi.throttling) {
    showState("pi-power", true, NOTHING);
  } else {
    const power = happened(pi.throttling, POWER);
    const state = power ?? t("pi.power.fine");
    showState("pi-power", !power, typeof pi.supply_v === "number"
      ? t("pi.reading.and", { reading: `${pi.supply_v.toFixed(SUPPLY_PLACES)} V`, what: state })
      : state);
  }

  show("pi-emulator", costOf(pi.emulator));

  /* The one that looks like nothing: a Pi that runs and makes no sound,
     because the stream was closed when the speaker was moved, or because the
     USB sound device that `audio_out=usb` names is not plugged in. */
  const { well: soundWell, words: soundWords } = soundState(pi.sound);
  showState("pi-sound", soundWell, soundWords);

  /* Whether the emulator has ended badly since this board came up. A machine
     that has crashed four times in a morning looks exactly like one that has
     not, from a screen that shows NeXTSTEP either way. */
  showState("pi-crashes", !pi.crashes, pi.crashes
    ? t("pi.crashes.since", { count: pi.crashes.count, at: when(pi.crashes.last) })
    : t("pi.crashes.none"));

  show("pi-memory", pi.memory
    ? t("pi.memory.free",
        { available: pi.memory.available_mb, total: pi.memory.total_mb })
    : NOTHING);
  show("pi-disk", pi.disk
    ? t("pi.disk.free",
        { gb: Math.round(pi.disk.free_mb / 1024), percent: pi.disk.used_percent })
    : NOTHING);

  /* Which tool is answering. The one reading here that is about this program
     rather than about the board, and it is here because this is the window
     somebody opens to find out what a machine is running. The release alone:
     the build the service also reports is what apt orders packages by and is
     read off the Pi when somebody needs it. */
  show("pi-version", released(pi.version));
}

export {
  REFRESH_MS,
  drawPi,
  modelOf,
  showBoard,
};
