import { describe, expect, it } from "vitest";
import { ApiError, type SqlPreviewResponse } from "#lib/api/index.ts";
import { offeredModes } from "./apply-modes.ts";
import { INITIAL, isBusy, transition, type Answer, type Event, type State } from "./machine.ts";

const preview = (extra: Partial<SqlPreviewResponse> = {}): SqlPreviewResponse => ({
  dry_run: true,
  sql: ["ALTER TABLE public.users ADD COLUMN age integer"],
  risk_level: "normal",
  risk_reasons: [],
  status: null,
  current_schema_epoch: 4,
  ...extra,
});

const submitted = (extra: Partial<SqlPreviewResponse> = {}): SqlPreviewResponse =>
  preview({ dry_run: false, ...extra });

const challenge = {
  code: "CONFIRMATION_CHALLENGE" as const,
  confirm_token: "cf_123",
  expires_in_seconds: 600,
};

const run = (...events: Event[]): State => events.reduce(transition, INITIAL);

const previewed = (answer: Answer = preview()) =>
  run({ type: "preview" }, { type: "preview_answered", answer });

const submitting = (mode: "now" | "pending" = "now") =>
  transition(previewed(), { type: "submit", mode });

const answered = (answer: Answer) => transition(submitting(), { type: "submit_answered", answer });

const failed = (error: unknown) => transition(submitting(), { type: "submit_failed", error });

describe("transition: preview", () => {
  it("goes draft, previewing, previewed and keeps the answer exactly as returned", () => {
    const answer = preview({ risk_reasons: ["adds a column"] });
    expect(transition(INITIAL, { type: "preview" })).toEqual({ status: "previewing" });
    expect(previewed(answer)).toEqual({ status: "previewed", preview: answer, requiredMode: null });
  });

  it("is busy only while a request is in flight", () => {
    expect(isBusy(run({ type: "preview" }))).toBe(true);
    expect(isBusy(submitting())).toBe(true);
    expect(isBusy(previewed())).toBe(false);
    expect(isBusy(INITIAL)).toBe(false);
  });

  it("goes stale when the preview reports STALE_SCHEMA or refresh-needed", () => {
    for (const answer of [
      preview({ code: "STALE_SCHEMA" }),
      preview({ status: "refresh-needed" }),
    ]) {
      expect(previewed(answer)).toEqual({
        status: "stale",
        reason: "schema_changed",
        currentEpoch: 4,
      });
    }
  });

  it("keeps a failed preview with its error", () => {
    const error = new ApiError({ status: 500, code: "unknown" });
    expect(run({ type: "preview" }, { type: "preview_failed", error })).toEqual({
      status: "failed",
      failure: { kind: "error", error },
      preview: null,
    });
  });

  it("does not start a second preview while one is in flight", () => {
    const state = run({ type: "preview" });
    expect(transition(state, { type: "preview" })).toBe(state);
  });

  it("ignores an answer that arrives when nothing is in flight", () => {
    expect(transition(INITIAL, { type: "preview_answered", answer: preview() })).toBe(INITIAL);
    expect(transition(INITIAL, { type: "submit_answered", answer: submitted() })).toBe(INITIAL);
    expect(transition(INITIAL, { type: "preview_failed", error: new Error("x") })).toBe(INITIAL);
    expect(transition(INITIAL, { type: "submit_failed", error: new Error("x") })).toBe(INITIAL);
  });
});

describe("transition: edit", () => {
  it("discards the preview, and a pending confirmation with it", () => {
    expect(transition(previewed(), { type: "edit" })).toEqual(INITIAL);
    const asking = answered(submitted({ requires_confirmation: true, warnings: [challenge] }));
    expect(asking.status).toBe("needs_confirmation");
    expect(transition(asking, { type: "edit" })).toEqual(INITIAL);
  });

  it("leaves the draft alone while a submit is in flight", () => {
    const state = submitting();
    expect(transition(state, { type: "edit" })).toBe(state);
  });

  it("returns a failed or stale flow to the draft", () => {
    expect(transition(failed(new Error("x")), { type: "edit" })).toEqual(INITIAL);
    expect(transition(previewed(preview({ code: "STALE_SCHEMA" })), { type: "edit" })).toEqual(
      INITIAL
    );
  });
});

