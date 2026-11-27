/* --- the keyboard every composite control shares ------------------------- */

/**
 * The arrow keys that step down and up a column, and how far each goes:
 * `ArrowDown` one item on and `ArrowUp` one back. A menu, a pop-up list and
 * the dock are columns, and a pop-up button opens its list on either key.
 * @type {Readonly<Record<string, number>>}
 */
const COLUMN_STEPS = Object.freeze({ ArrowDown: 1, ArrowUp: -1 });

/**
 * The arrow keys that step along a row, and how far each goes: `ArrowRight`
 * one item on and `ArrowLeft` one back. The File Viewer's path and the floor
 * are rows.
 * @type {Readonly<Record<string, number>>}
 */
const ROW_STEPS = Object.freeze({ ArrowRight: 1, ArrowLeft: -1 });

/**
 * Which way each arrow key looks across a layout that wraps, such as a shelf
 * whose things run on into a second row. `across` is `true` for the two that
 * look along a row and `false` for the two that look from row to row, and
 * `forward` is `true` for right and down and `false` for left and up.
 * @type {Readonly<Record<string, {across: boolean, forward: boolean}>>}
 */
const ARROW_WAYS = Object.freeze({
  ArrowRight: { across: true, forward: true },
  ArrowLeft: { across: true, forward: false },
  ArrowDown: { across: false, forward: true },
  ArrowUp: { across: false, forward: false },
});

/** The key that does what one click does, Space, as `KeyboardEvent.key`
 *  names it. */
const CLICK_KEY = " ";

/** The key that does what a double click does: Enter. In a menu or a pop-up
 *  list, where one click already acts, it chooses as Space does. */
const DOUBLE_CLICK_KEY = "Enter";

/**
 * What Enter does on an item of a composite control, as `keyThroughItems()`
 * takes it.
 * @type {Readonly<{DoubleClick: "dblclick", Click: "click"}>}
 */
const EnterDoes = Object.freeze({
  /** What a double click does, which opens a thing on a shelf and starts the
   *  application of a tile. The default. */
  DoubleClick: "dblclick",
  /** What one click does, for an item one click already acts on, such as a
   *  choice cell or a row of a list, where a double click means nothing. */
  Click: "click",
});

/** The key that does what a right click does, on a keyboard that has one: the
 *  context menu key, as `KeyboardEvent.key` names it. */
const CONTEXT_MENU_KEY = "ContextMenu";

/** The key that does what a right click does while Shift is held, which is
 *  how a keyboard without a context menu key asks for one, every Mac keyboard
 *  among them: F10. */
const SHIFTED_CONTEXT_MENU_KEY = "F10";

/** Which button a right click is, as `MouseEvent.button` numbers it: the
 *  secondary one. */
const RIGHT_BUTTON = 2;

/** The key that goes to the first item the keyboard may stand on: Home. */
const FIRST_KEY = "Home";

/** The key that goes to the last item the keyboard may stand on: End. */
const LAST_KEY = "End";

/** The key that takes away a control that comes and goes, such as a context
 *  menu: Escape. */
const ESCAPE_KEY = "Escape";

/** The key that moves on to the next stop of the page: Tab. */
const TAB_KEY = "Tab";

/**
 * The attributes that decide whether an item may hold the keyboard, which is
 * what `holdOneTabStop()` watches for: `hidden`, `disabled`, and `away`, the
 * menu's word for an entry the page has taken out of it.
 * @type {readonly string[]}
 */
const USABLE_ATTRIBUTES = Object.freeze(["hidden", "disabled", "away"]);

/**
 * How far one edge may reach past another and still count as beyond it, in
 * the desk's pixels. One, because a desk drawn at 125 or 150 per cent rounds
 * edges that touch to a pixel apart either way.
 */
const EDGE_SLACK_PX = 1;

/**
 * The items of a composite control that the keyboard may stand on: showing,
 * not taken away by the page, and not grayed. A grayed item would do nothing,
 * so the keyboard passes it by, as the pointer lights nothing on it.
 * @param {Iterable<Element>} items - Every item of the control.
 * @returns {HTMLElement[]} Those of them it may stand on, in the same order.
 */
function usableItems(items) {
  return [...items]
    .filter((item) => item instanceof HTMLElement
      && !USABLE_ATTRIBUTES.some((attribute) => item.hasAttribute(attribute)))
    .map((item) => /** @type {HTMLElement} */ (item));
}

