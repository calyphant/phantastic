import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationApprovalRequestResponse,
  TeamsWorkspaceMember,
} from "#lib/api/types.ts";
import { createApprovalRequestModalState } from "./approval-request-modal-state.svelte";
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

function makeMember(overrides: Partial<TeamsWorkspaceMember> = {}): TeamsWorkspaceMember {
  return {
    user_id: "u-1",
    name: "Alice",
    role: "admin",
    joined_at: "2024-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeRequestResp(overrides: Partial<MigrationApprovalRequestResponse> = {}) {
  return {
    id: "req-1",
    workspace_id: "ws-1",
    connection_id: "conn-1",
    migration_id: "mig-1",
    status: "pending" as const,
    risk_level: "normal" as const,
    reason: "r",
    required_approvals: 1,
    received_approvals: 0,
    created_by: "u-2",
    backup_id: null,
    expires_at: null,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    reviewers: [],
    ...overrides,
  };
}

const classify = (f: ApiFailure): MigrationRecoveryKey | "not_found" => {
  const code =
    f.error.detail && typeof f.error.detail === "object" && "code" in f.error.detail
      ? ((f.error.detail as { code?: string }).code ?? f.error.error)
      : f.error.error;
  return code as MigrationRecoveryKey | "not_found";
};

describe("createApprovalRequestModalState — eligibility", () => {
  it("filters eligible reviewers per § 4.7.6", () => {
    const members = [
      makeMember({ user_id: "me", role: "admin" }),
      makeMember({ user_id: "alice", role: "admin" }),
      makeMember({ user_id: "bob", role: "editor" }),
    ];
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: "destructive",
      members,
      selfApprovalAllowed: false,
      fetch: vi.fn(),
      classifyFailure: classify,
    });

    expect(state.snapshot.eligibleReviewers.map((m) => m.user_id)).toEqual(["alice"]);
    expect(state.snapshot.eligibilityBlocker).toBeNull();
    state.dispose();
  });

  it("surfaces the empty-eligible-list blocker and disables submit", () => {
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: "destructive",
      members: [makeMember({ user_id: "v", role: "viewer" })],
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.snapshot.eligibilityBlocker).toContain("admin");
    state.setReason("please");
    state.toggleReviewer("v");
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });
});

describe("createApprovalRequestModalState — submit", () => {
  it("submits with a reason and reviewers", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(makeRequestResp()));
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: null,
      members: [makeMember({ user_id: "alice", role: "admin" })],
      fetch: fetchFn,
      classifyFailure: classify,
    });

    state.setReason("please review");
    state.toggleReviewer("alice");
    expect(state.canSubmit).toBe(true);

    await state.submit();
    await flush();

    expect(fetchFn).toHaveBeenCalledWith(
      "c",
      "m",
      expect.objectContaining({
        reason: "please review",
        requested_reviewer_ids: ["alice"],
      }),
      expect.anything()
    );
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("disables submit until a reason is set, but never requires a reviewer", () => {
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: null,
      members: [makeMember({ user_id: "alice", role: "admin" })],
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.canSubmit).toBe(false);
    state.setReason("hi");
    // `requested_reviewer_ids` is optional per the API doc — an empty
    // selection means "notify all eligible reviewers", not a blocker.
    expect(state.canSubmit).toBe(true);
    state.toggleReviewer("alice");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("submits with a reason and no reviewers selected (broadcast to all eligible)", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(makeRequestResp()));
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: null,
      members: [makeMember({ user_id: "alice", role: "admin" })],
      fetch: fetchFn,
      classifyFailure: classify,
    });

    state.setReason("please review");
    expect(state.canSubmit).toBe(true);

    await state.submit();
    await flush();

    expect(fetchFn).toHaveBeenCalledWith(
      "c",
      "m",
      expect.objectContaining({
        reason: "please review",
        requested_reviewer_ids: [],
      }),
      expect.anything()
    );
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("routes reviewer_required into an error phase", async () => {
    const fetchFn = vi.fn().mockResolvedValue(failure(400, "reviewer_required", "Need a reviewer"));
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: null,
      members: [makeMember({ user_id: "alice", role: "admin" })],
      fetch: fetchFn,
      classifyFailure: classify,
    });
    state.setReason("r");
    state.toggleReviewer("alice");
    await state.submit();
    await flush();
    expect(state.snapshot.phase.kind).toBe("error");
    if (state.snapshot.phase.kind === "error") {
      expect(state.snapshot.phase.failureType).toBe("reviewer_required");
    }
    state.dispose();
  });

  it("routes approval_not_required into the not_required phase", async () => {
    const fetchFn = vi.fn().mockResolvedValue(failure(409, "approval_not_required", "Not needed"));
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: null,
      members: [makeMember({ user_id: "alice", role: "admin" })],
      fetch: fetchFn,
      classifyFailure: classify,
    });
    state.setReason("r");
    state.toggleReviewer("alice");
    await state.submit();
    await flush();
    expect(state.snapshot.phase.kind).toBe("not_required");
    state.dispose();
  });

  it("cancel from an error phase returns to idle", async () => {
    const fetchFn = vi.fn().mockResolvedValue(failure(500, "unknown", "Boom"));
    const state = createApprovalRequestModalState({
      connectionId: "c",
      migrationId: "m",
      currentUserId: "me",
      riskLevel: null,
      members: [makeMember({ user_id: "alice", role: "admin" })],
      fetch: fetchFn,
      classifyFailure: classify,
    });
    state.setReason("r");
    state.toggleReviewer("alice");
    await state.submit();
    state.cancel();
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });
});
