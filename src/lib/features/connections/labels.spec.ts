import { describe, expect, it } from "vitest";
import {
  advisoryLabel,
  baselineErrorLabel,
  isSslMode,
  providerLabel,
  severityLabel,
  shortFingerprint,
  sslModeLabel,
  tlsModeOf,
} from "./labels.ts";

describe("connection labels", () => {
  it("words every known value and nothing else", () => {
    expect(providerLabel("aws_rds")).toBe("Amazon RDS");
    expect(providerLabel("digitalocean")).toBeNull();
    expect(sslModeLabel("verify-full")).toBeTruthy();
    expect(sslModeLabel("verify_full")).toBeNull();
    expect(advisoryLabel("SSL_REQUIRE_NO_CA_VERIFY")).toBeTruthy();
    expect(advisoryLabel("NEW")).toBeNull();
    expect(severityLabel("critical")).toBeNull();
    expect(baselineErrorLabel("UNCLASSIFIED")).toBeTruthy();
    expect(baselineErrorLabel(null)).toBeNull();
    expect(providerLabel("__proto__")).toBeNull();
  });

  it("reads the TLS mode from ssl_mode only, and null as unknown", () => {
    expect(tlsModeOf({ ssl_mode: "require" })).toBe("require");
    expect(tlsModeOf({ ssl_mode: null })).toBeNull();
    expect(tlsModeOf({ ssl_mode: "bogus" as never })).toBeNull();
    expect(isSslMode("prefer")).toBe(true);
  });

  it("shortens a fingerprint to sha256 and 12 hex characters", () => {
    expect(shortFingerprint("sha256:ABCDEF0123456789ABCDEF")).toBe("sha256:ABCDEF012345");
    expect(shortFingerprint("AB:CD:EF:01:23:45:67:89")).toBe("sha256:ABCDEF012345");
  });
});
