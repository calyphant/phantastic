import { describe, expect, it } from "vitest";
import { AVATAR_MAX_BYTES, avatarFileProblem, initialsOf } from "./avatar.ts";

describe("avatarFileProblem (task 20, D12)", () => {
  it.each([
    [{ type: "image/png", size: 1000 }, null],
    [{ type: "image/webp", size: AVATAR_MAX_BYTES }, null],
    [{ type: "image/jpeg", size: AVATAR_MAX_BYTES + 1 }, "size"],
    [{ type: "image/gif", size: 10 }, "type"],
    [{ type: "", size: 10 }, "type"],
  ])("%j: %s", (file, expected) => {
    expect(avatarFileProblem(file)).toBe(expected);
  });
});

describe("initialsOf", () => {
  it("takes two initials, or the address's first letter", () => {
    expect(initialsOf("Ada Lovelace King", "a@x.io")).toBe("AL");
    expect(initialsOf("  ", "zed@x.io")).toBe("Z");
  });
});