describe("transition: submit", () => {
  it("submits only from a preview, with the chosen mode", () => {
    expect(transition(INITIAL, { type: "submit", mode: "now" })).toBe(INITIAL);
    expect(submitting("pending")).toEqual({
      status: "submitting",
      preview: preview(),
      mode: "pending",
      confirming: false,
    });
  });

  it("applies, closing the flow", () => {
    const answer = submitted({ status: "applied" });
    expect(answered(answer)).toEqual({ status: "applied", answer });
  });

  it("reads the apply shape's applied flag too", () => {
    const answer = { ...submitted(), status: null, applied: true, risk_level: "normal" as const };
    expect(answered(answer).status).toBe("applied");
  });

  it.each(["pending", "queued", "needs-review", "applying"] as const)(
    "follows a migration registered as %s",
    (status) => {
      const answer = submitted({ status, migration_id: "mig_1" });
      expect(answered(answer)).toEqual({ status: "pending", answer, migrationId: "mig_1" });
    }
  );

  it("asks for confirmation with the challenge, keeping the token out of the state", () => {
    const answer = submitted({ requires_confirmation: true, warnings: [challenge] });
    const state = answered(answer);
    expect(state).toEqual({
      status: "needs_confirmation",
      preview: preview(),
      answer,
      mode: "now",
    });
    expect(Object.keys(state)).not.toContain("token");
  });

  it("asks for confirmation on the registry's blocked CONFIRMATION_REQUIRED answer", () => {
    const answer = submitted({
      status: "blocked",
      code: "CONFIRMATION_REQUIRED",
      requires_confirmation: true,
      warnings: [challenge],
    });
    expect(answered(answer)).toEqual({
      status: "needs_confirmation",
      preview: preview(),
      answer,
      mode: "now",
    });
  });

  it("asks again with the fresh challenge after CONFIRMATION_INVALID", () => {
    const asking = answered(submitted({ requires_confirmation: true, warnings: [challenge] }));
    const refused = submitted({
      status: "blocked",
      code: "CONFIRMATION_INVALID",
      warnings: [challenge],
    });
    const again = transition(transition(asking, { type: "confirm" }), {
      type: "submit_answered",
      answer: refused,
    });
    expect(again.status).toBe("needs_confirmation");
  });

  it("fails without a confirm step when no challenge came with it", () => {
    expect(answered(submitted({ requires_confirmation: true })).status).toBe("failed");
    const unavailable = answered(
      submitted({
        status: "blocked",
        code: "CONFIRMATION_UNAVAILABLE",
        requires_confirmation: true,
      })
    );
    expect(unavailable).toMatchObject({
      status: "failed",
      failure: { kind: "answer", code: "CONFIRMATION_UNAVAILABLE" },
    });
  });

  it("resubmits the confirmation with the same mode", () => {
    const asking = answered(submitted({ requires_confirmation: true, warnings: [challenge] }));
    expect(transition(asking, { type: "confirm" })).toEqual({
      status: "submitting",
      preview: preview(),
      mode: "now",
      confirming: true,
    });
  });

  it("returns to the preview when the confirmation is cancelled", () => {
    const asking = answered(submitted({ requires_confirmation: true, warnings: [challenge] }));
    expect(transition(asking, { type: "cancel_confirmation" })).toEqual({
      status: "previewed",
      preview: preview(),
      requiredMode: null,
    });
  });

  it("goes stale when the confirmation expires, to preview again", () => {
    const asking = answered(submitted({ requires_confirmation: true, warnings: [challenge] }));
    expect(transition(asking, { type: "confirmation_expired" })).toEqual({
      status: "stale",
      reason: "confirmation_expired",
      currentEpoch: null,
    });
  });

  it("goes stale on the blocked STALE_SCHEMA answer and on refresh-needed", () => {
    expect(
      answered(submitted({ status: "blocked", code: "STALE_SCHEMA", current_schema_epoch: 9 }))
    ).toEqual({
      status: "stale",
      reason: "schema_changed",
      currentEpoch: 9,
    });
    expect(answered(submitted({ status: "refresh-needed" })).status).toBe("stale");
  });

  it("requires pending after MIGRATION_REGISTRATION_REQUIRED, as an answer or as a 409", () => {
    const fromAnswer = answered(
      submitted({ code: "MIGRATION_REGISTRATION_REQUIRED", status: "blocked" })
    );
    const fromError = failed(
      new ApiError({ status: 409, code: "MIGRATION_REGISTRATION_REQUIRED" })
    );
    for (const state of [fromAnswer, fromError]) {
      expect(state).toEqual({ status: "previewed", preview: preview(), requiredMode: "pending" });
      expect(transition(state, { type: "submit", mode: "now" })).toBe(state);
      expect(transition(state, { type: "submit", mode: "pending" }).status).toBe("submitting");
    }
  });

  it("blocks a read-only connection with its details, and keeps it blocked", () => {
    const error = new ApiError({
      status: 403,
      code: "READ_ONLY_CONNECTION",
      message: "CREATE TABLE requires write access",
      detail: {
        code: "READ_ONLY_CONNECTION",
        message: "CREATE TABLE requires write access",
        hint: "Connect with a role that has CREATE.",
        current_role: "readonly_user",
        missing_privileges: ["CREATE", "ALTER", 7],
      },
    });
    const state = failed(error);
    expect(state).toEqual({
      status: "blocked",
      blocked: {
        kind: "read_only",
        message: "CREATE TABLE requires write access",
        hint: "Connect with a role that has CREATE.",
        currentRole: "readonly_user",
        missingPrivileges: ["CREATE", "ALTER"],
      },
      preview: preview(),
    });
    expect(transition(state, { type: "edit" })).toBe(state);
    expect(transition(state, { type: "preview" })).toBe(state);
  });

  it("blocks an enum value drop, as an answer or as a 409", () => {
    const fromAnswer = answered(
      submitted({ code: "ENUM_VALUE_DROP_UNSUPPORTED", status: "blocked", message: "No." })
    );
    expect(fromAnswer).toEqual({
      status: "blocked",
      blocked: { kind: "enum_value_drop", message: "No." },
      preview: preview(),
    });
    const fromError = failed(new ApiError({ status: 409, code: "ENUM_VALUE_DROP_UNSUPPORTED" }));
    expect(fromError.status === "blocked" && fromError.blocked.kind).toBe("enum_value_drop");
  });

  it("keeps a blocked or failed answer's message and error, and the draft", () => {
    const blocked = submitted({
      status: "blocked",
      code: "OUTSIDE_APPLY_WINDOW",
      message: "m",
      error: "e",
    });
    expect(answered(blocked)).toEqual({
      status: "blocked",
      blocked: {
        kind: "refused",
        code: "OUTSIDE_APPLY_WINDOW",
        message: "m",
        error: "e",
        answer: blocked,
      },
      preview: preview(),
    });
    expect(answered(submitted({ status: "failed", message: "m", error: "e" }))).toEqual({
      status: "failed",
      failure: { kind: "answer", code: null, message: "m", error: "e" },
      preview: preview(),
    });
  });

  it("places 422 field problems", () => {
    const error = new ApiError({
      status: 422,
      code: "VALIDATION_ERROR",
      detail: [{ loc: ["body", "column", "name"], msg: "Field required" }],
    });
    expect(failed(error)).toEqual({
      status: "failed",
      failure: {
        kind: "fields",
        fields: [{ path: ["column", "name"], message: "Field required" }],
        error,
      },
      preview: preview(),
    });
  });

  it("does not take an unrecognised submit answer for success", () => {
    expect(answered(submitted({ status: null })).status).toBe("failed");
    expect(answered(submitted({ status: "pending", migration_id: null })).status).toBe("failed");
  });
});

