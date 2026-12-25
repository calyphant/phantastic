import { describe, expect, it } from "vitest";
import { ApiError, type SqlPreviewResponse } from "#lib/api/index.ts";
import {
  ConfirmTokenHold,
  challengeFromQueryError,
  challengeFromSchemaChange,
} from "./confirm-token.svelte.ts";

const submitAnswer = (extra: Partial<SqlPreviewResponse> = {}): SqlPreviewResponse => ({
  dry_run: false,
  sql: ["ALTER TABLE public.users DROP COLUMN legacy"],
  status: "blocked",
  code: "CONFIRMATION_REQUIRED",
  requires_confirmation: true,
  risk_level: "destructive",
  risk_reasons: ["drops a column"],
  warnings: [
    { code: "RISK_LEVEL", risk_level: "destructive", reasons: [], affected_objects: [] },
    { code: "CONFIRMATION_CHALLENGE", confirm_token: "cf_warning", expires_in_seconds: 600 },
  ],
  ...extra,
});

const queryRefusal = (detail: unknown, code = "CONFIRMATION_REQUIRED", status = 409) =>
  new ApiError({ status, code, detail });

describe("challengeFromSchemaChange", () => {
  it("reads the token and its lifetime from the CONFIRMATION_CHALLENGE warning", () => {
    expect(challengeFromSchemaChange(submitAnswer(), 1000)).toEqual({
      token: "cf_warning",
      expiresInSeconds: 600,
      receivedAt: 1000,
      message: null,
      riskLevel: "destructive",
      riskReasons: ["drops a column"],
    });
  });

  it("ignores a preview, whose token never authorises an apply", () => {
    expect(challengeFromSchemaChange(submitAnswer({ dry_run: true }))).toBeNull();
  });

  it("takes the fresh token that CONFIRMATION_INVALID carries", () => {
    const refused = submitAnswer({
      code: "CONFIRMATION_INVALID",
      warnings: [
        { code: "CONFIRMATION_CHALLENGE", confirm_token: "fresh", expires_in_seconds: 600 },
      ],
    });
    expect(challengeFromSchemaChange(refused)?.token).toBe("fresh");
  });

  it("asks nothing when the warning is missing or malformed, as on CONFIRMATION_UNAVAILABLE", () => {
    expect(
      challengeFromSchemaChange(submitAnswer({ code: "CONFIRMATION_UNAVAILABLE", warnings: [] }))
    ).toBeNull();
    expect(challengeFromSchemaChange(submitAnswer({ warnings: [] }))).toBeNull();
    const bad = submitAnswer({
      warnings: [{ code: "CONFIRMATION_CHALLENGE", confirm_token: "", expires_in_seconds: 900 }],
    });
    expect(challengeFromSchemaChange(bad)).toBeNull();
    const noTime = submitAnswer({
      warnings: [{ code: "CONFIRMATION_CHALLENGE", confirm_token: "cf", expires_in_seconds: 0 }],
    });
    expect(challengeFromSchemaChange(noTime)).toBeNull();
  });
});

describe("challengeFromQueryError", () => {
  const detail = {
    code: "CONFIRMATION_REQUIRED",
    message: "This statement changes schema, access or many rows.",
    confirm_token: "Kc3v",
    expires_in_seconds: 300,
    statement_class: "write",
    risk_level: "destructive",
    risk_reasons: ["DeleteStmt classified destructive"],
  };

  it("reads the token and the risk from a 409 detail", () => {
    expect(challengeFromQueryError(queryRefusal(detail), 5)).toEqual({
      token: "Kc3v",
      expiresInSeconds: 300,
      receivedAt: 5,
      message: "This statement changes schema, access or many rows.",
      riskLevel: "destructive",
      riskReasons: ["DeleteStmt classified destructive"],
      governedBy: null,
      statementClass: "write",
      statementIndexes: [],
    });
  });

  it("extracts governedBy, statementClass, and statementIndexes for batch and DDL challenges", () => {
    const batch = {
      ...detail,
      governed_by: "migration",
      statement_class: "ddl",
      statement_indexes: [1, 3],
    };
    expect(challengeFromQueryError(queryRefusal(batch), 5)).toMatchObject({
      governedBy: "migration",
      statementClass: "ddl",
      statementIndexes: [1, 3],
    });
  });

  it("takes the fresh token that CONFIRMATION_INVALID carries", () => {
    const fresh = { ...detail, code: "CONFIRMATION_INVALID", confirm_token: "fresh" };
    expect(challengeFromQueryError(queryRefusal(fresh, "CONFIRMATION_INVALID"))?.token).toBe(
      "fresh"
    );
  });

  it("is not a challenge for anything else", () => {
    expect(challengeFromQueryError(new Error("x"))).toBeNull();
    expect(challengeFromQueryError(queryRefusal(detail, "APPLY_LOCK_CONTENTION"))).toBeNull();
    expect(challengeFromQueryError(queryRefusal(detail, "CONFIRMATION_REQUIRED", 400))).toBeNull();
    expect(challengeFromQueryError(queryRefusal({ ...detail, confirm_token: 7 }))).toBeNull();
    expect(challengeFromQueryError(queryRefusal("text"))).toBeNull();
  });
});

describe("ConfirmTokenHold", () => {
  const challenge = { ...challengeFromSchemaChange(submitAnswer(), 0)! };

  it("gives the token out once and keeps the question on show", () => {
    const hold = new ConfirmTokenHold();
    hold.hold(challenge);
    expect(hold.ready).toBe(true);
    expect(hold.view).not.toHaveProperty("token");
    expect(hold.take(1000)).toBe("cf_warning");
    expect(hold.take(1000)).toBeNull();
    expect(hold.ready).toBe(false);
    expect(hold.view?.riskLevel).toBe("destructive");
  });

  it("refuses a token whose time is up by the clock", () => {
    const hold = new ConfirmTokenHold();
    hold.hold(challenge);
    expect(hold.take(900_000)).toBeNull();
    expect(hold.expired).toBe(true);
  });

  it("drops the token on expire and everything on clear", () => {
    const hold = new ConfirmTokenHold();
    hold.hold(challenge);
    hold.expire();
    expect(hold.ready).toBe(false);
    expect(hold.view).not.toBeNull();
    hold.clear();
    expect(hold.view).toBeNull();
    expect(hold.expired).toBe(false);
  });
});
