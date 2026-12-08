import { describe, expect, it } from "vitest";
import { conflictLinks, resolveStrategies } from "./conflicts.ts";

// Phase 6 task 14 (D16, D17).

const options = ["apply_predecessor_first", "rebase", "split", "skip", "refresh"];

describe("conflict options", () => {
  it("keeps the resolve strategies in the server's order", () => {
    expect(resolveStrategies(options, { canSplit: true })).toEqual(["rebase", "split", "skip"]);
  });

  it("drops split when the detail has no statements", () => {
    expect(resolveStrategies(options, { canSplit: false })).toEqual(["rebase", "skip"]);
  });

  it("makes the other options links", () => {
    expect(conflictLinks(options)).toEqual(["apply_predecessor_first", "refresh"]);
  });
});
