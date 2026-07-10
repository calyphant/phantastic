// scripts/auth-session-recovery.test.ts
import { describe, it, expect } from "vitest";
import { tokenExpiresInMs, planTokenRefresh } from "../src/lib/utils/auth-refresh-schedule";
import { isAuthFailureStatus } from "../src/lib/utils/auth-failure";

function makeToken(expSeconds: number | null): string {
  const payload = JSON.stringify(
    expSeconds === null ? { sub: "u" } : { sub: "u", exp: expSeconds }
  );
  const b64 = Buffer.from(payload, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `header.${b64}.signature`;
}

const NOW = Math.floor(Date.now() / 1000);
const FUTURE = makeToken(NOW + 600);
const SOON = makeToken(NOW + 60);
const EXPIRED = makeToken(NOW - 10);

describe("tokenExpiresInMs", () => {
  it("returns null for missing/unreadable tokens", () => {
    expect(tokenExpiresInMs(null)).toBeNull();
    expect(tokenExpiresInMs("not-a-token")).toBeNull();
    expect(tokenExpiresInMs(makeToken(null))).toBeNull();
  });

  it("returns 0 for an already-expired token", () => {
    expect(tokenExpiresInMs(EXPIRED)).toBe(0);
  });

  it("returns a positive ms value for a future token", () => {
    const ms = tokenExpiresInMs(FUTURE);
    expect(ms).not.toBeNull();
    expect(ms!).toBeGreaterThan(590_000);
    expect(ms!).toBeLessThanOrEqual(600_000);
  });
});

describe("planTokenRefresh", () => {
  it("returns no scope when neither token exists", () => {
    const plan = planTokenRefresh(null, null);
    expect(plan.scope).toBeNull();
    expect(plan.delayMs).toBe(Number.POSITIVE_INFINITY);
  });

  it("tracks a single account token", () => {
    const plan = planTokenRefresh(FUTURE, null);
    expect(plan.scope).toBe("account");
    expect(plan.delayMs).toBeGreaterThan(0);
  });

  it("tracks a single workspace token", () => {
    const plan = planTokenRefresh(null, FUTURE);
    expect(plan.scope).toBe("workspace");
  });

  it("refreshes the soonest-expiring token (account earlier)", () => {
    const plan = planTokenRefresh(SOON, FUTURE);
    expect(plan.scope).toBe("account");
  });

  it("refreshes the soonest-expiring token (workspace earlier)", () => {
    const plan = planTokenRefresh(FUTURE, SOON);
    expect(plan.scope).toBe("workspace");
  });

  it("fires immediately for an expired token", () => {
    const plan = planTokenRefresh(EXPIRED, null);
    expect(plan.scope).toBe("account");
    expect(plan.delayMs).toBe(0);
  });
});

describe("isAuthFailureStatus", () => {
  it("treats any 401 as recoverable", () => {
    expect(isAuthFailureStatus(401, "Token has expired.")).toBe(true);
    expect(isAuthFailureStatus(401, "Token has been revoked.")).toBe(true);
    expect(isAuthFailureStatus(401, null)).toBe(true);
  });

  it("treats the account-scope 403 as recoverable", () => {
    expect(
      isAuthFailureStatus(403, "Interactive account access token required for workspace listing.")
    ).toBe(true);
  });

  it("does not treat other 403s as recoverable", () => {
    expect(isAuthFailureStatus(403, "Workspace not found or you don't have access.")).toBe(false);
    expect(isAuthFailureStatus(403, "Share-link guests cannot perform account operations.")).toBe(
      false
    );
    expect(isAuthFailureStatus(403, "This action is not allowed.")).toBe(false);
  });

  it("ignores non-auth statuses", () => {
    expect(isAuthFailureStatus(200, "ok")).toBe(false);
    expect(isAuthFailureStatus(400, "invalid token type")).toBe(false);
    expect(isAuthFailureStatus(404, "not found")).toBe(false);
    expect(isAuthFailureStatus(429, "rate limited")).toBe(false);
  });
});
