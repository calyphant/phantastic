import type {
  ApiResult,
  ListApprovalCommentsParams,
  MigrationApprovalCancelRequest,
  MigrationApprovalCommentRequest,
  MigrationApprovalCommentResponse,
  MigrationApprovalPolicyRiskLevel,
  MigrationApprovalRequest,
  MigrationApprovalRequestResponse,
  MigrationApprovalReviewRequest,
  MigrationApprovalStatus,
  MigrationApprovalStatusResponse,
  MigrationPaginatedList,
  TeamsWorkspaceMember,
  TeamsWorkspaceRole,
} from "#lib/api/types.ts";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

export type ApprovalLoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; message: string; code?: string };

export type ApprovalSubmitPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success" }
  | { kind: "error"; message: string; code?: string };

export interface ApprovalWidgetFetchers {
  approvalStatus: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationApprovalStatusResponse>>;
  createApprovalRequest: (
    connectionId: string,
    migrationId: string,
    body: MigrationApprovalRequest
  ) => Promise<ApiResult<MigrationApprovalRequestResponse>>;
  reviewApproval: (
    connectionId: string,
    migrationId: string,
    body: MigrationApprovalReviewRequest
  ) => Promise<ApiResult<MigrationApprovalStatusResponse>>;
  cancelApproval: (
    connectionId: string,
    migrationId: string,
    body: MigrationApprovalCancelRequest
  ) => Promise<ApiResult<MigrationApprovalStatusResponse>>;
  listApprovalComments: (
    connectionId: string,
    migrationId: string,
    params: ListApprovalCommentsParams
  ) => Promise<ApiResult<MigrationPaginatedList<MigrationApprovalCommentResponse>>>;
  addApprovalComment: (
    connectionId: string,
    migrationId: string,
    body: MigrationApprovalCommentRequest
  ) => Promise<ApiResult<MigrationApprovalCommentResponse>>;
}

export interface ApprovalWidgetOptions {
  connectionId: string;
  migrationId: string;
  currentUserId: string;
  riskLevel: MigrationApprovalPolicyRiskLevel | null;
  fetchers: ApprovalWidgetFetchers;
  selfApprovalAllowed?: boolean;
  reviewRequiredRiskLevels?: readonly MigrationApprovalPolicyRiskLevel[];
  members?: readonly TeamsWorkspaceMember[];
  guard?: MigrationIdempotentSubmitGuard;
  onStatusChange?: (status: MigrationApprovalStatusResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ApprovalWidgetSnapshot {
  migrationId: string;
  approvalStatus: ApprovalLoadStatus<MigrationApprovalStatusResponse>;
  comments: ApprovalLoadStatus<MigrationApprovalCommentResponse[]>;
  /** Total comment count from the last page fetched. Null until a page loads. */
  commentsTotal: number | null;
  /** True while a "load more" page fetch is in flight. */
  commentsLoadingMore: boolean;
  requestSubmit: ApprovalSubmitPhase;
  reviewSubmit: ApprovalSubmitPhase;
  cancelSubmit: ApprovalSubmitPhase;
  commentSubmit: ApprovalSubmitPhase;
  eligibleReviewers: readonly TeamsWorkspaceMember[];
  /** Pre-emption: why the reviewer list is empty, if it is. */
  eligibilityBlocker: string | null;
}

export interface ApprovalWidgetState {
  readonly snapshot: ApprovalWidgetSnapshot;
  loadStatus(): void;
  loadComments(): void;
  /** Fetch the next page of comments and append them. */
  loadMoreComments(): void;
  submitRequest(
    reason: string,
    reviewerIds: string[],
    expiresAt?: string | null,
    backupId?: string | null
  ): Promise<void>;
  submitReview(decision: "approved" | "rejected", comment?: string): Promise<void>;
  submitCancel(reason: string): Promise<void>;
  submitComment(comment: string): Promise<void>;
  readonly blockers: ApprovalBlockers;
  dispose(): void;
}

export interface ApprovalBlockers {
  selfApproval: boolean;
  duplicateReview: boolean;
  rejectionCommentRequired: boolean;
  emptyEligibleList: boolean;
}

// Role hierarchy for reviewer eligibility filtering.
const ROLE_RANK: Record<TeamsWorkspaceRole, number> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  owner: 3,
};

/**
 * § 4.7.6: Filter workspace members to eligible reviewers.
 *
 * Ineligible members are hidden, not disabled. Empty list triggers the
 * REVIEWER_REQUIRED blocker pre-empted client-side.
 */
export function filterEligibleReviewers(
  members: readonly TeamsWorkspaceMember[],
  currentUserId: string,
  selfApprovalAllowed: boolean,
  riskLevel: MigrationApprovalPolicyRiskLevel | null
): { eligible: TeamsWorkspaceMember[]; blocker: string | null } {
  const minRole = requiredRoleForRisk(riskLevel);
  const eligible = members.filter((m) => {
    if (!selfApprovalAllowed && m.user_id === currentUserId) return false;
    return ROLE_RANK[m.role] >= ROLE_RANK[minRole];
  });

  let blocker: string | null = null;
  if (eligible.length === 0 && members.length > 0) {
    blocker = `No eligible reviewers — requires ${minRole} role or higher`;
  } else if (members.length === 0) {
    blocker = "No workspace members available";
  }

  return { eligible, blocker };
}

function requiredRoleForRisk(
  riskLevel: MigrationApprovalPolicyRiskLevel | null
): TeamsWorkspaceRole {
  switch (riskLevel) {
    case "destructive":
    case "security_sensitive":
      return "admin";
    case "risky":
      return "editor";
    default:
      return "viewer";
  }
}

function extractErrorMessage(result: {
  ok: false;
  error: { error: string; detail: unknown; code?: string };
}): { message: string; code?: string } {
  const code = result.error.code;
  const detail = result.error.detail;
  if (typeof detail === "string") return { message: detail, code };
  if (detail && typeof detail === "object" && "code" in detail) {
    const d = detail as { code?: string; message?: string };
    return { message: d.message ?? result.error.error, code: d.code ?? code };
  }
  return { message: result.error.error, code };
}

const COMMENTS_PAGE_SIZE = 50;

export function createApprovalWidgetState(options: ApprovalWidgetOptions): ApprovalWidgetState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const selfApprovalAllowed = options.selfApprovalAllowed ?? false;
  const members = options.members ?? [];
  const riskLevel = options.riskLevel;

