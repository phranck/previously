/* --- nx-window ---------------------------------------------------------- */

/** What every window's close button is called to assistive technology, in
 *  the words the page speaks. The kit holds no words of its own, so this is
 *  "" until the page gives it them through `nameTheCloseButtons()`, and a
 *  close button built while it is "" carries no name. */
let closeButtonName = "";

/**
 * Names the close button of every window on the desk, and of every window
 * built from now on.
 * @param {string} name - What the button is called in the language the page
 *   speaks, such as "Close".
 *
 * The page calls this before the kit builds its windows, so each is built
 * with its name, and again whenever the language changes. The button shows
 * NeXT's bitmap and nothing else, so the name is its `aria-label`.
 */
function nameTheCloseButtons(name) {
  closeButtonName = name;
  for (const window_ of document.querySelectorAll("nx-window")) {
    window_.closer?.setAttribute("aria-label", name);
  }
}

/** The key that, with Option held, starts moving the window the keyboard is
 *  in: F7, as GNOME has it with Alt. */
const MOVE_KEY = "F7";

/** The key that, with Option held, starts resizing the window the keyboard
 *  is in: F8, as GNOME has it with Alt. */
const RESIZE_KEY = "F8";

/** How far an arrow moves or resizes a window in either keyboard mode, in
 *  the desk's pixels. */
const ARRANGE_STEP_PX = 1;

/** How far an arrow with Shift held goes instead, which is ten steps, as a
 *  Mac's drawing applications move a selection. */
const ARRANGE_FAST_PX = 10;

/** The keys that are only ever held with another. A keyboard mode lets them
 *  by, so Shift pressed for the longer step does not end it. */
const MODIFIER_KEYS = Object.freeze(["Shift", "Alt", "Control", "Meta"]);

/**
 * What a window's keyboard mode does. Each value is also the attribute the
 * window wears while it is in that mode, which is what draws the ring.
 * @type {Readonly<{Move: "moving", Resize: "resizing"}>}
 */
const Arranging = Object.freeze({
  /** The arrows move the window, as dragging its title bar does. */
  Move: "moving",
  /** The arrows move its right and bottom edge, as dragging the right end of
   *  its resize bar does. */
  Resize: "resizing",
});

/**
 * A keyboard mode a window is in, and what it began from.
 * @typedef {object} ArrangingMode
 * @property {typeof Arranging[keyof typeof Arranging]} kind - Which mode.
 * @property {string} left - The window's `style.left` as the mode began,
 *   which Escape puts back, as are the three after it.
 * @property {string} top
 * @property {string} width
 * @property {string} height
 * @property {(event: KeyboardEvent) => void} keys - What hears every key
 *   while the mode lasts.
 * @property {() => void} press - What hears a press of the pointer, which
 *   ends the mode.
 */

/**
 * A window: title bar, close button, optional resize bar, and a memory.
 *
 * It writes its position, its size and whether it is open under its name, so
 * the desk comes back the way it was left. A window marked `fixed` has no
 * resize bar, one marked `flush` lets its content run to the frame, and one
 * marked `drop` accepts things dragged onto it.
 *
 * The close button is a native button, so the keyboard reaches it with Tab,
 * in Safari with Option and Tab as every button, and presses it with Enter or
 * Space. A window closed while the keyboard is
 * in it gives the keyboard back to what held it when the window came up, and
 * where that is gone or cannot take it any more, to the main menu, which is
 * always on the desk and is where Tab from the top of the page arrives first.
 * The keyboard coming into a window brings it to the front, as a click in it
 * does.
 *
 * Option with F7, pressed while the keyboard is in the window, starts moving
 * it, and Option with F8 starts resizing it, unless it is `fixed`. Then an
 * arrow moves the window, or its right and bottom edge, by one pixel and
 * with Shift by ten, held to the desk as the pointer holds it. Return keeps
 * where it went and Escape puts it back. Any other key, and a press of the
 * pointer, ends the mode as Return does, and the key goes on to where it was
 * going. The keyboard stays on what held it in the window throughout, and the
 * window wears a ring while the mode lasts.
 *
 * @attr name   - What it is called in storage and to the menu. Required.
 * @attr title  - The text in the bar.
 * @attr x y w h - Where it starts, before anything was remembered.
 * @attr min-w min-h - The floor its content needs.
 *
 * @fires nx-front - It has come to the front, carrying its `name`. The main
 *   menu belongs to whatever is in front, so this is what it follows.
 */
