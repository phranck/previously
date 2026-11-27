/* Preferences: the language, the size, how notifications reach this browser,
   whether the Pi looks for updates on its own, and the software catalog. */

import { LANGUAGE_NAMES, currentLanguage, setLanguage, t, writeWords } from "../strings.js";
import { redrawActivity } from "./activity.js";
import { Capability, offers, whenCapabilitiesChange } from "./capabilities.js";
import { noticeTheApplications } from "./dock.js";
import { redrawTheEditor } from "./editor.js";
import { drawTheInstaller, drawTheTabs, setupState } from "./installer.js";
import { readPath, writeDown } from "./kept.js";
import { drawTheMenu } from "./menu.js";
import { changeNotificationSettings, notificationSettings, redrawTheNotifications,
         refreshTheNotifications } from "./notifications.js";
import { tell } from "./service.js";
import { whenSignedIn } from "./session.js";
import { askAboutUpdates, hasAnUpdateSource } from "./update.js";
import { byId, nameWhatShowsNoWords } from "./page.js";
import { showTheNotesAgain } from "./preview.js";
import { drawSizes } from "./size.js";
import { drawTheSoftware, refreshTheSoftware, wireTheSoftware } from "./software.js";
import { refresh } from "./status.js";
import { drawPlace } from "./viewer.js";

/**
 * Draws the languages this tool speaks, with the one in force marked.
 *
 * Each is named in its own language, because a language named in a language
 * one cannot read is no help to whoever is looking for theirs. The order is
 * the catalog's own, so it does not move about as the interface changes.
 */
function drawLanguages() {
  const list = byId("languages");
  list.replaceChildren(...Object.entries(LANGUAGE_NAMES).map(([code, name]) => {
    const option = document.createElement("div");
    option.className = "option";
    option.textContent = name;
    /* So the keyboard stays on the language it chose when the whole page is
       drawn again in it. */
    option.setAttribute("value", code);
    option.toggleAttribute("chosen", code === currentLanguage());
    option.addEventListener("click", () => speak(code));
    return option;
  }));
}

/** What each module of Preferences is called, which panel it shows, and the
 *  capability of `capabilities.js` it needs, where it needs one. A module
 *  without `needs` is offered on every backend; one with it only where the
 *  backend offers that capability, so the Software module is the kernel's
 *  admin's alone.
 *  @type {Record<string, {name: string, panel: string, needs?: import("./capabilities.js").CapabilityName}>} */
const MODULES = {
  localization: { name: "preferences.localization", panel: "languages-page" },
  monitor: { name: "preferences.monitor", panel: "sizes" },
  notifications: { name: "preferences.notifications", panel: "notifications-page" },
  updates: { name: "preferences.updates", panel: "updates-page" },
  software: { name: "preferences.software", panel: "software-page", needs: Capability.Software },
};

/**
 * Whether a module of Preferences is offered on this backend.
 * @param {string} which - Its name, as the picture in the row carries it.
 * @returns {boolean} True for a module this build has whose capability, where
 *   it needs one, the backend offers; false otherwise, and false for a module
 *   that needs one before the backend has answered.
 */
function moduleOffered(which) {
  const module = MODULES[which];
  return Boolean(module) && (module.needs === undefined || offers(module.needs));
}

/** The module that is up before anybody has chosen one. */
const FIRST_MODULE = "localization";

/** Where this browser keeps the module that is up, so a reload shows it
 *  again, as the File Viewer keeps its folder. */
const MODULE_KEY = "previously:module";

/**
 * Shows one module of Preferences.
 * @param {string} which - Its name, as the picture in the row carries it.
 *
 * A row of pictures with the chosen one's panel underneath, which is how
 * NeXTSTEP built this window. Only one panel is up at a time, and the name
 * between the row and the panel is that module's own. A cell holds only its
 * picture, so it is named for its module as well, which is what assistive
 * technology reads for the tab it is. The module is kept in this browser, so
 * the window shows it again after a reload.
 *
 * A module the backend does not offer (`moduleOffered`) has no cell in the row,
 * and asking for it shows `FIRST_MODULE` instead without keeping that, so the
 * module kept comes back once the backend says it offers it.
 */
