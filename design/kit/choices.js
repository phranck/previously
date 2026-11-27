/* --- choosing among cells and rows ---------------------------------------- */

/**
 * What a row of choice cells, a list of rows or a column of cells that act is
 * for, as its `choosing` attribute says. The cells look alike whatever they
 * do, so this is what decides the roles assistive technology hears and which
 * state an item's `chosen` stands for.
 * @type {Readonly<{Each: "each", OneOf: "one-of", Page: "page", Row: "row", Press: "press"}>}
 */
const Choosing = Object.freeze({
  /** Each cell turns one thing on or off by itself, as a board is seated or
   *  not: a button that is pressed or not, `aria-pressed`. */
  Each: "each",
  /** One cell is in force among them, as a machine is of one type: a radio
   *  group, `aria-checked`. */
  OneOf: "one-of",
  /** Each cell shows one page of the window in place of the others: a tab
   *  list, `aria-selected`. */
  Page: "page",
  /** One row of a selection list is chosen: a list box, `aria-selected`. */
  Row: "row",
  /** Each cell does something when it is pressed and is never chosen, as a
   *  memory bank moves on to its next size: a button with no state. */
  Press: "press",
});

/**
 * The role of a group, the role of each of its items, and the state the
 * item's `chosen` is written into, by `Choosing`. `state` is null for
 * `Choosing.Press`, whose items carry none.
 * @type {Readonly<Record<string, {group: string, item: string, state: string | null}>>}
 */
const CHOOSING_ROLES = Object.freeze({
  [Choosing.Each]: { group: "group", item: "button", state: "aria-pressed" },
  [Choosing.OneOf]: { group: "radiogroup", item: "radio", state: "aria-checked" },
  [Choosing.Page]: { group: "tablist", item: "tab", state: "aria-selected" },
  [Choosing.Row]: { group: "listbox", item: "option", state: "aria-selected" },
  [Choosing.Press]: { group: "group", item: "button", state: null },
});

/** What an item of a group is: one of its cells, one of its rows, a module of
 *  Preferences, or a memory bank, which stands in a row with its name. Only
 *  the group's own items count, so a group inside a group keeps its own. */
const CHOICE_ITEMS = ":scope > .choice, :scope > .option, :scope > .module, :scope > .bank-row > .bank";

/** The attribute a group's markup says what it is for in, with one of
 *  `Choosing` as its value. */
const CHOOSING_ATTRIBUTE = "choosing";

/** The groups that are wired already, so a second call leaves them be. */
const CHOOSING_WIRED = new WeakSet();

/**
 * @param {HTMLElement} group - A group of choices.
 * @returns {HTMLElement[]} Its items, in the order they stand.
 */
function choicesOf(group) {
  return [...group.querySelectorAll(CHOICE_ITEMS)]
    .filter((item) => item instanceof HTMLElement)
    .map((item) => /** @type {HTMLElement} */ (item));
}

/**
 * Lets the keyboard and assistive technology choose among a group's items.
 * @param {HTMLElement} group - The row of cells or the list, which stays in
 *   the page while its items are drawn again.
 * @param {string} choosing - What it is for, one of `Choosing`.
 *
 * The group is one stop in the Tab order. The arrows go to the item nearest
 * that way as the items are drawn, so a row, a column and a row that wraps are
 * all answered without being told which they are. They move the keyboard
 * without choosing, as on a shelf, because choosing changes the machine or
 * the whole interface, and a press of an arrow that did so would change it
 * once for every item passed on the way. Space and Enter choose by clicking
 * the item, which is what the pointer does, so whoever listens for the click
 * hears the keyboard as well. An item that is `disabled`, `hidden` or `away`
 * is passed by and never chosen.
 *
 * Each item's role and state are written from its `chosen` and `disabled`
 * whenever an item arrives or either attribute changes, so whoever draws the
 * items goes on writing `chosen` alone. An item drawn again keeps the keyboard
 * where it carries the `value` of the one that held it (`holdOneTabStop()`).
 *
 * Wired once per group. A second call for the same group does nothing.
 */
function chooseAmong(group, choosing) {
  const roles = CHOOSING_ROLES[choosing];
  if (!roles || CHOOSING_WIRED.has(group)) return;
  CHOOSING_WIRED.add(group);
  group.setAttribute("role", roles.group);

  const describe = () => {
    for (const item of choicesOf(group)) {
      item.setAttribute("role", roles.item);
      if (roles.state) item.setAttribute(roles.state, String(item.hasAttribute("chosen")));
      if (item.hasAttribute("disabled")) item.setAttribute("aria-disabled", "true");
      else item.removeAttribute("aria-disabled");
    }
  };
  new MutationObserver(describe).observe(group, {
    subtree: true, childList: true, attributes: true, attributeFilter: ["chosen", "disabled"],
  });
  describe();

  roveThrough(group, () => choicesOf(group), nearestThatWay, EnterDoes.Click);
}

/**
 * Wires every group the markup says is for choosing among, by its
 * `choosing` attribute.
 * @param {ParentNode} [root] - Where to look; the whole document where it is
 *   left out.
 *
 * Called once the page's markup is in place. A group that comes later is
 * wired by `chooseAmong()` itself.
 */
function wireTheChoices(root = document) {
  for (const group of root.querySelectorAll(`[${CHOOSING_ATTRIBUTE}]`)) {
    if (group instanceof HTMLElement) {
      chooseAmong(group, group.getAttribute(CHOOSING_ATTRIBUTE) ?? "");
    }
  }
}
