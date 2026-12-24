import { describe, expect, it } from "vitest";
import { canActivateSeries } from "./roles.ts";

// Phase 6 task 2 (D3).

const listed = { active_series_switch_allowed_roles: ["owner", "admin", "editor"] as const };
const unlisted = { active_series_switch_allowed_roles: ["owner", "admin"] as const };

describe("canActivateSeries", () => {
  it.each([
    ["an editor listed", "editor", listed, true],
    ["an editor not listed", "editor", unlisted, false],
    ["an admin not listed", "admin", unlisted, true],
    ["an owner not listed", "owner", unlisted, true],
    [
      "a viewer listed",
      "viewer",
      { active_series_switch_allowed_roles: ["viewer", "editor"] },
      false,
    ],
    ["an unknown role", "superuser", listed, false],
  ] as const)("%s", (_name, role, policy, expected) => {
    expect(
      canActivateSeries(role, {
        active_series_switch_allowed_roles: [...policy.active_series_switch_allowed_roles],
      })
    ).toBe(expected);
  });

  it("waits for the policy before answering an editor, but not an admin", () => {
    expect(canActivateSeries("editor", undefined)).toBeUndefined();
    expect(canActivateSeries("admin", undefined)).toBe(true);
  });
});
