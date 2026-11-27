/* --- nx-popup ----------------------------------------------------------- */

/**
 * One choice a pop-up list offers.
 * @typedef {object} PopupChoice
 * @property {string} value - What `nx-pick` carries when it is chosen.
 * @property {string} label - What the list and the button show for it.
 */

/**
 * A pop-up list: a button labeled with what is chosen and marked with NeXT's
 * pop-up mark, and the list of choices that comes up while it is held.
 *
 * Chapter 7 of NeXTSTEP's interface guidelines says how it goes: the list is
 * there only while the mouse stays down, placed so the item that matches the
 * label sits over the button, and letting go over another item chooses it and
 * changes the label. A press and a release without moving chooses what was
 * chosen, which changes nothing.
 *
 * The chapter gives a pop-up list no keyboard, and the browser needs one. The
 * button holding the keyboard brings up the same list in the same place on
 * Enter, Space or an arrow key, and the list then stays up without a mouse
 * held down: the keyboard starts on the chosen item and moves as it does in a
 * menu (`keyThroughEntries()`), Enter or Space chooses, and Escape or Tab
 * takes the list away without choosing. Either way the keyboard goes back to
 * the button. The list is a `listbox` and its items are its `option`s, the
 * chosen one `aria-selected`, and the item the keyboard is on is lit, as the
 * one under the pointer is.
 *
 * Raises `nx-pick` carrying the value chosen, and only where it changed,
 * whichever way it was chosen. Not `nx-choose`, which the File Viewer's things
 * raise and the page answers by opening whatever was chosen.
 *
 * With fewer than two choices there is nothing to choose between, so the
 * button greys its label and does nothing, which is what the chapter asks of a
 * button that would do nothing.
 */
class NxPopup extends HTMLElement {
  connectedCallback() {
    if (this.ready) return;
    this.ready = true;
    this.choices ??= [];

    /** @type {HTMLButtonElement} */
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "popup-button";
    this.button.setAttribute("aria-haspopup", "listbox");
    this.button.setAttribute("aria-expanded", "false");
    /** @type {HTMLSpanElement} */
    this.label = document.createElement("span");
    this.label.className = "popup-label";
    const mark = document.createElement("i");
    mark.className = "popup-mark";
    this.button.append(this.label, mark);
    this.append(this.button);

    this.button.addEventListener("pointerdown", (event) => this.held(event));
    /* Enter and Space press a button by a click that counts no pointer press,
       which is what tells it apart from the click a pointer's press and
       release make over the button, the one `held()` has already answered. */
    this.button.addEventListener("click", (event) => {
      if (event.detail === 0) this.openForKeys();
    });
    this.button.addEventListener("keydown", (event) => {
      if (COLUMN_STEPS[event.key] === undefined) return;
      event.preventDefault();
      this.openForKeys();
    });
    this.drawLabel();
  }

  /**
   * Says what can be chosen, and which of it is.
   * @param {PopupChoice[]} choices - In the order the list shows them.
   * @param {string | null} [value] - The one chosen, the first where none is
   *   named or the one named is not among them.
   */
  offer(choices, value) {
    /** @type {PopupChoice[]} */
    this.choices = choices;
    const named = choices.find((choice) => choice.value === value);
    /** @type {string} */
    this.value = named ? named.value : choices[0]?.value ?? "";
    this.drawLabel();
  }

  /** Writes the chosen one onto the button, and greys it where there is
   *  nothing to choose between. */
  drawLabel() {
    if (!this.button) return;
    this.label.textContent =
      this.choices.find((choice) => choice.value === this.value)?.label ?? "";
    this.button.disabled = this.choices.length < 2;
  }

  /**
   * Brings the list up for as long as the button is held.
   * @param {PointerEvent} event - The press.
   *
   * The list goes onto the desk rather than into the window, because it is a
   * spring-loaded window of its own: it stands above everything, panels
   * included, and nothing it covers can hold it in.
   */
  held(event) {
    if (event.button !== 0 || this.button.disabled) return;
    event.preventDefault();
    const list = this.raiseList();

    const under = (/** @type {PointerEvent} */ pointer) => document
      .elementFromPoint(pointer.clientX, pointer.clientY)
      ?.closest(".popup-list nx-menu-item");
    const follow = (/** @type {PointerEvent} */ pointer) => {
      const item = under(pointer);
      for (const each of list.children) each.toggleAttribute("lit", each === item);
    };
    const finish = (/** @type {PointerEvent} */ pointer) => {
      removeEventListener("pointermove", follow);
      removeEventListener("pointercancel", finish);
      const item = pointer.type === "pointerup" ? under(pointer) : null;
      this.settle(list, item instanceof HTMLElement ? item : null);
    };
    addEventListener("pointermove", follow);
    addEventListener("pointerup", finish, { once: true });
    addEventListener("pointercancel", finish, { once: true });
  }

