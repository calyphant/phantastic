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
  ] as const)("%s reaches its kind and message", (code, status, kind) => {
    expect(migrationRefusal(error(status, code))).toEqual({
      kind,
      code,
      status,
      message: `${code} message`,
      retryAfter: null,
    });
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
