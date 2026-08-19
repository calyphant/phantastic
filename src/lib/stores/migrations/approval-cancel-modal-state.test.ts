import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationApprovalRequestResponse,
  MigrationApprovalStatusResponse,
} from "$lib/api/types";
import { createApprovalCancelModalState } from "./approval-cancel-modal-state.svelte";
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
    created_by: "u",
    backup_id: null,
    expires_at: null,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    reviewers: [],
    ...overrides,
  };
}

function makeStatus(): MigrationApprovalStatusResponse {
  return {
    migration_id: "mig-1",
    approval_required: true,
    status: "cancelled",
    approval_request_id: "req-1",
    required_approvals: 1,
    received_approvals: 0,
    reviewers: [],
    rejection_reason: null,
    expires_at: null,
  };
}

const classify = (f: ApiFailure): MigrationRecoveryKey | "not_found" => {
  const code = (f.error.detail && typeof f.error.detail === "object" && "code" in f.error.detail)
    ? ((f.error.detail as { code?: string }).code ?? f.error.error)
    : f.error.error;
  return code as MigrationRecoveryKey | "not_found";
};

describe("createApprovalCancelModalState", () => {
  it("opens in already_resolved when request is not pending", () => {
    const state = createApprovalCancelModalState({
      connectionId: "c",
      migrationId: "m",
      request: makeRequest({ status: "approved" }),
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.snapshot.phase.kind).toBe("already_resolved");
    state.dispose();
  });

  it("requires a reason before submit is enabled", () => {
    const state = createApprovalCancelModalState({
      connectionId: "c",
      migrationId: "m",
      request: makeRequest(),
      fetch: vi.fn(),
      classifyFailure: classify,
    });
    expect(state.canSubmit).toBe(false);
    state.setReason("changed mind");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("submits with the reason and reports success", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(makeStatus()));
    const state = createApprovalCancelModalState({
      connectionId: "c",
      migrationId: "m",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    state.setReason("no longer needed");
    await state.submit();
    await flush();
    expect(fetchFn).toHaveBeenCalledWith(
      "c",
      "m",
      expect.objectContaining({ reason: "no longer needed" }),
      expect.anything()
    );
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("maps approval_already_resolved into already_resolved", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(failure(409, "approval_already_resolved", "Done"));
    const state = createApprovalCancelModalState({
      connectionId: "c",
      migrationId: "m",
      request: makeRequest(),
      fetch: fetchFn,
      classifyFailure: classify,
    });
    state.setReason("go away");
    await state.submit();
    await flush();
    expect(state.snapshot.phase.kind).toBe("already_resolved");
    state.dispose();
  });
});
