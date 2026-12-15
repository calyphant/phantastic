import { describe, expect, it } from "vitest";
import { ApiError, migrationRefusal } from "#lib/api/index.ts";

// Phase 6 task 16 (D31).

const error = (status: number, code: string, message = `${code} message`) =>
  new ApiError({ status, code, body: { code, error: message } });

describe("migrationRefusal", () => {
  it.each([
    ["SELF_APPROVAL_FORBIDDEN", 403, "role"],
    ["OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH", 409, "stale"],
    ["PROMOTION_DRIFT_STALE", 409, "stale"],
    ["ROLLED_BACK_HISTORY_IMMUTABLE", 400, "conflict"],
    ["REWIND_PLAN_BLOCKED", 409, "gate"],
    // The 2026-12-13 rollback surface: every new code reaches its kind.
    ["APPROVALS_UNSATISFIABLE", 409, "gate"],
    ["ROLLBACK_BLOCKED_BY_BASELINE", 409, "gate"],
    ["ROLLBACK_BLOCKED_BY_DEPENDENTS", 409, "gate"],
    ["ROLLBACK_TO_PARTIAL_FAILURE", 409, "gate"],
    ["DRIFT_CAPTURE_ROLLBACK_BARRIER", 409, "gate"],
    ["RESTORE_RECORD", 409, "gate"],
    ["INVALID_ROLLBACK_SQL", 400, "invalid"],
    ["AUTO_BACKUP_FAILED", 503, "unavailable"],
  ] as const)("%s reaches its kind and message", (code, status, kind) => {
    expect(migrationRefusal(error(status, code))).toEqual({
      kind,
      code,
      status,
      message: `${code} message`,
      retryAfter: null,
      blockers: null,
    });
  });

  it("carries the rollback-to blockers newest first, and drops ones it cannot read", () => {
    const refusal = migrationRefusal(
      new ApiError({
        status: 409,
        code: "REWIND_PLAN_BLOCKED",
        body: { code: "REWIND_PLAN_BLOCKED", error: "The rollback is blocked." },
        detail: {
          code: "REWIND_PLAN_BLOCKED",
          message: "The rollback is blocked.",
          blockers: [
            {
              migration_id: "a0000000-0000-4000-8000-000000000001",
              version: "20261101000001",
              code: "BASELINE_ROLLBACK_FORBIDDEN",
              reversibility: "irreversible",
              reversibility_justification: null,
            },
            {
              migration_id: "a0000000-0000-4000-8000-000000000002",
              version: "20261101000002",
              code: "DOWN_SQL_MISSING",
              reversibility: "snapshot_required",
            },
            // A blocker outside the closed set is skipped, never cast into it.
            { migration_id: "x", version: "v", code: "SOMETHING_NEW", reversibility: "nope" },
          ],
        },
      })
    );
    expect(refusal?.blockers).toEqual([
      {
        migration_id: "a0000000-0000-4000-8000-000000000001",
        version: "20261101000001",
        code: "BASELINE_ROLLBACK_FORBIDDEN",
        reversibility: "irreversible",
        reversibility_justification: null,
      },
      {
        migration_id: "a0000000-0000-4000-8000-000000000002",
        version: "20261101000002",
        code: "DOWN_SQL_MISSING",
        reversibility: "snapshot_required",
        reversibility_justification: null,
      },
    ]);
  });

  it("keeps the server's words for a code outside both enums", () => {
    expect(migrationRefusal(error(409, "SOMETHING_NEW", "A newer server said this"))).toMatchObject(
      {
        kind: null,
        message: "A newer server said this",
      }
    );
  });

  it("is null for anything but an API error", () => {
    expect(migrationRefusal(new Error("x"))).toBeNull();
  });
});
