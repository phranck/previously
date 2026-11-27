/* --- nx-viewer ---------------------------------------------------------- */

/** The attribute of nx-viewer that names each of its bands to assistive
 *  technology, by the property that holds the band: `keep` for the shelf,
 *  `path` and `contents`. The kit holds no words of its own, so the page sets
 *  them in the language it speaks, and a band whose attribute is missing
 *  carries no name. */
const VIEWER_BAND_NAMES = Object.freeze({
  keep: "shelf-label",
  path: "path-label",
  contents: "contents-label",
});

/**
 * One icon in the viewer: a step of the path, a thing in the contents, or one
 * kept on the shelf.
 * @typedef {object} ViewerEntry
 * @property {string} [label] - The name under it.
 * @property {string} [icon] - Which picture, by the name showArt knows.
 * @property {string} [picture] - The address of a picture of its own, shown in
 *   place of the icon.
 * @property {string} [value] - What choosing it hands over. Left out, it hands
 *   nothing over.
 * @property {boolean} [folder] - In the contents, that it has more inside.
 * @property {boolean} [dockable] - That it is an application, which the dock
 *   takes when it is carried there.
 */

/**
 * NeXTSTEP's File Viewer, which is four bands stacked in one window.
 *
 * The shelf along the top keeps whatever is dropped on it and has nothing to
 * do with where you are. Under it one line of status about the whole. Then the
 * path, as a row of icons with an arrow between each pair. Then what the last
 * step of that path holds, in a scroller.
 *
 * It knows nothing about what it is showing. The page hands it a path and a
 * list of contents and listens for what was chosen, so the same component
 * serves machines, a shared directory, or anything else that is a place with
 * things in it.
 *
 * The shelf, the path and the contents are one stop for Tab each, and each
 * answers the keyboard as it answers the pointer: Space is one click, so on
 * the shelf it visits, on the path it goes back to that step, and in the
 * contents it chooses, and Enter is a double click, which opens. Drawn anew,
 * a band keeps the keyboard where it held it, on the thing standing for the
 * same value where that is still there.
 *
 * @attr status - The line under the shelf, where the page has nothing more
 *   particular to say.
 * @attr shelf-label - What the shelf is called to assistive technology, as
 *   its `aria-label`. Each band is a list the keyboard reaches, and a list
 *   needs a name. Without the attribute it has none.
 * @attr path-label - What the path is called, the same way.
 * @attr contents-label - What the contents are called, the same way.
 * @fires nx-path - A step of the path was chosen, carrying its index in
 *   `detail.index` and its value in `detail.value`.
 * @fires nx-visit - Something on the shelf was clicked once, carrying its
 *   value. One click there is an act rather than a selection.
 * @fires nx-choose - Something in the contents or on the shelf was chosen,
 *   from nx-thing, carrying its value.
 */
