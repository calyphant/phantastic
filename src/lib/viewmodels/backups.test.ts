import { describe, expect, it } from "vitest";
import {
  isSessionTerminal,
  toBackupStatusView,
  toBackupViewModel,
  toHealthBadge,
  toRestoreActionViews,
  toSessionStateKind,
} from "./backups";
import type { BackupsBackupRecord, BackupsHealthResponse } from "#lib/api/types.ts";

function record(overrides: Partial<BackupsBackupRecord> = {}): BackupsBackupRecord {
  return {
    id: "b1",
    label: "nightly",
    format: "calyph",
    status: "completed",
    size_bytes: 1024,
    part_count: 1,
    total_rows: 10,
    schema_version: "abc123def456",
    schema_order_index: 5,
    head_migration_id: null,
    series_id: null,
    schema_fingerprint: null,
    sealed_at: "2026-09-13T00:00:00+00:00",
    error: "boom",
    created_at: "2026-09-13T00:00:00+00:00",
    completed_at: null,
    ...overrides,
  } as BackupsBackupRecord;
}

describe("toBackupStatusView", () => {
  it("maps every documented status", () => {
    expect(toBackupStatusView("pending").kind).toBe("pending");
    expect(toBackupStatusView("running").kind).toBe("running");
    expect(toBackupStatusView("completed").label).toBe("Done");
    expect(toBackupStatusView("failed").kind).toBe("failed");
    expect(toBackupStatusView("restored").kind).toBe("restored");
  });

  it("falls back typed on unknown statuses", () => {
    const view = toBackupStatusView("archived");
    expect(view.kind).toBe("unknown");
    expect(view.raw).toBe("archived");
  });
});

describe("toBackupViewModel", () => {
  it("derives capabilities for a completed sql backup", () => {
    const vm = toBackupViewModel(record({ format: "sql" }));
    expect(vm.capabilities.canDownload).toBe(true);
    expect(vm.capabilities.canRestore).toBe(true);
    expect(vm.capabilities.canDelete).toBe(true);
    expect(vm.capabilities.canDrill).toBe(true);
    expect(vm.schemaVersionShort).toBe("abc123de");
    expect(vm.blockers).toEqual([]);
  });

  it("blocks mutations while in progress and explains why", () => {
    const vm = toBackupViewModel(record({ status: "running" }));
    expect(vm.capabilities.canRestore).toBe(false);
    expect(vm.capabilities.isInProgress).toBe(true);
    expect(vm.blockers[0]).toMatchObject({ code: "backup_in_progress", label: expect.any(String) });
    expect(vm.blockers[0].message).toBeTypeOf("string");
  });

  it("carries unknown statuses as structured blockers", () => {
    const vm = toBackupViewModel(record({ status: "archived" as BackupsBackupRecord["status"] }));
    expect(vm.blockers.some((b) => b.code === "unknown_backend_status")).toBe(true);
  });
});

describe("toRestoreActionViews", () => {
  it("enables ready actions and surfaces reasons for the rest", () => {
    const views = toRestoreActionViews([
      { action: "handpick", status: "ready", reason: null, code: null, max_severity: "safe" },
      {
        action: "rewind_then_restore",
        status: "blocked",
        reason: "No anchor",
        code: null,
        max_severity: null,
      },
    ]);
    expect(views[0]).toMatchObject({ action: "handpick", enabled: true, title: "Handpick tables" });
    expect(views[1]).toMatchObject({ enabled: false, reason: "No anchor" });
  });
});

describe("toHealthBadge", () => {
  const base: BackupsHealthResponse = {
    checks: [],
    drill_supported: true,
    drill_reason: null,
    unreachable_since: null,
  };

  it("prefers the drill verdict and never attaches a caveat to it", () => {
    const badge = toHealthBadge({
      ...base,
      checks: [
        { kind: "lite", outcome: "present_verified", details: {}, caveat: "c", created_at: "" },
        {
          kind: "full_drill",
          outcome: "restore_succeeded",
          details: {},
          caveat: null,
          created_at: "",
        },
      ],
    });
    expect(badge).toEqual({ kind: "restores_cleanly", label: "Restores cleanly", caveat: null });
  });

  it("treats legacy healthy like present_verified with its caveat", () => {
    const badge = toHealthBadge({
      ...base,
      checks: [{ kind: "lite", outcome: "healthy", details: {}, caveat: "c", created_at: "" }],
    });
    expect(badge.kind).toBe("present_verified");
    expect(badge.caveat).toBe("c");
  });

  it("badges unreachable from the flag without scanning checks", () => {
    const badge = toHealthBadge({ ...base, unreachable_since: "2026-09-14T00:00:00+00:00" });
    expect(badge.kind).toBe("unreachable");
  });

  it("falls back typed on unknown drill outcomes", () => {
    const badge = toHealthBadge({
      ...base,
      checks: [
        {
          kind: "full_drill",
          outcome: "melted" as unknown as "restore_failed",
          details: {},
          caveat: null,
          created_at: "",
        },
      ],
    });
    expect(badge.kind).toBe("unknown");
  });
});

describe("session states", () => {
  it("maps every documented state and falls back typed", () => {
    expect(toSessionStateKind("snapshot_downloaded")).toBe("snapshot_downloaded");
    expect(toSessionStateKind("warp")).toBe("unknown");
    expect(isSessionTerminal("committed")).toBe(true);
    expect(isSessionTerminal("aborted_snapshot_expired")).toBe(true);
    expect(isSessionTerminal("applying")).toBe(false);
  });
});
