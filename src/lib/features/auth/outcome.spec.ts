import { describe, expect, it } from "vitest";
import { toApiError } from "#lib/api/index.ts";
import { outcomeOf } from "./outcome.ts";

// The bodies are the ones openapi.json declares: a 403 is a `ForbiddenErrorResponse`, whose
// `detail` is an object with `code` and `message` (and `requires_verification` on the login
// verification codes).
const forbidden = (code: string, message: string, extra: Record<string, unknown> = {}) =>
  toApiError(
    { error: message, code, detail: { code, message, ...extra }, request_id: "r" },
    new Response(null, { status: 403 })
  );

describe("outcomeOf: login 403s are read by code", () => {
  it("ACCOUNT_INACTIVE is the inactive outcome", () => {
    expect(outcomeOf(forbidden("ACCOUNT_INACTIVE", "Account is inactive.")).kind).toBe("inactive");
  });

  it.each(["ACCOUNT_PENDING_VERIFICATION", "ACCOUNT_NOT_VERIFIED"])(
    "%s is pending verification",
    (code) => {
      const error = forbidden(code, "Please check your email.", { requires_verification: true });
      expect(outcomeOf(error).kind).toBe("pending-verification");
    }
  );

  it("any other 403 is a plain failure, whatever its message says", () => {
    expect(outcomeOf(forbidden("FORBIDDEN", "Account is inactive.")).kind).toBe("failed");
  });
});
