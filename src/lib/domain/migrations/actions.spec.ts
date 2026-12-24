import { describe, expect, it } from "vitest";
import type { Access } from "#lib/domain/access/can.ts";
import { governedRow, migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { rowActions, type RowContext } from "./actions.ts";

// Phase 6 task 13 (D6): actions come from the row and nothing else; every reason that holds is
// listed; governance reasons appear only when their field is present.

const allowed: Access = { allowed: true };
const hidden: Access = {
  allowed: false,
  presentation: "hidden",
  blocker: { code: "role_required", label: "Needs Editor" },
};
const readOnly: Access = {
  allowed: false,
  presentation: "disabled",
  blocker: { code: "read_only_connection", label: "Read-only connection" },
};

const ctx = (extra: Partial<RowContext> = {}): RowContext => ({
  apply: allowed,
  create: allowed,
  revert: allowed,
  lease: { applying: false },
  formatTime: (iso) => iso,
  ...extra,
});

const ids = (row: Parameters<typeof rowActions>[0], c = ctx()) =>
  rowActions(row, c).map((a) => `${a.id}:${a.enabled ? "on" : "off"}`);

describe("rowActions by execution_status", () => {
  it.each([
    ["pending", migrationRow(1), ["apply:on", "delete:on"]],
    ["applied", migrationRow(1, { execution_status: "applied", applied: true }), ["rollback:on"]],
    [
      "failed",
      migrationRow(1, { execution_status: "failed", error: "boom" }),
      ["retry:on", "delete:on"],
    ],
    ["skipped", migrationRow(1, { execution_status: "skipped" }), []],
    ["superseded", migrationRow(1, { execution_status: "superseded" }), []],
    ["unknown", migrationRow(1, { execution_status: "paused" as never }), []],
  ] as const)("%s", (_name, row, expected) => {
    expect(ids(row)).toEqual(expected);
  });

  it("offers no Rollback on a failed row, a baseline, or one with no down SQL", () => {
    expect(ids(migrationRow(1, { execution_status: "failed" }))).not.toContain("rollback:on");
    const applied = { execution_status: "applied" as const, applied: true };
    expect(ids(migrationRow(1, { ...applied, is_baseline: true }))).toEqual([]);
    expect(ids(migrationRow(1, { ...applied, down_sql: null }))).toEqual([]);
  });

  it("lists a disabled Rollback with the reason when the record refuses it (2026-12-13)", () => {
    const applied = { execution_status: "applied" as const, applied: true };
    const baseline = migrationRow(1, {
      ...applied,
      is_baseline: true,
      down_sql: null,
      reversibility: "irreversible",
      rollback_blocker: "BASELINE_ROLLBACK_FORBIDDEN",
    });
    expect(ids(baseline)).toEqual(["rollback:off"]);
    expect(rowActions(baseline, ctx())[0].reasons).toEqual([
      {
        code: "rollback",
        label: "Baseline migrations cannot be rolled back.",
        blocking: true,
      },
    ]);
    const noDownSql = migrationRow(1, {
      ...applied,
      down_sql: null,
      reversibility: "snapshot_required",
      rollback_blocker: "DOWN_SQL_MISSING",
    });
    expect(ids(noDownSql)).toEqual(["rollback:off"]);
    expect(rowActions(noDownSql, ctx())[0].reasons[0].label).toContain("no rollback SQL");
    // Without the field at all, the old rule hides the action instead of listing it disabled.
    expect(
      ids(migrationRow(1, { ...applied, is_baseline: true, reversibility: undefined }))
    ).toEqual([]);
  });

  it("offers no Delete on a rolled-back row or an archived branch's row", () => {
    expect(ids(migrationRow(1, { rolled_back_at: "2026-11-01T00:00:00Z" }))).toEqual(["apply:on"]);
    expect(ids(migrationRow(1, { is_archived_series: true }))).toEqual(["apply:on"]);
  });

  it("offers Resolve with a conflict, and Split only on the detail page with statements", () => {
    const row = migrationRow(1, {
      has_conflict: true,
      statements: [
        { index: 0, sql: "a" },
        { index: 1, sql: "b" },
      ],
    });
    expect(ids(row)).toEqual(["apply:off", "resolve:on", "delete:on"]);
    expect(ids(row, ctx({ detail: true }))).toEqual([
      "apply:off",
      "resolve:on",
      "split:on",
      "delete:on",
    ]);
    expect(ids({ ...row, statements: null }, ctx({ detail: true }))).not.toContain("split:on");
  });
});

describe("rowActions, Apply's reasons", () => {
  const reasons = (row: Parameters<typeof rowActions>[0], c = ctx()) =>
    rowActions(row, c)
      .find((a) => a.id === "apply")
      ?.reasons.map((r) => r.code);

  it.each([
    ["lease", migrationRow(1), ctx({ lease: { applying: true } }), ["lease"]],
    ["conflict", migrationRow(1, { has_conflict: true }), ctx(), ["conflict"]],
    ["predecessors", migrationRow(1, { pending_predecessor_count: 2 }), ctx(), ["predecessors"]],
    ["approval", migrationRow(1, { approval_status: "pending" }), ctx(), ["approval"]],
    [
      "window",
      migrationRow(1, {
        apply_window_status: {
          required: true,
          status: "blocked",
          window_id: null,
          next_window: null,
        },
      }),
      ctx(),
      ["window"],
    ],
    [
      "backup",
      migrationRow(1, {
        backup_requirement: {
          required: true,
          status: "missing",
          backup_id: null,
          backup_freshness_minutes: null,
        },
      }),
      ctx(),
      ["backup"],
    ],
  ] as const)("%s alone", (_name, row, c, expected) => {
    expect(reasons(row, c)).toEqual(expected);
  });

  it("lists every reason that holds together", () => {
    const row = migrationRow(1, {
      has_conflict: true,
      pending_predecessor_count: 3,
      approval_status: "rejected",
      apply_window_status: {
        required: true,
        status: "blocked",
        window_id: null,
        next_window: null,
      },
    });
    expect(reasons(row, ctx({ lease: { applying: true } }))).toEqual([
      "lease",
      "conflict",
      "predecessors",
      "approval",
      "window",
    ]);
  });

  it("names the migration and time holding the lease", () => {
    const apply = rowActions(
      migrationRow(1),
      ctx({ lease: { applying: true, migrationVersion: "v9", startedAt: "09:12" } })
    ).find((a) => a.id === "apply");
    expect(apply?.reasons[0]?.label).toBe("Migration v9 is being applied (started 09:12)");
  });

  it("keeps Apply enabled for a backup the flow can take, and shows the reason", () => {
    const row = governedRow();
    const apply = rowActions({ ...row, approval_status: "approved" }, ctx()).find(
      (a) => a.id === "apply"
    );
    expect(apply?.enabled).toBe(true);
    expect(apply?.reasons.map((r) => r.code)).toEqual(["backup"]);
  });

  it("shows no governance reason for a row without governance fields", () => {
    expect(reasons(migrationRow(1))).toEqual([]);
  });

  it("disables Apply on a read-only connection and shows nothing to a viewer", () => {
    expect(reasons(migrationRow(1), ctx({ apply: readOnly }))).toEqual(["access"]);
    expect(ids(migrationRow(1), ctx({ apply: hidden, create: hidden, revert: hidden }))).toEqual(
      []
    );
  });
});
