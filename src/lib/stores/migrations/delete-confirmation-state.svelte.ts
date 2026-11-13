import type { ApiFailure, ApiResult, MigrationResponse } from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Delete migration modal state (surface map § 4.3 row 5).
 *
 * Delete has no body on the wire and returns 204 — the modal is a single
 * confirm gate. The state module keeps the phase set small on purpose:
 *
 * - `idle`: the user is looking at the confirmation copy.
 * - `submitting`: the DELETE is in flight.
 * - `success`: the row is gone. Caller removes it from the timeline.
 * - `error`: anything that came back non-2xx, classified for the caller.
 *
 * The apply-lock branch that apply/rollback carry is not surfaced here — the
 * timeline row-action gate already hides Delete on applied migrations and
 * disables it while any migration is applying. If the backend still returns
 * `apply_lock_contention`, it surfaces in `error` and the caller decides
 * whether to reopen the modal after the lock clears.
 */
export type DeletePhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success" }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface DeleteConfirmationSnapshot {
  phase: DeletePhase;
}

export type DeleteFetcher = (
  connectionId: string,
  migrationId: string,
  signal: AbortSignal
) => Promise<ApiResult<void>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface DeleteConfirmationOptions {
  connectionId: string;
  migration: MigrationResponse;
  fetch: DeleteFetcher;
  classifyFailure: ClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  /** Emits after a 204 so the caller can splice the row out of the timeline. */
  onSuccess?: (migrationId: string) => void;
  onError?: (err: unknown) => void;
}

export interface DeleteConfirmationState {
  readonly snapshot: DeleteConfirmationSnapshot;
  readonly canSubmit: boolean;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createDeleteConfirmationState(
  options: DeleteConfirmationOptions
): DeleteConfirmationState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  let snapshot = $state<DeleteConfirmationSnapshot>({ phase: { kind: "idle" } });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle") return;

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;
    // DELETE carries no body, so the key stays client-side — the guard exists
    // to satisfy the § 4.4.1 contract and to dedup accidental double-clicks
    // on the confirm button.
    guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(
        options.connectionId,
        options.migration.id,
        localController.signal
      );
      if (disposed || localController.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success" } };
        options.onSuccess?.(options.migration.id);
        return;
      }
      const classified = options.classifyFailure(result);
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: classified === "not_found" ? "migration_not_found" : classified,
          failure: result,
        },
      };
    } catch (err) {
      if (localController.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: "unknown",
          failure: transportFailure(err),
        },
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
    // A cancel from any non-terminal phase returns to idle so a re-open of
    // the modal shows the confirmation copy fresh.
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
      return snapshot.phase.kind === "idle";
    },
    submit,
    cancel,
    dispose,
  };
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