function showModule(which) {
  if (!MODULES[which]) return;
  const shown = moduleOffered(which) ? which : FIRST_MODULE;
  const module = MODULES[shown];

  for (const cell of document.querySelectorAll("nx-window[name='preferences'] .module")) {
    const value = cell.getAttribute("value") ?? "";
    const its = MODULES[value];
    if (its) cell.setAttribute("aria-label", t(its.name));
    cell.toggleAttribute("chosen", value === shown);
    cell.toggleAttribute("hidden", !moduleOffered(value));
  }
  for (const [name, one] of Object.entries(MODULES)) {
    byId(one.panel).hidden = name !== shown;
  }
  writeWords(byId("module-name"), t(module.name));
  if (shown !== which) return;
  writeDown(MODULE_KEY, which);
  /* The catalog is the Pi's and can change from another browser, so it is
     asked for each time its module comes up. */
  if (which === "software") refreshTheSoftware();
}

/**
 * Sets the Notifications module's switches and radio buttons from what this
 * browser keeps, and wires them to keep what is changed.
 *
 * A change takes effect at once, on the stack beside the dock, which is the
 * direct effect the Controls chapter asks a control to have.
 */
function wireNotificationSettings() {
  const show = byId("notifications-show", HTMLInputElement);
  const sound = byId("notifications-sound", HTMLInputElement);
  const corners = byId("notifications-corner");
  const settings = notificationSettings();

  show.checked = settings.show;
  sound.checked = settings.sound;
  for (const radio of corners.querySelectorAll("input")) {
    if (radio instanceof HTMLInputElement) radio.checked = radio.value === settings.corner;
  }

  show.addEventListener("change", () => changeNotificationSettings({ show: show.checked }));
  sound.addEventListener("change", () => changeNotificationSettings({ sound: sound.checked }));
  corners.addEventListener("change", (event) => {
    if (event.target instanceof HTMLInputElement) {
      changeNotificationSettings({ corner: event.target.value });
    }
  });
}

/** How long after Check Now the notifications are asked again. The Pi asks
 *  GitHub and the archive in a thread and answers at once, and either answer
 *  is back well within this on a working network. */
const LOOKED_MS = 5000;

/**
 * Shows whether the Pi looks for updates on its own: the radio button that is
 * in force, and Check Now usable only while it looks manually.
 * @param {boolean | null} automatic - What the Pi said, or null where it did
 *   not answer, which leaves the page as it stands.
 *
 * A machine with nowhere to look for updates says so under the radio buttons,
 * and neither they nor Check Now can be used: there is nothing to choose
 * between.
 */
function drawUpdateSettings(automatic) {
  const withoutASource = !hasAnUpdateSource();
  byId("updates-source").hidden = !withoutASource;
  for (const radio of document.querySelectorAll('input[name="updates-mode"]')) {
    if (radio instanceof HTMLInputElement) radio.disabled = withoutASource;
  }
  if (withoutASource) {
    byId("updates-look", HTMLButtonElement).disabled = true;
    return;
  }
  if (automatic === null) return;
  for (const radio of document.querySelectorAll('input[name="updates-mode"]')) {
    if (radio instanceof HTMLInputElement) {
      radio.checked = radio.value === (automatic ? "automatic" : "manual");
    }
  }
  byId("updates-look", HTMLButtonElement).disabled = automatic;
}

/** Asks the Pi how it looks for updates, and shows it. */
async function refreshUpdateSettings() {
  const answer = await askAboutUpdates("/api/updates");
  drawUpdateSettings(answer ? answer.automatic : null);
}