/**
 * Gives the keyboard to an item and brings it into view inside the scroller
 * it stands in, if it stands in one.
 * @param {HTMLElement} item - What takes the keyboard.
 *
 * Only that scroller moves, and only as far as it has to. The browser's own
 * scrolling on focus would move every box around the item as well, the desk
 * included, and the desk hides its overflow, so a desk scrolled that way stays
 * scrolled with no bar to bring it back.
 *
 * The item comes into view with the room the view leaves around what it holds,
 * its padding, so the first row comes back to where it stood before anything
 * was scrolled rather than against the view's edge.
 */
function standOnItem(item) {
  item.focus({ preventScroll: true });
  const view = item.closest("nx-scroller")?.view;
  if (!view || !view.contains(item)) return;
  const shown = deskRect(view);
  const own = deskRect(item);
  const air = getComputedStyle(view);
  const padTop = parseFloat(air.paddingTop) || 0;
  const padLeft = parseFloat(air.paddingLeft) || 0;
  view.scrollTop += overhang(own.top - padTop,
    own.height + padTop + (parseFloat(air.paddingBottom) || 0), shown.top, view.clientHeight);
  view.scrollLeft += overhang(own.left - padLeft,
    own.width + padLeft + (parseFloat(air.paddingRight) || 0), shown.left, view.clientWidth);
}

/**
 * How far a view has to scroll along one axis to show the whole of an item,
 * or as much of it as fits, starting with its near edge.
 * @param {number} start - Where the item begins along that axis.
 * @param {number} length - How long it is.
 * @param {number} viewStart - Where the view begins.
 * @param {number} viewLength - How much of it is showing.
 * @returns {number} How far to scroll on, negative for back and 0 where the
 *   item is in view already. Whole pixels, rounded away from the item's
 *   edge, because a browser keeps a scroll offset in whole pixels and drops
 *   the fraction, which on a desk drawn at 125 per cent leaves the edge of the
 *   item a pixel outside the view.
 */
function overhang(start, length, viewStart, viewLength) {
  if (start < viewStart) return Math.floor(start - viewStart);
  const past = (start + length) - (viewStart + viewLength);
  return past > 0 ? Math.ceil(Math.min(past, start - viewStart)) : 0;
}

/**
 * The item an arrow key reaches from another, by where both are drawn now.
 * @param {HTMLElement} from - The item the keyboard is on.
 * @param {string} key - The arrow, as `KeyboardEvent.key` names it.
 * @param {HTMLElement[]} items - The items it may go to, `from` among them.
 * @returns {HTMLElement | null} The nearest item that way, or `null` where
 *   there is none, which leaves the key to the browser.
 *
 * For a layout that wraps, where the rows are whatever the width allows. A row
 * is what the wrapping makes, so Left and Right stay in the row the keyboard
 * is in and stop at its ends. Up and Down go to the nearest row that way and,
 * in it, to the item standing nearest the keyboard's column, which may be the
 * last one of a row that is shorter.
 *
 * Measured when the key is pressed, so a window made narrower is answered by
 * its new rows.
 */
function nearestThatWay(from, key, items) {
  const way = ARROW_WAYS[key];
  if (!way) return null;
  const here = deskRect(from);
  /** Every item that way: how far beyond the keyboard's item it lies, and how
   *  far its middle stands off the keyboard's row or column.
   *  @type {{item: HTMLElement, gap: number, aside: number}[]} */
  const beyond = [];
  for (const item of items) {
    if (item === from) continue;
    const there = deskRect(item);
    const gap = way.across
      ? gapBetween(here.left, here.width, there.left, there.width, way.forward)
      : gapBetween(here.top, here.height, there.top, there.height, way.forward);
    if (gap < -EDGE_SLACK_PX) continue;
    const sameRow = there.top < here.top + here.height && there.top + there.height > here.top;
    if (way.across && !sameRow) continue;
    const aside = way.across
      ? Math.abs((there.top + there.height / 2) - (here.top + here.height / 2))
      : Math.abs((there.left + there.width / 2) - (here.left + here.width / 2));
    beyond.push({ item, gap, aside });
  }
  if (beyond.length === 0) return null;
  const nearest = Math.min(...beyond.map((candidate) => candidate.gap));
  return beyond
    .filter((candidate) => candidate.gap <= nearest + EDGE_SLACK_PX)
    .reduce((best, candidate) => (candidate.aside < best.aside ? candidate : best))
    .item;
}

/**
 * How far one box lies beyond another along one axis.
 * @param {number} start - Where the box the keyboard is on begins.
 * @param {number} length - How long it is.
 * @param {number} otherStart - Where the other box begins.
 * @param {number} otherLength - How long that one is.
 * @param {boolean} forward - `true` to look right or down, `false` to look
 *   left or up.
 * @returns {number} The room between the two, negative where they overlap.
 */
