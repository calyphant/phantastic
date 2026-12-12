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
      findingDetails({
        workspace_id: "w0000000-0000-4000-8000-000000000001",
        connection_id: null,
        reason: "migration_series_missing",
        series_id: "s0000000-0000-4000-8000-000000000001",
        id: "f0000000-0000-4000-8000-000000000001",
        error: null,
      })
    ).toEqual([
      ["id", "f0000000-0000-4000-8000-000000000001"],
      ["reason", "migration_series_missing"],
      ["series_id", "s0000000-0000-4000-8000-000000000001"],
    ]);
  });
});
