import { describe, expect, it } from "vitest";
import { migrationRow, SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import {
  dataLossRiskLabel,
  reasonValid,
  reversibilityLabel,
  revertPaths,
  revertTargets,
} from "./revert.ts";

// Phase 6 task 71 (D29): the revert page's rules — the reason's length, which paths the policy
// opens, which rows can be a target, and the words for reversibility and data-loss risk.

describe("reasonValid", () => {
  it("accepts 10 to 2000 characters after trimming", () => {
    expect(reasonValid("nine char")).toBe(false);
    expect(reasonValid("  ten chars!")).toBe(true);
    expect(reasonValid("x".repeat(2000))).toBe(true);
    expect(reasonValid("x".repeat(2001))).toBe(false);
    expect(reasonValid("   ")).toBe(false);
  });
});

describe("revertPaths", () => {
  it("opens a path only when its policy field is true", () => {
    expect(revertPaths({ rollback_to_allowed: true, rewind_allowed: true })).toEqual({
      rollbackTo: true,
      rewind: true,
    });
    expect(revertPaths({ rollback_to_allowed: false, rewind_allowed: true })).toEqual({
      rollbackTo: false,
      rewind: true,
    });
    expect(revertPaths({})).toEqual({ rollbackTo: false, rewind: false });
    expect(revertPaths(null)).toEqual({ rollbackTo: false, rewind: false });
    expect(revertPaths(undefined)).toEqual({ rollbackTo: false, rewind: false });
  });
});

describe("revertTargets", () => {
  const applied = migrationRow(1, { execution_status: "applied", applied: true });
  const pending = migrationRow(2, { execution_status: "pending" });
  const rolledBack = migrationRow(3, {
    execution_status: "applied",
    applied: false,
    rolled_back_at: "2026-11-02T00:00:00.000Z",
  });
  const otherBranch = migrationRow(4, {
    execution_status: "applied",
    applied: true,
    series_id: SERIES.billing.id,
  });

  it("offers only applied rows of the active branch", () => {
    expect(revertTargets([applied, pending, rolledBack, otherBranch], SERIES.main.id)).toEqual([
      applied,
    ]);
  });

  it("offers nothing without an active branch", () => {
    expect(revertTargets([applied], null)).toEqual([]);
  });
});

describe("reversibilityLabel", () => {
  it("words every reversibility value", () => {
    expect(reversibilityLabel("reversible")).toBe("Reversible");
    expect(reversibilityLabel("snapshot_required")).toBe("Needs a snapshot to undo");
    expect(reversibilityLabel("noop")).toBe("Already at the target");
  });
});

describe("dataLossRiskLabel", () => {
  it("words both data-loss risks", () => {
    expect(dataLossRiskLabel("none")).toBe("No data loss");
    expect(dataLossRiskLabel("lossy")).toBe("May lose data");
  });
});
