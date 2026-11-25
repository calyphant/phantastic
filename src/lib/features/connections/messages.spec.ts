import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "#lib/api/index.ts";
import {
  connectionCode,
  connectionErrorText,
  connectionReason,
  isBlockedHost,
  isReported,
  reportConnectionError,
  type ConnectionOperation,
} from "./messages.ts";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/sveltekit", () => ({ captureException }));

const coded = (status: number, code: string, message = "server words") =>
  new ApiError({ status, code, detail: { code, message } });
const uncoded500 = () => new ApiError({ status: 500, code: "unknown" });

const TESTS_HOST: ConnectionOperation[] = [
  "test",
  "create",
  "refresh",
  "switch-ssl-mode",
  "upload-ca-bundle",
];
const NO_TEST: ConnectionOperation[] = [
  "remove-ca-bundle",
  "update",
  "delete",
  "reonboard",
  "retry-baseline",
  "ping",
];
const BLOCKED = "This host cannot be reached from Calyphant.";

describe("connection messages", () => {
  beforeEach(() => captureException.mockClear());

  it("words the conflict and never shows the server's text for it", () => {
    const text = connectionErrorText(coded(409, "CONNECTION_CONFLICT", "dup key xyz"), "create");
    expect(text).toBe("A connection with the same name or database endpoint already exists.");
  });

  it("adds detail.message as the reason for the reason-bearing codes", () => {
    const error = coded(422, "CONNECTION_TEST_FAILED", "certificate verify failed");
    expect(connectionReason(error)).toBe("certificate verify failed");
    expect(connectionErrorText(error, "test")).toContain("Reason: certificate verify failed");
  });

  it("does not show detail.message for a code without a reason", () => {
    const error = coded(422, "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED", "internal words");
    expect(connectionReason(error)).toBeNull();
    expect(connectionErrorText(error, "create")).not.toContain("internal words");
  });

  it("knows the codes that mean a bug", () => {
    expect(isReported(coded(500, "CONNECTION_URL_IDENTITY_MISMATCH"))).toBe(true);
    expect(isReported(coded(422, "CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE"))).toBe(true);
    expect(isReported(coded(409, "CONNECTION_CONFLICT"))).toBe(false);
  });

  it.each(TESTS_HOST)(
    "reads the uncoded 500 of %s, which runs the test, as a blocked host",
    (op) => {
      expect(isBlockedHost(uncoded500(), op)).toBe(true);
      expect(connectionErrorText(uncoded500(), op)).toBe(BLOCKED);
      expect(reportConnectionError(uncoded500(), op)).toBe(false);
      expect(captureException).not.toHaveBeenCalled();
    }
  );

  it.each(NO_TEST)("reads the uncoded 500 of %s as a server failure and reports it", (op) => {
    expect(isBlockedHost(uncoded500(), op)).toBe(false);
    expect(connectionErrorText(uncoded500(), op)).not.toBe(BLOCKED);
    expect(reportConnectionError(uncoded500(), op)).toBe(true);
    expect(captureException).toHaveBeenCalledTimes(1);
    const [, hint] = captureException.mock.calls[0];
    expect(hint.tags).toMatchObject({ area: "connections", action: op, status: "500" });
  });

  it("reads CONNECTION_URL_REJECTED as a blocked host on any call", () => {
    expect(isBlockedHost(coded(400, "CONNECTION_URL_REJECTED"), "delete")).toBe(true);
    expect(connectionErrorText(coded(400, "CONNECTION_URL_REJECTED"), "ping")).toBe(BLOCKED);
  });

  it("reports the coded 500 of the SSL-mode switch, and never as a blocked host", () => {
    const error = coded(500, "CONNECTION_URL_IDENTITY_MISMATCH");
    expect(isBlockedHost(error, "switch-ssl-mode")).toBe(false);
    expect(reportConnectionError(error, "switch-ssl-mode")).toBe(true);
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("reports a bug code on a 4xx, and nothing for an answer the person can act on", () => {
    expect(
      reportConnectionError(coded(422, "CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE"), "create")
    ).toBe(true);
    expect(reportConnectionError(coded(409, "CONNECTION_CONFLICT"), "update")).toBe(false);
    expect(reportConnectionError(coded(403, "ENTITLEMENT_EXCEEDED"), "update")).toBe(false);
    expect(reportConnectionError(new ApiError({ status: 429, code: "rate_limited" }), "ping")).toBe(
      false
    );
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("sends no URL, PEM or server text in a report", () => {
    const error = new ApiError({
      status: 503,
      code: "unknown",
      detail: { message: "postgresql://u:secret@db/x -----BEGIN CERTIFICATE-----" },
    });
    reportConnectionError(error, "delete");
    expect(JSON.stringify(captureException.mock.calls)).not.toMatch(/secret|BEGIN CERTIFICATE/);
  });

  it("falls back to the common message for a code it does not know", () => {
    const error = coded(422, "SOMETHING_NEW", "raw");
    expect(connectionCode(error)).toBeNull();
    expect(connectionErrorText(error, "update")).not.toContain("raw");
  });

  it("words the keep-alive entitlement refusal", () => {
    const error = coded(403, "ENTITLEMENT_EXCEEDED");
    expect(connectionErrorText(error, "update")).toBe(
      "Keep-alive is not part of this workspace's plan."
    );
  });

  it("words the oversized CA bundle (413)", () => {
    const error = coded(413, "CA_BUNDLE_TOO_LARGE");
    expect(connectionErrorText(error, "upload-ca-bundle")).not.toBe(BLOCKED);
    expect(connectionCode(error)).toBe("CA_BUNDLE_TOO_LARGE");
  });
});
