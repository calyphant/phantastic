import { describe, it, expect } from "vitest";
import type { ApiFailure } from "#lib/api/types.ts";
import {
  APPLY_BLOCKER_FAILURE_TYPES,
  NAMED_APPLY_BLOCKER_BRANCHES,
  selectApplyBlockerBranch,
  type ApplyBlockerContext,
} from "./apply-blocker-panel-branches";
import type { MigrationRecoveryKey } from "./failure-recovery";

function failure(
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
  requestId = "req-blocker-1"
): ApiFailure {
  return {
    ok: false,
    error: {
      error: "domain_error",
      detail: { code, message: `mock ${code}`, ...extra },
      status,
      request_id: requestId,
    },
    meta: {
      status,
      headers: new Headers(),
      contentType: "application/json",
    },
  };
}

function ctx(overrides: Partial<ApplyBlockerContext>): ApplyBlockerContext {
  return {
    failureType: "unknown",
    ...overrides,
  };
}

describe("selectApplyBlockerBranch", () => {
  it("routes apply_lock_contention to its named branch and enables polling", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "apply_lock_contention",
        failure: failure(409, "apply_lock_contention"),
        applyLeaseState: { holder_id: "u1", operation: "apply" },
      })
    );
    expect(branch.id).toBe("apply_lock_contention");
    expect(branch.submitBlocked).toBe(true);
    expect(branch.pollsApplyStatus).toBe(true);
    expect(branch.resubmitFields).toEqual([]);
    expect(branch.descriptor.uiElement).toMatch(/lock banner/i);
  });

  it("routes insufficient_privileges with missing_privileges lifted from detail", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "insufficient_privileges",
        failure: failure(403, "insufficient_privileges", {
          missing_privileges: ["CREATE", "REFERENCES"],
        }),
      })
    );
    expect(branch.id).toBe("insufficient_privileges");
    expect(branch.detail.missingPrivileges).toEqual(["CREATE", "REFERENCES"]);
    expect(branch.submitBlocked).toBe(true);
  });

  it("confirmation_required requests confirmed + confirm_token resubmit fields", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "confirmation_required",
        failure: failure(409, "confirmation_required"),
        requiresConfirmation: true,
      })
    );
    expect(branch.id).toBe("confirmation_required");
    expect(branch.resubmitFields).toEqual(["confirmed", "confirm_token"]);
  });

  it("backup_required requests backup_id resubmit and reads message", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "backup_required",
        failure: failure(409, "backup_required", {
          message: "Pick a backup before applying.",
        }),
        environmentRequiresBackup: true,
      })
    );
    expect(branch.id).toBe("backup_required");
    expect(branch.resubmitFields).toEqual(["backup_id"]);
    expect(branch.detail.message).toBe("Pick a backup before applying.");
  });

  it("expired_approval_request wins on a matching failure type", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "expired_approval_request",
        failure: failure(409, "expired_approval_request", {
          meta: { approval_request_id: "ar-42", approval_expires_at: "2026-08-01T00:00:00Z" },
        }),
      })
    );
    expect(branch.id).toBe("expired_approval_request");
    expect(branch.detail.approvalRequestId).toBe("ar-42");
    expect(branch.detail.approvalExpiresAt).toBe("2026-08-01T00:00:00Z");
  });

  it("expired_approval_request wins on stale approvalStatus context even when the classifier gave a non-blocker code", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "unknown",
        approvalStatus: "expired",
        failure: failure(500, "unknown"),
      })
    );
    expect(branch.id).toBe("expired_approval_request");
  });

  it("outside_apply_window deep-links for admins and stays a plain notice otherwise", () => {
    const adminBranch = selectApplyBlockerBranch(
      ctx({
        failureType: "outside_apply_window",
        failure: failure(409, "outside_apply_window", {
          meta: { next_apply_window: "2026-08-20T02:00:00Z", apply_window_timezone: "UTC" },
        }),
        viewerIsAdmin: true,
      })
    );
    expect(adminBranch.id).toBe("outside_apply_window");
    expect(adminBranch.offersGovernanceDeepLink).toBe(true);
    expect(adminBranch.detail.nextApplyWindow).toBe("2026-08-20T02:00:00Z");
    expect(adminBranch.detail.applyWindowTimezone).toBe("UTC");

    const nonAdmin = selectApplyBlockerBranch(
      ctx({
        failureType: "outside_apply_window",
        failure: failure(409, "outside_apply_window"),
        viewerIsAdmin: false,
      })
    );
    expect(nonAdmin.offersGovernanceDeepLink).toBe(false);
  });

  it("unresolved_conflicts lifts the conflicts array from the detail meta", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "unresolved_conflicts",
        failure: failure(409, "unresolved_conflicts", {
          meta: {
            conflicts: [
              {
                migration_id: "m1",
                migration_version: "20260101_01",
                migration_label: "add col",
                code: "shadow_conflict",
                severity: "hard",
                message: "shadows m0",
              },
            ],
          },
        }),
      })
    );
    expect(branch.id).toBe("unresolved_conflicts");
    expect(branch.detail.conflicts).toHaveLength(1);
    expect(branch.detail.conflicts[0].migration_label).toBe("add col");
  });

  it("pending_predecessors reports the count for the remediation copy", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "pending_predecessors",
        failure: failure(409, "pending_predecessors", {
          meta: { pending_predecessor_count: 3 },
        }),
      })
    );
    expect(branch.id).toBe("pending_predecessors");
    expect(branch.detail.pendingPredecessorCount).toBe(3);
  });

  it("parent_not_applied surfaces the parent id", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "parent_not_applied",
        failure: failure(409, "parent_not_applied", { parent_migration_id: "m-parent" }),
      })
    );
    expect(branch.id).toBe("parent_not_applied");
    expect(branch.detail.parentMigrationId).toBe("m-parent");
  });

  it("projected_chain_validation_failed offers force_apply resubmit fields", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "projected_chain_validation_failed",
        failure: failure(409, "projected_chain_validation_failed", {
          meta: { projection_failures: ["step-2 fails on downstream chain"] },
        }),
        forceApplyAllowed: true,
      })
    );
    expect(branch.id).toBe("projected_chain_validation_failed");
    expect(branch.resubmitFields).toEqual(["force_apply", "force_reason"]);
    expect(branch.detail.projectionFailures).toEqual(["step-2 fails on downstream chain"]);
  });

  it("migration_safety_checks_required renders a checklist and requires confirmed", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "migration_safety_checks_required",
        failure: failure(409, "migration_safety_checks_required", {
          meta: { required_safety_checks: ["reviewed_downtime", "backup_taken"] },
        }),
      })
    );
    expect(branch.id).toBe("migration_safety_checks_required");
    expect(branch.detail.requiredSafetyChecks).toEqual(["reviewed_downtime", "backup_taken"]);
    expect(branch.resubmitFields).toEqual(["confirmed"]);
  });

  it("connection_not_found pre-empts every apply-side branch", () => {
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "connection_not_found",
        failure: failure(404, "connection_not_found"),
        applyLeaseState: { holder_id: "someone" },
      })
    );
    expect(branch.id).toBe("connection_not_found");
    expect(branch.pollsApplyStatus).toBe(false);
  });

  it("token_expired maps to the auth-refresh branch", () => {
    const branch = selectApplyBlockerBranch(
      ctx({ failureType: "token_expired", failure: failure(401, "token_expired") })
    );
    expect(branch.id).toBe("token_expired");
    expect(branch.descriptor.uiElement).toMatch(/auth refresh/i);
  });

  it("falls back to generic when the failure is unknown and blocks submit anyway", () => {
    const branch = selectApplyBlockerBranch(
      ctx({ failureType: "unknown", failure: failure(500, "unknown") })
    );
    expect(branch.id).toBe("generic");
    expect(branch.submitBlocked).toBe(true);
    expect(branch.descriptor.uiElement).toMatch(/network error/i);
    expect(branch.detail.requestId).toBe("req-blocker-1");
  });

  it("falls back to generic for an unhandled but domain-mapped code without hiding it", () => {
    // A domain code the apply blocker does not have a named branch for still
    // has a recovery descriptor — the acceptance rule is "never hide an unknown
    // blocker": generic must still render the descriptor from § 3.
    const branch = selectApplyBlockerBranch(
      ctx({
        failureType: "series_operation_lock_contention",
        failure: failure(409, "series_operation_lock_contention"),
      })
    );
    expect(branch.id).toBe("generic");
    expect(branch.descriptor.uiElement).toMatch(/series lock/i);
  });

  it("handles a stringly-typed detail without crashing", () => {
    const stringDetailFailure: ApiFailure = {
      ok: false,
      error: {
        error: "generic",
        detail: "plain-text failure detail",
        status: 500,
        request_id: "req-str",
      },
      meta: {
        status: 500,
        headers: new Headers(),
        contentType: "application/json",
      },
    };
    const branch = selectApplyBlockerBranch(
      ctx({ failureType: "unknown", failure: stringDetailFailure })
    );
    expect(branch.detail.message).toBe("plain-text failure detail");
    expect(branch.detail.requestId).toBe("req-str");
  });
});