class NxWindow extends HTMLElement {
  /** @type {HTMLButtonElement | null} The close button in the title bar,
   *  which `nameTheCloseButtons()` names; `null` until the window is built. */
  closer = null;

  /** @type {HTMLElement | null} What held the keyboard as this window came
   *  up, which gets it back when the window closes with the keyboard in it;
   *  `null` where nothing outside the window held it. */
  returnTo = null;

  /** @type {ArrangingMode | null} The keyboard mode the window is in, moving
   *  or resizing; `null` outside one, which is how a window starts. */
  arranging = null;

  connectedCallback() {
    if (this.ready) return;
    this.ready = true;

    const content = [...this.childNodes];
    this.replaceChildren();

    /** @type {HTMLElement} */
    this.bar = this.build("div", "titlebar");
    this.bar.append(this.build("i", "art wbtn mini"));
    const title = this.build("div", "title");
    title.textContent = this.getAttribute("title") ?? "";
    this.removeAttribute("title");         /* or the browser shows a tooltip */
    const close = document.createElement("button");
    close.type = "button";
    close.className = "art wbtn close";
    if (closeButtonName) close.setAttribute("aria-label", closeButtonName);
    this.closer = close;
    this.bar.append(title, close);

    /** @type {HTMLElement} */
    this.pane = this.build("div", "pane");
    this.pane.append(...content);
    this.append(this.bar, this.pane);

    if (!this.hasAttribute("fixed")) this.addResizer();
    if (this.hasAttribute("drop")) this.acceptDrops();
    this.place();
    this.wire(close);
  }

  /**
   * Puts a different name in the title bar.
   * @param {string} text - What the window is about now.
   *
   * For a window that says something about whatever was chosen, where the
   * name is the difference between two of them.
   */
  rename(text) {
    const title = this.bar?.querySelector(".title");
    if (title) title.textContent = text;
  }

  /**
   * @param {string} tag - Which element.
   * @param {string} className - What the stylesheet knows it by.
   * @returns {HTMLElement} A child element, appended nowhere yet.
   */
  build(tag, className) {
    const el = document.createElement(tag);
    el.className = className;
    return el;
  }

  /** Puts the window where it was left, or where its attributes say. */
  place() {
    const saved = recall(this.name);
    /** @type {(key: "x" | "y" | "w" | "h", attribute: string) => number} */
    const number = (key, attribute) => saved[key] ?? Number(this.getAttribute(attribute));
    /* A window nobody can resize has no size of its own to remember, so its
       markup decides. Otherwise a size saved before it was fixed, or before
       its contents changed, would outlive both. */
    const fixed = this.hasAttribute("fixed");
    /** @type {typeof number} */
    const size = fixed
      ? (_key, attribute) => Number(this.getAttribute(attribute))
      : number;

    /* Before the size, because the floor is read off these and a size saved
       when the window held something else has to be held to what it holds
       now. */
    for (const [attribute, property] of [["min-w", "--win-min-w"], ["min-h", "--win-min-h"]]) {
      if (this.hasAttribute(attribute)) {
        this.style.setProperty(property, this.getAttribute(attribute) + "px");
      }
    }
    const wanted = { width: size("w", "w"), height: size("h", "h") };
    const held = this.sizeOnDesk(wanted.width, wanted.height);

    /* Where the pointer would hold it (`heldOnTheDesk()`), so a window comes
       back where it was carried to. A window cut down to the size of the desk
       starts at that edge, because anywhere further along its resize bar
       would be off the desk again. */
    const at = heldOnTheDesk(number("x", "x"), number("y", "y"));
    this.style.left = (held.width < wanted.width ? 0 : at.left) + "px";
    this.style.top = (held.height < wanted.height ? 0 : at.top) + "px";

    this.style.width = held.width + "px";

    /* A fixed window is as tall as what is in it, unless its markup says
       otherwise. A height written by hand is a number that stops being right
       the moment a row is added, and both windows here had drifted that way.
       Width stays a decision, because a column of readings has no natural
       one. */
    this.style.height = fixed && !this.hasAttribute("h")
      ? "auto"
      : held.height + "px";
    /* A window is open unless it says otherwise, and what was remembered
       beats what the markup starts it at. */
    this.hidden = !(saved.open ?? !this.hasAttribute("closed"));
  }

  /** @returns {string} The name it is known by, which every window carries. */
  get name() { return this.getAttribute("name") ?? ""; }

