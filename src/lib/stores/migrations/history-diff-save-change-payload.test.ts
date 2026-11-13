import { describe, expect, it } from "vitest";
import type { SchemaDiffChange, SchemaHistoryDiffResponse } from "#lib/api/types.ts";
import {
  buildHistoryDiffSaveChangePayload,
  formatDiffObjectName,
  historyDiffChangeSummary,
  mapHistoryDiffAffectedObjects,
} from "./history-diff-save-change-payload";

function makeChange(overrides: Partial<SchemaDiffChange> = {}): SchemaDiffChange {
  return {
    kind: "column_added",
    object_type: "column",
    object_name: "email",
    table_name: "users",
    detail: null,
    is_destructive: false,
    sql: null,
    ...overrides,
  };
}

function makeDiff(overrides: Partial<SchemaHistoryDiffResponse> = {}): SchemaHistoryDiffResponse {
  return {
    from_version: "20240101_000000",
    to_version: "20240115_000000",
    migration_count: 3,
    changes: [],
    up_sql: "ALTER TABLE users ADD COLUMN email text;",
    down_sql: "ALTER TABLE users DROP COLUMN email;",
    has_destructive_changes: false,
    summary: "3 migrations",
    ...overrides,
  };
}

describe("formatDiffObjectName", () => {
  it("dots table_name.object_name for non-table objects", () => {
    expect(formatDiffObjectName(makeChange())).toBe("users.email");
  });

  it("returns bare object_name for table objects (table_name would be self-referential)", () => {
    expect(
      formatDiffObjectName(
        makeChange({ object_type: "table", object_name: "users", table_name: "users" })
      )
    ).toBe("users");
  });

  it("returns bare object_name when table_name is null", () => {
    expect(
      formatDiffObjectName(
        makeChange({ object_type: "extension", object_name: "citext", table_name: null })
      )
    ).toBe("citext");
  });
});

describe("mapHistoryDiffAffectedObjects", () => {
  it("maps kind from object_type, name via formatDiffObjectName, schema null", () => {
    const changes = [
      makeChange({ object_type: "index", table_name: "users", object_name: "ix_email" }),
    ];
    expect(mapHistoryDiffAffectedObjects(changes)).toEqual([
      { kind: "index", name: "users.ix_email", schema: null },
    ]);
  });

  it("returns empty list for empty changes", () => {
    expect(mapHistoryDiffAffectedObjects([])).toEqual([]);
  });
});

describe("historyDiffChangeSummary", () => {
  it("prefers the backend's summary when non-empty", () => {
    expect(historyDiffChangeSummary(makeDiff({ summary: "7 migrations applied" }))).toBe(
      "7 migrations applied"
    );
  });

  it("composes a fallback when summary is empty", () => {
    const summary = historyDiffChangeSummary(
      makeDiff({ summary: "", changes: [makeChange(), makeChange()] })
    );
    expect(summary).toBe("2 changes · 20240101_000000 → 20240115_000000");
  });

  it("handles null versions gracefully", () => {
    const summary = historyDiffChangeSummary(
      makeDiff({ summary: "", from_version: null, to_version: null, changes: [makeChange()] })
    );
    expect(summary).toBe("1 change · start → head");
  });
});

describe("buildHistoryDiffSaveChangePayload", () => {
  const ctx = { workspaceSlug: "ws", connectionId: "conn" };

  it("passes backend up_sql/down_sql through unchanged", () => {
    const payload = buildHistoryDiffSaveChangePayload(
      makeDiff({ up_sql: "SELECT 1;", down_sql: "SELECT 2;" }),
      ctx
    );
    expect(payload.generatedSql).toBe("SELECT 1;");
    expect(payload.generatedDownSql).toBe("SELECT 2;");
  });

  it("preserves a null down_sql", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff({ down_sql: null }), ctx);
    expect(payload.generatedDownSql).toBeNull();
  });

  it("fixes generated_by to 'diff' (backend-authored SQL from a replay)", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), ctx);
    expect(payload.generatedBy).toBe("diff");
  });

  it("fixes source to 'history_diff'", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), ctx);
    expect(payload.source).toBe("history_diff");
  });

  it("locks series selection to read-only", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), ctx);
    expect(payload.allowSeriesSelection).toBe(false);
    expect(payload.requestedSeriesId).toBeNull();
  });

  it("passes affected objects mapped from the diff changes", () => {
    const payload = buildHistoryDiffSaveChangePayload(
      makeDiff({
        changes: [
          makeChange({ object_type: "column", table_name: "users", object_name: "email" }),
          makeChange({ object_type: "table", table_name: "orders", object_name: "orders" }),
        ],
      }),
      ctx
    );
    expect(payload.affectedObjects).toEqual([
      { kind: "column", name: "users.email", schema: null },
      { kind: "table", name: "orders", schema: null },
    ]);
  });

  it("defaults callerRefresh to ['timeline'] per § 4.5", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), ctx);
    expect(payload.callerRefresh).toEqual(["timeline"]);
  });

  it("lets the caller override callerRefresh", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), {
      ...ctx,
      callerRefresh: ["timeline", "schema_epoch"],
    });
    expect(payload.callerRefresh).toEqual(["timeline", "schema_epoch"]);
  });

  it("suggestedLabel starts null when not provided", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), ctx);
    expect(payload.suggestedLabel).toBeNull();
  });

  it("suggestedLabel passes through the caller's value", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), {
      ...ctx,
      suggestedLabel: "backfill_email",
    });
    expect(payload.suggestedLabel).toBe("backfill_email");
  });

  it("changeSummary uses the diff summary when present", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff({ summary: "5 migrations" }), ctx);
    expect(payload.changeSummary).toBe("5 migrations");
  });

  it("does not require simulation (history diff is a full range replay, not a projection)", () => {
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), ctx);
    expect(payload.requiresSimulation).toBe(false);
  });

  it("passes through callerMetadata unchanged", () => {
    const meta = { fromOrderIndex: 1, toOrderIndex: 5 };
    const payload = buildHistoryDiffSaveChangePayload(makeDiff(), { ...ctx, callerMetadata: meta });
    expect(payload.callerMetadata).toBe(meta);
  });
});
