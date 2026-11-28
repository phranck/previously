/* What this particular application does with the kit, and where it starts.
 *
 * The kit in nextstep.js knows about windows and shelves and nothing about
 * emulators. Everything that knows what a NeXTcube is lives in app/, one
 * module per subject, and this file is the order they are woken in.
 *
 * The Python service reads to anybody and wants the password for a change.
 * The kernel's admin wants it for reading as well, and app/session.js is
 * where the page hears that and stops asking until somebody has signed in.
 */

import { defineTheKit, wireTheChoices } from "./nextstep.js";
import { loadTheChosenLanguage, translate } from "./strings.js";
import { defineTheTerminal } from "./terminal.js";
import { greetTheFirstVisit } from "./app/about.js";
import { openTheStreamAgain, wireActivity } from "./app/activity.js";
import { readTheLogAgain, wireLog } from "./app/log.js";
import { wireBoard } from "./app/board.js";
import { watchTheApplications } from "./app/dock.js";
import { fillTheEditorIfItCameBackOpen, wireEditor } from "./app/editor.js";
import { wireGrab } from "./app/grab.js";
import { wireTheInstaller } from "./app/installer.js";
import { wireMachines } from "./app/machines.js";
import { drawTheMenu, watchTheFrontWindow } from "./app/menu.js";
import { wireTheNotifications } from "./app/notifications.js";
import { nameWhatShowsNoWords } from "./app/page.js";
import { REFRESH_MS } from "./app/pi.js";
import { drawLanguages, wirePreferences } from "./app/preferences.js";
import { wirePreview } from "./app/preview.js";
import { mayPoll, whenSignedIn } from "./app/session.js";
import { endTheSessionTheBoardLost, wireTerminal } from "./app/shell.js";
import { chosenSize, drawAtSize } from "./app/size.js";
import { refresh, wireButtons } from "./app/status.js";
import { whenBack } from "./app/system.js";
import { wireTheUpdate } from "./app/update.js";
import { drawMachines, watchWhatIsOffered, wireOpening } from "./app/viewer.js";

/**
 * Wakes the page, once the words of the language chosen are here.
 *
 * The words first, so every element is built around text it already has.
 * Then the elements, and only then this application's own wiring: a window
 * that does not exist yet cannot be wired to anything.
 */
function wake() {
  translate();
  nameWhatShowsNoWords();
  defineTheKit();
  defineTheTerminal();
  /* Before anything draws a cell, so every group is one stop in the Tab order
     and says what it is for from the first cell it holds. */
  wireTheChoices();

  drawAtSize(chosenSize());
  wireButtons();
  wirePreferences();
  wireMachines();
  wireBoard();
  wireOpening();
  wireTerminal();
  wireGrab();
  wirePreview();
  wireEditor();
  wireTheInstaller();
  wireTheUpdate();
  wireActivity();
  wireLog();
  wireTheNotifications();
  watchTheFrontWindow();
  greetTheFirstVisit();
  watchTheApplications();
  watchWhatIsOffered();
  drawLanguages();
  /* Both before the editor is filled, because what it shows is the machine
     that is set and which of the saved configurations that is, and neither is
     known until the tree and the status are in. The menu is drawn again then
     as well, because which application the window in front belongs to, and
     what that application is called, arrive with the tree. */
  Promise.all([drawMachines(), refresh()]).then(() => {
    fillTheEditorIfItCameBackOpen();
    drawTheMenu();
  });
  /* The tree and the status are what a refused first look missed, so a
     sign-in reads them again. The status is polled after that as well; the
     tree is read again only where something changes it. */
  whenSignedIn(() => {
    drawMachines();
    refresh();
  });
  /* A board that started again holds a new tree and a new status, and what
     the open windows were reading from the board before it is gone without a
     word: the Activity stream and a Terminal session stay half open, and the
     log is a new one. So all of it is read and opened again, here and in one
     place, for every start the status reports, whoever asked for it. The
     stream, the log and the Terminal each do nothing where their window is
     closed. */
  whenBack(() => {
    drawMachines();
    refresh();
    openTheStreamAgain();
    readTheLogAgain();
    endTheSessionTheBoardLost();
  });
  setInterval(pollTheStatus, REFRESH_MS);
}

/** Whether a poll of the status is waiting for its answer. False between
 *  polls, and to begin with. */
let polling = false;

/**
 * Reads the status again, unless a poll is still waiting for its answer or the
 * page waits for somebody to sign in.
 *
 * Each reading has a time limit (`READ_TIMEOUT_MS` in `app/service.js`) that
 * is longer than `REFRESH_MS`, so a board that is away would otherwise gather
 * a poll every few seconds, each waiting for the same board, and a browser
 * holds only a few connections to one address at a time.
 */
async function pollTheStatus() {
  if (polling || !mayPoll()) return;
  polling = true;
  try {
    await refresh();
  } finally {
    polling = false;
  }
}

/* Nothing happens before the catalog of the language chosen is here, because
   the markup cannot be translated into words the page does not hold, and an
   element the kit builds before then is built around none. English is part of
   the script, so a browser reading English waits for nothing. */
loadTheChosenLanguage().then(wake);
