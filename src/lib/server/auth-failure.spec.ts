import { describe, expect, it } from "vitest";
import { classifyAuthFailure, endsSession } from "./auth-failure.ts";

describe("classifyAuthFailure", () => {
  it.each([
    ["Token has expired.", "expired"],
    ["Token has been revoked.", "revoked"],
    ["Workspace token has been revoked.", "workspace_revoked"],
    ["Refresh token has been revoked.", "refresh_revoked"],
  ] as const)("reads %s", (detail, expected) => {
    expect(classifyAuthFailure({ detail })).toBe(expected);
    expect(classifyAuthFailure({ error: detail.toUpperCase() })).toBe(expected);
  });

  it("treats anything else as other", () => {
    expect(classifyAuthFailure({ detail: "Not authenticated" })).toBe("other");
    expect(classifyAuthFailure(null)).toBe("other");
    expect(classifyAuthFailure("Token has expired.")).toBe("other");
  });

  it("ends the session only for revoked tokens", () => {
    expect(endsSession("revoked")).toBe(true);
    expect(endsSession("refresh_revoked")).toBe(true);
    expect(endsSession("expired")).toBe(false);
    expect(endsSession("workspace_revoked")).toBe(false);
  });
});