  const { eligible, blocker } = filterEligibleReviewers(
    members,
    options.currentUserId,
    selfApprovalAllowed,
    riskLevel
  );

  let snapshot = $state<ApprovalWidgetSnapshot>({
    migrationId: options.migrationId,
    approvalStatus: { status: "idle" },
    comments: { status: "idle" },
    commentsTotal: null,
    commentsLoadingMore: false,
    requestSubmit: { kind: "idle" },
    reviewSubmit: { kind: "idle" },
    cancelSubmit: { kind: "idle" },
    commentSubmit: { kind: "idle" },
    eligibleReviewers: eligible,
    eligibilityBlocker: blocker,
  });

  let disposed = false;
  let statusController: AbortController | null = null;

  function loadStatus(): void {
    if (disposed) return;
    statusController?.abort();
    const ctrl = new AbortController();
    statusController = ctrl;

    snapshot = { ...snapshot, approvalStatus: { status: "loading" } };

    void (async () => {
      const result = await options.fetchers.approvalStatus(
        options.connectionId,
        options.migrationId,
        ctrl.signal
      );
      if (ctrl.signal.aborted || disposed) return;
      if (result.ok) {
        snapshot = { ...snapshot, approvalStatus: { status: "loaded", data: result.data } };
        options.onStatusChange?.(result.data);
      } else {
        const err = extractErrorMessage(result);
        snapshot = { ...snapshot, approvalStatus: { status: "error", ...err } };
      }
    })();
  }

