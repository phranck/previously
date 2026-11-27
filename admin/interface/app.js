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
import { wireActivity } from "./app/activity.js";
import { wireLog } from "./app/log.js";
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
import { wireTerminal } from "./app/shell.js";
import { chosenSize, drawAtSize } from "./app/size.js";
import { refresh, wireButtons } from "./app/status.js";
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
  setInterval(() => {
    if (mayPoll()) refresh();
  }, REFRESH_MS);
}

/* Nothing happens before the catalog of the language chosen is here, because
   the markup cannot be translated into words the page does not hold, and an
   element the kit builds before then is built around none. English is part of
   the script, so a browser reading English waits for nothing. */
loadTheChosenLanguage().then(wake);
