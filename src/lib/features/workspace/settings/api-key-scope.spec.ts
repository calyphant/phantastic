import { describe, expect, it } from "vitest";
import { effectiveRole } from "./api-key-scope.ts";

// A key acts as the lower of its scope and the owner's live role (users.md, D3).

describe("effectiveRole", () => {
  it.each([
    ["read", "owner", "viewer"],
    ["write", "owner", "editor"],
    ["admin", "owner", "owner"],
    ["admin", "admin", "admin"],
    ["write", "viewer", "viewer"],
    ["admin", "editor", "editor"],
    ["read", "viewer", "viewer"],
  ] as const)("a %s key of an %s acts as %s", (scope, role, expected) => {
    expect(effectiveRole(scope, role)).toBe(expected);
  });
});