  /**
   * Brings the list up for the keyboard, and keeps it up until a key or a
   * click chooses or takes it away, or the keyboard goes somewhere else.
   *
   * Every way it ends goes through one `done()`, which runs once: taking the
   * list away moves the keyboard off it, and the `focusout` that raises must
   * not end it a second time.
   */
  openForKeys() {
    if (this.button.disabled) return;
    const list = this.raiseList();
    let finished = false;

    /**
     * Takes the list away, chooses `item` where there is one, and gives the
     * keyboard back to the button where it was still in the list.
     * @param {HTMLElement | null} item - What was chosen, or `null` for
     *   leaving without choosing.
     * @param {boolean} giveBack - Whether the button takes the keyboard back;
     *   `false` where the keyboard or the pointer has gone somewhere else.
     */
    const done = (item, giveBack) => {
      if (finished) return;
      finished = true;
      removeEventListener("pointerdown", away, true);
      this.settle(list, item);
      if (giveBack) this.button.focus();
    };
    const away = (/** @type {PointerEvent} */ event) => {
      if (!(event.target instanceof Node && list.contains(event.target))) done(null, false);
    };

    list.addEventListener("keydown", (event) => keyThroughEntries(list, event, {
      choose: (item) => done(item, true),
      leave: () => done(null, true),
    }));
    list.addEventListener("click", (event) => {
      const item = event.target instanceof Element ? event.target.closest("nx-menu-item") : null;
      if (item instanceof HTMLElement) done(item, true);
    });
    /* The item the keyboard is on is lit, as the one under the pointer is. */
    list.addEventListener("focusin", (event) => {
      for (const each of list.children) each.toggleAttribute("lit", each === event.target);
    });
    list.addEventListener("focusout", (event) => {
      const going = event.relatedTarget;
      if (going instanceof Node && !list.contains(going)) done(null, false);
    });
    addEventListener("pointerdown", away, true);

    const chosen = usableEntries(list).find((item) => item.dataset.value === this.value);
    (chosen ?? usableEntries(list)[0])?.focus();
  }

  /**
   * Puts the list of choices onto the desk with the chosen one lit and
   * selected, where the chosen one lies over the button, and says on the
   * button that it is up.
   * @returns {HTMLDivElement} The list.
   *
   * The entries are menu entries, which is what NeXTSTEP drew a pop-up list's
   * items as, so they wear exactly what an entry of the menu wears. Each is an
   * `option` of the list rather than a `menuitem`, because choosing one sets a
   * value rather than doing something.
   */
  raiseList() {
    const list = document.createElement("div");
    list.className = "popup-list";
    list.setAttribute("role", "listbox");
    for (const choice of this.choices) {
      const item = document.createElement("nx-menu-item");
      item.setAttribute("role", "option");
      item.dataset.value = choice.value;
      item.textContent = choice.label;
      const chosen = choice.value === this.value;
      item.toggleAttribute("lit", chosen);
      item.setAttribute("aria-selected", String(chosen));
      list.append(item);
    }
    document.body.append(list);
    this.place(list);
    this.button.setAttribute("aria-expanded", "true");
    return list;
  }

  /**
   * Takes the list away and makes what `item` offers the choice, raising
   * `nx-pick` where that changed it.
   * @param {HTMLElement} list - The list that was up.
   * @param {HTMLElement | null} item - The item chosen, or `null` where none
   *   was, which changes nothing.
   */
  settle(list, item) {
    list.remove();
    this.button.setAttribute("aria-expanded", "false");
    if (item === null || item.dataset.value === this.value) return;
    this.value = item.dataset.value ?? "";
    this.drawLabel();
    this.dispatchEvent(new CustomEvent("nx-pick", {
      detail: { value: this.value }, bubbles: true }));
  }

  /**
   * Puts the list where the chosen item lies over the button.
   * @param {HTMLElement} list - The list, already on the desk so it has a size.
   *
   * Held inside the desk, because a list that runs off it has items nobody can
   * reach. That moves the chosen item off the button near an edge, which is
   * what the chapter warns of and why it advises against a pop-up list there.
   */
  place(list) {
    const button = deskRect(this.button);
    list.style.minWidth = button.width + "px";
    const own = deskRect(list);
    const first = deskRect(list.firstElementChild);
    const row = first?.height ?? 0;
    /* The list's own edge stands above its first item, and the chosen item is
       centered on the button rather than aligned with its top, because the two
       are not the same height. */
    const edge = first ? first.top - own.top : 0;
    const at = Math.max(0, this.choices.findIndex((choice) => choice.value === this.value));
    const top = button.top + (button.height - row) / 2 - edge - at * row;
    const room = deskRoom();
    list.style.left = Math.max(0, Math.min(button.left, room.width - own.width)) + "px";
    list.style.top = Math.max(0, Math.min(top, room.height - own.height)) + "px";
  }
}
