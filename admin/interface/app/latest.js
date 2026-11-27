/* Answers that come back in another order than they were asked for.
 *
 * A window that asks again before the last answer is here keeps only the answer
 * to what it asked last. Each request takes a ticket, and whoever holds a ticket
 * asks it after every wait whether it is still the latest before it changes
 * anything on the screen.
 */

/**
 * Whether a request is still the latest one its window made.
 * @callback Current
 * @returns {boolean} `true` until the window starts another request or drops
 *   them all; `false` from then on.
 */

/**
 * The requests of one window, of which only the latest may change it.
 * @typedef {object} LatestOnly
 * @property {() => Current} start - Starts a request, which makes every
 *   request started before it stale, and answers with the ticket that says
 *   whether this one still is the latest.
 * @property {() => void} drop - Makes every request started so far stale, as
 *   closing the window does, so none of their answers is drawn.
 */

/**
 * A count of the requests one window has started.
 * @returns {LatestOnly} The window's requests, none started yet.
 *
 * A request checks its ticket after each wait that can still end in a change
 * to the window: after its answer arrives, and again after the answer's body is
 * read, because a later request can start during either.
 */
function latestOnly() {
  /** How many requests have started or been dropped; `0` at the start. */
  let started = 0;
  return {
    start() {
      const mine = ++started;
      return () => mine === started;
    },
    drop() {
      ++started;
    },
  };
}

export { latestOnly };
