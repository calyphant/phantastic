import { describe, expect, it } from "vitest";
import { safeNext } from "./next.ts";

describe("safeNext", () => {
  it.each(["/workspaces", "/de/workspaces?x=1#a", "/w/abc/c/def"])("keeps %s", (v) =>
    expect(safeNext(v)).toBe(v)
  );
  it.each([
    "//evil.test",
    "/\\evil.test",
    "https://evil.test",
    "javascript:alert(1)",
    "workspaces",
    "",
    "/a\nb",
    "/%0d%0a" + "x".repeat(3000),
    null,
    undefined,
  ])("refuses %j", (v) => expect(safeNext(v as string)).toBeNull());
});
