import { describe, expect, it } from "vitest";
import { migrationRow, SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import {
  dataLossRiskLabel,
  migrationReversibilityLabel,
  migrationRollbackAllowed,
  migrationRollbackBlocker,
  reasonValid,
  reversibilityLabel,
  revertPaths,
  revertTargets,
  rollbackBlockerLabel,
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

describe("rollbackBlockerLabel", () => {
  it("words every blocker code, never the raw code", () => {
    expect(rollbackBlockerLabel("BASELINE_ROLLBACK_FORBIDDEN")).toBe(
      "Baseline migrations cannot be rolled back."
    );
    expect(rollbackBlockerLabel("ROLLBACK_BLOCKED_BY_BASELINE")).toContain(
      "A later baseline freezes this history."
    );
    expect(rollbackBlockerLabel("DRIFT_CAPTURE_ROLLBACK_BARRIER")).toContain(
      "An outside change sits in the way."
    );
    expect(rollbackBlockerLabel("DOWN_SQL_MISSING")).toContain("no rollback SQL");
    expect(rollbackBlockerLabel("RESTORE_RECORD")).toContain("informational restore record");
    expect(rollbackBlockerLabel("INVALID_MIGRATION_SQL")).toContain("cannot run as written");
  });
});

describe("migrationReversibilityLabel and migrationRollbackAllowed", () => {
  it("words every record reversibility, and null for none", () => {
    expect(migrationReversibilityLabel("reversible")).toBe("Reversible");
    expect(migrationReversibilityLabel("snapshot_required")).toBe("Needs a snapshot to undo");
    expect(migrationReversibilityLabel("irreversible")).toBe("Cannot be rolled back");
    expect(migrationReversibilityLabel(undefined)).toBeNull();
  });

  it("allows a rollback only when reversible or unknown", () => {
    expect(migrationRollbackAllowed({ reversibility: "reversible" })).toBe(true);
    expect(migrationRollbackAllowed({ reversibility: undefined })).toBe(true);
    expect(migrationRollbackAllowed({ reversibility: "snapshot_required" })).toBe(false);
    expect(migrationRollbackAllowed({ reversibility: "irreversible" })).toBe(false);
  });

  it("names the blocker when the record refuses, in words", () => {
    expect(
      migrationRollbackBlocker({
        reversibility: "irreversible",
        rollback_blocker: "RESTORE_RECORD",
      })
    ).toContain("informational restore record");
    // No blocker code: the reversibility itself is the reason.
    expect(
      migrationRollbackBlocker({ reversibility: "snapshot_required", rollback_blocker: null })
    ).toBe("Needs a snapshot to undo");
    expect(
      migrationRollbackBlocker({ reversibility: "reversible", rollback_blocker: null })
    ).toBeNull();
  });
});
describe("dataLossRiskLabel", () => {
  it("words both data-loss risks", () => {
    expect(dataLossRiskLabel("none")).toBe("No data loss");
    expect(dataLossRiskLabel("lossy")).toBe("May lose data");
  });
});
