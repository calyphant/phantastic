// The 429 pause the diff routes share (Phase 6 task 63, D28): the four diff routes share
// 5 calls a minute, so a 429 pauses every diff read — Compare's DiffRun and the timeline's
// history-diff panel — until Retry-After passes. One module-level pause holds it, so a second
// read cannot start while the first one's pause is running, and leaving one page does not lift
// a pause the other page is still under. The timer clears the pause by itself.

/** How long a 429 holds diff reads when the server names no `Retry-After`. */
export const DIFF_PAUSE_DEFAULT_MS = 60_000;

export class DiffPause {
  #until = $state<number | null>(null);
  #timer: ReturnType<typeof setTimeout> | null = null;
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** Until when the pause holds, in epoch milliseconds, or null when no pause is running. */
  get until(): number | null {
    return this.#until;
  }

  get paused(): boolean {
    return this.#until !== null;
  }

  /** Hold diff reads for `Retry-After` seconds, or a minute when the server names none. */
  pause(retryAfter: number | null): void {
    const ms = retryAfter !== null && retryAfter > 0 ? retryAfter * 1000 : DIFF_PAUSE_DEFAULT_MS;
    this.#until = this.#now() + ms;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#until = null;
      this.#timer = null;
    }, ms);
  }
}

/** The pause every diff read shares. */
export const diffPause = new DiffPause();
