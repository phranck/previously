/* The Terminal window and the shell session behind it.
 *
 * Only where the backend says it has a terminal (`capabilities.js`). Where it
 * has none, the window that comes back open shows a line saying so instead of
 * the login prompt, and no socket is ever opened.
 */

import { t } from "../strings.js";
import { NxTerminal } from "../terminal.js";
import { Capability, capabilitiesKnown, offers, whenCapabilitiesChange } from "./capabilities.js";
import { byId, theWindow } from "./page.js";
import { TERMINAL } from "./service.js";

/** The shell session behind the terminal window, or null when none is open.
 *  One at a time, which is also all the service hands out.
 *  @type {WebSocket | null} */
let shell = null;

/** What has been typed at the login prompt, or null while a session runs and
 *  every key belongs to the far side.
 *  @type {string | null} */
let typedAtThePrompt = null;

/**
 * Puts the login prompt up.
 * @param {string} [complaint] - What came of the last attempt.
 *
 * Ours, and only this one line of it. What answers afterwards is this
 * machine's own SSH server: it asks for the password, it decides, and what
 * comes back is an ordinary login shell. This service never sees a password
 * and has no way to let anybody past.
 *
 * The name is asked here rather than by sshd because the client has to be
 * told who is connecting before it connects at all.
 */
function askAtTheTerminal(complaint) {
  const view = byId("session", NxTerminal);

  typedAtThePrompt = "";
  if (complaint) view.write("\r\n" + complaint + "\r\n");
  view.write("\r\n" + t("terminal.login"));
  view.focus();
}

/**
 * Puts up what an open window shows before anybody has typed, on a view
 * emptied first.
 *
 * The login prompt where the backend has a terminal, a line saying it has
 * none where it does not, and nothing while it has not said yet, because the
 * first status says it a moment later and this is asked again then.
 */
function greet() {
  const view = byId("session", NxTerminal);
  view.clear();
  typedAtThePrompt = null;
  if (offers(Capability.Terminal)) return askAtTheTerminal();
  if (capabilitiesKnown()) view.write(t("terminal.unsupported"));
}

/**
 * Answers a change in whether the backend has a terminal, for a window that
 * is open.
 *
 * One that has lost it ends what is running and says so. One that has gained
 * it puts the prompt up, unless the prompt or a session is there already.
 */
function followTheCapability() {
  if (theWindow("terminal")?.hidden !== false) return;
  if (!offers(Capability.Terminal)) {
    closeShell();
    return greet();
  }
  if (shell === null && typedAtThePrompt === null) greet();
}

/**
 * Answers a key at that prompt.
 * @param {string} data - What the terminal says was typed.
 *
 * Echoed, because a login name is echoed everywhere else a person types one.
 * The password is not asked here at all: by then the far side is sshd, which
 * echoes nothing itself.
 */
function typeAtThePrompt(data) {
  if (typedAtThePrompt === null) return;
  const view = byId("session", NxTerminal);
  for (const character of data) {
    if (character === "\r" || character === "\n") {
      const said = typedAtThePrompt.trim();
      if (!said) {
        view.write("\r\n" + t("terminal.login"));
        continue;
      }
      typedAtThePrompt = null;
      view.write("\r\n");
      return openShell(said);
    }
    if (character === "\x7f" || character === "\b") {
      if (!typedAtThePrompt) continue;
      typedAtThePrompt = typedAtThePrompt.slice(0, -1);
      view.write("\b \b");
      continue;
    }
    if (character >= " ") {
      typedAtThePrompt += character;
      view.write(character);
    }
  }
}

/**
 * Opens a session for whoever was named at the prompt.
 * @param {string} login - The name typed.
 *
 * The name and the size go as the first thing said, so the login starts at
 * the size it will be read at rather than at one it is corrected from a
 * moment later. Nothing is opened where the backend has no terminal, so no
 * request reaches a route it does not have.
 */
function openShell(login) {
  const view = byId("session", NxTerminal);
  if (shell || !offers(Capability.Terminal)) return;

  const where = location.origin.replace(/^http/, "ws") + TERMINAL;
  const opening = new WebSocket(where, ["previously"]);
  opening.binaryType = "arraybuffer";
  shell = opening;
  let accepted = false;

  opening.onopen = () => {
    accepted = true;
    view.fit();
    const size = view.size;
    opening.send(JSON.stringify({ login, size: [size.rows, size.columns] }));
    view.focus();
  };
  /* What the shell says arrives as binary frames, which this socket hands over
     as buffers. */
  opening.onmessage = (event) => {
    if (event.data instanceof ArrayBuffer) view.write(new Uint8Array(event.data));
  };
  opening.onclose = () => {
    const wasRunning = shell === opening;
    shell = null;
    if (!wasRunning) return;
    /* A browser is told nothing about why a handshake failed, and the one
       thing this service refuses at that point is a second session. */
    askAtTheTerminal(accepted ? t("terminal.ended") : t("terminal.refused"));
  };
}

/** Ends the session, which the service answers by ending the shell. */
function closeShell() {
  const going = shell;
  shell = null;
  typedAtThePrompt = null;
  going?.close();
}

/**
 * Ends a session that a start of the board ended, and says so the way the
 * window says a session ended, at a new login prompt. Where none is running,
 * or the socket said it closed and the window has said so already, nothing
 * changes.
 *
 * For a board that has started again: the socket to the board before it stays
 * half open and never closes on its own, so the window would wait at a shell
 * that is gone. The next login opens a new session on the board as it is now.
 */
function endTheSessionTheBoardLost() {
  if (shell === null) return;
  closeShell();
  askAtTheTerminal(t("terminal.ended"));
}

/**
 * Tells the shell how large the window has become.
 * @param {{rows: number, columns: number}} size - In rows and columns.
 *
 * A text frame, which the service reads as being about the session. Anything
 * binary is what the shell itself sees.
 */
function tellTheShellItsSize(size) {
  if (shell?.readyState !== WebSocket.OPEN) return;
  shell.send(JSON.stringify({ resize: [size.rows, size.columns] }));
}

/** Wires the terminal window to the session behind it. */
function wireTerminal() {
  const window_ = theWindow("terminal");
  const view = byId("session", NxTerminal);
  if (!window_) return;

  /* Opening the window is not opening a session. The login is. */
  window_.addEventListener("nx-open", greet);
  window_.addEventListener("nx-close", closeShell);
  whenCapabilitiesChange(followTheCapability);

  view.addEventListener("nx-typed", (event) => {
    if (typedAtThePrompt !== null) return typeAtThePrompt(event.detail.data);
    if (shell?.readyState === WebSocket.OPEN) {
      shell.send(new TextEncoder().encode(event.detail.data));
    }
  });
  view.addEventListener("nx-sized", (event) => tellTheShellItsSize(event.detail));

  /* A browser that goes away without closing the window would otherwise leave
     the service holding a session nobody is looking at until the socket times
     out. */
  addEventListener("pagehide", closeShell);

  /* A window that was open when the page was last left comes back open, and
     nothing opened it, so nothing said so. What it comes back to is the
     prompt: a session does not survive a reload and must not look as though
     it did. Before the first status that is nothing yet, and the prompt or
     the line saying there is no terminal follows once the status is in. */
  if (!window_.hidden) greet();
}

export {
  endTheSessionTheBoardLost,
  wireTerminal,
};
