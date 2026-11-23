import { browser } from "$app/env";

// Whether this tab can reach the site (F5, D4). The browser's `offline` event is believed at once;
// its `online` event, and any call that got no answer, are checked with a probe first, because
// `navigator.onLine` says only that a network is attached, not that this site answers through it.
// While offline the probe runs on a ladder that ends (C16): after `MAX_CHECKS` it stops, says so,
// and waits for the browser's `online` event, the tab coming back into view, or "Try now".

/** Waits between automatic checks while offline, the last one repeated. */
const LADDER_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
/** Automatic checks per offline spell: about eight minutes on the ladder above. */
export const MAX_CHECKS = 20;
/** A probe with no answer in this long counts as offline. */
const PROBE_TIMEOUT_MS = 5_000;
export const PROBE_PATH = "/api/health";

export interface ConnectivityDeps {
  /** Resolves true when the site answered. The default fetches `PROBE_PATH`. */
  probe?: (signal: AbortSignal) => Promise<boolean>;
  now?: () => number;
  /** The browser's own idea; the default reads `navigator.onLine`. */
  navigatorOnline?: () => boolean;
}

async function defaultProbe(signal: AbortSignal): Promise<boolean> {
  const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  try {
    // Any answer, even an error page, means the site is reachable.
    await fetch(PROBE_PATH, { cache: "no-store", signal: AbortSignal.any([signal, timeout]) });
    return true;
  } catch {
    return false;
  }
}

type Listener = (online: boolean) => void;

export class Connectivity {
  /** False while the site cannot be reached. */
  online = $state(true);
  /** When the current offline spell began, or `null` while online. */
  offlineSince = $state<number | null>(null);
  /** A probe is running. */
  checking = $state(false);
  /** The automatic checks of this spell ran out; only an event or "Try now" checks again. */
  gaveUp = $state(false);

  readonly #deps: Required<ConnectivityDeps>;
  // Plain arrays, not reactive state: only this class reads them.
  #listeners: Listener[] = [];
  #timer: ReturnType<typeof setTimeout> | null = null;
  #probe: AbortController | null = null;
  #checks = 0;
  #holders = 0;
  #teardown: (() => void) | null = null;
  /** Calls held by `whenOnline`, released together when the site is back. */
  #waiting: (() => void)[] = [];

  constructor(deps: ConnectivityDeps = {}) {
    this.#deps = {
      probe: deps.probe ?? defaultProbe,
      now: deps.now ?? Date.now,
      navigatorOnline: deps.navigatorOnline ?? (() => navigator.onLine),
    };
  }

  /**
   * Listen to the browser. Many holders share one set of listeners and the last release removes
   * them (C18). Returns the release, which is safe to call twice.
   */
  start(): () => void {
    this.#holders += 1;
    if (this.#holders === 1) {
      const onOffline = () => this.#goOffline();
      const onOnline = () => void this.check();
      const onVisible = () => {
        if (document.visibilityState === "visible" && !this.online) void this.check();
      };
      window.addEventListener("offline", onOffline);
      window.addEventListener("online", onOnline);
      document.addEventListener("visibilitychange", onVisible);
      this.#teardown = () => {
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("online", onOnline);
        document.removeEventListener("visibilitychange", onVisible);
        this.#clearTimer();
        this.#probe?.abort();
        this.#probe = null;
      };
      if (!this.#deps.navigatorOnline()) this.#goOffline();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#holders -= 1;
      if (this.#holders === 0) {
        this.#teardown?.();
        this.#teardown = null;
      }
    };
  }

  /** Told on every change, not on subscribe. Returns the unsubscribe. */
  subscribe(listener: Listener): () => void {
    this.#listeners = [...this.#listeners, listener];
    return () => {
      this.#listeners = this.#listeners.filter((other) => other !== listener);
    };
  }

  /** A call got no answer: check whether the site is still there. Ignored while offline. */
  reportFailure(): void {
    if (this.online) void this.check(true);
  }

  /**
   * Probe now. Online on an answer; otherwise offline, with the next automatic check scheduled.
   * A probe already running is shared. `fromFailure` keeps a failed probe from counting as one
   * of the spell's automatic checks.
   */
  async check(fromFailure = false): Promise<void> {
    if (this.#probe) return;
    this.#clearTimer();
    const controller = new AbortController();
    this.#probe = controller;
    this.checking = true;
    let reachable: boolean;
    try {
      reachable = await this.#deps.probe(controller.signal);
    } catch {
      reachable = false;
    } finally {
      if (this.#probe === controller) {
        this.#probe = null;
        this.checking = false;
      }
    }
    if (controller.signal.aborted) return;
    if (reachable) return this.#goOnline();
    if (this.online) this.#goOffline();
    else if (!fromFailure) this.#schedule();
  }

  /** Resolves at once while online, else when the site is back; rejects if `signal` aborts. */
  whenOnline(signal?: AbortSignal): Promise<void> {
    if (this.online) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        this.#waiting = this.#waiting.filter((other) => other !== done);
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#waiting = [...this.#waiting, done];
    });
  }

  #goOffline(): void {
    if (!this.online) return;
    this.online = false;
    this.offlineSince = this.#deps.now();
    this.gaveUp = false;
    this.#checks = 0;
    this.#notify();
    this.#schedule();
  }

  #goOnline(): void {
    this.#clearTimer();
    this.gaveUp = false;
    this.#checks = 0;
    if (this.online) return;
    this.online = true;
    this.offlineSince = null;
    this.#notify();
    const waiting = this.#waiting;
    this.#waiting = [];
    for (const release of waiting) release();
  }

  #schedule(): void {
    this.#clearTimer();
    if (this.#checks >= MAX_CHECKS) {
      this.gaveUp = true;
      return;
    }
    const wait = LADDER_MS[Math.min(this.#checks, LADDER_MS.length - 1)]!;
    this.#checks += 1;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.check();
    }, wait);
  }

  #clearTimer(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #notify(): void {
    for (const listener of this.#listeners) listener(this.online);
  }
}

let shared: Connectivity | null = null;

/**
 * The tab's one monitor. In the browser it is created on first use; on the server every call gets
 * a fresh one that stays online and never listens, so no state is shared between visitors (C23).
 */
export function connectivity(): Connectivity {
  if (!browser) return new Connectivity({ navigatorOnline: () => true });
  shared ??= new Connectivity();
  return shared;
}