class NxViewer extends HTMLElement {
  connectedCallback() {
    if (this.ready) return;
    this.ready = true;

    /** @type {NxShelf} */
    this.keep = document.createElement("nx-shelf");
    this.keep.className = "keep";

    /* One click on the shelf is an act, which is the one place in this viewer
       where that is true: NeXT's guidelines say that clicking a folder there
       changes what the viewer shows, and that a drag must not do the same,
       which is why the shelf is the example they use for it. */
    this.keep.addEventListener("click", (event) => {
      const thing = closestTo(event, "nx-thing");
      if (!thing || !this.keep.contains(thing)) return;
      /* Raised on the thing rather than on the viewer, so that whoever
         answers knows which icon was clicked and not merely that one was.
         An icon that travels has to start where it is. */
      thing.dispatchEvent(new CustomEvent("nx-visit", {
        bubbles: true,
        detail: { value: thing.getAttribute("value") },
      }));
    });
    this.keep.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      this.keep.setAttribute("droppable", "");
    });
    this.keep.addEventListener("dragleave", (event) => {
      const into = event.relatedTarget;
      if (!(into instanceof Node && this.keep.contains(into))) {
        this.keep.removeAttribute("droppable");
      }
    });
    this.keep.addEventListener("drop", (event) => {
      event.preventDefault();
      this.keep.removeAttribute("droppable");
      this.dispatchEvent(new CustomEvent("nx-keep", {
        bubbles: true,
        detail: { value: event.dataTransfer?.getData("text/plain") ?? "" },
      }));
    });

    /** @type {HTMLParagraphElement} */
    this.status = document.createElement("p");
    this.status.className = "status";
    this.status.textContent = this.getAttribute("status") ?? "";

    /* One row, which never wraps and scrolls sideways instead, so Left and
       Right step along it and Up and Down are left to its scroller. The last
       step is where you are, and it wears `chosen`, so the keyboard reaches
       the path there. */
    /** @type {HTMLDivElement} */
    this.path = document.createElement("div");
    this.path.className = "path";
    this.path.setAttribute("role", "listbox");
    this.path.setAttribute("aria-orientation", "horizontal");
    roveThrough(this.path,
      () => [...this.path.querySelectorAll(":scope > nx-thing")]
        .filter((step) => step instanceof HTMLElement)
        .map((step) => /** @type {HTMLElement} */ (step)),
      stepAlongARow);
    this.path.addEventListener("click", (event) => {
      const thing = closestTo(event, "nx-thing");
      if (!thing || !this.path.contains(thing)) return;
      this.dispatchEvent(new CustomEvent("nx-path", {
        bubbles: true,
        detail: { index: Number(thing.dataset.step), value: thing.getAttribute("value") },
      }));
    });

    /* The path is a browser in the original and scrolls sideways as it grows,
       with its trough under it whether there is anything to scroll or not. */
    const way = document.createElement("nx-scroller");
    way.setAttribute("bars", "across");
    way.className = "way";
    way.append(this.path);

    /** @type {NxShelf} */
    this.contents = document.createElement("nx-shelf");
    this.contents.className = "contents";
    const scroller = document.createElement("nx-scroller");
    scroller.setAttribute("bars", "down across");
    scroller.append(this.contents);

    this.append(this.keep, this.status, way, scroller);
    this.nameTheBands();
  }

  /** @returns {string[]} The attributes `attributeChangedCallback()` hears:
   *  the three of `VIEWER_BAND_NAMES`. */
  static get observedAttributes() { return Object.values(VIEWER_BAND_NAMES); }

  /** Names the bands again whenever the page changes what one is called. An
   *  attribute set before the viewer is built is read when it is. */
  attributeChangedCallback() {
    if (this.ready) this.nameTheBands();
  }

  /** Gives each band the name its attribute holds as its `aria-label`, and
   *  takes the name away where the attribute is gone. */
  nameTheBands() {
    for (const [band, attribute] of Object.entries(VIEWER_BAND_NAMES)) {
      const name = this.getAttribute(attribute);
      const element = /** @type {HTMLElement} */ (this[/** @type {"keep" | "path" | "contents"} */ (band)]);
      if (name) element.setAttribute("aria-label", name);
      else element.removeAttribute("aria-label");
    }
  }

  /**
   * Puts a place and its contents in the window.
   * @param {object} view
   * @param {ViewerEntry[]} [view.path] - The way here, outermost first.
   * @param {ViewerEntry[]} [view.contents] - What the last step holds.
   * @param {ViewerEntry[]} [view.keeps] - What lies on the shelf. Left out,
   *   the shelf is not touched.
   * @param {string} [view.status] - The line under the shelf.
   */
  show({ path = [], contents = [], keeps, status }) {
    if (status !== undefined) this.status.textContent = status;
    if (keeps !== undefined) {
      this.keep.replaceChildren(...keeps.map((entry) => this.thing(entry)));
    }

    this.path.replaceChildren(...path.flatMap((step, index) => {
      const thing = this.thing(step);
      thing.dataset.step = String(index);
      /* The last step is where you are, and the shape that says so is the one
         a chosen thing already wears. */
      if (index === path.length - 1) thing.setAttribute("chosen", "");
      if (index === 0) return [thing];
      return [this.arrow(), thing];
    }));

    this.contents.replaceChildren(...contents.map((entry) => {
      const thing = this.thing(entry);
      if (entry.folder) thing.setAttribute("folder", "");
      return thing;
    }));
  }

  /**
   * @param {ViewerEntry} entry - What to draw.
   * @returns {NxThing} The icon with its name, ready to be appended.
   */
  thing(entry) {
    const thing = document.createElement("nx-thing");
    thing.setAttribute("icon", entry.icon ?? "");
    if (entry.picture) thing.setAttribute("picture", entry.picture);
    thing.setAttribute("label", entry.label ?? "");
    if (entry.value !== undefined) thing.setAttribute("value", entry.value);
    thing.toggleAttribute("dockable", Boolean(entry.dockable));
    return thing;
  }

  /** @returns {HTMLElement} The mark between two steps of the path. */
  arrow() {
    const arrow = document.createElement("i");
    arrow.className = "step-arrow";
    return arrow;
  }
}

