/* --- nx-shelf and nx-thing ---------------------------------------------- */

/**
 * A floor of icons, of which at most one is chosen at a time.
 *
 * It is a `listbox` and each thing an `option`, the chosen one
 * `aria-selected`. The keyboard reaches it as one stop in the Tab order and
 * moves as `roveThrough()` says, with the arrows going by where the things are
 * drawn, because a shelf wraps its things into as many rows as its width
 * leaves. Space does what one click does, which chooses, and Enter what a
 * double click does, which opens. A grayed thing is passed by.
 */
class NxShelf extends HTMLElement {
  connectedCallback() {
    if (this.ready) return;
    this.ready = true;
    if (!this.hasAttribute("role")) this.setAttribute("role", "listbox");
    this.addEventListener("click", (event) => {
      const thing = closestTo(event, "nx-thing");
      if (!thing || !this.contains(thing)) return;
      if (thing.hasAttribute("disabled")) return;
      this.choose(thing);
    });
    roveThrough(this, () => this.things, nearestThatWay);
  }

  /** @returns {HTMLElement[]} The things on this shelf, in the order they are
   *  drawn, which is row by row. */
  get things() {
    return [...this.querySelectorAll(":scope > nx-thing")]
      .filter((thing) => thing instanceof HTMLElement)
      .map((thing) => /** @type {HTMLElement} */ (thing));
  }

  /** @param {HTMLElement} thing - The one to mark, clearing the others. */
  choose(thing) {
    for (const other of this.querySelectorAll("nx-thing")) other.removeAttribute("chosen");
    thing.setAttribute("chosen", "");
  }
}

/**
 * One thing on a shelf: a picture with a name under it.
 * @attr icon - Which picture it carries, by the name showArt knows.
 * @attr picture - The address of a picture of its own, such as a cover, shown
 *   whole in place of the icon.
 * @attr label - The name under it.
 * @attr chosen - Draw it selected.
 * @attr value - What it hands over when it is used. Without one it cannot be
 *   carried or opened.
 * @attr dockable - It is an application, so the dock takes it when it is
 *   carried there.
 * @attr disabled - Gray it: it is not carried, not opened, not chosen, and the
 *   keyboard passes it by. Said to assistive technology through
 *   `aria-disabled`.
 *
 * It is an `option` unless whatever built it named another role first, and
 * says whether it is chosen through `aria-selected`, which follows `chosen`
 * whenever the page sets or clears it.
 */
class NxThing extends HTMLElement {
  connectedCallback() {
    if (this.ready) return;
    this.ready = true;
    if (!this.hasAttribute("role")) this.setAttribute("role", "option");

    const slot = document.createElement("span");
    slot.className = "slot art";
    const art = document.createElement("i");
    art.className = "art icon";
    showArt(art, this.getAttribute("icon") ?? "");
    slot.append(art);

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = this.getAttribute("label") ?? "";

    this.append(slot, name);
    this.art = art;
    this.drawPicture();

    if (this.hasAttribute("value")) this.carry();
    this.attributeChangedCallback();
  }

  /** The attributes whose changes `attributeChangedCallback()` hears:
   *  `disabled`, which takes the drag handle with it and which
   *  `aria-disabled` repeats, `chosen`, which `aria-selected` repeats, and
   *  `picture`, whose arrival later replaces the icon. */
  static get observedAttributes() { return ["disabled", "chosen", "picture"]; }

  /**
   * Says whether it is grayed and whether it is chosen, and lets it be lifted
   * only while it can be used, each time the page changes either.
   * @param {string} [name] - Which attribute changed. Without one, all of
   *   them are read, as the first time.
   */
  attributeChangedCallback(name) {
    this.setAttribute("aria-disabled", String(this.hasAttribute("disabled")));
    this.setAttribute("aria-selected", String(this.hasAttribute("chosen")));
    if (!this.ready) return;
    if (name === "picture") this.drawPicture();
    else this.draggable = this.canBeUsed;
  }

  /**
   * Shows the picture the thing carries in place of its icon, or the icon
   * where it carries none. The icon stays what the thing flies as, and what
   * stands while the picture is on its way.
   */
  drawPicture() {
    if (!this.art) return;
    const picture = this.getAttribute("picture");
    if (picture) {
      showPicture(this.art, picture);
    } else {
      this.art.classList.remove("picture");
      showArt(this.art, this.getAttribute("icon") ?? "");
    }
  }

  /** @returns {string} What this thing hands over when it is used, which is
   *  "" for a thing that hands nothing over. */
  get value() { return this.getAttribute("value") ?? ""; }

  /** @returns {boolean} Whether it hands anything over at all. A thing can be
   *  switched off because using it would do nothing, which is different from
   *  having nothing to give. */
  get canBeUsed() {
    return this.hasAttribute("value") && !this.hasAttribute("disabled");
  }

  /**
   * Makes it liftable, and makes a double click mean the same as carrying it
   * somewhere and letting go.
   *
   * Both raise `nx-choose`, which bubbles, so a page answers in one place
   * however the thing was used.
   */
  carry() {
    this.addEventListener("dragstart", (event) => {
      /* Checked here rather than when this was wired, because a thing is
         switched off and on again while the page is up. */
      if (!this.canBeUsed || !event.dataTransfer) return event.preventDefault();
      event.dataTransfer.setData("text/plain", this.value);
      /* A copy, which is what every target here asks for. Safari on a Mac
         offers a drag inside the page as a copy, a move or a generic
         operation, and refuses the drop to a target that asks for a link. */
      event.dataTransfer.effectAllowed = "copy";
      this.setAttribute("lifting", "");
    });

    this.addEventListener("dragend", () => this.removeAttribute("lifting"));

    this.addEventListener("dblclick", () => {
      if (!this.canBeUsed) return;
      this.dispatchEvent(new CustomEvent("nx-choose", {
        bubbles: true, detail: { value: this.value },
      }));
    });
  }

  /** @param {string} icon - Swap the picture without rebuilding the thing. */
  set icon(icon) {
    this.setAttribute("icon", icon);
    this.drawPicture();
  }
}

