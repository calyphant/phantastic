import { describe, expect, it } from "vitest";
import { activityEvents } from "#lib/testing/api/fixtures/migrations.ts";
import { activityEntry, eventTypeLabel } from "./events.ts";

// Phase 6 task 76 (D30): every member of the `GET .../events` union is narrowed on its
// discriminator and worded from its payload, and a legacy row is shown as recorded.

describe("activityEntry", () => {
  it("words every distinct event type in the fixture", () => {
    const entries = activityEvents.map(activityEntry);
    expect(entries).toHaveLength(46);
    for (const entry of entries) {
      expect(entry.label).toBeTruthy();
      expect(entry.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(entry.id).toBeTruthy();
    }
    const byType = new Map(entries.map((entry) => [entry.type, entry]));
    expect(byType.get("migration_approval_requested")?.summary).toBe(
      "Approval requested — 2 approvals required: Drop column; Needs a second pair of eyes"
    );
    expect(byType.get("migration_approval_cancelled")?.summary).toBe(
      "The SQL changed, so the request is withdrawn."
    );
    expect(byType.get("migration_force_applied")?.summary).toBe(
      "Force-applied by owner: Outage fix, approved out of band."
    );
    expect(byType.get("migration_governance_policy_updated")?.summary).toBe(
      "Policy updated to version 4"
    );
    expect(byType.get("migration_apply_failed")?.summary).toContain("note_205");
    expect(byType.get("migration_promotion_imported")?.summary).toBe("2 migrations imported");
    expect(byType.get("migration_promotion_item_failed")?.summary).toBe(
      "Target migration not found."
    );
    expect(byType.get("migration_promotion_drift_checked")?.summary).toBe("Drift check: Clean");
    expect(byType.get("migration_series_created")?.summary).toBe(
      "Created series feature-x, 3 migrations copied"
    );
    expect(byType.get("migration_series_merged")?.summary).toBe(
      "1 migration moved, squashed into one"
    );
    expect(byType.get("migration_split")?.summary).toBe("2 new migrations");
    expect(byType.get("migration_conflict_detected")?.summary).toBe("1 conflict detected");
    expect(byType.get("migration_conflict_converted_to_rename")?.summary).toBe(
      "The email column is a rename, not a new column."
    );
    expect(byType.get("external_drift_detected")?.summary).toBe("Schema epoch 7");
    expect(byType.get("connection_access_changed")?.summary).toBe(
      "Write access allowed → blocked (no write privileges)"
    );
    expect(byType.get("drift_scan_failing")?.summary).toBe(
      "Drift scan failing — TIMEOUT, 3 consecutive failures"
    );
  });

  it("says when a decision was a solo self-approval (2026-12-13)", () => {
    type ActivityItem = (typeof activityEvents)[number];
    const decision = (type: "migration_approval_approved" | "migration_approval_rejected") => {
      const found = activityEvents.find(
        (item): item is Extract<ActivityItem, { event_type: typeof type }> =>
          "event_type" in item && item.event_type === type
      );
      if (!found) throw new Error(`missing fixture event ${type}`);
      return found;
    };
    const approved = decision("migration_approval_approved");
    expect(activityEntry(approved).summary).toBeNull();
    const solo = structuredClone(approved);
    solo.payload = { ...solo.payload, solo_self_approval: true };
    expect(activityEntry(solo).summary).toBe(
      "Approved by its own author — the only member of the workspace"
    );
    const rejected = decision("migration_approval_rejected");
    const soloRejected = structuredClone(rejected);
    soloRejected.payload = { ...soloRejected.payload, solo_self_approval: true };
    expect(activityEntry(soloRejected).summary).toBe(
      "Rejected by its own author — the only member of the workspace"
    );
  });

  it("lists redacted fields instead of hiding them", () => {
    const entry = activityEvents
      .map(activityEntry)
      .find((item) => item.type === "migration_force_applied");
    expect(entry?.redacted).toEqual(["payload.reason"]);
  });

  it("shows a legacy row as recorded, with its original type and stored payload", () => {
    const entry = activityEvents
      .map(activityEntry)
      .find((item) => item.type === "migration_created");
    expect(entry?.recorded).toBe(true);
    expect(entry?.summary).toBeNull();
    expect(entry?.payload).toEqual({
      label: "Add audit events",
      up_sql: "CREATE TABLE audit_events (id UUID);",
    });
  });

  it("labels a type by its words", () => {
    expect(eventTypeLabel("migration_apply_failed")).toBe("Migration apply failed");
    expect(eventTypeLabel("legacy_unclassified")).toBe("Legacy unclassified");
  });
});
