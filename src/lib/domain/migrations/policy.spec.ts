import { describe, expect, it } from "vitest";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { POLICY_GROUPS, governanceTabs, isInherited, severityLabel } from "./policy.ts";

// Phase 6 tasks 48 to 50 (D20): the admin tabs join for owners and admins only; a field the
// explicit policy leaves silent reads Inherited, while an empty list is a set value.

describe("governanceTabs", () => {
  it("shows all four tabs to owners and admins, two to everyone else", () => {
    expect(governanceTabs("owner")).toEqual(["policy", "windows", "force", "diagnostics"]);
    expect(governanceTabs("admin")).toEqual(["policy", "windows", "force", "diagnostics"]);
    expect(governanceTabs("editor")).toEqual(["policy", "windows"]);
    expect(governanceTabs("viewer")).toEqual(["policy", "windows"]);
    expect(governanceTabs(null)).toEqual(["policy", "windows"]);
  });
});

describe("isInherited", () => {
  it("is inherited with no explicit policy, or a null field", () => {
    expect(isInherited(null, ["destructive"])).toBe(true);
    expect(isInherited(governancePolicy, null)).toBe(true);
    expect(isInherited(governancePolicy, undefined)).toBe(true);
  });

  it("is not inherited for a set value, including an empty list and false", () => {
    expect(isInherited(governancePolicy, ["destructive"])).toBe(false);
    expect(isInherited(governancePolicy, [])).toBe(false);
    expect(isInherited(governancePolicy, false)).toBe(false);
    expect(isInherited(governancePolicy, 0)).toBe(false);
  });
});

describe("severityLabel", () => {
  it("words each severity and shows an unknown one as given, never guessed", () => {
    expect(severityLabel("safe")).toBe("Safe");
    expect(severityLabel("lossy")).toBe("Lossy");
    expect(severityLabel("destructive")).toBe("Destructive");
    expect(severityLabel("total")).toBe("total");
  });
});

describe("POLICY_GROUPS", () => {
  it("covers every policy field the form edits, grouped as the plan names them", () => {
    expect(POLICY_GROUPS.map((group) => group.id)).toEqual([
      "review",
      "backups",
      "windows",
      "force",
      "branches",
      "revert",
      "retention",
      "redaction",
      "restore",
    ]);
    const keys = POLICY_GROUPS.flatMap((group) => group.fields.map((field) => field.key));
    // Every field is a real policy field: either on the fixture or one of the schema's optional
    // fields the fixture leaves out, so a typo'd key fails here instead of silently never saving.
    const optional: string[] = [
      "emergency_force_rewind_allowed",
      "handpick_max_tables",
      "pre_restore_local_only",
      "pre_restore_retention_days",
      "pre_restore_retention_hold_days",
      "pre_restore_snapshot_required",
      "restore_notification_channels",
      "restore_reconcile_max_severity",
      "rewind_allowed",
      "rewind_approval_role_min",
      "rewind_backup_freshness_minutes",
      "rewind_max_hops",
      "rewind_requires_reversible_only",
      "rollback_to_allowed",
    ];
    for (const key of keys) {
      expect(Object.hasOwn(governancePolicy, key) || optional.includes(key)).toBe(true);
    }
    expect(keys).toContain("min_approvals_by_risk");
    expect(keys).toContain("handpick_max_tables");
  });
});
