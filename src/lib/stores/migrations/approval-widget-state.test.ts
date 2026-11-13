import { describe, it, expect, vi } from "vitest";
import type {
  ApiResult,
  MigrationApprovalCommentResponse,
  MigrationApprovalRequestResponse,
  MigrationApprovalStatusResponse,
  MigrationPaginatedList,
  TeamsWorkspaceMember,
} from "#lib/api/types.ts";
import {
  createApprovalWidgetState,
  filterEligibleReviewers,
  statusLabel,
  isTerminalStatus,
  type ApprovalWidgetFetchers,
} from "./approval-widget-state.svelte";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeStatus(
  overrides: Partial<MigrationApprovalStatusResponse> = {}
): MigrationApprovalStatusResponse {
  return {
    migration_id: "mig-1",
    approval_required: true,
    status: "pending",
    approval_request_id: "req-1",
    required_approvals: 1,
    received_approvals: 0,
    reviewers: [],
    rejection_reason: null,
    expires_at: null,
    ...overrides,
  };
}

function makeOkResult<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { status: 200 } } as ApiResult<T>;
}

function makeErrorResult(code: string, message: string): ApiResult<never> {
  return {
    ok: false,
    error: { error: message, detail: { code, message }, status: 400, code },
    meta: { status: 400 },
  } as unknown as ApiResult<never>;
}

