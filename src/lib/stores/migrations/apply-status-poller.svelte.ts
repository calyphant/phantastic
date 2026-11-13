import type { MigrationApplyStatusResponse } from "#lib/api/types.ts";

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
  /**
   * Fire an immediate one-off fetch, aborting any in-flight request and any pending timer.
   * Used by callers that just kicked off a mutation, and by WS-event subscribers that need
   * to learn about an apply that just started or finished on another session. No-op when
   * disposed or stopped.
   */
  refresh(): void;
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
 * Poller for `/{connection_id}/apply-status`, obeying the API contract in
 * `src/docs/api/migrations.md`: "Poll every 2–5 seconds during active operations."
 * That means we poll on a timer only while `applying === true`; when idle we sit
 * silent and rely on external kicks (via `refresh()`) to re-check.
 *
 * Kicks the frontend uses today:
 *   - `start()` — the initial one-shot fetch on page mount.
 *   - `refresh()` — called by mutation callers right after a POST that could flip
 *     `applying` (apply / apply-all / rollback), and by WS-event subscribers on
 *     `migration_applied` / `migration_apply_failed` so cross-session transitions
 *     are picked up without a heartbeat.
 *   - Visibility change to visible — one catch-up fetch after a hidden→visible
 *     transition. If the response says idle, the loop stops again.
 *
 * Connection-scope guard: the poller is bound to one `connectionId` for its whole
 * lifetime. Callers dispose and recreate on connection change; late responses from
 * a disposed poller are dropped instead of feeding stale state into the new one.
 *
 * Duplicate-listener protection: the visibility listener is registered once at
 * construction and torn down only in `dispose()`. `start()` guards against a
 * second timer chain being launched over an already-running one.
 *
 * Hidden-tab throttling: while the poller is actively looping (`applying === true`)
 * and the tab is hidden, the next tick uses `hiddenIntervalMs`.
 *
 * Error handling: when a fetch throws (non-abort), we can't tell whether an apply
 * is running, so we schedule another tick at the active interval rather than
 * silently going idle. Once a successful response arrives, the idle-gate decides.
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
  // Last known applying flag. Drives the idle-gate: only schedule a follow-up
  // tick when the most recent response said an apply is in progress. Null before
  // the first successful response.
  let lastApplying: boolean | null = null;

  // Bumped on start/stop/dispose/refresh so an in-flight fetch's late response knows
  // it no longer speaks for the current poller state and drops itself.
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
    // Idle-gate: no timer while we know the connection is not applying. External
    // kicks (refresh(), visibility reveal) are the only way out of idle.
    if (lastApplying === false) return;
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
      lastApplying = status.applying === true;
      options.onUpdate(status);
    } catch (err) {
      if (myController.signal.aborted) return;
      if (myGeneration !== generation || disposed) return;
      // Unknown state on error — keep the loop alive so we don't get stuck idle
      // on a transient failure. A subsequent success will decide via lastApplying.
      lastApplying = null;
      options.onError?.(err);
    } finally {
      if (controller === myController) controller = null;
      scheduleNext();
    }
  }

  function handleVisibilityChange(): void {
    if (!running || disposed) return;
    // Reveal → one catch-up fetch regardless of the idle gate; the response
    // decides whether we resume looping.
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
    lastApplying = null;
    void tick();
  }

  function stop(): void {
    if (!running) return;
    running = false;
    generation++;
    lastApplying = null;
    clearTimer();
    abortInFlight();
  }

  function refresh(): void {
    if (disposed || !running) return;
    clearTimer();
    generation++;
    abortInFlight();
    void tick();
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
    refresh,
    dispose,
  };
}
