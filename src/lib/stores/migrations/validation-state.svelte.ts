import type { ApiResult, ValidateMigrationResponse } from "$lib/api/types";

/**
 * Fetcher shim for `POST /{connection_id}/validate`. Consumers wire it to
 * `MigrationsApi.validate`; tests inject a stub that resolves synchronously.
 * The signal is passed through so stale-request aborts propagate to fetch.
 */
export type ValidationFetcher = (
  connectionId: string,
  upSql: string,
  signal: AbortSignal
) => Promise<ApiResult<ValidateMigrationResponse>>;

/** Scheduler shim so debounce timing can be exercised without real timers. */
export interface ValidationScheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultScheduler: ValidationScheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type ValidationStatus =
  | "idle"
  | "pending"
  | "valid"
  | "invalid"
  | "network"
  | "connection_lost";

export interface ValidationSnapshot {
  status: ValidationStatus;
  /** Server-reported syntax error text on `invalid`. Null in every other state. */
  error: string | null;
  /** Only true when the server explicitly returned `syntax_valid: true`. */
  syntaxValid: boolean;
  /** The SQL that produced the current snapshot. Empty string in `idle`. */
  sql: string;
  /** Optional structured detail for the `network` state (transport failure only). */
  networkDetail: {
    status: number | null;
    message: string | null;
  } | null;
}

export interface MigrationValidationStateOptions {
  connectionId: string;
  fetch: ValidationFetcher;
  /** Debounce window before the pending request fires. Default 300 ms. */
  debounceMs?: number;
  scheduler?: ValidationScheduler;
  /** Optional external subscriber for non-abort errors — mirrors the poller pattern. */
  onError?: (error: unknown) => void;
}

export interface MigrationValidationState {
  readonly snapshot: ValidationSnapshot;
  /**
   * Push a new SQL value in. Empty strings return the machine to `idle` and
   * cancel any pending or in-flight request. Non-empty values debounce, then
   * fire; a fresh call while a request is in flight aborts the stale one.
   */
  setSql(nextSql: string): void;
  /** Terminal cleanup — cancels timers and in-flight requests. */
  dispose(): void;
}

const IDLE_SNAPSHOT: ValidationSnapshot = {
  status: "idle",
  error: null,
  syntaxValid: false,
  sql: "",
  networkDetail: null,
};

/**
 * Debounced validation state machine for `MigrationValidationPanel` (§ 4.4.2).
 *
 * Behavior mandated by the surface map:
 * - Debounced: setSql collapses rapid input; only the last SQL after the
 *   debounce window fires.
 * - Stale-response abort: setSql called while a request is in flight aborts
 *   that request via AbortController. Late responses from aborted or
 *   superseded requests are dropped by generation check.
 * - Renders pending/valid/invalid/network states: `network` is reserved for
 *   transport failures (fetch threw or ApiFailure classified as unknown).
 *   Domain errors from validate — realistically `syntax_validation_failed`
 *   comes back as `syntax_valid: false` in the 200 body — surface as `invalid`.
 * - Never claims apply will succeed: `valid` here means syntax parsed, not
 *   that apply will pass. The panel copy must reflect that.
 */
export function createMigrationValidationState(
  options: MigrationValidationStateOptions
): MigrationValidationState {
  const scheduler = options.scheduler ?? defaultScheduler;
  const debounceMs = options.debounceMs ?? 300;

  let snapshot = $state<ValidationSnapshot>(IDLE_SNAPSHOT);
  let disposed = false;
  let timerHandle: unknown = null;
  let controller: AbortController | null = null;
  // Generation bumps on every setSql / dispose so a late response knows it no
  // longer speaks for the current input and drops itself instead of clobbering.
  let generation = 0;
  let pendingSql = "";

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

  function toIdle(): void {
    snapshot = IDLE_SNAPSHOT;
  }

  function toPending(sql: string): void {
    snapshot = { ...IDLE_SNAPSHOT, status: "pending", sql };
  }

  async function tick(sql: string, myGeneration: number): Promise<void> {
    timerHandle = null;
    if (disposed || myGeneration !== generation) return;
    const myController = new AbortController();
    controller = myController;
    try {
      const result = await options.fetch(options.connectionId, sql, myController.signal);
      if (disposed || myGeneration !== generation) return;
      if (result.ok) {
        if (result.data.syntax_valid) {
          snapshot = {
            status: "valid",
            error: null,
            syntaxValid: true,
            sql,
            networkDetail: null,
          };
        } else {
          snapshot = {
            status: "invalid",
            error: result.data.validation_error,
            syntaxValid: false,
            sql,
            networkDetail: null,
          };
        }
      } else {
        // Non-2xx from the server is a transport-level surprise for validate
        // (the domain expresses syntax failures inside the 200 body). Treat
        // it as network so submit stays disabled without a false "invalid".
        snapshot = {
          status: "network",
          error: null,
          syntaxValid: false,
          sql,
          networkDetail: {
            status: result.meta.status,
            message: typeof result.error.detail === "string" ? result.error.detail : null,
          },
        };
      }
    } catch (err) {
      if (myController.signal.aborted) return;
      if (disposed || myGeneration !== generation) return;
      snapshot = {
        status: "network",
        error: null,
        syntaxValid: false,
        sql,
        networkDetail: { status: null, message: describeError(err) },
      };
      options.onError?.(err);
    } finally {
      if (controller === myController) controller = null;
    }
  }

  function setSql(nextSql: string): void {
    if (disposed) return;
    pendingSql = nextSql;
    generation++;
    clearTimer();
    abortInFlight();
    if (nextSql === "") {
      toIdle();
      return;
    }
    toPending(nextSql);
    const myGeneration = generation;
    timerHandle = scheduler.setTimeout(() => {
      void tick(pendingSql, myGeneration);
    }, debounceMs);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    generation++;
    clearTimer();
    abortInFlight();
  }

  return {
    get snapshot() {
      return snapshot;
    },
    setSql,
    dispose,
  };
}

function describeError(err: unknown): string | null {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return null;
}