  /**
   * A size this window can have on the desk as it is now.
   * @param {number} width - The width wanted, in the window's own units.
   * @param {number} height - The height wanted.
   * @returns {DeskSize} Each side at least the floor its content needs and no
   *   larger than the desk.
   *
   * No larger than the desk, because the resize bar runs along the window's
   * foot and its title bar cannot be taken above the top edge: a window taller
   * than the desk has its bar out of reach for good, and the desk remembers it
   * that way. The floor wins where the desk is smaller than the floor.
   */
  sizeOnDesk(width, height) {
    const floor = this.floor;
    const room = deskRoom();
    return {
      width: Math.max(floor.width, Math.min(width, room.width)),
      height: Math.max(floor.height, Math.min(height, room.height)),
    };
  }

  /**
   * A size this window can have where it stands, with its left and top edge
   * where they are.
   * @param {number} width - The width wanted, in the window's own units.
   * @param {number} height - The height wanted.
   * @returns {DeskSize} Each side at least the floor its content needs and
   *   no further than the desk's right and bottom edge, so the resize bar
   *   stays where it can be taken hold of again. The floor wins where the
   *   desk leaves less room than it.
   */
  sizeHeldAt(width, height) {
    const floor = this.floor;
    const room = deskRoom();
    return {
      width: Math.max(floor.width, Math.min(width, room.width - this.offsetLeft)),
      height: Math.max(floor.height, Math.min(height, room.height - this.offsetTop)),
    };
  }

  /** @returns {DeskSize} The floor this window's content needs, read off the
   *  element itself. */
  get floor() {
    const style = getComputedStyle(this);
    return {
      width: parseInt(style.getPropertyValue("--win-min-w"), 10),
      height: parseInt(style.getPropertyValue("--win-min-h"), 10),
    };
  }

  /**
   * Saves whether it is open, and where and how big it is.
   *
   * A hidden element measures zero on every side, so a closed window keeps the
   * geometry it had rather than writing that over with nothing. Otherwise it
   * would come back in the corner at no size at all.
   */
  save() {
    /** @type {Remembered} */
    const state = { open: !this.hidden };
    if (!this.hidden) {
      Object.assign(state, {
        x: this.offsetLeft, y: this.offsetTop,
        w: this.offsetWidth, h: this.offsetHeight,
      });
    }
    remember(this.name, state);
  }

  /**
   * Brings it forward and pushes every other window back. Which window is in
   * front is part of what the desk remembers, because exactly one is active at
   * a time and a reload that made them all active would be a desk nobody has
   * ever seen.
   *
   * @fires nx-front - Only where something changed, so a window already in
   *   front raises nothing and the menu is not rewritten for nothing.
   */
  raise() {
    if (!this.hasAttribute("inactive") && this.style.zIndex) return;
    let highest = 10;
    for (const other of document.querySelectorAll("nx-window")) {
      highest = Math.max(highest, Number(other.style.zIndex) || 10);
      other.setAttribute("inactive", "");
    }
    this.style.zIndex = String(highest + 1);
    this.removeAttribute("inactive");
    remember("desk", { front: this.name });
    /* The main menu belongs to whatever is in front, so the one thing that
       decides which window that is has to say when it changes. */
    this.dispatchEvent(new CustomEvent("nx-front", {
      bubbles: true,
      detail: { name: this.name },
    }));
  }

  /**
   * Shows it, in front.
   * @param {Element | null} [asker] - What was used to open it, if anything was.
   *   It rides along as a rectangle, because an application whose icon has to
   *   travel to the foot of the screen has to know where it is traveling
   *   from, and only whoever was clicked knows that.
   *
   * Whatever holds the keyboard outside this window is what gets it back when
   * the window closes. A window that comes up while nothing holds it gives it
   * to the main menu, and one that is up already keeps what it had.
   */
  open(asker) {
    const holding = document.activeElement;
    if (holding instanceof HTMLElement && holding !== document.body && !this.contains(holding)) {
      this.returnTo = holding;
    } else if (this.hidden) {
      this.returnTo = null;
    }
    this.hidden = false;
    this.raise();
    this.save();
    /* So whatever fills this window can fill it now rather than at the next
       poll, which is up to five seconds of dashes. */
    this.dispatchEvent(new CustomEvent("nx-open", {
      bubbles: true,
      detail: { from: deskRect(asker) },
    }));
  }

