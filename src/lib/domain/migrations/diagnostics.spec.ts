import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_CHECKS, findingDetails } from "./diagnostics.ts";

// Phase 6 task 55: the report is a closed object of twelve checks; a finding is listed by its
// id and the fields that say what it is about.

describe("DIAGNOSTIC_CHECKS", () => {
  it("names all twelve checks of the rollout contract", () => {
    expect(DIAGNOSTIC_CHECKS.map((check) => check.key)).toEqual([
      "orphaned_series_ids",
      "expired_approvals_not_marked_expired",
      "malformed_schema_change_metadata",
      "missing_approval_records_for_review_required_migrations",
      "invalid_parent_chains",
      "stale_apply_leases",
      "promotion_runs_stuck_non_terminal",
      "governance_policies_invalid",
      "migration_event_backfill_boundaries",
      "notification_outbox_failures_phase7_events",
      "projection_cache_stale",
      "retention_exceeded",
    ]);
  });
});

describe("findingDetails", () => {
  it("leads with the id and leaves out scope and nulls", () => {
    expect(
      findingDetails(
        {
          workspace_id: "w0000000-0000-4000-8000-000000000001",
          connection_id: null,
          reason: "migration_series_missing",
          series_id: "s0000000-0000-4000-8000-000000000001",
          id: "f0000000-0000-4000-8000-000000000001",
          error: null,
        },
        "en"
      )
    ).toEqual([
      {
        key: "id",
        label: "ID",
        value: "f0000000-0000-4000-8000-000000000001",
        mono: true,
      },
      {
        key: "reason",
        label: "Reason",
        value: "migration_series_missing",
        mono: false,
      },
      {
        key: "series_id",
        label: "Series",
        value: "s0000000-0000-4000-8000-000000000001",
        mono: true,
      },
    ]);
  });

  it("formats timestamps and words risk, severity, status and type, never raw", () => {
    const details = findingDetails(
      {
        id: "f0000000-0000-4000-8000-000000000002",
        expires_at: "2026-12-01T00:00:00.000Z",
        risk_level: "destructive",
        conflict_severity: "hard_block",
        status: "dead_lettered",
        type: "force_apply_audit",
        retention_days: 30,
      },
      "en"
    );
    const byKey = Object.fromEntries(details.map((detail) => [detail.key, detail]));
    expect(byKey.expires_at?.value).toContain("Dec 1, 2026");
    expect(byKey.expires_at?.value).not.toContain("2026-12-01T00:00:00.000Z");
    expect(byKey.expires_at?.datetime).toBe("2026-12-01T00:00:00.000Z");
    expect(byKey.expires_at?.label).toBe("Expires");
    expect(byKey.risk_level?.value).toBe("Destructive");
    expect(byKey.conflict_severity?.value).toBe("Blocks apply");
    expect(byKey.status?.value).toBe("Dead lettered");
    expect(byKey.type?.value).toBe("Force-apply audit");
    expect(byKey.retention_days?.value).toBe("30");
  });

  it("keeps an unknown field's wire name, never a guessed label", () => {
    const details = findingDetails(
      { id: "f0000000-0000-4000-8000-000000000003", new_field: "x" },
      "en"
    );
    expect(details[1]).toEqual({
      key: "new_field",
      label: "new_field",
      value: "x",
      mono: false,
    });
  });
});
