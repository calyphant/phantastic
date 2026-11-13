import type {
  ApiFailure,
  ApiResult,
  MigrationApprovalPolicyRiskLevel,
  MigrationApprovalRequest,
  MigrationApprovalRequestResponse,
  TeamsWorkspaceMember,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { filterEligibleReviewers } from "./approval-widget-state.svelte";

/**
 * Approval request modal state (surface map § 4.3 row 12).
 *
 * The modal opens with an eligible-reviewer list resolved per § 4.7.6, a
 * required reason field, and optional expiry / backup metadata. Submit sends
 * `createApprovalRequest` with the idempotency key from the shared guard.
 *
 * Error routing:
 * - `reviewer_required`: focus the reviewer selector (mirrors the § 3 row);
 *   also pre-empted client-side by the eligibility blocker.
 * - `approval_not_required`: informational — the request is already covered
 *   by policy, so the modal shows a success-adjacent notice and closes.
 * - Every other classified failure falls through to a plain error phase.
 */
export type ApprovalRequestPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; request: MigrationApprovalRequestResponse }
  | { kind: "not_required" }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface ApprovalRequestModalSnapshot {
  phase: ApprovalRequestPhase;
  reason: string;
  reviewerIds: string[];
  expiresAt: string | null;
  backupId: string | null;
  /**
   * Filtered members list per § 4.7.6. The modal renders eligible reviewers
   * only — ineligible ones are hidden, not disabled.
   */
  eligibleReviewers: readonly TeamsWorkspaceMember[];
  /** Non-null when the eligible list is empty for a policy-enforced reason. */
  eligibilityBlocker: string | null;
}

export type ApprovalRequestFetcher = (
  connectionId: string,
  migrationId: string,
  body: MigrationApprovalRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationApprovalRequestResponse>>;

export type ClassifyApprovalFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface ApprovalRequestModalOptions {
  connectionId: string;
  migrationId: string;
  currentUserId: string;
  riskLevel: MigrationApprovalPolicyRiskLevel | null;
  members: readonly TeamsWorkspaceMember[];
  selfApprovalAllowed?: boolean;
  fetch: ApprovalRequestFetcher;
  classifyFailure: ClassifyApprovalFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (request: MigrationApprovalRequestResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ApprovalRequestModalState {
  readonly snapshot: ApprovalRequestModalSnapshot;
  readonly canSubmit: boolean;
  setReason(reason: string): void;
  toggleReviewer(userId: string): void;
  setReviewerIds(ids: string[]): void;
  setExpiresAt(iso: string | null): void;
  setBackupId(id: string | null): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createApprovalRequestModalState(
  options: ApprovalRequestModalOptions
): ApprovalRequestModalState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const selfApprovalAllowed = options.selfApprovalAllowed ?? false;

  const { eligible, blocker } = filterEligibleReviewers(
    options.members,
    options.currentUserId,
    selfApprovalAllowed,
    options.riskLevel
  );

  let snapshot = $state<ApprovalRequestModalSnapshot>({
    phase: { kind: "idle" },
    reason: "",
    reviewerIds: [],
    expiresAt: null,
    backupId: null,
    eligibleReviewers: eligible,
    eligibilityBlocker: blocker,
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setReason(reason: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, reason };
  }

  function toggleReviewer(userId: string): void {
    if (disposed) return;
    const included = snapshot.reviewerIds.includes(userId);
    snapshot = {
      ...snapshot,
      reviewerIds: included
        ? snapshot.reviewerIds.filter((id) => id !== userId)
        : [...snapshot.reviewerIds, userId],
    };
  }

  function setReviewerIds(ids: string[]): void {
    if (disposed) return;
    snapshot = { ...snapshot, reviewerIds: [...ids] };
  }

  function setExpiresAt(iso: string | null): void {
    if (disposed) return;
    snapshot = { ...snapshot, expiresAt: iso };
  }

  function setBackupId(id: string | null): void {
    if (disposed) return;
    snapshot = { ...snapshot, backupId: id };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;
    if (!snapshot.reason.trim()) return;
    // `requested_reviewer_ids` is optional per the API doc: an empty list
    // means "notify all eligible reviewers" rather than blocking submission.

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;

    const body: MigrationApprovalRequest = {
      idempotency_key: guard.keyForAttempt(),
      reason: snapshot.reason.trim(),
      requested_reviewer_ids: [...snapshot.reviewerIds],
    };
    if (snapshot.expiresAt) body.expires_at = snapshot.expiresAt;
    if (snapshot.backupId) body.backup_id = snapshot.backupId;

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
        snapshot = { ...snapshot, phase: { kind: "success", request: result.data } };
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
    if (classified === "approval_not_required") {
      snapshot = { ...snapshot, phase: { kind: "not_required" } };
      return;
    }
    const failureType: MigrationRecoveryKey =
      classified === "not_found" ? "migration_not_found" : classified;
    snapshot = {
      ...snapshot,
      phase: { kind: "error", failureType, failure },
    };
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind !== "success") {
      snapshot = { ...snapshot, phase: { kind: "idle" } };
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
      if (snapshot.phase.kind === "submitting" || snapshot.phase.kind === "success") return false;
      if (snapshot.eligibilityBlocker) return false;
      if (!snapshot.reason.trim()) return false;
      return true;
    },
    setReason,
    toggleReviewer,
    setReviewerIds,
    setExpiresAt,
    setBackupId,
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