  /** Hides it, keeping its geometry for the next time.
   *
   * Says so as it goes, because what a window holds may be more than a
   * drawing: a session on the other side of a socket has to be told that
   * nobody is looking any more.
   *
   * Where the keyboard was in it, which it is after Enter or Space on its
   * close button, the keyboard goes back as `giveTheKeyboardBack()` says.
   * Anywhere else it stays where it is.
   */
  close() {
    /* A window being moved or resized from the keyboard stops where it is,
       which the save below writes down. */
    this.endTheMode(true);
    const focused = document.activeElement;
    const holding = focused instanceof Node && this.contains(focused);
    this.hidden = true;
    /* A window that is not on the screen is not the active one, and saying so
       is what lets it come to the front again: raise does nothing for a
       window that already believes it is there, so without this a window
       closed and opened again would arrive silently and the menu would go on
       showing whatever was in front before it. */
    this.setAttribute("inactive", "");
    this.save();
    this.dispatchEvent(new CustomEvent("nx-close", { bubbles: true }));
    /* After the page has heard of it, because what the page redraws for a
       window that closes can be what is to get the keyboard back: the tile on
       the floor of an application that has just stopped. */
    if (holding) this.giveTheKeyboardBack();
  }

  /**
   * Gives the keyboard, which was in this window as it closed, to what held it
   * when the window came up, and where that is gone or cannot take it any
   * more, to the entry of the main menu that is its stop in the Tab order.
   * Where there is no main menu either, the keyboard stays on nothing.
   */
  giveTheKeyboardBack() {
    const returnTo = this.returnTo;
    this.returnTo = null;
    if (returnTo?.isConnected) {
      returnTo.focus();
      if (document.activeElement === returnTo) return;
    }
    const menu = document.querySelector('nx-menu:not([context]) > nx-menu-item[tabindex="0"]');
    if (menu instanceof HTMLElement) menu.focus();
  }

  /**
   * Starts a keyboard mode where Option with F7 or F8 was pressed in the
   * window.
   * @param {KeyboardEvent} event - A key pressed somewhere in the window.
   *
   * F7 moves and F8 resizes. Any other key, F8 on a `fixed` window, and
   * either with anything but Option held are left to whatever holds the
   * keyboard.
   */
  keyIntoAMode(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const kind = event.key === MOVE_KEY ? Arranging.Move
      : event.key === RESIZE_KEY && !this.hasAttribute("fixed") ? Arranging.Resize
        : null;
    if (!kind) return;
    event.preventDefault();
    this.arrange(kind);
  }

  /**
   * Moves or resizes the window from the keyboard until a key or the pointer
   * ends it.
   * @param {typeof Arranging[keyof typeof Arranging]} kind - Which.
   *
   * The arrows, Return and Escape are the mode's for as long as it lasts,
   * ahead of whatever holds the keyboard in the window, so a field or a
   * shelf there moves nothing while the window does. The mode listens on the
   * browser's `window` in the capture phase, so it hears a key before
   * anything in the page does, and it stops listening when it ends.
   */
  arrange(kind) {
    this.endTheMode(true);
    this.raise();
    /** @type {(event: KeyboardEvent) => void} */
    const keys = (event) => this.keyInMode(event);
    const press = () => this.endTheMode(true);
    this.arranging = {
      kind, left: this.style.left, top: this.style.top,
      width: this.style.width, height: this.style.height, keys, press,
    };
    this.setAttribute(kind, "");
    addEventListener("keydown", keys, true);
    addEventListener("pointerdown", press, true);
  }

  /**
   * Answers a key while the window is in a keyboard mode.
   * @param {KeyboardEvent} event - Any key pressed anywhere on the page.
   *
   * An arrow, with Shift or without, moves or resizes, and Return and Escape
   * end the mode, keeping or undoing it. All three are taken, so nothing else
   * on the page hears them. A key held only with another is let by, and any
   * other key ends the mode as Return does and goes on to where it was going.
   */
  keyInMode(event) {
    if (MODIFIER_KEYS.includes(event.key)) return;
    const way = ARROW_WAYS[event.key];
    if (way && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      const step = (event.shiftKey ? ARRANGE_FAST_PX : ARRANGE_STEP_PX) * (way.forward ? 1 : -1);
      this.arrangeBy(way.across ? step : 0, way.across ? 0 : step);
      return;
    }
    if (event.key === DOUBLE_CLICK_KEY || event.key === ESCAPE_KEY) {
      event.preventDefault();
      event.stopPropagation();
      this.endTheMode(event.key === DOUBLE_CLICK_KEY);
      return;
    }
    this.endTheMode(true);
  }

