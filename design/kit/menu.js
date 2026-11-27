/* --- nx-menu ------------------------------------------------------------ */

/**
 * Every entry of a column, usable or not.
 * @param {Element} column - A menu or a pop-up list, whose entries are its own
 *   children.
 * @returns {HTMLElement[]} Its entries, in the order they are drawn.
 */
function entriesOf(column) {
  return [...column.querySelectorAll(":scope > nx-menu-item")]
    .filter((entry) => entry instanceof HTMLElement)
    .map((entry) => /** @type {HTMLElement} */ (entry));
}

/**
 * The entries of a column that the keyboard may stand on, as `usableItems()`
 * says: showing, not taken away by the page, and not grayed.
 * @param {Element} column - A menu or a pop-up list.
 * @returns {HTMLElement[]} Those entries, in the order they are drawn.
 */
function usableEntries(column) {
  return usableItems(entriesOf(column));
}

/**
 * What a column does with the keys that end a visit to it.
 * @typedef {object} EntryAnswers
 * @property {(entry: HTMLElement) => void} choose - Enter or Space on a usable
 *   entry.
 * @property {(() => void) | undefined} leave - Escape or Tab, for a column that
 *   goes away again, such as a context menu or a pop-up list. `undefined` for
 *   the main menu, which stays where it is, so both keys keep what the browser
 *   does with them and Tab moves on out of it.
 */

/**
 * Answers a key pressed on an entry of a column, the one keyboard every menu
 * and every pop-up list in the kit shares.
 *
 * The arrows step through the usable entries and come round at the ends,
 * Home and End go to the first and the last, Enter and Space choose the entry
 * the keyboard is on, and Escape and Tab leave a column that goes away. Every
 * other key is left alone, so the letters beside the main menu's entries keep
 * working while it holds the keyboard.
 * @param {Element} column - The menu or the list.
 * @param {KeyboardEvent} event - The key, pressed on one of its entries.
 * @param {EntryAnswers} answers - What choosing and leaving do there.
 */
function keyThroughEntries(column, event, answers) {
  const entries = usableEntries(column);
  if (entries.length === 0) return;
  const here = entries.indexOf(/** @type {HTMLElement} */ (event.target));
  const step = COLUMN_STEPS[event.key];

  /** @type {HTMLElement | undefined} */
  let next;
  if (step !== undefined) {
    /* From nowhere, down goes to the first entry and up to the last. */
    const from = here < 0 ? (step > 0 ? -1 : 0) : here;
    next = entries[(from + step + entries.length) % entries.length];
  } else if (event.key === FIRST_KEY) {
    next = entries[0];
  } else if (event.key === LAST_KEY) {
    next = entries[entries.length - 1];
  } else if (event.key === DOUBLE_CLICK_KEY || event.key === CLICK_KEY) {
    if (here < 0) return;
    event.preventDefault();
    answers.choose(entries[here]);
    return;
  } else if ((event.key === ESCAPE_KEY || event.key === TAB_KEY) && answers.leave) {
    event.preventDefault();
    answers.leave();
    return;
  } else {
    return;
  }
  event.preventDefault();
  if (next) standOnItem(next);
}

/**
 * The menu: a title that drags the whole thing, and entries beneath it.
 *
 * The keyboard reaches it as one stop in the Tab order, on the entry it last
 * stood on, and moves through it as `keyThroughEntries()` says. A context menu
 * takes the keyboard when it comes up, and gives it back to whatever held it
 * before when Escape, Tab or a chosen entry takes the menu away. Should the
 * keyboard go somewhere else instead, the context menu goes too and leaves it
 * there.
 *
 * The entries are not native buttons. The kit draws every `button` as a
 * panel's button, and a menu is one composite control with a keyboard of its
 * own rather than a row of separate buttons, so it carries the roles a menu
 * has.
 *
 * @attr name - What it is called in storage.
 * @attr title - The text in its black bar.
 * @attr x y - Where it starts.
 */