function gapBetween(start, length, otherStart, otherLength, forward) {
  return forward
    ? otherStart - (start + length)
    : start - (otherStart + otherLength);
}

/**
 * The item one step along a row from another, without wrapping around at the
 * ends.
 * @param {HTMLElement} from - The item the keyboard is on.
 * @param {string} key - The arrow, as `KeyboardEvent.key` names it.
 * @param {HTMLElement[]} items - The items it may go to, in the order of the
 *   row.
 * @returns {HTMLElement | null} The next item that way, or `null` for an
 *   arrow `ROW_STEPS` does not name and at either end, which leaves the key to
 *   the browser.
 */
function stepAlongARow(from, key, items) {
  return stepAlong(from, key, items, ROW_STEPS);
}

/**
 * The item one step down or up a column from another, without wrapping around
 * at the ends.
 * @param {HTMLElement} from - The item the keyboard is on.
 * @param {string} key - The arrow, as `KeyboardEvent.key` names it.
 * @param {HTMLElement[]} items - The items it may go to, from the top.
 * @returns {HTMLElement | null} The next item that way, or `null` for an
 *   arrow `COLUMN_STEPS` does not name and at either end.
 */
function stepDownAColumn(from, key, items) {
  return stepAlong(from, key, items, COLUMN_STEPS);
}

/**
 * The item one step from another in a single line of them.
 * @param {HTMLElement} from - The item the keyboard is on.
 * @param {string} key - The arrow pressed.
 * @param {HTMLElement[]} items - The line, in order.
 * @param {Readonly<Record<string, number>>} steps - Which arrows step along
 *   it and how far: `ROW_STEPS` or `COLUMN_STEPS`.
 * @returns {HTMLElement | null} The item that far on, or `null` where the key
 *   is not one of `steps` or the step runs off either end.
 */
function stepAlong(from, key, items, steps) {
  const step = steps[key];
  const here = items.indexOf(from);
  if (step === undefined || here < 0) return null;
  return items[here + step] ?? null;
}

/**
 * Where an arrow key takes the keyboard in a composite control:
 * `nearestThatWay`, `stepAlongARow` or `stepDownAColumn`.
 * @typedef {(from: HTMLElement, key: string, items: HTMLElement[]) => HTMLElement | null} ArrowAnswer
 */

/**
 * Keeps exactly one item of a composite control in the Tab order, so the
 * control is one stop however many items it holds, and Tab comes back to the
 * item the keyboard last stood on.
 * @param {HTMLElement} host - The control. It hears the keyboard arrive on its
 *   items and watches them change.
 * @param {() => HTMLElement[]} items - Every item it holds, usable or not, in
 *   the order the control reads them.
 *
 * The stop is the item the keyboard last stood on while that is still usable,
 * otherwise an item standing for the same thing, by its `value`, then the
 * chosen one, then the first usable one. So a shelf drawn anew keeps the stop
 * on the thing it was on where that thing is still there.
 *
 * The keyboard is moved as well, in two cases: off an item that has just been
 * grayed or hidden, and back into the control where the item that held it was
 * taken away, which is what happens when the File Viewer shows a folder's
 * contents in place of the folder's. Anywhere else the keyboard stays where it
 * is.
 */
function holdOneTabStop(host, items) {
  /** @type {HTMLElement | null} The item the keyboard last stood on here,
   *  `null` until it has stood on one. */
  let last = null;
  /** Whether the keyboard is on one of the items, which it stays while the
   *  item it is on is taken out of the page. `false` until it arrives. */
  let holding = false;

  host.addEventListener("focusin", (event) => {
    const item = event.target;
    if (!(item instanceof HTMLElement) || !usableItems(items()).includes(item)) return;
    for (const each of items()) each.tabIndex = each === item ? 0 : -1;
    last = item;
    holding = true;
  });
  host.addEventListener("focusout", (event) => {
    const going = event.relatedTarget;
    if (going instanceof Node && host.contains(going)) return;
    /* An item taken out of the page while it holds the keyboard is not the
       keyboard going somewhere else. */
    if (event.target instanceof Node && !event.target.isConnected) return;
    holding = false;
  });

  const keep = () => {
    const all = items();
    const usable = usableItems(all);
    const value = last?.getAttribute("value") ?? null;
    const stop = (last && usable.includes(last) ? last : undefined)
      ?? (value === null ? undefined : usable.find((each) => each.getAttribute("value") === value))
      ?? usable.find((each) => each.hasAttribute("chosen"))
      ?? usable[0];
    for (const each of all) each.tabIndex = each === stop ? 0 : -1;

    const focused = document.activeElement;
    if (focused instanceof HTMLElement && all.includes(focused) && !usable.includes(focused)) {
      if (stop) standOnItem(stop);
      else focused.blur();
      return;
    }
    const lost = !focused || focused === document.body || !focused.isConnected;
    if (holding && lost && last && !last.isConnected) {
      if (stop) standOnItem(stop);
      else holding = false;
    }
  };
  new MutationObserver(keep).observe(host, {
    subtree: true, childList: true, attributes: true, attributeFilter: [...USABLE_ATTRIBUTES],
  });
  keep();
}

