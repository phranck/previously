/* --- nx-ask ------------------------------------------------------------- */

/**
 * What a panel asks, says and offers.
 * @typedef {object} Question
 * @property {string} name - What the panel calls itself, after the command
 *   that brought it up. It stands beside the icon above the groove, because
 *   an attention panel's title bar is empty.
 * @property {string} [subtitle] - A line under the name, above the groove, in
 *   the panel's ordinary type. Left out, the name stands alone.
 * @property {(string | Node)[]} text - One paragraph per entry, below the
 *   groove, as a sentence or as an element where the caller had to build the
 *   line itself.
 * @property {string} [icon] - Which picture, by the name showArt knows.
 * @property {string} confirm - The wording on the acting button. The kit holds
 *   no words of its own, in any language, so both buttons are named by
 *   whoever asks.
 * @property {string | null} [cancel] - The wording on the safe one. Left out,
 *   the panel has one button.
 * @property {boolean} [field] - Show a line to type into.
 * @property {boolean} [secret] - Draw that line as a password field, so what
 *   is typed into it is not read over the typist's shoulder.
 * @property {boolean} [dangerous] - Whether the acting button costs something
 *   that does not come back. Such a button takes no Return and carries no
 *   Return-key symbol, so it has to be clicked. The chapter puts it the other
 *   way round, in "The default button in an attention panel should normally
 *   be operable by pressing the Return key... However, if the button has
 *   dangerous side effects, it's acceptable to require that the user press
 *   the button", so normal here is that Return presses.
 */

/**
 * The parts of the panel it writes into.
 * @typedef {object} AskParts
 * @property {HTMLElement} name - The panel's name beside the icon.
 * @property {HTMLElement} subtitle - The line under the name.
 * @property {HTMLElement} lines - The paragraphs below the groove.
 * @property {HTMLElement} icon - The picture.
 * @property {HTMLInputElement} entry - The line to type into.
 * @property {HTMLButtonElement} acting - The button that does it.
 * @property {HTMLButtonElement} safe - The button that does not.
 */

/**
 * The panel that asks before anything changes.
 *
 * NeXTSTEP's attention panel comes up in the upper part of the screen with the
 * icon of whatever is about to happen, a sentence saying what it is, and the
 * safe answer on the left. This is that, and it is a component rather than
 * markup in the page because more than one thing needs to ask: stopping the
 * emulator does, and changing the machine does.
 *
 * Its title bar is empty, which is what tells an attention panel from an
 * ordinary one. The panel is named inside itself, beside the icon, after
 * whatever brought it up, so the first line a caller gives is that name.
 *
 * It answers with a promise rather than a callback, so the caller reads as one
 * sequence: ask, then act on the answer.
 */
