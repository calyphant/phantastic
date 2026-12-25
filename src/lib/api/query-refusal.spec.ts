import { describe, expect, it } from "vitest";
import {
  ApiError,
  classifyQueryFailure,
  type QueryErrorCode,
  type QueryRefusalCode,
} from "#lib/api/index.ts";

const ALL_REFUSALS: QueryRefusalCode[] = [
  "UNPARSEABLE_SQL",
  "MULTI_STATEMENT_NOT_SUPPORTED",
  "BATCH_STATEMENT_NOT_ALLOWED",
  "BATCH_TOO_LARGE",
  "SESSION_STATEMENT_NOT_SUPPORTED",
  "TRANSACTION_CONTROL_NOT_SUPPORTED",
  "SCHEMA_CHANGE_NOT_EXPLAINABLE",
  "STREAM_READ_ONLY",
  "INVALID_ROLLBACK_SQL",
];

const ALL_ERRORS: QueryErrorCode[] = [
  "INVALID_ROLLBACK_SQL",
  "CONNECTION_NOT_FOUND",
  "SAVED_QUERY_NOT_FOUND",
  "AI_QUOTA_EXHAUSTED",
  "AI_QUOTA_UNAVAILABLE",
  "AI_DISABLED",
  "AI_PROVIDER_FAILED",
  "AI_EXPLANATION_FAILED",
  "COLUMN_DESCRIPTION_FAILED",
  "CONFIRMATION_UNAVAILABLE",
  "QUERY_EXECUTION_FAILED",
  "EXPLAIN_FAILED",
  "EXPLAIN_REJECTED",
  "HTTP_ERROR",
];

describe("classifyQueryFailure", () => {
  it.each(ALL_REFUSALS)("classifies 400 refusal code %s", (code) => {
    const res = classifyQueryFailure(
      new ApiError({
        status: 400,
        code,
        message: `Refused ${code}`,
        detail: { code, message: `Detail ${code}`, statement_count: 3, statement_index: 1 },
      })
    );
    expect(res).toEqual({
      kind: "refused",
      code,
      message: `Detail ${code}`,
      statementCount: 3,
      statementIndex: 1,
    });
  });

  it.each(ALL_ERRORS)("classifies query error code %s", (code) => {
    const status = code === "CONFIRMATION_UNAVAILABLE" ? 503 : 500;
    const res = classifyQueryFailure(new ApiError({ status, code, message: `Err ${code}` }));
    if (code === "CONFIRMATION_UNAVAILABLE") {
      expect(res.kind).toBe("confirmation_unavailable");
    } else {
      expect(res.kind).toBe("query_error");
      if (res.kind === "query_error") expect(res.code).toBe(code);
    }
  });

  it("classifies 409 confirmation, 409 apply lock, 403 role/access, 429 rate limit, and unknown codes", () => {
    expect(
      classifyQueryFailure(
        new ApiError({
          status: 409,
          code: "CONFIRMATION_REQUIRED",
          message: "Confirm",
          detail: { confirm_token: "t", risk_level: "destructive" },
        })
      ).kind
    ).toBe("confirmation");

    expect(
      classifyQueryFailure(
        new ApiError({
          status: 409,
          code: "APPLY_LOCK_CONTENTION",
          message: "Locked",
          detail: { migration_id: "mig-9" },
        })
      )
    ).toEqual({
      kind: "apply_lock",
      code: "APPLY_LOCK_CONTENTION",
      message: "Locked",
      migrationId: "mig-9",
    });

    expect(
      classifyQueryFailure(
        new ApiError({
          status: 403,
          code: "INSUFFICIENT_ROLE",
          message: "Editor required",
          detail: { allowed_roles: ["editor", "admin", "owner"] },
        })
      )
    ).toEqual({
      kind: "role",
      code: "INSUFFICIENT_ROLE",
      message: "Editor required",
      allowedRoles: ["editor", "admin", "owner"],
    });

    expect(
      classifyQueryFailure(
        new ApiError({
          status: 403,
          code: "QUERY_NOT_OWNED",
          message: "Not yours",
        })
      ).kind
    ).toBe("access");

    expect(
      classifyQueryFailure(
        new ApiError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Slow down",
          retryAfter: 30,
        })
      )
    ).toEqual({
      kind: "rate_limited",
      code: "RATE_LIMITED",
      message: "Slow down",
      retryAfter: 30,
    });

    expect(
      classifyQueryFailure(
        new ApiError({
          status: 418,
          code: "FUTURE_CODE",
          message: "From newer server",
        })
      )
    ).toEqual({
      kind: "other",
      code: "FUTURE_CODE",
      message: "From newer server",
      status: 418,
    });
  });
});
