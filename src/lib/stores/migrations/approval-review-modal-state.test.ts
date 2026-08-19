import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationApprovalRequestResponse,
  MigrationApprovalStatusResponse,
  MigrationReviewerDecision,
} from "$lib/api/types";
import { createApprovalReviewModalState } from "./approval-review-modal-state.svelte";
import type { MigrationRecoveryKey } from "./failure-recovery";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, code: string, message = `mock ${code}`): ApiFailure {
  return {
    ok: false,
    error: { error: code, detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makeReviewer(overrides: Partial<MigrationReviewerDecision> = {}): MigrationReviewerDecision {
  return {
    id: "d-1",
    reviewer_id: "u-1",
    decision: "approved",
    comment: null,
    created_at: "2024-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeRequest(
  overrides: Partial<MigrationApprovalRequestResponse> = {}
): MigrationApprovalRequestResponse {
  return {
    id: "req-1",
    workspace_id: "ws-1",
    connection_id: "conn-1",
    migration_id: "mig-1",
    status: "pending",
    risk_level: "normal",
    reason: "r",
    required_approvals: 1,
    received_approvals: 0,
    created_by: "other-user",
    backup_id: null,
    expires_at: null,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    reviewers: [],
    ...overrides,
  };
}

function makeStatus(
  overrides: Partial<MigrationApprovalStatusResponse> = {}
): MigrationApprovalStatusResponse {
  return {
    migration_id: "mig-1",
    approval_required: true,
    status: "approved",
    approval_request_id: "req-1",
    required_approvals: 1,
    received_approvals: 1,
    reviewers: [],
    rejection_reason: null,
    expires_at: null,
    ...overrides,
  };
}

const classify = (f: ApiFailure): MigrationRecoveryKey | "not_found" => {
  const code = (f.error.detail && typeof f.error.detail === "object" && "code" in f.error.detail)
    ? ((f.error.detail as { code?: string }).code ?? f.error.error)
    : f.error.error;
  return code as MigrationRecoveryKey | "not_found";
};

describe("createApprovalReviewModalState — pre-emptive phases", () => {
  it("self_review_forbidden when requester is current user and self-approval off", () => {
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest({ created_by: "me" }),
      selfApprovalAllowed: false,
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.snapshot.phase.kind).toBe("self_review_forbidden");
    state.dispose();
  });

  it("stays idle when self-approval is allowed", () => {
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest({ created_by: "me" }),
      selfApprovalAllowed: true,
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });

  it("duplicate_review when user already reviewed", () => {
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest({ reviewers: [makeReviewer({ reviewer_id: "me" })] }),
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.snapshot.phase.kind).toBe("duplicate_review");
    state.dispose();
  });

  it("already_resolved when request is not pending", () => {
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest({ status: "approved" }),
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.snapshot.phase.kind).toBe("already_resolved");
    state.dispose();
  });
});

describe("createApprovalReviewModalState — submit", () => {
  it("approves and reports success", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(makeStatus()));
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    await state.submit();
    await flush();
    expect(fetchFn).toHaveBeenCalledWith(
      "c",
      "m",
      expect.objectContaining({ decision: "approved" }),
      expect.anything()
    );
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("rejects requires a comment", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(makeStatus({ status: "rejected" })));
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    state.setDecision("rejected");
    expect(state.canSubmit).toBe(false);
    state.setComment("needs work");
    expect(state.canSubmit).toBe(true);
    await state.submit();
    await flush();
    expect(fetchFn).toHaveBeenCalledWith(
      "c",
      "m",
      expect.objectContaining({ decision: "rejected", comment: "needs work" }),
      expect.anything()
    );
    state.dispose();
  });

  it("maps self_approval_forbidden into the pre-emptive phase", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(failure(403, "self_approval_forbidden", "Forbidden"));
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    await state.submit();
    await flush();
    expect(state.snapshot.phase.kind).toBe("self_review_forbidden");
    state.dispose();
  });

  it("maps duplicate_reviewer_decision into the pre-emptive phase", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(failure(409, "duplicate_reviewer_decision", "Dup"));
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    await state.submit();
    await flush();
    expect(state.snapshot.phase.kind).toBe("duplicate_review");
    state.dispose();
  });

  it("maps approval_already_resolved into already_resolved", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(failure(409, "approval_already_resolved", "Done"));
    const state = createApprovalReviewModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    await state.submit();
    await flush();
    expect(state.snapshot.phase.kind).toBe("already_resolved");
    state.dispose();
  });
});