class NxAsk extends HTMLElement {
  connectedCallback() {
    if (this.ready) return;
    this.ready = true;

    /* Two blocks with a groove between them, which is how the chapter's own
       figure of an attention panel is built: the application icon and the
       panel's name above the line, and what the panel has to say below it. */
    this.innerHTML = `
      <div class="panel">
        <div class="titlebar"></div>
        <div class="naming">
          <i class="art icon raised"></i>
          <div class="heading">
            <div class="name"></div>
            <p class="subtitle" hidden></p>
          </div>
        </div>
        <div class="pane">
          <div class="lines"></div>
          <input class="entry" type="text" spellcheck="false" hidden>
          <div class="buttons" style="padding-right:0">
            <button data-answer="no"></button>
            <button data-answer="yes"></button>
          </div>
        </div>
      </div>`;

    /** @type {AskParts} The parts the panel writes into, found once. */
    this.parts = {
      name: this.ownPart(".name", HTMLElement),
      subtitle: this.ownPart(".subtitle", HTMLElement),
      lines: this.ownPart(".lines", HTMLElement),
      icon: this.ownPart(".icon", HTMLElement),
      entry: this.ownPart(".entry", HTMLInputElement),
      acting: this.ownPart('[data-answer="yes"]', HTMLButtonElement),
      safe: this.ownPart('[data-answer="no"]', HTMLButtonElement),
    };

    /** @type {((answer: boolean) => void) | null} */
    this.settle = null;
    /** @type {Promise<unknown>} The question that stands, or the last one
     *  answered: settled where none stands, which is how the panel starts. A
     *  question put while another stands waits behind it, because the panel is
     *  one panel and the second question would otherwise draw over the first
     *  and leave whoever asked it waiting for an answer that never comes. */
    this.standing = Promise.resolve();
    /** @type {HTMLElement | null} What held the keyboard outside the panel as
     *  the question standing now came up, which `close()` gives it back to.
     *  `null` where nothing did, which is how the panel starts. */
    this.heldBefore = null;
    this.returns = true;
    for (const button of [this.parts.safe, this.parts.acting]) {
      button.addEventListener("click", () => this.close(button.dataset.answer === "yes"));
    }

    /* Escape is the safe answer, which is the one a panel like this must have:
       somebody who wants out of a question should not have to aim at a button.

       Return presses the acting button, and only that one: "No button except
       for the default button should be operable by the Return key." Where the
       panel said its default is dangerous, Return presses nothing at all and
       the answer has to be clicked. Either way the panel takes the key, so the
       browser does not press whichever button holds the keyboard as well: in a
       dangerous panel that would be the answer Return must not give, and after
       Return answered, the next question standing in the same buttons would be
       answered by it too. A Return that ends an input method's composition is
       that method's, and answers nothing. */
    /** @type {(event: KeyboardEvent) => void} */
    this.keys = (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") this.close(false);
      if (event.key === "Enter") {
        event.preventDefault();
        if (this.returns) this.close(true);
      }
    };

    /* The mark says Return will press the button, so it has to stop saying so
       the moment Return would not. In a browser that is the document losing
       focus, which is this desk's version of the panel not being the key
       window. The window coming back is also where typing goes back to the
       field: an address dropped from another window brings the panel up
       while this one is behind. */
    /** @type {(event: Event) => void} */
    this.focusChanged = (event) => {
      this.markTheReturnKey();
      if (event.type === "focus" && this.asksForSomething()) this.parts.entry.focus();
    };

    /* While the panel asks for something typed, the field is where typing
       goes, whatever else in the panel is pressed. A press on its text or its
       frame would otherwise take the focus off the field, and that press is
       the one somebody makes to bring this window forward. A button and the
       field itself keep their own press. */
    this.addEventListener("mousedown", (event) => {
      if (!this.asksForSomething()) return;
      if (event.target instanceof Element && event.target.closest("input, button")) return;
      event.preventDefault();
      this.parts.entry.focus();
    });
  }

  /** @returns {boolean} Whether the panel is up and asking for something
   *  typed. */
  asksForSomething() {
    return this.hasAttribute("data-open") && !this.parts.entry.hidden;
  }

  /**
   * One part of the panel's own markup.
   * @template {Element} Kind
   * @param {string} selector - Where it is.
   * @param {new () => Kind} kind - What it is.
   * @returns {Kind}
   *
   * The markup is the panel's own, written a few lines above, so a part that
   * is missing or of another kind is a mistake in this file and says so at once
   * rather than as a null somewhere later.
   */
  ownPart(selector, kind) {
    const found = this.querySelector(selector);
    if (!(found instanceof kind)) throw new Error(`nx-ask has no ${selector}`);
    return found;
  }

  /**
   * Puts the question once no other stands, and waits for an answer.
   * @param {Question} question
   * @returns {Promise<boolean>} True where the acting button was pressed.
   *
   * Questions are put in the order they were asked, one at a time.
   */
  ask(question) {
    const answer = this.standing.then(() => this.put(question));
    this.standing = answer;
    return answer;
  }

