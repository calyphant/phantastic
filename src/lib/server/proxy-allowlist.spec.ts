import { describe, expect, it } from "vitest";
import { ACCOUNT, workspace } from "#lib/api/index.ts";
import { isAllowed } from "./proxy-allowlist.ts";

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

  it("sends staff routes only with an account token", () => {
    expect(isAllowed("admin/users", ACCOUNT)).toBe(true);
    expect(isAllowed("admin/users", WS)).toBe(false);
  });

  it("rejects traversal and empty segments", () => {
    expect(isAllowed("users/../auth/login", ACCOUNT)).toBe(false);
    expect(isAllowed("users//me", ACCOUNT)).toBe(false);
    expect(isAllowed("", ACCOUNT)).toBe(false);
  });

  it("rejects a workspace scope that is not a uuid", () => {
    expect(isAllowed("connections", workspace("nope"))).toBe(false);
  });
});
