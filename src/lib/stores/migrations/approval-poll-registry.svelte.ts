import type { MigrationApprovalStatusResponse, MigrationApprovalStatus } from "#lib/api/types.ts";

export type ApprovalStatusFetcher = (
  connectionId: string,
  migrationId: string,
  signal: AbortSignal
) => Promise<MigrationApprovalStatusResponse>;

export interface ApprovalPollerScheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface ApprovalPollRegistryOptions {
  connectionId: string;
  fetch: ApprovalStatusFetcher;
  /** Poll cadence. Default 5000 ms. */
  intervalMs?: number;
  scheduler?: ApprovalPollerScheduler;
}

export interface ApprovalPoller {
  readonly migrationId: string;
  readonly running: boolean;
  readonly disposed: boolean;
  readonly lastStatus: MigrationApprovalStatusResponse | null;
  /** Idempotent — a second call while running is a no-op. */
  start(): void;
  stop(): void;
  dispose(): void;
}

export interface ApprovalPollRegistry {
  readonly connectionId: string;
  readonly disposed: boolean;
  /**
   * Get or create a poller for a migration. Returns the existing poller if one
   * is already registered — never creates a duplicate.
   */
  register(
    migrationId: string,
    onUpdate: (status: MigrationApprovalStatusResponse) => void
  ): ApprovalPoller;
  /** Get an existing poller without creating one. */
  get(migrationId: string): ApprovalPoller | undefined;
  /** Deregister a single migration's poller, disposing it. */
  deregister(migrationId: string): void;
  /** Terminal cleanup: disposes all pollers and rejects further register(). */
  dispose(): void;
}

// Polling continues only while the status can still change.
const FINAL_STATUSES: ReadonlySet<MigrationApprovalStatus> = new Set([
  "approved",
  "rejected",
  "cancelled",
  "expired",
  "not_required",
]);

const defaultScheduler: ApprovalPollerScheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function createApprovalPoller(
  connectionId: string,
  migrationId: string,
  fetchFn: ApprovalStatusFetcher,
  onUpdate: (status: MigrationApprovalStatusResponse) => void,
  intervalMs: number,
  scheduler: ApprovalPollerScheduler
): ApprovalPoller {
  let running = $state(false);
  let disposed = $state(false);
  let lastStatus = $state<MigrationApprovalStatusResponse | null>(null);
  let timerHandle: unknown = null;
  let controller: AbortController | null = null;
  let generation = 0;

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
    timerHandle = scheduler.setTimeout(tick, intervalMs);
  }

  async function tick(): Promise<void> {
    timerHandle = null;
    if (!running || disposed) return;
    const myGeneration = generation;
    const myController = new AbortController();
    controller = myController;
    try {
      const status = await fetchFn(connectionId, migrationId, myController.signal);
      if (myGeneration !== generation || disposed || !running) return;
      lastStatus = status;
      onUpdate(status);
      if (FINAL_STATUSES.has(status.status)) {
        stop();
        return;
      }
    } catch {
      if (myController.signal.aborted) return;
      if (myGeneration !== generation || disposed) return;
    } finally {
      if (controller === myController) controller = null;
      scheduleNext();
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
  }

  return {
    get migrationId() {
      return migrationId;
    },
    get running() {
      return running;
    },
    get disposed() {
      return disposed;
    },
    get lastStatus() {
      return lastStatus;
    },
    start,
    stop,
    dispose,
  };
}

/**
 * Registry of per-migration approval-status pollers scoped to one connection.
 *
 * Duplicate protection: `register` returns the existing poller when one is
 * already tracked for a given migrationId. Final-state stop: each poller
 * auto-stops when the approval status reaches a terminal value (approved,
 * rejected, cancelled, expired, not_required).
 */
export function createApprovalPollRegistry(
  options: ApprovalPollRegistryOptions
): ApprovalPollRegistry {
  // Poller registry — accessed by callers via `register`/`stop`/`dispose`,
  // never observed reactively (each poller's `lastStatus` is its own state).
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const pollers = new Map<string, ApprovalPoller>();
  const intervalMs = options.intervalMs ?? 5_000;
  const scheduler = options.scheduler ?? defaultScheduler;
  let disposed = $state(false);

  function register(
    migrationId: string,
    onUpdate: (status: MigrationApprovalStatusResponse) => void
  ): ApprovalPoller {
    if (disposed) {
      throw new Error("ApprovalPollRegistry is disposed");
    }
    const existing = pollers.get(migrationId);
    if (existing) return existing;

    const poller = createApprovalPoller(
      options.connectionId,
      migrationId,
      options.fetch,
      onUpdate,
      intervalMs,
      scheduler
    );
    pollers.set(migrationId, poller);
    return poller;
  }

  function get(migrationId: string): ApprovalPoller | undefined {
    return pollers.get(migrationId);
  }

  function deregister(migrationId: string): void {
    const poller = pollers.get(migrationId);
    if (poller) {
      poller.dispose();
      pollers.delete(migrationId);
    }
  }

  function dispose(): void {
    if (disposed) return;
    for (const poller of pollers.values()) {
      poller.dispose();
    }
    pollers.clear();
    disposed = true;
  }

  return {
    get connectionId() {
      return options.connectionId;
    },
    get disposed() {
      return disposed;
    },
    register,
    get,
    deregister,
    dispose,
  };
}
