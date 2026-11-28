/**
 * An `EventSource` that never reaches a network, for the page's tests of the
 * Activity Monitor's stream. A test puts it in place as `globalThis.EventSource`
 * before the page opens a stream.
 */

/** An EventSource that never reaches a network: it remembers every stream
 *  opened, and a test sends an event through `send`. */
export class Stream {
  /** The `readyState` of a stream that is opening, as EventSource has it. */
  static CONNECTING = 0;
  /** The `readyState` of a stream that is open. */
  static OPEN = 1;
  /** The `readyState` of a stream that was closed, which never opens again. */
  static CLOSED = 2;

  /** Every stream opened, oldest first. Empty until the page opens one.
   *  @type {Stream[]} */
  static opened = [];

  /**
   * Opens a stream, which only means remembering it.
   * @param {string} url - Where the page asked for it.
   */
  constructor(url) {
    /** Where the page asked for it. */
    this.url = url;
    /** `CONNECTING` until `close` makes it `CLOSED`. */
    this.readyState = Stream.CONNECTING;
    /** What the page listens for, by the type of event.
     *  @type {Record<string, ((event: {data?: string}) => void)[]>} */
    this.listeners = {};
    Stream.opened.push(this);
  }

  /**
   * Listens for one type of event, as EventSource does.
   * @param {string} type - Such as `rest`, `cores` or `error`.
   * @param {(event: {data?: string}) => void} listener - Called with every
   *   event of that type a test sends.
   */
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }

  /** Closes the stream, as the page does when its window closes. */
  close() {
    this.readyState = Stream.CLOSED;
  }

  /**
   * Hands every listener of one type an event carrying `data`.
   * @param {string} type - The type of event.
   * @param {string} [data] - What it carries, JSON as the service sends it.
   */
  send(type, data) {
    for (const listener of this.listeners[type] ?? []) listener({ data });
  }
}