/**
 * Whether a key asks for the context menu of whatever holds the keyboard.
 * @param {KeyboardEvent} event - The key.
 * @returns {boolean} `true` for the context menu key, and for F10 with Shift
 *   held, which is how a keyboard without that key asks.
 */
function asksForAContextMenu(event) {
  return event.key === CONTEXT_MENU_KEY
    || (event.key === SHIFTED_CONTEXT_MENU_KEY && event.shiftKey);
}

/**
 * Raises on an item what a right click in its middle raises: a `contextmenu`
 * carrying the pointer's coordinates there.
 * @param {HTMLElement} item - What the keyboard is on.
 *
 * So whoever opens a menu on a right click opens it on the keyboard as well,
 * at the item, without a second listener. The middle is read off
 * `getBoundingClientRect()`, whose coordinates in WebKit are the ones a
 * pointer event over that point carries, the desk drawn larger or not.
 * WebKit as Playwright drives it raises no `contextmenu` of its own for
 * either key, so the menu comes up once.
 */
function rightClick(item) {
  const box = item.getBoundingClientRect();
  item.dispatchEvent(new MouseEvent("contextmenu", {
    bubbles: true, cancelable: true, button: RIGHT_BUTTON,
    clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
  }));
}

/**
 * Answers a key pressed on an item of a composite control whose keyboard
 * mirrors its pointer.
 * @param {KeyboardEvent} event - The key, pressed on one of its items.
 * @param {HTMLElement[]} items - The usable items, in the order the control
 *   reads them, which is the order Home and End go by.
 * @param {ArrowAnswer} arrows - Where an arrow key goes from the item.
 * @param {typeof EnterDoes[keyof typeof EnterDoes]} [enter] - What Enter does, one of
 *   `EnterDoes`. `EnterDoes.DoubleClick` where it is left out.
 *
 * Space does what one click on the item does and Enter what `enter` says, by
 * raising a `click` or a `dblclick` on it, so whoever listens for the pointer
 * hears the keyboard without a second listener. The context menu key, and
 * Shift with F10, do what a right click does (`rightClick()`). Home and End
 * go to the first and the last item. An arrow goes where `arrows` says, and
 * where it says nowhere the key is left to the browser, which scrolls with
 * it. So is every key held with Option, Control or Command, which a control
 * may give a meaning of its own.
 */
function keyThroughItems(event, items, arrows, enter = EnterDoes.DoubleClick) {
  const here = event.target;
  if (!(here instanceof HTMLElement) || !items.includes(here)) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;

  if (asksForAContextMenu(event)) {
    event.preventDefault();
    rightClick(here);
    return;
  }

  if (event.key === CLICK_KEY || (event.key === DOUBLE_CLICK_KEY && enter === EnterDoes.Click)) {
    event.preventDefault();
    here.click();
    return;
  }
  if (event.key === DOUBLE_CLICK_KEY) {
    event.preventDefault();
    here.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 }));
    return;
  }

  const next = event.key === FIRST_KEY ? items[0]
    : event.key === LAST_KEY ? items[items.length - 1]
      : arrows(here, event.key, items);
  if (!next) return;
  event.preventDefault();
  standOnItem(next);
}

/**
 * Gives a composite control the keyboard: one stop in the Tab order, the keys
 * `keyThroughItems()` answers, and arrows that go where `arrows` says.
 * @param {HTMLElement} host - The control.
 * @param {() => HTMLElement[]} items - Every item it holds, usable or not, in
 *   the order the control reads them.
 * @param {ArrowAnswer} arrows - `nearestThatWay` for a layout that wraps,
 *   `stepAlongARow` for a row and `stepDownAColumn` for a column.
 * @param {typeof EnterDoes[keyof typeof EnterDoes]} [enter] - What Enter does, one of
 *   `EnterDoes`. `EnterDoes.DoubleClick` where it is left out.
 */
function roveThrough(host, items, arrows, enter = EnterDoes.DoubleClick) {
  holdOneTabStop(host, items);
  host.addEventListener("keydown",
    (event) => keyThroughItems(event, usableItems(items()), arrows, enter));
}
