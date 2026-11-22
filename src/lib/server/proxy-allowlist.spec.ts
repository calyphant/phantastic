import { describe, expect, it } from "vitest";
import { ACCOUNT, workspace } from "#lib/api/index.ts";
import { isAllowed, staffOnly, supportOnly, upstreamPath } from "./proxy-allowlist.ts";

const WS = workspace("0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10");

describe("isAllowed", () => {
  it("allows listed prefixes for either scope", () => {
    expect(isAllowed("users/me", ACCOUNT)).toBe(true);
    expect(isAllowed("connections", WS)).toBe(true);
    expect(isAllowed("migrations/abc/series", WS)).toBe(true);
  });

  it("never proxies token handling, internal or health routes", () => {
    for (const path of ["auth/login", "auth/refresh", "internal/sync/x", "health"]) {
      expect(isAllowed(path, ACCOUNT)).toBe(false);
    }
  });

  it("rejects traversal and empty segments", () => {
    expect(isAllowed("users/../auth/login", ACCOUNT)).toBe(false);
    expect(isAllowed("users//me", ACCOUNT)).toBe(false);
    expect(isAllowed("", ACCOUNT)).toBe(false);
  });

  it("rejects a workspace scope that is not a uuid", () => {
    expect(isAllowed("connections", workspace("nope"))).toBe(false);
  });

  it("allows the staff, support and workspace settings prefixes, still refusing traversal", () => {
    expect(isAllowed("admin/users", ACCOUNT)).toBe(true);
    expect(isAllowed("support/session", ACCOUNT)).toBe(true);
    expect(isAllowed("workspaces/abc/support-access", WS)).toBe(true);
    expect(isAllowed("admin/../auth/login", ACCOUNT)).toBe(false);
    expect(isAllowed("support/../internal/x", ACCOUNT)).toBe(false);
    expect(isAllowed("internal/x", ACCOUNT)).toBe(false);
  });
});

describe("token fences", () => {
  it("names support/session and nothing else as support-only", () => {
    expect(supportOnly("support/session")).toBe(true);
    expect(supportOnly("support/session/connections")).toBe(true);
    expect(supportOnly("support/sessions")).toBe(false);
    expect(supportOnly("support/access-requests")).toBe(false);
    expect(supportOnly("teams/session")).toBe(false);
  });

  it("names admin and the rest of support as staff-only", () => {
    expect(staffOnly("admin/users")).toBe(true);
    expect(staffOnly("support/access-requests")).toBe(true);
    expect(staffOnly("support/session")).toBe(false);
    expect(staffOnly("users/me")).toBe(false);
  });
});

describe("upstreamPath", () => {
  it("encodes each segment so no separator or dot segment appears that was not checked", () => {
    expect(upstreamPath("users/x\\..\\auth")).toBe("users/x%5C..%5Cauth");
    expect(upstreamPath("users/%2e%2e/auth")).toBe("users/%252e%252e/auth");
    expect(new URL(`http://api/api/v1/${upstreamPath("users/%2e%2e/auth/login")}`).pathname).toBe(
      "/api/v1/users/%252e%252e/auth/login"
    );
  });

  it("leaves an ordinary path as it was", () => {
    expect(upstreamPath("migrations/abc/series")).toBe("migrations/abc/series");
  });
});