function makeMember(overrides: Partial<TeamsWorkspaceMember> = {}): TeamsWorkspaceMember {
  return {
    user_id: "user-1",
    name: "Alice",
    role: "admin",
    joined_at: "2024-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeCommentList(
  items: MigrationApprovalCommentResponse[] = []
): MigrationPaginatedList<MigrationApprovalCommentResponse> {
  return { items, total: items.length, limit: 50, offset: 0 };
}

function makeFetchers(overrides: Partial<ApprovalWidgetFetchers> = {}): ApprovalWidgetFetchers {
  return {
    approvalStatus: vi.fn().mockResolvedValue(makeOkResult(makeStatus())),
    createApprovalRequest: vi
      .fn()
      .mockResolvedValue(makeOkResult({} as MigrationApprovalRequestResponse)),
    reviewApproval: vi.fn().mockResolvedValue(makeOkResult(makeStatus({ status: "approved" }))),
    cancelApproval: vi.fn().mockResolvedValue(makeOkResult(makeStatus({ status: "cancelled" }))),
    listApprovalComments: vi.fn().mockResolvedValue(makeOkResult(makeCommentList())),
    addApprovalComment: vi
      .fn()
      .mockResolvedValue(makeOkResult({} as MigrationApprovalCommentResponse)),
    ...overrides,
  };
}

// ─── filterEligibleReviewers ───────────────────────────────────────────────

describe("filterEligibleReviewers", () => {
  const members: TeamsWorkspaceMember[] = [
    makeMember({ user_id: "me", name: "Me", role: "admin" }),
    makeMember({ user_id: "alice", name: "Alice", role: "admin" }),
    makeMember({ user_id: "bob", name: "Bob", role: "editor" }),
    makeMember({ user_id: "viewer-1", name: "Viewer", role: "viewer" }),
  ];

  it("excludes current user when self_approval_allowed is false", () => {
    const { eligible } = filterEligibleReviewers(members, "me", false, null);
    expect(eligible.map((m) => m.user_id)).not.toContain("me");
  });

  it("includes current user when self_approval_allowed is true", () => {
    const { eligible } = filterEligibleReviewers(members, "me", true, null);
    expect(eligible.map((m) => m.user_id)).toContain("me");
  });

  it("requires admin+ for destructive risk level", () => {
    const { eligible } = filterEligibleReviewers(members, "me", false, "destructive");
    const roles = eligible.map((m) => m.role);
    expect(roles.every((r) => r === "admin" || r === "owner")).toBe(true);
    expect(eligible.map((m) => m.user_id)).toEqual(["alice"]);
  });

  it("requires admin+ for security_sensitive risk level", () => {
    const { eligible } = filterEligibleReviewers(members, "me", false, "security_sensitive");
    expect(eligible.map((m) => m.user_id)).toEqual(["alice"]);
  });

  it("requires editor+ for risky risk level", () => {
    const { eligible } = filterEligibleReviewers(members, "me", false, "risky");
    expect(eligible.map((m) => m.user_id)).toEqual(["alice", "bob"]);
  });

  it("allows all roles for safe/normal risk level", () => {
    const { eligible } = filterEligibleReviewers(members, "me", false, "safe");
    expect(eligible).toHaveLength(3);
  });

  it("allows all roles for null risk level", () => {
    const { eligible } = filterEligibleReviewers(members, "me", false, null);
    expect(eligible).toHaveLength(3);
  });

  it("returns blocker when eligible list is empty due to role requirements", () => {
    const viewerOnly = [makeMember({ user_id: "v1", role: "viewer" })];
    const { eligible, blocker } = filterEligibleReviewers(viewerOnly, "me", false, "destructive");
    expect(eligible).toHaveLength(0);
    expect(blocker).toContain("admin");
  });

  it("returns blocker when no members at all", () => {
    const { blocker } = filterEligibleReviewers([], "me", false, null);
    expect(blocker).toContain("No workspace members");
  });

  it("returns null blocker when eligible members exist", () => {
    const { blocker } = filterEligibleReviewers(members, "me", false, null);
    expect(blocker).toBeNull();
  });
});

// ─── statusLabel ───────────────────────────────────────────────────────────

describe("statusLabel", () => {
  it("maps every status to a human-readable label", () => {
    expect(statusLabel("pending")).toBe("Pending");
    expect(statusLabel("approved")).toBe("Approved");
    expect(statusLabel("rejected")).toBe("Rejected");
    expect(statusLabel("cancelled")).toBe("Cancelled");
    expect(statusLabel("expired")).toBe("Expired");
    expect(statusLabel("not_required")).toBe("Not required");
    expect(statusLabel("missing")).toBe("No request");
  });
});

// ─── isTerminalStatus ──────────────────────────────────────────────────────

describe("isTerminalStatus", () => {
  it("returns true for terminal statuses", () => {
    expect(isTerminalStatus("approved")).toBe(true);
    expect(isTerminalStatus("rejected")).toBe(true);
    expect(isTerminalStatus("cancelled")).toBe(true);
    expect(isTerminalStatus("expired")).toBe(true);
    expect(isTerminalStatus("not_required")).toBe(true);
  });

  it("returns false for non-terminal statuses", () => {
    expect(isTerminalStatus("pending")).toBe(false);
    expect(isTerminalStatus("missing")).toBe(false);
  });
});

// ─── createApprovalWidgetState ─────────────────────────────────────────────

describe("createApprovalWidgetState", () => {
  it("initializes with idle status", () => {
    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers: makeFetchers(),
    });

    expect(state.snapshot.approvalStatus.status).toBe("idle");
    expect(state.snapshot.migrationId).toBe("mig-1");

    state.dispose();
  });

  it("loadStatus fetches and delivers approval status", async () => {
    const status = makeStatus({ status: "pending" });
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadStatus();
    await flush();

    expect(state.snapshot.approvalStatus).toEqual({ status: "loaded", data: status });

    state.dispose();
  });

  it("loadStatus shows error on failure", async () => {
    const fetchers = makeFetchers({
      approvalStatus: vi
        .fn()
        .mockResolvedValue(makeErrorResult("approval_request_not_found", "Not found")),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadStatus();
    await flush();

    expect(state.snapshot.approvalStatus.status).toBe("error");

    state.dispose();
  });

  it("loadStatus calls onStatusChange on success", async () => {
    const status = makeStatus({ status: "approved" });
    const onStatusChange = vi.fn();
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
      onStatusChange,
    });

    state.loadStatus();
    await flush();

    expect(onStatusChange).toHaveBeenCalledWith(status);

    state.dispose();
  });

  it("loadStatus aborts previous in-flight request", async () => {
    const capturedSignals: AbortSignal[] = [];
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockImplementation((_c: string, _m: string, signal: AbortSignal) => {
        capturedSignals.push(signal);
        return new Promise<ApiResult<MigrationApprovalStatusResponse>>((resolve) => {
          setTimeout(() => resolve(makeOkResult(makeStatus())), 100);
        });
      }),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadStatus();
    state.loadStatus();

    expect(capturedSignals[0]?.aborted).toBe(true);
    expect(capturedSignals[1]?.aborted).toBe(false);

    state.dispose();
  });

  // ─── Status rendering for all 7 states ─────────────────────────────────

  const allStatuses = [
    "pending",
    "approved",
    "rejected",
    "cancelled",
    "expired",
    "not_required",
    "missing",
  ] as const;

  for (const statusValue of allStatuses) {
    it(`renders status: ${statusValue}`, async () => {
      const status = makeStatus({ status: statusValue });
      const fetchers = makeFetchers({
        approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
      });

      const state = createApprovalWidgetState({
        connectionId: "conn-1",
        migrationId: "mig-1",
        currentUserId: "me",
        riskLevel: null,
        fetchers,
      });

      state.loadStatus();
      await flush();

      const s = state.snapshot.approvalStatus;
      expect(s.status).toBe("loaded");
      if (s.status === "loaded") {
        expect(s.data.status).toBe(statusValue);
      }

      state.dispose();
    });
  }

  // ─── Request submission ────────────────────────────────────────────────

  it("submitRequest sends the request and refreshes status", async () => {
    const fetchers = makeFetchers();

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitRequest("need review", ["alice"]);
    expect(fetchers.createApprovalRequest).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      expect.objectContaining({
        reason: "need review",
        requested_reviewer_ids: ["alice"],
      })
    );
    expect(state.snapshot.requestSubmit.kind).toBe("success");

    state.dispose();
  });

  it("submitRequest shows error on API failure", async () => {
    const fetchers = makeFetchers({
      createApprovalRequest: vi
        .fn()
        .mockResolvedValue(makeErrorResult("reviewer_required", "At least one reviewer required")),
    });
    const onError = vi.fn();

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
      onError,
    });

    await state.submitRequest("need review", []);
    expect(state.snapshot.requestSubmit.kind).toBe("error");
    expect(onError).toHaveBeenCalled();

    state.dispose();
  });

  // ─── Review submission ─────────────────────────────────────────────────

  it("submitReview approves and updates local status", async () => {
    const approvedStatus = makeStatus({ status: "approved", received_approvals: 1 });
    const onStatusChange = vi.fn();
    const fetchers = makeFetchers({
      reviewApproval: vi.fn().mockResolvedValue(makeOkResult(approvedStatus)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
      onStatusChange,
    });

    await state.submitReview("approved");
    expect(state.snapshot.reviewSubmit.kind).toBe("success");
    if (state.snapshot.approvalStatus.status === "loaded") {
      expect(state.snapshot.approvalStatus.data.status).toBe("approved");
    }
    expect(onStatusChange).toHaveBeenCalledWith(approvedStatus);

    state.dispose();
  });

  it("submitReview rejects with comment", async () => {
    const rejected = makeStatus({ status: "rejected", rejection_reason: "needs work" });
    const fetchers = makeFetchers({
      reviewApproval: vi.fn().mockResolvedValue(makeOkResult(rejected)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitReview("rejected", "needs work");
    expect(fetchers.reviewApproval).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      expect.objectContaining({ decision: "rejected", comment: "needs work" })
    );

    state.dispose();
  });

  it("submitReview surfaces self_approval_forbidden error", async () => {
    const fetchers = makeFetchers({
      reviewApproval: vi
        .fn()
        .mockResolvedValue(
          makeErrorResult("self_approval_forbidden", "Cannot review your own request")
        ),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitReview("approved");
    expect(state.snapshot.reviewSubmit.kind).toBe("error");
    if (state.snapshot.reviewSubmit.kind === "error") {
      expect(state.snapshot.reviewSubmit.code).toBe("self_approval_forbidden");
    }

    state.dispose();
  });

  it("submitReview surfaces duplicate_reviewer_decision error", async () => {
    const fetchers = makeFetchers({
      reviewApproval: vi
        .fn()
        .mockResolvedValue(makeErrorResult("duplicate_reviewer_decision", "Already reviewed")),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitReview("approved");
    expect(state.snapshot.reviewSubmit.kind).toBe("error");
    if (state.snapshot.reviewSubmit.kind === "error") {
      expect(state.snapshot.reviewSubmit.code).toBe("duplicate_reviewer_decision");
    }

    state.dispose();
  });

  it("submitReview surfaces rejection_comment_required error", async () => {
    const fetchers = makeFetchers({
      reviewApproval: vi
        .fn()
        .mockResolvedValue(
          makeErrorResult("rejection_comment_required", "Rejection requires a comment")
        ),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitReview("rejected");
    expect(state.snapshot.reviewSubmit.kind).toBe("error");
    if (state.snapshot.reviewSubmit.kind === "error") {
      expect(state.snapshot.reviewSubmit.code).toBe("rejection_comment_required");
    }

    state.dispose();
  });

  // ─── Cancel submission ─────────────────────────────────────────────────

  it("submitCancel updates status to cancelled", async () => {
    const cancelled = makeStatus({ status: "cancelled" });
    const fetchers = makeFetchers({
      cancelApproval: vi.fn().mockResolvedValue(makeOkResult(cancelled)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitCancel("changed mind");
    expect(state.snapshot.cancelSubmit.kind).toBe("success");
    if (state.snapshot.approvalStatus.status === "loaded") {
      expect(state.snapshot.approvalStatus.data.status).toBe("cancelled");
    }

    state.dispose();
  });

  // ─── Comment submission ────────────────────────────────────────────────

  it("submitComment adds a comment and refreshes comments list", async () => {
    const fetchers = makeFetchers();

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    await state.submitComment("looks good");
    expect(fetchers.addApprovalComment).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      expect.objectContaining({ comment: "looks good" })
    );
    expect(state.snapshot.commentSubmit.kind).toBe("success");

    state.dispose();
  });

  it("loadComments fetches and stores comments", async () => {
    const comments: MigrationApprovalCommentResponse[] = [
      {
        id: "c-1",
        workspace_id: "ws-1",
        connection_id: "conn-1",
        approval_request_id: "req-1",
        migration_id: "mig-1",
        author_id: "alice",
        comment: "LGTM",
        created_at: "2024-01-01T00:00:00Z",
      },
    ];
    const fetchers = makeFetchers({
      listApprovalComments: vi.fn().mockResolvedValue(makeOkResult(makeCommentList(comments))),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadComments();
    await flush();

    expect(state.snapshot.comments.status).toBe("loaded");
    if (state.snapshot.comments.status === "loaded") {
      expect(state.snapshot.comments.data).toHaveLength(1);
      expect(state.snapshot.comments.data[0].comment).toBe("LGTM");
    }

    state.dispose();
  });

  it("loadMoreComments appends the next page using the running offset", async () => {
    const page1 = makeCommentList([
      {
        id: "c-1",
        workspace_id: "ws-1",
        connection_id: "conn-1",
        approval_request_id: "req-1",
        migration_id: "mig-1",
        author_id: "alice",
        comment: "first",
        created_at: "2024-01-01T00:00:00Z",
      },
    ]);
    page1.total = 2;
    const page2 = makeCommentList([
      {
        id: "c-2",
        workspace_id: "ws-1",
        connection_id: "conn-1",
        approval_request_id: "req-1",
        migration_id: "mig-1",
        author_id: "bob",
        comment: "second",
        created_at: "2024-01-02T00:00:00Z",
      },
    ]);
    page2.total = 2;
    page2.offset = 1;

    const listApprovalComments = vi
      .fn()
      .mockResolvedValueOnce(makeOkResult(page1))
      .mockResolvedValueOnce(makeOkResult(page2));
    const fetchers = makeFetchers({ listApprovalComments });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadComments();
    await flush();
    expect(state.snapshot.commentsTotal).toBe(2);

    state.loadMoreComments();
    await flush();

    expect(state.snapshot.comments.status).toBe("loaded");
    if (state.snapshot.comments.status === "loaded") {
      expect(state.snapshot.comments.data.map((c) => c.id)).toEqual(["c-1", "c-2"]);
    }
    expect(state.snapshot.commentsLoadingMore).toBe(false);
    expect(listApprovalComments.mock.calls[1][2]).toMatchObject({ offset: 1 });

    state.dispose();
  });

  // ─── Blocker computation ───────────────────────────────────────────────

  it("self-approval blocker: detected when user is requester and policy forbids", async () => {
    const status = makeStatus({ status: "pending", reviewers: [] });
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
      selfApprovalAllowed: false,
    });

    state.loadStatus();
    await flush();

    expect(state.blockers.selfApproval).toBe(true);

    state.dispose();
  });

  it("self-approval blocker: not active when self_approval_allowed is true", async () => {
    const status = makeStatus({ status: "pending", reviewers: [] });
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
      selfApprovalAllowed: true,
    });

    state.loadStatus();
    await flush();

    expect(state.blockers.selfApproval).toBe(false);

    state.dispose();
  });

  it("duplicate-review blocker: detected when user already reviewed", async () => {
    const status = makeStatus({
      status: "pending",
      reviewers: [
        {
          id: "d-1",
          reviewer_id: "me",
          decision: "approved",
          comment: null,
          created_at: "2024-01-01T00:00:00Z",
        },
      ],
    });
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadStatus();
    await flush();

    expect(state.blockers.duplicateReview).toBe(true);

    state.dispose();
  });

  it("duplicate-review blocker: not active when user has not reviewed", async () => {
    const status = makeStatus({ status: "pending", reviewers: [] });
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockResolvedValue(makeOkResult(status)),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadStatus();
    await flush();

    expect(state.blockers.duplicateReview).toBe(false);

    state.dispose();
  });

  it("empty-eligible-list blocker: preempts when members exist but none qualify", () => {
    const members = [makeMember({ user_id: "v1", role: "viewer" })];

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: "destructive",
      fetchers: makeFetchers(),
      members,
    });

    expect(state.blockers.emptyEligibleList).toBe(true);
    expect(state.snapshot.eligibilityBlocker).toContain("admin");
    expect(state.snapshot.eligibleReviewers).toHaveLength(0);

    state.dispose();
  });

  it("empty-eligible-list blocker: not active when eligible members exist", () => {
    const members = [makeMember({ user_id: "alice", role: "admin" })];

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: "destructive",
      fetchers: makeFetchers(),
      members,
    });

    expect(state.blockers.emptyEligibleList).toBe(false);
    expect(state.snapshot.eligibleReviewers).toHaveLength(1);

    state.dispose();
  });

  // ─── Dispose ───────────────────────────────────────────────────────────

  it("dispose aborts in-flight status load", async () => {
    let capturedSignal = null as AbortSignal | null;
    const fetchers = makeFetchers({
      approvalStatus: vi.fn().mockImplementation((_c: string, _m: string, signal: AbortSignal) => {
        capturedSignal = signal;
        return new Promise(() => {});
      }),
    });

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.loadStatus();
    await flush();
    state.dispose();

    expect(capturedSignal?.aborted).toBe(true);
  });

  it("actions after dispose are inert", async () => {
    const fetchers = makeFetchers();

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: null,
      fetchers,
    });

    state.dispose();
    state.loadStatus();
    await flush();

    expect(fetchers.approvalStatus).not.toHaveBeenCalled();
  });

  // ─── Eligible reviewers exposed on snapshot ────────────────────────────

  it("eligible reviewers computed from members and policy at construction", () => {
    const members = [
      makeMember({ user_id: "me", role: "admin" }),
      makeMember({ user_id: "alice", role: "admin" }),
      makeMember({ user_id: "bob", role: "editor" }),
    ];

    const state = createApprovalWidgetState({
      connectionId: "conn-1",
      migrationId: "mig-1",
      currentUserId: "me",
      riskLevel: "destructive",
      fetchers: makeFetchers(),
      selfApprovalAllowed: false,
      members,
    });

    expect(state.snapshot.eligibleReviewers.map((m) => m.user_id)).toEqual(["alice"]);
    expect(state.snapshot.eligibilityBlocker).toBeNull();

    state.dispose();
  });
});
