import { describe, expect, it } from "vitest";
import { toApiError } from "#lib/api/index.ts";
import { outcomeOf } from "./outcome.ts";

// The bodies are the ones openapi.json declares: a 403 is a `ForbiddenErrorResponse`, whose
// `detail` is an object with `code` and `message`.
const forbidden = (code: string, message: string, extra: Record<string, unknown> = {}) =>
  toApiError(
    { error: message, code, detail: { code, message, ...extra }, request_id: "r" },
    new Response(null, { status: 403 })
  );

describe("outcomeOf: login 403s are read by code", () => {
  it("ACCOUNT_INACTIVE is the inactive outcome", () => {
    expect(outcomeOf(forbidden("ACCOUNT_INACTIVE", "Account is inactive.")).kind).toBe("inactive");
  });

  // Login no longer discloses pending/unverified accounts; only ACCOUNT_INACTIVE is handled here.
  it.each(["ACCOUNT_PENDING_VERIFICATION", "ACCOUNT_NOT_VERIFIED", "FORBIDDEN"])(
    "%s is a plain failure, whatever its message says",
    (code) => {
      expect(outcomeOf(forbidden(code, "Account is inactive.")).kind).toBe("failed");
    }
  );
});
