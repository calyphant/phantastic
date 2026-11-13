import type {
  ApiFailure,
  ApiResult,
  MigrationApplyLeaseState,
  MigrationResponse,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { isMigrationRollbackForbidden } from "./timeline-state.svelte";

/**
 * Rollback confirmation modal state (surface map § 4.3 row 4).
 *
 * Rollback carries fewer branches than apply: no confirmation token, no
 * backup, no force override — the modal is a single "Roll this back?" gate.
 * The two shapes it does render:
 *
 * - `baseline_forbidden`: derived from the row itself (`isMigrationRollbackForbidden`)
 *   OR returned by the backend as `baseline_rollback_forbidden`. Either way,
 *   submit is disabled forever — baseline records have no down-SQL and no
 *   remediation exists inside the modal.
 * - `apply_lock_contention`: another apply/rollback is holding the lease.
 *   Informational; the caller pipes fresh apply-status via `setApplyLeaseState`
 *   so the banner clears when the lock releases.
 *
 * Everything else routes into a plain error phase — the surface map lists no
 * "apply blocker" set for rollback and the API doc doesn't return the
 * apply-side codes (confirmation, backup, projection) on the rollback route.
 */
export type RollbackPhase =
  | { kind: "idle" }
  | { kind: "baseline_forbidden"; reason: string }
  | { kind: "lock_held"; lease: MigrationApplyLeaseState }
  | { kind: "submitting" }
  | { kind: "success"; migration: MigrationResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface RollbackConfirmationSnapshot {
  phase: RollbackPhase;
  applyLeaseState: MigrationApplyLeaseState | null;
}

export type RollbackFetcher = (
  connectionId: string,
  migrationId: string,
  signal: AbortSignal
) => Promise<ApiResult<MigrationResponse>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface RollbackConfirmationOptions {
  connectionId: string;
  migration: MigrationResponse;
  fetch: RollbackFetcher;
  classifyFailure: ClassifyFailure;
  /** Live lease pushed from the timeline poller so the lock branch stays fresh. */
  applyLeaseState?: MigrationApplyLeaseState | null;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (migration: MigrationResponse) => void;
  onError?: (err: unknown) => void;
}

export interface RollbackConfirmationState {
  readonly snapshot: RollbackConfirmationSnapshot;
  readonly canSubmit: boolean;
  submit(): Promise<void>;
  cancel(): void;
  setApplyLeaseState(state: MigrationApplyLeaseState | null): void;
  dispose(): void;
}

function isLeaseHeld(lease: MigrationApplyLeaseState | null): lease is MigrationApplyLeaseState {
  if (!lease) return false;
  return Boolean(lease.holder_id || lease.expires_at || lease.operation);
}

function initialPhase(
  migration: MigrationResponse,
  lease: MigrationApplyLeaseState | null
): RollbackPhase {
  if (isMigrationRollbackForbidden(migration)) {
    return {
      kind: "baseline_forbidden",
      reason:
        "Baseline migrations cannot be rolled back — they have no rollback SQL. Use the operator recovery flow to reset the database from a backup.",
    };
  }
  if (isLeaseHeld(lease)) {
    return { kind: "lock_held", lease };
  }
  return { kind: "idle" };
}

export function createRollbackConfirmationState(
  options: RollbackConfirmationOptions
): RollbackConfirmationState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const initialLease = options.applyLeaseState ?? null;

  let snapshot = $state<RollbackConfirmationSnapshot>({
    phase: initialPhase(options.migration, initialLease),
    applyLeaseState: initialLease,
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setApplyLeaseState(lease: MigrationApplyLeaseState | null): void {
    if (disposed) return;
    snapshot = { ...snapshot, applyLeaseState: lease };
    // Only re-derive phase for the two lease-driven kinds; success/error/
    // submitting are stable regardless of what the lease does.
    if (snapshot.phase.kind === "lock_held" || snapshot.phase.kind === "idle") {
      snapshot = {
        ...snapshot,
        phase: initialPhase(options.migration, lease),
      };
    }
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    const phase = snapshot.phase;
    if (phase.kind !== "idle") return;

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;
    // Rollback carries no body on the wire, so the key never leaves the
    // client — the guard still exists for UI-level dedup (double-click on the
    // confirm button) and to satisfy the § 4.4.1 contract that every mutation
    // modal owns one.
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
        snapshot = { ...snapshot, phase: { kind: "success", migration: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      handleFailure(result);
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

  function handleFailure(failure: ApiFailure): void {
    const classified = options.classifyFailure(failure);
    if (classified === "not_found") {
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "migration_not_found", failure },
      };
      return;
    }
    // Baseline-forbidden may only surface via the backend when the row's
    // baseline marker was ambiguous client-side — lock the modal permanently
    // so a retry cannot re-arm the confirm button.
    if (classified === "baseline_rollback_forbidden") {
      snapshot = {
        ...snapshot,
        phase: {
          kind: "baseline_forbidden",
          reason:
            "Baseline migrations cannot be rolled back — the backend refused this rollback. Use the operator recovery flow to reset the database from a backup.",
        },
      };
      return;
    }
    if (classified === "apply_lock_contention") {
      const lease = snapshot.applyLeaseState;
      snapshot = {
        ...snapshot,
        phase: lease
          ? { kind: "lock_held", lease }
          : { kind: "error", failureType: classified, failure },
      };
      return;
    }
    snapshot = { ...snapshot, phase: { kind: "error", failureType: classified, failure } };
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    // Re-derive the pre-emptive phase so a reopen shows the same baseline /
    // lock explanation the user cancelled on — nothing carries over from the
    // in-flight attempt itself.
    snapshot = {
      ...snapshot,
      phase: initialPhase(options.migration, snapshot.applyLeaseState),
    };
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
    setApplyLeaseState,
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