describe("NAMED_APPLY_BLOCKER_BRANCHES", () => {
  it("covers every apply-blocker failure type in surface map § 4.2.4", () => {
    const missing = APPLY_BLOCKER_FAILURE_TYPES.filter(
      (code) => !NAMED_APPLY_BLOCKER_BRANCHES.includes(code as never)
    );
    expect(missing).toEqual([]);
  });

  it("every named branch resolves to a real recovery descriptor", () => {
    for (const branch of NAMED_APPLY_BLOCKER_BRANCHES) {
      const key = branch as MigrationRecoveryKey;
      const result = selectApplyBlockerBranch(ctx({ failureType: key }));
      expect(result.descriptor.surface, `${branch} surface`).toMatch(/\S/);
      expect(result.descriptor.hint, `${branch} hint`).toMatch(/\S/);
    }
  });

  it("orders connection_not_found and token_expired before the apply-specific branches", () => {
    const connectionIndex = NAMED_APPLY_BLOCKER_BRANCHES.indexOf("connection_not_found");
    const tokenIndex = NAMED_APPLY_BLOCKER_BRANCHES.indexOf("token_expired");
    const applyLockIndex = NAMED_APPLY_BLOCKER_BRANCHES.indexOf("apply_lock_contention");
    expect(connectionIndex).toBeGreaterThanOrEqual(0);
    expect(tokenIndex).toBeGreaterThanOrEqual(0);
    expect(connectionIndex).toBeLessThan(applyLockIndex);
    expect(tokenIndex).toBeLessThan(applyLockIndex);
  });
});