class NxMenu extends HTMLElement {
  /** @type {HTMLElement | null} What held the keyboard before this context
   *  menu came up, and gets it back when the menu goes; `null` while the menu
   *  is down, and always for the main menu. */
  returnTo = null;

  connectedCallback() {
    if (this.ready) return;
    this.ready = true;

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = this.getAttribute("title") ?? "";
    this.removeAttribute("title");
    this.prepend(title);
    this.setAttribute("role", "menu");
    this.setAttribute("aria-label", title.textContent);

    /* Whether to keep a column for pictures is the menu's decision and not
       each entry's: the words line up when every entry holds the place, and a
       menu where nothing has a picture would indent all of them for nothing. */
    this.toggleAttribute("with-icons", Boolean(this.querySelector("nx-menu-item[icon]")));

    this.addEventListener("keydown", (event) => keyThroughEntries(this, event, {
      choose: (entry) => entry.click(),
      leave: this.hasAttribute("context") ? () => this.close() : undefined,
    }));
    /* The page grays and hides entries as the application in front changes,
       and an entry the keyboard is on may be the one that goes, which the one
       stop in the Tab order answers by handing the keyboard on. */
    holdOneTabStop(this, () => entriesOf(this));

    /* A menu that answers a right click is the same menu, put where the
       pointer is and taken away again. It is not carried about and not
       remembered, so it neither drags nor saves. */
    if (this.hasAttribute("context")) {
      this.hidden = true;
      this.addEventListener("focusout", (event) => {
        const going = event.relatedTarget;
        if (going instanceof Node && !this.contains(going)) this.close({ giveBack: false });
      });
      return;
    }

    const name = this.getAttribute("name") ?? "";
    const saved = recall(name);
    this.style.left = (saved.x ?? Number(this.getAttribute("x"))) + "px";
    this.style.top = (saved.y ?? Number(this.getAttribute("y"))) + "px";

    draggable(this, title, {
      onSettled: () => remember(name, { x: this.offsetLeft, y: this.offsetTop }),
    });
  }

  /**
   * Shows the entries belonging to one application, under its name.
   * @param {string} owner - What the entries say they belong to through
   *   their own `for`, or "" for the ones the workspace itself owns.
   * @param {string} title - What to put in the bar.
   *
   * One menu rather than one per application, which is what NeXTSTEP had:
   * the menu stays where somebody dragged it and its contents change under
   * the title. Every entry is in the markup and the ones that do not belong
   * are hidden, so nothing is built or thrown away and the strings in them
   * are written once for all of them.
   */
  showFor(owner, title) {
    const bar = this.querySelector(":scope > .title");
    if (bar) bar.textContent = title;
    this.setAttribute("aria-label", title);

    /** @type {NxMenuItem | null} */
    let last = null;
    const entries = /** @type {NodeListOf<NxMenuItem>} */ (
      this.querySelectorAll(":scope > nx-menu-item"));
    for (const entry of entries) {
      /* `away` is an entry that is not in this menu at all just now, which is
         the page's to say: an entry about a machine, on a desk where none is
         installed, is a question with no answer. `hidden` stays this menu's
         own, so the two never write over each other, and an entry that is away
         is not the last one either. */
      const belongs = (entry.getAttribute("for") ?? "") === owner
        && !entry.hasAttribute("away");
      entry.hidden = !belongs;
      entry.removeAttribute("last");
      if (belongs) last = entry;
    }
    /* The foot of the menu is drawn on the last entry that is showing, which
       is not the last child once some of them are hidden. */
    last?.setAttribute("last", "");
  }