  function loadComments(): void {
    if (disposed) return;
    snapshot = {
      ...snapshot,
      comments: { status: "loading" },
      commentsTotal: null,
      commentsLoadingMore: false,
    };

    void (async () => {
      const result = await options.fetchers.listApprovalComments(
        options.connectionId,
        options.migrationId,
        { limit: COMMENTS_PAGE_SIZE, offset: 0 }
      );
      if (disposed) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          comments: { status: "loaded", data: result.data.items },
          commentsTotal: result.data.total,
        };
      } else {
        const err = extractErrorMessage(result);
        snapshot = { ...snapshot, comments: { status: "error", ...err } };
      }
    })();
  }

  function loadMoreComments(): void {
    if (disposed) return;
    if (snapshot.comments.status !== "loaded") return;
    if (snapshot.commentsLoadingMore) return;
    if (snapshot.commentsTotal === null || snapshot.comments.data.length >= snapshot.commentsTotal) {
      return;
    }

    const offset = snapshot.comments.data.length;
    snapshot = { ...snapshot, commentsLoadingMore: true };

    void (async () => {
      const result = await options.fetchers.listApprovalComments(
        options.connectionId,
        options.migrationId,
        { limit: COMMENTS_PAGE_SIZE, offset }
      );
      if (disposed) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          comments:
            snapshot.comments.status === "loaded"
              ? { status: "loaded", data: [...snapshot.comments.data, ...result.data.items] }
              : snapshot.comments,
          commentsTotal: result.data.total,
          commentsLoadingMore: false,
        };
      } else {
        snapshot = { ...snapshot, commentsLoadingMore: false };
        options.onError?.(result.error);
      }
    })();
  }

  async function submitRequest(
    reason: string,
    reviewerIds: string[],
    expiresAt?: string | null,
    backupId?: string | null
  ): Promise<void> {
    if (disposed) return;
    snapshot = { ...snapshot, requestSubmit: { kind: "submitting" } };

    const body: MigrationApprovalRequest = {
      idempotency_key: guard.keyForAttempt(),
      reason,
      requested_reviewer_ids: reviewerIds,
    };
    if (expiresAt !== undefined) body.expires_at = expiresAt;
    if (backupId !== undefined) body.backup_id = backupId;

    const result = await options.fetchers.createApprovalRequest(
      options.connectionId,
      options.migrationId,
      body
    );

    if (disposed) return;

    if (result.ok) {
      guard.clear();
      snapshot = { ...snapshot, requestSubmit: { kind: "success" } };
      loadStatus();
    } else {
      const err = extractErrorMessage(result);
      snapshot = { ...snapshot, requestSubmit: { kind: "error", ...err } };
      options.onError?.(result.error);
    }
  }

  async function submitReview(decision: "approved" | "rejected", comment?: string): Promise<void> {
    if (disposed) return;

    snapshot = { ...snapshot, reviewSubmit: { kind: "submitting" } };

    const body: MigrationApprovalReviewRequest = {
      idempotency_key: guard.keyForAttempt(),
      decision,
    };
    if (comment !== undefined) body.comment = comment;

    const result = await options.fetchers.reviewApproval(
      options.connectionId,
      options.migrationId,
      body
    );

    if (disposed) return;

    if (result.ok) {
      guard.clear();
      snapshot = {
        ...snapshot,
        reviewSubmit: { kind: "success" },
        approvalStatus: { status: "loaded", data: result.data },
      };
      options.onStatusChange?.(result.data);
    } else {
      const err = extractErrorMessage(result);
      snapshot = { ...snapshot, reviewSubmit: { kind: "error", ...err } };
      options.onError?.(result.error);
    }
  }

  async function submitCancel(reason: string): Promise<void> {
    if (disposed) return;

    snapshot = { ...snapshot, cancelSubmit: { kind: "submitting" } };

    const body: MigrationApprovalCancelRequest = {
      idempotency_key: guard.keyForAttempt(),
      reason,
    };

    const result = await options.fetchers.cancelApproval(
      options.connectionId,
      options.migrationId,
      body
    );

    if (disposed) return;

    if (result.ok) {
      guard.clear();
      snapshot = {
        ...snapshot,
        cancelSubmit: { kind: "success" },
        approvalStatus: { status: "loaded", data: result.data },
      };
      options.onStatusChange?.(result.data);
    } else {
      const err = extractErrorMessage(result);
      snapshot = { ...snapshot, cancelSubmit: { kind: "error", ...err } };
      options.onError?.(result.error);
    }
  }

  async function submitComment(comment: string): Promise<void> {
    if (disposed) return;

    snapshot = { ...snapshot, commentSubmit: { kind: "submitting" } };

    const body: MigrationApprovalCommentRequest = {
      idempotency_key: guard.keyForAttempt(),
      comment,
    };

    const result = await options.fetchers.addApprovalComment(
      options.connectionId,
      options.migrationId,
      body
    );

    if (disposed) return;

    if (result.ok) {
      guard.clear();
      snapshot = { ...snapshot, commentSubmit: { kind: "success" } };
      loadComments();
    } else {
      const err = extractErrorMessage(result);
      snapshot = { ...snapshot, commentSubmit: { kind: "error", ...err } };
      options.onError?.(result.error);
    }
  }

  function computeBlockers(): ApprovalBlockers {
    const status = snapshot.approvalStatus;
    const statusData = status.status === "loaded" ? status.data : null;

    const selfApproval =
      !selfApprovalAllowed &&
      !!statusData &&
      statusData.status === "pending" &&
      statusData.reviewers.length === 0;

    const duplicateReview =
      !!statusData &&
      statusData.status === "pending" &&
      statusData.reviewers.some((r) => r.reviewer_id === options.currentUserId);

    return {
      selfApproval: selfApproval && !!statusData,
      duplicateReview,
      rejectionCommentRequired: false,
      emptyEligibleList: eligible.length === 0 && members.length > 0,
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    statusController?.abort();
    statusController = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    loadStatus,
    loadComments,
    loadMoreComments,
    submitRequest,
    submitReview,
    submitCancel,
    submitComment,
    get blockers() {
      return computeBlockers();
    },
    dispose,
  };
}

export function statusLabel(status: MigrationApprovalStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
    case "not_required":
      return "Not required";
    case "missing":
      return "No request";
    default:
      return status;
  }
}

export function isTerminalStatus(status: MigrationApprovalStatus): boolean {
  return (
    status === "approved" ||
    status === "rejected" ||
    status === "cancelled" ||
    status === "expired" ||
    status === "not_required"
  );
}