  /**
   * Puts the question now and waits for an answer.
   * @param {Question} question
   * @returns {Promise<boolean>} True where the acting button was pressed.
   */
  put({ name, subtitle, text, icon, confirm, cancel, field = false,
        secret = false, dangerous = false }) {
    const parts = this.parts;
    parts.name.textContent = name;
    parts.subtitle.hidden = !subtitle;
    parts.subtitle.textContent = subtitle ?? "";
    parts.lines.replaceChildren(
      ...text.map((line) => {
        /* A line is a sentence, or an element where the caller had to build
           it: a copyright carrying a link is still one line, and the kit has
           no business knowing which word in it leads where. */
        if (line instanceof Node) return line;
        const paragraph = document.createElement("p");
        paragraph.textContent = line;
        return paragraph;
      }));
    if (icon) showArt(parts.icon, icon);

    const acting = parts.acting;
    acting.textContent = confirm;

    /* A panel that only says something has one button, and the safe answer is
       the same as the acting one. Left standing and empty it would be a second
       button offering nothing, which is worse than none. */
    const safe = parts.safe;
    safe.hidden = !cancel;
    safe.textContent = cancel ?? "";

    const entry = parts.entry;
    entry.hidden = !field;
    entry.type = secret ? "password" : "text";
    entry.value = "";

    this.returns = !dangerous;
    this.markTheReturnKey();

    const holder = document.activeElement;
    this.heldBefore = holder instanceof HTMLElement && holder !== document.body
      && !this.contains(holder) ? holder : null;

    this.toggleAttribute("data-open", true);
    addEventListener("keydown", this.keys);
    addEventListener("focus", this.focusChanged);
    addEventListener("blur", this.focusChanged);
    (field ? entry : (cancel ? safe : acting)).focus();

    return new Promise((settle) => { this.settle = settle; });
  }

  /** Puts the Return-key symbol on the acting button, or takes it off. */
  markTheReturnKey() {
    this.parts.acting.classList.toggle("returns", this.returns && document.hasFocus());
  }

  /**
   * Says something and waits for it to be read.
   * @param {Pick<Question, "name" | "subtitle" | "text" | "icon" | "confirm">} panel
   *   What it says, as ask takes it, with the one button's wording.
   * @returns {Promise<boolean>} Always true, so the caller can wait for it to
   *   be dismissed without reading the answer.
   *
   * The whole of it is ask with no safe button, because a panel that only says
   * something has one answer and offering a second would be a button that does
   * what the first does.
   */
  tell({ name, subtitle, text, icon, confirm }) {
    return this.ask({ name, subtitle, text, icon, confirm, cancel: null });
  }

  /**
   * Puts a question that needs something typed.
   * @param {Question} question - As ask, and the field is shown.
   * @returns {Promise<string|null>} What was typed, or null where the panel was
   *   dismissed. Empty counts as dismissed, because a blank answer is not one.
   *   A name or a code comes back without the spaces around it, so one of
   *   spaces only is blank as well. A `secret` comes back exactly as typed,
   *   because a space is part of a password like any other character.
   */
  async askFor(question) {
    const answered = await this.ask({ ...question, field: true });
    if (!answered) return null;
    const value = this.parts.entry.value;
    const typed = question.secret ? value : value.trim();
    return typed || null;
  }

  /**
   * Closes the panel and settles whoever was waiting.
   * @param {boolean} answer
   */
  close(answer) {
    this.toggleAttribute("data-open", false);
    removeEventListener("keydown", this.keys);
    removeEventListener("focus", this.focusChanged);
    removeEventListener("blur", this.focusChanged);
    this.giveTheKeyboardBack();
    this.settle?.(answer);
    this.settle = null;
  }

  /**
   * Gives the keyboard back to `heldBefore` where it is in the panel, and
   * otherwise takes it off the panel's own control.
   *
   * A closed panel is not drawn, so a button of it that kept the keyboard
   * would hold it where nobody sees it, and the browser would take it away at
   * its next redraw. WebKit then starts the next Tab inside the hidden panel,
   * near the end of the document, and from there Tab runs off the page. Taken
   * off here, it starts at the top of the page instead. A question queued
   * behind this one notes the same holder again as it comes up.
   */
  giveTheKeyboardBack() {
    const holder = this.heldBefore;
    this.heldBefore = null;
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || !this.contains(focused)) return;
    if (holder?.isConnected) holder.focus({ preventScroll: true });
    /* What held it may be gone, or no longer able to hold it. */
    if (this.contains(document.activeElement)) focused.blur();
  }
}

