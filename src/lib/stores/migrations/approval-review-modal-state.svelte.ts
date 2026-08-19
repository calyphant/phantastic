import type {
  ApiFailure,
  ApiResult,
  MigrationApprovalDecision,
  MigrationApprovalRequestResponse,
  MigrationApprovalReviewRequest,
  MigrationApprovalStatusResponse,
} from "$lib/api/types";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Approval review modal state (surface map § 4.3 row 13).
 *
 * The modal captures one reviewer's decision (approve / reject) plus an
 * optional comment. Rejection requires a comment (§ 3 `rejection_comment_required`);
 * the state module enforces that client-side so the button is disabled before
 * the server responds.
 *
 * Pre-emptive branches — set at construction from `request.reviewers` so a
 * user who cannot review is told why the confirm button is disabled without
 * having to click first:
 *
 * - `self_review_forbidden`: the current user opened their own request and
 *   the workspace policy does not allow self-approval.
 * - `duplicate_review`: the current user already reviewed this request.
 * - `already_resolved`: the request is no longer pending (approved / rejected
 *   / cancelled / expired). Kept explicit so the copy explains why review
 *   is closed rather than just disabling the button.
 *
 * Every other classified failure falls through to a plain error phase.
 */
export type ApprovalReviewPhase =
  | { kind: "idle" }
  | { kind: "self_review_forbidden" }
  | { kind: "duplicate_review" }
  | { kind: "already_resolved"; status: string }
  | { kind: "submitting" }
  | { kind: "success"; status: MigrationApprovalStatusResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface ApprovalReviewModalSnapshot {
  phase: ApprovalReviewPhase;
  decision: MigrationApprovalDecision;
  comment: string;
}

export type ApprovalReviewFetcher = (
  connectionId: string,
  migrationId: string,
  body: MigrationApprovalReviewRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationApprovalStatusResponse>>;

export type ClassifyApprovalFailure = (
  failure: ApiFailure
) => MigrationRecoveryKey | "not_found";

export interface ApprovalReviewModalOptions {
  connectionId: string;
  migrationId: string;
  currentUserId: string;
  request: MigrationApprovalRequestResponse;
  selfApprovalAllowed?: boolean;
  fetch: ApprovalReviewFetcher;
  classifyFailure: ClassifyApprovalFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (status: MigrationApprovalStatusResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ApprovalReviewModalState {
  readonly snapshot: ApprovalReviewModalSnapshot;
  readonly canSubmit: boolean;
  setDecision(decision: MigrationApprovalDecision): void;
  setComment(comment: string): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

function initialPhase(
  request: MigrationApprovalRequestResponse,
  currentUserId: string,
  selfApprovalAllowed: boolean
): ApprovalReviewPhase {
  if (request.status !== "pending") {
    return { kind: "already_resolved", status: request.status };
  }
  const alreadyReviewed = request.reviewers.some((r) => r.reviewer_id === currentUserId);
  if (alreadyReviewed) {
    return { kind: "duplicate_review" };
  }
  if (!selfApprovalAllowed && request.created_by === currentUserId) {
    return { kind: "self_review_forbidden" };
  }
  return { kind: "idle" };
}

export function createApprovalReviewModalState(
  options: ApprovalReviewModalOptions
): ApprovalReviewModalState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const selfApprovalAllowed = options.selfApprovalAllowed ?? false;

  let snapshot = $state<ApprovalReviewModalSnapshot>({
    phase: initialPhase(options.request, options.currentUserId, selfApprovalAllowed),
    decision: "approved",
    comment: "",
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setDecision(decision: MigrationApprovalDecision): void {
    if (disposed) return;
    snapshot = { ...snapshot, decision };
  }

  function setComment(comment: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, comment };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;
    if (snapshot.decision === "rejected" && !snapshot.comment.trim()) return;

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;

    const body: MigrationApprovalReviewRequest = {
      idempotency_key: guard.keyForAttempt(),
      decision: snapshot.decision,
    };
    if (snapshot.comment.trim()) body.comment = snapshot.comment.trim();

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
    // These failure codes have explicit modal phases so the copy can explain
    // WHY the action is unavailable — a generic error banner would strand
    // the user in a state the backend already told us how to describe.
    if (classified === "self_approval_forbidden") {
      snapshot = { ...snapshot, phase: { kind: "self_review_forbidden" } };
      return;
    }
    if (classified === "duplicate_reviewer_decision") {
      snapshot = { ...snapshot, phase: { kind: "duplicate_review" } };
      return;
    }
    if (classified === "approval_already_resolved") {
      snapshot = {
        ...snapshot,
        phase: { kind: "already_resolved", status: "resolved" },
      };
      return;
    }
    const failureType: MigrationRecoveryKey =
      classified === "not_found" ? "approval_request_not_found" : classified;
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
    // Preserve success and pre-emptive phases so re-opening the modal still
    // reflects the underlying block; only clear a transient error/submitting.
    if (
      snapshot.phase.kind === "submitting" ||
      snapshot.phase.kind === "error"
    ) {
      snapshot = {
        ...snapshot,
        phase: initialPhase(options.request, options.currentUserId, selfApprovalAllowed),
      };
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
      if (snapshot.decision === "rejected" && !snapshot.comment.trim()) return false;
      return true;
    },
    setDecision,
    setComment,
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
