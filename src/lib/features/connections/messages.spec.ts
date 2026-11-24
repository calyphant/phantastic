import { describe, expect, it } from "vitest";
import { ApiError } from "#lib/api/index.ts";
import {
  connectionCode,
  connectionErrorText,
  connectionReason,
  isBlockedHost,
  isReported,
} from "./messages.ts";

const coded = (status: number, code: string, message = "server words") =>
  new ApiError({ status, code, detail: { code, message } });

describe("connection messages", () => {
  it("words the conflict and never shows the server's text for it", () => {
    const text = connectionErrorText(coded(409, "CONNECTION_CONFLICT", "dup key xyz"));
    expect(text).toBe("A connection with the same name or database endpoint already exists.");
  });

  it("adds detail.message as the reason for the reason-bearing codes", () => {
    const error = coded(422, "CONNECTION_TEST_FAILED", "certificate verify failed");
    expect(connectionReason(error)).toBe("certificate verify failed");
    expect(connectionErrorText(error)).toContain("Reason: certificate verify failed");
  });

  it("does not show detail.message for a code without a reason", () => {
    const error = coded(422, "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED", "internal words");
    expect(connectionReason(error)).toBeNull();
    expect(connectionErrorText(error)).not.toContain("internal words");
  });

  it("reports the codes that mean a bug", () => {
    expect(isReported(coded(500, "CONNECTION_URL_IDENTITY_MISMATCH"))).toBe(true);
    expect(isReported(coded(422, "CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE"))).toBe(true);
    expect(isReported(coded(409, "CONNECTION_CONFLICT"))).toBe(false);
  });

  it("reads the uncoded 500 as a blocked host", () => {
    const uncoded = new ApiError({ status: 500, code: "unknown" });
    expect(isBlockedHost(uncoded)).toBe(true);
    expect(connectionErrorText(uncoded)).toBe("This host cannot be reached from Calyphant.");
    expect(isBlockedHost(coded(500, "CONNECTION_URL_IDENTITY_MISMATCH"))).toBe(false);
  });

  it("falls back to the common message for a code it does not know", () => {
    const error = coded(422, "SOMETHING_NEW", "raw");
    expect(connectionCode(error)).toBeNull();
    expect(connectionErrorText(error)).not.toContain("raw");
  });

  it("words the keep-alive entitlement refusal", () => {
    const error = coded(403, "ENTITLEMENT_EXCEEDED");
    expect(connectionErrorText(error)).toBe("Keep-alive is not part of this workspace's plan.");
  });
});