/**
 * Wires the Updates module: choosing a radio button tells the Pi, and Update
 * Now has it look once.
 *
 * A choice the Pi refused, for want of the password or otherwise, is drawn
 * back to what the Pi holds, so the page never shows a choice that is not in
 * force.
 */
function wireUpdateSettings() {
  const modes = byId("updates-page");
  modes.addEventListener("change", async (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.name !== "updates-mode") return;
    const answer = await tell("/api/updates", { automatic: event.target.value === "automatic" });
    if (answer && "automatic" in answer) drawUpdateSettings(answer.automatic);
    else await refreshUpdateSettings();
  });
  byId("updates-look", HTMLButtonElement).addEventListener("click", async () => {
    await tell("/api/updates/look");
    setTimeout(refreshTheNotifications, LOOKED_MS);
  });
  refreshUpdateSettings();
  whenSignedIn(refreshUpdateSettings);
}

/** Shows the module this browser keeps, or `FIRST_MODULE` where what is kept
 *  names a module this build no longer has. */
function showTheKeptModule() {
  const kept = readPath(MODULE_KEY, FIRST_MODULE);
  showModule(Object.hasOwn(MODULES, kept) ? kept : FIRST_MODULE);
}

/** Wires the row of modules, and draws the one that starts up chosen. */
function wirePreferences() {
  const row = document.querySelector("nx-window[name='preferences'] .modules");
  if (!row) return;

  row.addEventListener("click", (event) => {
    const cell = event.target instanceof Element ? event.target.closest(".module") : null;
    if (cell) showModule(cell.getAttribute("value") ?? "");
  });
  showTheKeptModule();
  /* A module that needs a capability is offered only once the backend has
     said it has it, which comes after the page is wired. */
  whenCapabilitiesChange(showTheKeptModule);
  drawSizes();
  wireNotificationSettings();
  wireUpdateSettings();
  wireTheSoftware();
}

/**
 * Changes the language the whole interface speaks, once its catalog is here.
 * @param {string} code - One of `en`, `de`, `fr`, `it`, `es` and `sv`.
 * @returns {Promise<boolean>} Whether the interface speaks it now. Where its
 *   catalog could not be fetched it does not, and every window, this one's
 *   list of languages included, stays in the language it was in.
 *
 * Everything the markup carries is written by `setLanguage` itself. What this
 * adds is the other half: every window the page fills in as it goes, which has
 * to be filled in again before any of it is read in the new language.
 *
 * The Preferences window offers it.
 */
function speak(code) {
  return setLanguage(code, () => {
    drawLanguages();
    drawSizes();
    showModule(document.querySelector(
      "nx-window[name='preferences'] .module[chosen]")?.getAttribute("value")
      ?? FIRST_MODULE);
    drawPlace();
    redrawTheEditor();
    /* Every figure and every sentence in the Installer is this page's, so it is
       drawn again from what the service last said rather than by asking. */
    if (setupState) drawTheInstaller(setupState);
    else drawTheTabs();
    /* The menu's title is a name this page chooses rather than a string in
       the markup, so translate() does not reach it. Neither are the names of
       the windows' close buttons and the File Viewer's bands, which carry no
       text, nor the names of the tiles on the floor, which the floor is
       handed when it is drawn. */
    drawTheMenu();
    nameWhatShowsNoWords();
    noticeTheApplications();
    refresh();
    /* Activity Monitor names its cores itself, one row per core the board
       has, so its last reading is drawn again rather than waiting for the
       next. */
    redrawActivity();
    /* Release notes come from the service in one language at a time. */
    showTheNotesAgain();
    /* The notifications are put into words here from the last list the Pi
       sent, so they are drawn again rather than waiting for the next. */
    redrawTheNotifications();
    /* A removed entry says so in words, so the list is drawn again. */
    drawTheSoftware();
  });
}

export {
  drawLanguages,
  wirePreferences,
};