describe("transition: abort", () => {
  it("drops whatever was in flight back to the draft", () => {
    expect(transition(run({ type: "preview" }), { type: "abort" })).toEqual(INITIAL);
    expect(transition(submitting(), { type: "abort" })).toEqual(INITIAL);
  });

  it("leaves a settled state alone", () => {
    const state = previewed();
    expect(transition(state, { type: "abort" })).toBe(state);
  });
});

describe("offeredModes", () => {
  const policy = { review_required_risk_levels: ["destructive", "security_sensitive"] };

  it("offers now, save for later and background by default, never queued", () => {
    expect(offeredModes(preview(), policy)).toEqual({
      modes: ["now", "pending", "background"],
      preferred: "now",
      reviewRequired: false,
      policyUnknown: false,
      applyBlocked: null,
    });
  });

  it("drops now and background and offers review when the policy lists the risk level", () => {
    expect(offeredModes(preview({ risk_level: "destructive" }), policy)).toEqual({
      modes: ["review_required", "pending"],
      preferred: "review_required",
      reviewRequired: true,
      policyUnknown: false,
      applyBlocked: null,
    });
  });

  it("treats an unclassified risk as risky", () => {
    const risky = { review_required_risk_levels: ["risky"] };
    expect(offeredModes(preview({ risk_level: null }), risky).reviewRequired).toBe(true);
    const unknown = preview({ risk_level: "catastrophic" as never });
    expect(offeredModes(unknown, risky).reviewRequired).toBe(true);
  });

  it("ignores next_actions when choosing modes: no code names one", () => {
    const answer = preview({ next_actions: [{ code: "preview_sql", label: "Review the SQL" }] });
    expect(offeredModes(answer, policy)).toMatchObject({
      modes: ["now", "pending", "background"],
      preferred: "now",
    });
  });

  it("offers review for a security-sensitive policy change the policy does not list", () => {
    const lenient = { review_required_risk_levels: [] };
    const sensitive = preview({ risk_level: "security_sensitive" });
    expect(offeredModes(sensitive, lenient, { securityChange: true })).toMatchObject({
      modes: ["review_required", "pending"],
      reviewRequired: true,
    });
    // The same level on a route that is not a policy or RLS change follows the policy alone.
    expect(offeredModes(sensitive, lenient).reviewRequired).toBe(false);
    expect(offeredModes(preview(), lenient, { securityChange: true }).reviewRequired).toBe(false);
  });

  it("offers review when a conflict is held for review or hard-blocked", () => {
    const lenient = { review_required_risk_levels: [] };
    const withConflict = (severity: "info" | "ordering" | "review_required" | "hard_block") =>
      preview({
        conflicts: [{ severity } as NonNullable<SqlPreviewResponse["conflicts"]>[number]],
      });
    expect(offeredModes(withConflict("review_required"), lenient).reviewRequired).toBe(true);
    expect(offeredModes(withConflict("hard_block"), lenient).reviewRequired).toBe(true);
    expect(offeredModes(withConflict("ordering"), lenient).reviewRequired).toBe(false);
    expect(offeredModes(withConflict("info"), lenient).reviewRequired).toBe(false);
  });

  it("offers only save for later when the policy could not be read", () => {
    expect(offeredModes(preview(), null)).toEqual({
      modes: ["pending"],
      preferred: "pending",
      reviewRequired: false,
      policyUnknown: true,
      applyBlocked: null,
    });
  });

  it("offers only the mode the server required", () => {
    expect(offeredModes(preview(), policy, { requiredMode: "pending" }).modes).toEqual(["pending"]);
  });

  it("drops the modes that run SQL when the connection cannot apply, keeping save for later", () => {
    const blocker = { code: "read_only_connection" as const, label: "Read-only" };
    expect(offeredModes(preview(), policy, { applyBlocked: blocker })).toEqual({
      modes: ["pending"],
      preferred: "pending",
      reviewRequired: false,
      policyUnknown: false,
      applyBlocked: blocker,
    });
    const reviewed = offeredModes(preview({ risk_level: "destructive" }), policy, {
      applyBlocked: blocker,
    });
    expect(reviewed.modes).toEqual(["review_required", "pending"]);
  });
});
