import { describe, expect, it } from "vitest";
import { ApiError, type RawAnswer } from "#lib/api/index.ts";
import { migrationRow, promotionRun } from "#lib/testing/api/fixtures/migrations.ts";
import { applyAnswer } from "./apply-answer.ts";

// Phase 6 task 15 (D10, D11, D15): every documented apply answer narrows to one tagged result.

const ok = (status: number, data: unknown): RawAnswer<unknown> => ({ ok: true, status, data });
const refused = (status: number, code: string, detail: unknown = null, error = code) =>
  ({
    ok: false,
    status,
    error: new ApiError({ status, code, detail, body: { code, error, detail } }),
  }) as RawAnswer<unknown>;

const blocked = (code: string, extra: Record<string, unknown> = {}) => ({
  status: "blocked",
  code,
  message: `Blocked: ${code}`,
  pending_predecessor_count: 0,
  sql: [],
  conflicts: [],
  next_actions: [],
  warnings: [],
  ...extra,
});

describe("applyAnswer", () => {
  it("reads a 200 row and a 200 list", () => {
    expect(applyAnswer(ok(200, migrationRow(1)))).toMatchObject({
      kind: "applied",
      rows: [{ id: migrationRow(1).id }],
    });
    expect(applyAnswer(ok(200, [migrationRow(1), migrationRow(2)]))).toMatchObject({
      kind: "applied",
    });
  });

  it("reads a 202 with its task id", () => {
    expect(
      applyAnswer(ok(202, { status: "applying", task_id: "t1", migration_id: "m", message: "" }))
    ).toEqual({ kind: "queued", taskId: "t1", count: null });
    expect(
      applyAnswer(ok(202, { status: "applying", task_id: "t2", count: 3, message: "" }))
    ).toEqual({
      kind: "queued",
      taskId: "t2",
      count: 3,
    });
  });

  it("reads a registry answer and its challenge", () => {
    const answer = applyAnswer(
      ok(200, {
        status: "review_required",
        sql: ["DROP TABLE x;"],
        affected_objects: [],
        risk_level: "destructive",
        risk_reasons: ["Drops x"],
        migration_id: "m1",
        warnings: [
          { code: "CONFIRMATION_CHALLENGE", confirm_token: "tok", expires_in_seconds: 60 },
        ],
      }),
      1000
    );
    expect(answer).toMatchObject({
      kind: "registry",
      migrationId: "m1",
      challenge: { token: "tok", expiresInSeconds: 60, receivedAt: 1000, riskLevel: "destructive" },
    });
  });

  it("yields the token of a 409 CONFIRMATION_REQUIRED", () => {
    const answer = applyAnswer(
      refused(
        409,
        "CONFIRMATION_REQUIRED",
        blocked("CONFIRMATION_REQUIRED", {
          warnings: [
            { code: "CONFIRMATION_CHALLENGE", confirm_token: "tok-2", expires_in_seconds: 120 },
          ],
          next_actions: [{ code: "provide_confirmation", label: "Confirm" }],
        })
      ),
      5
    );
    expect(answer).toMatchObject({
      kind: "blocked",
      code: "CONFIRMATION_REQUIRED",
      challenge: { token: "tok-2", expiresInSeconds: 120, receivedAt: 5 },
      nextActions: [{ code: "provide_confirmation", label: "Confirm", effect: "confirm" }],
    });
  });

  it("reads a confirmation refusal with no challenge as blocked without a token", () => {
    const answer = applyAnswer(
      refused(409, "CONFIRMATION_REQUIRED", blocked("CONFIRMATION_REQUIRED"))
    );
    expect(answer).toMatchObject({ kind: "blocked", challenge: null });
  });

  it("reads the window, the lease holder and the predecessors", () => {
    expect(
      applyAnswer(
        refused(
          409,
          "OUTSIDE_APPLY_WINDOW",
          blocked("OUTSIDE_APPLY_WINDOW", {
            next_window: { next_start_at: "2026-12-08T21:00:00Z" },
          })
        )
      )
    ).toMatchObject({ kind: "blocked", nextWindowStartsAt: "2026-12-08T21:00:00Z" });
    expect(
      applyAnswer(
        refused(
          409,
          "APPLY_LOCK_CONTENTION",
          blocked("APPLY_LOCK_CONTENTION", {
            apply_lease_state: { applying: true, migration_version: "v7", started_at: "t" },
          })
        )
      )
    ).toMatchObject({ kind: "blocked", lease: { migration_version: "v7" } });
    expect(
      applyAnswer(
        refused(
          409,
          "PENDING_PREDECESSORS",
          blocked("PENDING_PREDECESSORS", {
            pending_predecessor_count: 2,
            next_actions: [{ code: "apply_predecessors", label: "Apply the earlier ones" }],
          })
        )
      )
    ).toMatchObject({
      kind: "blocked",
      predecessors: 2,
      nextActions: [{ effect: "first_pending" }],
    });
  });

  it("shows a next action this build does not know by its label only", () => {
    const answer = applyAnswer(
      refused(409, "X", blocked("X", { next_actions: [{ code: "call_the_dba", label: "Ask" }] }))
    );
    expect(answer).toMatchObject({ nextActions: [{ code: "call_the_dba", effect: "label" }] });
  });

  it("shows the 2026-12-13 rollback next actions by their label, with no other effect", () => {
    const answer = applyAnswer(
      refused(
        409,
        "ROLLBACK_BLOCKED_BY_DEPENDENTS",
        blocked("ROLLBACK_BLOCKED_BY_DEPENDENTS", {
          next_actions: [
            { code: "drop_dependents", label: "Drop the dependent objects first" },
            { code: "restore_backup", label: "Restore the pre-rollback backup" },
            { code: "retry_rollback_to", label: "Retry the rollback-to" },
            { code: "update_governance_policy", label: "Fix the policy" },
          ],
        })
      )
    );
    expect(answer).toMatchObject({
      kind: "blocked",
      nextActions: [
        { code: "drop_dependents", effect: "label" },
        { code: "restore_backup", effect: "label" },
        { code: "retry_rollback_to", effect: "label" },
        { code: "update_governance_policy", effect: "label" },
      ],
    });
  });

  it("reads rollback-to refusals, stale keys, roles and access", () => {
    expect(
      applyAnswer(
        refused(409, "ROLLBACK_TO_NOT_ALLOWED", {
          code: "ROLLBACK_TO_NOT_ALLOWED",
          message: "Not allowed",
        })
      )
    ).toEqual({ kind: "rollback_to_not_allowed", message: "Not allowed" });
    for (const code of [
      "STALE_IDEMPOTENCY_KEY",
      "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH",
      "CONCURRENT_STATE_TRANSITION_CONFLICT",
    ]) {
      expect(applyAnswer(refused(409, code))).toMatchObject({ kind: "stale_key", code });
    }
    expect(
      applyAnswer(
        refused(403, "INSUFFICIENT_ROLE", { allowed_roles: ["owner"], required_role: "owner" })
      )
    ).toMatchObject({ kind: "role", detail: { allowed_roles: ["owner"] } });
    expect(
      applyAnswer(
        refused(403, "READ_ONLY_CONNECTION", {
          hint: "Use a writable role",
          missing_privileges: ["CREATE"],
        })
      )
    ).toMatchObject({
      kind: "access",
      code: "READ_ONLY_CONNECTION",
      hint: "Use a writable role",
      missingPrivileges: ["CREATE"],
    });
  });

  it("keeps an unknown code's message", () => {
    expect(applyAnswer(refused(400, "BRAND_NEW_CODE", { message: "The server says why" }))).toEqual(
      { kind: "refused", status: 400, code: "BRAND_NEW_CODE", message: "The server says why" }
    );
    expect(
      applyAnswer(refused(400, "INVALID_MIGRATION_SQL", null, "syntax error at DROP"))
    ).toMatchObject({
      kind: "refused",
      message: "syntax error at DROP",
    });
  });

  it("reads a 200 promotion run as the run itself (task 69, D27)", () => {
    expect(applyAnswer(ok(200, promotionRun({ status: "applying" })))).toMatchObject({
      kind: "promotion_run",
      run: { id: promotionRun().id, status: "applying" },
    });
  });

  it("yields the one token of a promotion confirmation refusal (task 69, D11)", () => {
    expect(
      applyAnswer(
        refused(409, "PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED", {
          message: "The target asks for confirmation.",
          warnings: [
            {
              code: "CONFIRMATION_CHALLENGE",
              confirm_token: "tok-promotion",
              expires_in_seconds: 300,
            },
          ],
        })
      )
    ).toMatchObject({
      kind: "blocked",
      code: "PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED",
      challenge: { token: "tok-promotion", expiresInSeconds: 300 },
    });
  });

  it("keeps PROMOTION_DRIFT_STALE as a refusal the step can send back (task 69, D27)", () => {
    expect(
      applyAnswer(
        refused(409, "PROMOTION_DRIFT_STALE", {
          message: "Target schema changed since last drift-check.",
        })
      )
    ).toEqual({
      kind: "refused",
      status: 409,
      code: "PROMOTION_DRIFT_STALE",
      message: "Target schema changed since last drift-check.",
    });
  });
});
