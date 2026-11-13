import type {
  ApiFailure,
  ApiResult,
  MigrationSeriesActivateResponse,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Shared state for the three single-button series confirmation modals
 * (activate / archive / restore — surface map § 4.3).
 *
 * These three share the same wire shape: POST with an `idempotency_key`
 * body, returning either the series row or (activate) a wrapper with the
 * previous series + warnings + pending count. The submit phases and the
 * classification code paths are identical; only the response shape and the
 * copy differ, and the modal component owns the copy.
 *
 * A separate module per operation would duplicate roughly forty lines of
 * guard + abort + phase-transition boilerplate three times over, so the
 * discriminated `SeriesOpKind` keeps them in one place while the response
 * union stays typed at the boundary via generics.
 */
export type SeriesOpKind = "activate" | "archive" | "restore";

export type SeriesOpResponse<K extends SeriesOpKind> = K extends "activate"
  ? MigrationSeriesActivateResponse
  : MigrationSeriesResponse;

export type SeriesOpPhase<K extends SeriesOpKind> =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; data: SeriesOpResponse<K> }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface SeriesOpSnapshot<K extends SeriesOpKind> {
  phase: SeriesOpPhase<K>;
}

export type SeriesOpFetcher<K extends SeriesOpKind> = (
  connectionId: string,
  seriesId: string,
  idempotencyKey: string,
  signal: AbortSignal
) => Promise<ApiResult<SeriesOpResponse<K>>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface SeriesOpOptions<K extends SeriesOpKind> {
  op: K;
  connectionId: string;
  series: MigrationSeriesResponse;
  fetch: SeriesOpFetcher<K>;
  classifyFailure: ClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  /**
   * Called with the operation-lock series id + backend message when the
   * classifier returns `series_operation_lock_contention`. Series-state
   * calls `markOperationLock` off this so the page's lock banner reflects
   * the same signal every rebase/merge/activate/archive/restore feeds.
   */
  onOperationLock?: (seriesId: string, message: string | null) => void;
  onSuccess?: (data: SeriesOpResponse<K>) => void;
  onError?: (err: unknown) => void;
}

export interface SeriesOpState<K extends SeriesOpKind> {
  readonly snapshot: SeriesOpSnapshot<K>;
  readonly canSubmit: boolean;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

function transportFailure(err: unknown): ApiFailure {
  return {
    ok: false,
    error: {
      error: "transport_error",
      detail: err instanceof Error ? err.message : "Network error",
      status: 0,
    },
    meta: { status: 0, headers: new Headers(), contentType: "" },
  };
}

/**
 * Construct a series-op state. The `op` discriminator picks the response type
 * but doesn't change control flow — it is carried so the caller can log or
 * branch without inspecting the response shape.
 */
export function createSeriesOpState<K extends SeriesOpKind>(
  options: SeriesOpOptions<K>
): SeriesOpState<K> {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  let snapshot = $state<SeriesOpSnapshot<K>>({ phase: { kind: "idle" } });
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function extractLockMessage(failure: ApiFailure): string | null {
    const detail = failure.error.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
      const m = (detail as { message?: unknown }).message;
      if (typeof m === "string") return m;
    }
    return null;
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;

    // Reuse the guard key across a retry within the same attempt so a
    // transport blip doesn't create two side-effects on the backend.
    const key = guard.keyForAttempt();
    snapshot = { phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(
        options.connectionId,
        options.series.id,
        key,
        local.signal
      );
      if (disposed || local.signal.aborted) return;

      if (result.ok) {
        guard.clear();
        snapshot = { phase: { kind: "success", data: result.data } };
        options.onSuccess?.(result.data);
        return;
      }

      const classified = options.classifyFailure(result);
      const failureType: MigrationRecoveryKey =
        classified === "not_found" ? "migration_not_found" : classified;
      snapshot = { phase: { kind: "error", failureType, failure: result } };

      if (failureType === "series_operation_lock_contention") {
        options.onOperationLock?.(options.series.id, extractLockMessage(result));
      }
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind !== "success") {
      snapshot = { phase: { kind: "idle" } };
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    controller = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlight) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    submit,
    cancel,
    dispose,
  };
}