  /**
   * Puts a context menu at the pointer, gives it the keyboard on its first
   * usable entry, and takes it away on the next click elsewhere.
   * @param {number} x - Where the pointer was, as an event reports it.
   * @param {number} y
   *
   * A pointer's own coordinates, so that whoever answers a right click can
   * pass on what the event handed them without knowing how large the desk is
   * drawn. Converted here, where the menu's own position is written.
   */
  openAt(x, y) {
    const holding = document.activeElement;
    this.returnTo = holding instanceof HTMLElement && holding !== document.body ? holding : null;
    this.hidden = false;
    /* Measured after it is shown, because a hidden element has no size, and
       kept inside the window so a menu near an edge is not half off it. */
    const own = deskRect(this);
    const room = deskRoom();
    this.style.left = Math.min(onDesk(x), room.width - own.width - 2) + "px";
    this.style.top = Math.min(onDesk(y), room.height - own.height - 2) + "px";

    const away = (/** @type {PointerEvent} */ event) => {
      if (event.target instanceof Node && this.contains(event.target)) return;
      this.close();
    };
    /** @type {(() => void) | null} */
    this.dismiss = () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("keydown", escape);
    };
    /* Escape from wherever the keyboard is, for a menu that came up while
       nothing could take the keyboard into it. */
    const escape = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === "Escape") this.close();
    };
    addEventListener("pointerdown", away, true);
    addEventListener("keydown", escape);
    usableEntries(this)[0]?.focus();
  }

  /**
   * Takes it away, stops listening for what would have, and gives the keyboard
   * back to what held it before the menu came up.
   * @param {{ giveBack?: boolean }} [how] - `giveBack` is `true` by default,
   *   which hands the keyboard back while it is still in the menu or on
   *   nothing at all, so an entry that opened a panel leaves the keyboard in
   *   that panel. `false` where the keyboard has gone somewhere else already
   *   and stays there.
   */
  close({ giveBack = true } = {}) {
    if (this.hidden) return;
    const focused = document.activeElement;
    const inside = focused === null || focused === document.body || this.contains(focused);
    this.hidden = true;
    this.dismiss?.();
    this.dismiss = null;
    const returnTo = this.returnTo;
    this.returnTo = null;
    if (giveBack && inside && returnTo?.isConnected) returnTo.focus();
  }
}

/**
 * One entry. With `opens` it shows that window, raising it when it is already
 * up, which is what the original did with an entry for a window on screen.
 *
 * It is a `menuitem` unless whatever built it named another role first, which
 * a pop-up list does for its choices. Its menu decides which entry is in the
 * Tab order, so each one starts out of it unless the menu has already chosen
 * it.
 * @attr opens - The name of an nx-window.
 * @attr key - The letter shown on the right.
 * @attr disabled - Greys it. Said to assistive technology as well, through
 *   `aria-disabled`, which follows it whenever the page sets or clears it.
 */
class NxMenuItem extends HTMLElement {
  /** The attributes whose changes `attributeChangedCallback()` hears: only
   *  `disabled`, which `aria-disabled` repeats. */
  static observedAttributes = ["disabled"];

  /** Says whether it is greyed, each time the page greys it or brings it back. */
  attributeChangedCallback() {
    this.setAttribute("aria-disabled", String(this.hasAttribute("disabled")));
  }

  connectedCallback() {
    if (this.ready) return;
    this.ready = true;
    if (!this.hasAttribute("role")) this.setAttribute("role", "menuitem");
    /* A menu is connected before its entries, and may already have made this
       one its stop in the Tab order. */
    if (!this.hasAttribute("tabindex")) this.tabIndex = -1;
    this.attributeChangedCallback();

    /* Every entry gets the place, whether it has a picture for it or not, so
       the words all begin at the same column. */
    const art = document.createElement("i");
    art.className = "art mark";
    const icon = this.getAttribute("icon");
    if (icon !== null) showArt(art, icon);
    this.prepend(art);
    if (this.hasAttribute("key")) {
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = this.getAttribute("key");
      this.append(key);
    }
    const target = this.getAttribute("opens");
    if (target) {
      this.addEventListener("click", () => {
        if (this.hasAttribute("disabled")) return;
        /** @type {NxWindow | null} */ (
          document.querySelector(`nx-window[name="${target}"]`))?.open(this);
      });
    }
  }
}

