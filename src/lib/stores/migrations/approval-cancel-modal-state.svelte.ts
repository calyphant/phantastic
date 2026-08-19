import type {
  ApiFailure,
  ApiResult,
  MigrationApprovalCancelRequest,
  MigrationApprovalRequestResponse,
  MigrationApprovalStatusResponse,
} from "$lib/api/types";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Approval cancel modal state (surface map § 4.3 row 14).
 *
 * A pending request can be cancelled with a required reason. If the request
 * has already left `pending`, the modal opens in `already_resolved` so the
 * copy explains why cancellation is unavailable instead of just disabling
 * the button.
 */
export type ApprovalCancelPhase =
  | { kind: "idle" }
  | { kind: "already_resolved"; status: string }
  | { kind: "submitting" }
  | { kind: "success"; status: MigrationApprovalStatusResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface ApprovalCancelModalSnapshot {
  phase: ApprovalCancelPhase;
  reason: string;
}

export type ApprovalCancelFetcher = (
  connectionId: string,
  migrationId: string,
  body: MigrationApprovalCancelRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationApprovalStatusResponse>>;

export type ClassifyApprovalFailure = (
  failure: ApiFailure
) => MigrationRecoveryKey | "not_found";

export interface ApprovalCancelModalOptions {
  connectionId: string;
  migrationId: string;
  request: MigrationApprovalRequestResponse;
  fetch: ApprovalCancelFetcher;
  classifyFailure: ClassifyApprovalFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (status: MigrationApprovalStatusResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ApprovalCancelModalState {
  readonly snapshot: ApprovalCancelModalSnapshot;
  readonly canSubmit: boolean;
  setReason(reason: string): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

function initialPhase(request: MigrationApprovalRequestResponse): ApprovalCancelPhase {
  if (request.status !== "pending") {
    return { kind: "already_resolved", status: request.status };
  }
  return { kind: "idle" };
}

export function createApprovalCancelModalState(
  options: ApprovalCancelModalOptions
): ApprovalCancelModalState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  let snapshot = $state<ApprovalCancelModalSnapshot>({
    phase: initialPhase(options.request),
    reason: "",
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setReason(reason: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, reason };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;
    if (!snapshot.reason.trim()) return;

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;

    const body: MigrationApprovalCancelRequest = {
      idempotency_key: guard.keyForAttempt(),
      reason: snapshot.reason.trim(),
    };

    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(
        options.connectionId,
        options.migrationId,
        body,
        localController.signal
      );
      if (disposed || localController.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", status: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      handleFailure(result);
    } catch (err) {
      if (localController.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function handleFailure(failure: ApiFailure): void {
    const classified = options.classifyFailure(failure);
    if (classified === "approval_already_resolved") {
      snapshot = {
        ...snapshot,
        phase: { kind: "already_resolved", status: "resolved" },
      };
      return;
    }
    const failureType: MigrationRecoveryKey =
      classified === "not_found" ? "approval_request_not_found" : classified;
    snapshot = { ...snapshot, phase: { kind: "error", failureType, failure } };
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind === "submitting" || snapshot.phase.kind === "error") {
      snapshot = { ...snapshot, phase: initialPhase(options.request) };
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
      if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return false;
      if (!snapshot.reason.trim()) return false;
      return true;
    },
    setReason,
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
