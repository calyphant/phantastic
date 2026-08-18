import type { MigrationApplyStatusResponse } from "$lib/api/types";

export type ApplyStatusFetcher = (
  connectionId: string,
  signal: AbortSignal
) => Promise<MigrationApplyStatusResponse>;

/**
 * Environment shim for visibility. The default reads `document.visibilityState`;
 * tests inject a controllable source so throttling can be exercised without a DOM.
 */
export interface VisibilitySource {
  isHidden(): boolean;
  /** Subscribe to visibility changes. Returns an unsubscribe. */
  onChange(listener: () => void): () => void;
}

/** Scheduler shim so tests can drive polls with fake timers or manual ticks. */
export interface PollerScheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface MigrationApplyStatusPollerOptions {
  connectionId: string;
  fetch: ApplyStatusFetcher;
  onUpdate: (status: MigrationApplyStatusResponse) => void;
  /** Called on non-abort errors. Aborted requests are silent by design. */
  onError?: (error: unknown) => void;
  /** Poll cadence when the tab is visible. Default 3000 ms. */
  activeIntervalMs?: number;
  /** Poll cadence when the tab is hidden. Default 30000 ms (throttled). */
  hiddenIntervalMs?: number;
  scheduler?: PollerScheduler;
  visibility?: VisibilitySource;
}

export interface MigrationApplyStatusPoller {
  readonly connectionId: string;
  readonly running: boolean;
  readonly disposed: boolean;
  /** Idempotent — a second call while running is a no-op. Fires an immediate poll on transition. */
  start(): void;
  /** Idempotent. Aborts any in-flight request and clears the pending timer. */
  stop(): void;
  /** Terminal cleanup: stops, drops visibility listener, and rejects any further start(). */
  dispose(): void;
}

const defaultScheduler: PollerScheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const domVisibilitySource: VisibilitySource = {
  isHidden: () => (typeof document !== "undefined" ? document.hidden : false),
  onChange(listener) {
    if (typeof document === "undefined") return () => {};
    const handler = () => listener();
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  },
};

/**
 * Foreground/background poller for `/{connection_id}/apply-status` (surface map § 4.6).
 *
 * Connection-scope guard: the poller is bound to one `connectionId` for its whole
 * lifetime. Callers dispose and recreate on connection change; late responses from
 * a disposed poller are dropped instead of feeding stale state into the new one.
 *
 * Duplicate-listener protection: the visibility listener is registered once at
 * construction and torn down only in `dispose()`. `start()` guards against a
 * second timer chain being launched over an already-running one.
 *
 * Hidden-tab throttling: while `document.hidden` (or the injected source reports
 * hidden), the next tick uses `hiddenIntervalMs`. On tab reveal the poller fires
 * an immediate refresh without waiting for the throttled timer.
 */
export function createMigrationApplyStatusPoller(
  options: MigrationApplyStatusPollerOptions
): MigrationApplyStatusPoller {
  const scheduler = options.scheduler ?? defaultScheduler;
  const visibility = options.visibility ?? domVisibilitySource;
  const activeIntervalMs = options.activeIntervalMs ?? 3_000;
  const hiddenIntervalMs = options.hiddenIntervalMs ?? 30_000;

  let running = $state(false);
  let disposed = $state(false);
  let timerHandle: unknown = null;
  let controller: AbortController | null = null;

  // Bumped on start/stop/dispose so an in-flight fetch's late response knows it
  // no longer speaks for the current poller state and drops itself.
  let generation = 0;

  const unsubscribeVisibility = visibility.onChange(handleVisibilityChange);

  function clearTimer(): void {
    if (timerHandle !== null) {
      scheduler.clearTimeout(timerHandle);
      timerHandle = null;
    }
  }

  function abortInFlight(): void {
    if (controller !== null) {
      controller.abort();
      controller = null;
    }
  }

  function scheduleNext(): void {
    if (!running || disposed) return;
    const delay = visibility.isHidden() ? hiddenIntervalMs : activeIntervalMs;
    timerHandle = scheduler.setTimeout(tick, delay);
  }

  async function tick(): Promise<void> {
    timerHandle = null;
    if (!running || disposed) return;
    const myGeneration = generation;
    const myController = new AbortController();
    controller = myController;
    try {
      const status = await options.fetch(options.connectionId, myController.signal);
      if (myGeneration !== generation || disposed || !running) return;
      options.onUpdate(status);
    } catch (err) {
      if (myController.signal.aborted) return;
      if (myGeneration !== generation || disposed) return;
      options.onError?.(err);
    } finally {
      if (controller === myController) controller = null;
      scheduleNext();
    }
  }

  function handleVisibilityChange(): void {
    if (!running || disposed) return;
    // On reveal: abort any pending throttled wait and fire immediately.
    // On hide: let the current in-flight request finish, but the *next* tick
    // will use hiddenIntervalMs (scheduleNext reads visibility fresh).
    if (!visibility.isHidden()) {
      clearTimer();
      generation++;
      abortInFlight();
      void tick();
    }
  }

  function start(): void {
    if (disposed) return;
    if (running) return;
    running = true;
    generation++;
    void tick();
  }

  function stop(): void {
    if (!running) return;
    running = false;
    generation++;
    clearTimer();
    abortInFlight();
  }

  function dispose(): void {
    if (disposed) return;
    stop();
    disposed = true;
    unsubscribeVisibility();
  }

  return {
    get connectionId() {
      return options.connectionId;
    },
    get running() {
      return running;
    },
    get disposed() {
      return disposed;
    },
    start,
    stop,
    dispose,
  };
}