  /**
   * Moves the window, or its right and bottom edge, by a distance, as the
   * mode it is in says.
   * @param {number} across - How far right, in the desk's pixels, or left
   *   where it is negative.
   * @param {number} down - How far down, or up where it is negative.
   *
   * Held to the desk as the pointer is: a move by `heldOnTheDesk()`, which
   * the title bar's drag holds it by, and a resize by `sizeHeldAt()`, which
   * the resize bar does.
   */
  arrangeBy(across, down) {
    if (this.arranging?.kind === Arranging.Move) {
      const at = heldOnTheDesk(this.offsetLeft + across, this.offsetTop + down);
      this.style.left = at.left + "px";
      this.style.top = at.top + "px";
      return;
    }
    const size = this.sizeHeldAt(this.offsetWidth + across, this.offsetHeight + down);
    this.style.width = size.width + "px";
    this.style.height = size.height + "px";
  }

  /**
   * Ends the keyboard mode the window is in, if it is in one.
   * @param {boolean} keep - `true` to keep where the window went and save it,
   *   as a drag does when it is let go; `false` to put it back where the mode
   *   began, which saves nothing, because nothing changed.
   */
  endTheMode(keep) {
    const mode = this.arranging;
    if (!mode) return;
    this.arranging = null;
    removeEventListener("keydown", mode.keys, true);
    removeEventListener("pointerdown", mode.press, true);
    this.removeAttribute(mode.kind);
    if (keep) {
      this.save();
      return;
    }
    this.style.left = mode.left;
    this.style.top = mode.top;
    this.style.width = mode.width;
    this.style.height = mode.height;
  }

  /**
   * Takes what is dropped on it, and says so while something is over it.
   *
   * Raises the same `nx-choose` a double click does, because carrying a thing
   * here and double clicking it mean the same thing to whoever answers.
   */
  acceptDrops() {
    this.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      this.setAttribute("droppable", "");
    });

    /* Moving onto a child fires dragleave on the parent, so only a pointer
       that has actually left the window counts. */
    this.addEventListener("dragleave", (event) => {
      const into = event.relatedTarget;
      if (!(into instanceof Node && this.contains(into))) this.removeAttribute("droppable");
    });

    this.addEventListener("drop", (event) => {
      event.preventDefault();
      this.removeAttribute("droppable");
      this.dispatchEvent(new CustomEvent("nx-choose", {
        bubbles: true,
        detail: { value: event.dataTransfer?.getData("text/plain") ?? "" },
      }));
    });
  }

  /** The bar along the foot: a middle that takes the height and two ends that
   *  take the corner with it. */
  addResizer() {
    const bar = this.build("div", "resizer");
    const left = this.build("div", "end");
    const middle = this.build("div", "middle");
    const right = this.build("div", "end");
    left.dataset.corner = "left";
    right.dataset.corner = "right";
    bar.append(left, middle, right);
    this.append(bar);

    for (const handle of [left, middle, right]) {
      const corner = handle.dataset.corner;
      gesture(handle,
        (point, start) => {
          /* The pointer itself goes past the desk's edges, because the
             gesture holds on to it outside the page, and the window stops at
             them. */
          const held = this.sizeHeldAt(start.width + point.x, start.height + point.y);
          this.style.height = held.height + "px";
          if (corner === "right") {
            this.style.width = held.width + "px";
          } else if (corner === "left") {
            const floor = this.floor;
            /* Dragging the left end moves that edge and holds the right one
               still, so the two have to change together. Not past the desk's
               left edge either. */
            const left = Math.max(0, Math.min(point.x - start.grabX, start.right - floor.width));
            this.style.left = left + "px";
            this.style.width = (start.right - left) + "px";
          }
        },
        (point) => {
          this.raise();
          return {
            width: this.offsetWidth - point.x,
            height: this.offsetHeight - point.y,
            grabX: point.x - this.offsetLeft,
            right: this.offsetLeft + this.offsetWidth,
          };
        },
        () => this.save());
    }
  }

  /** Dragging by the bar, closing by the button, raising by a click anywhere
   *  or by the keyboard coming in, and the keys that start moving or
   *  resizing it.
   *  @param {HTMLButtonElement} close - The close button. */
  wire(close) {
    draggable(this, this.bar, {
      onGrab: () => this.raise(),
      onSettled: () => this.save(),
    });

    close.addEventListener("click", (event) => {
      event.stopPropagation();
      this.close();
    });
    /* The bar's own gesture would otherwise start a drag from the button, and
       the window would follow the pointer as it closed. */
    close.addEventListener("pointerdown", (event) => event.stopPropagation());

    this.addEventListener("pointerdown", () => this.raise());
    this.addEventListener("focusin", () => this.raise());
    this.addEventListener("keydown", (event) => this.keyIntoAMode(event));
  }
}

