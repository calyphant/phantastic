import { browser } from "$app/env";
import { isApiError } from "#lib/api/index.ts";

/**
 * - `running`: reading on the interval.
 * - `done`: `isDone` accepted a value.
 * - `gave-up`: the deadline or attempt cap passed first; show "Still working, check again" (C16).
 * - `failed`: the server refused a read (a 4xx other than 429), so asking again would get the
 *   same answer. A 5xx, a 429 or a lost request is tried again within the bound.
 */
export type PollState = "idle" | "running" | "done" | "gave-up" | "failed";

export type PollBound = { deadlineMs: number } | { maxAttempts: number };

export type PollOptions<T> = PollBound & {
  intervalMs: number;
  /** Whether a value is the final one. */
  isDone: (value: T) => boolean;
  /** Seams for specs. */
  now?: () => number;
  isBrowser?: boolean;
};

/**
 * A bounded poll for what the socket does not cover (F7): async diff jobs and fallback
 * refreshes. Start it from an `$effect` (`$effect(() => poll.start())`), which returns the
 * teardown, so it never runs on the server and stops with the component.
 */
export class Poll<T> {
  state = $state<PollState>("idle");
  value = $state<T | undefined>(undefined);
  /** The last failed read, while the poll keeps trying or after it failed. */
  error = $state<unknown>(undefined);
  attempts = $state(0);

  readonly #read: (signal: AbortSignal) => Promise<T>;
  readonly #options: PollOptions<T>;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #controller: AbortController | null = null;
  #startedAt = 0;
  #attached = false;

  constructor(read: (signal: AbortSignal) => Promise<T>, options: PollOptions<T>) {
    this.#read = read;
    this.#options = options;
  }

  get #now(): number {
    return (this.#options.now ?? Date.now)();
  }

  /** Begin reading now. Returns the teardown, which also runs when the owning effect ends. */
  start(): () => void {
    if (!(this.#options.isBrowser ?? browser)) return () => {};
    if (!this.#attached) {
      document.addEventListener("visibilitychange", this.#onVisibility);
      this.#attached = true;
    }
    this.#begin();
    return () => this.stop();
  }

  /** "Check again" after `gave-up` or `failed`: a fresh bound, starting with a read now. */
  restart(): void {
    if (!this.#attached) return;
    this.#begin();
  }

  /** Cancel the timer and abort the read in flight. */
  stop(): void {
    this.#clear();
    if (this.#attached) document.removeEventListener("visibilitychange", this.#onVisibility);
    this.#attached = false;
    if (this.state === "running") this.state = "idle";
  }

  #begin(): void {
    this.#clear();
    this.attempts = 0;
    this.error = undefined;
    this.#startedAt = this.#now;
    this.state = "running";
    if (!document.hidden) void this.#tick();
  }

  #onVisibility = (): void => {
    if (this.state !== "running") return;
    if (document.hidden) {
      // Hidden tabs read nothing: the timer stops, and a read in flight finishes on its own.
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = null;
      return;
    }
    // Back in view: one read at once, then the interval again.
    if (!this.#controller) void this.#tick();
  };

  #exhausted(): boolean {
    const bound = this.#options;
    if ("maxAttempts" in bound) return this.attempts >= bound.maxAttempts;
    return this.#now - this.#startedAt >= bound.deadlineMs;
  }

  async #tick(): Promise<void> {
    this.#timer = null;
    if (this.#exhausted()) {
      this.state = "gave-up";
      return;
    }
    const controller = new AbortController();
    this.#controller = controller;
    this.attempts += 1;
    try {
      const value = await this.#read(controller.signal);
      if (controller.signal.aborted) return;
      this.value = value;
      this.error = undefined;
      if (this.#options.isDone(value)) {
        this.state = "done";
        return;
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      this.error = error;
      // A 429 passes with time; any other 4xx is the server's answer and stays the same.
      if (isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 429) {
        this.state = "failed";
        return;
      }
    } finally {
      if (this.#controller === controller) this.#controller = null;
    }
    if (this.state !== "running") return;
    if (this.#exhausted()) {
      this.state = "gave-up";
      return;
    }
    if (!document.hidden)
      this.#timer = setTimeout(() => void this.#tick(), this.#options.intervalMs);
  }

  #clear(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#controller?.abort();
    this.#controller = null;
  }
}

export function createPoll<T>(
  read: (signal: AbortSignal) => Promise<T>,
  options: PollOptions<T>
): Poll<T> {
  return new Poll(read, options);
}
