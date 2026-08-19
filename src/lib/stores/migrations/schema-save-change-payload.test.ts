import { describe, expect, it } from "vitest";
import type { SchemaAffectedObject, SchemaSqlPreviewResponse } from "$lib/api/types";
import {
  buildSchemaSaveChangePayload,
  joinPreviewSql,
  mapAffectedObjects,
} from "./schema-save-change-payload";

function makePreview(overrides: Partial<SchemaSqlPreviewResponse> = {}): SchemaSqlPreviewResponse {
  return {
    sql: ["ALTER TABLE t ADD COLUMN c text"],
    status: null,
    code: null,
    dry_run: true,
    error: null,
    requires_confirmation: false,
    confirm_token: null,
    message: null,
    extensions_required: [],
    affected_objects: [],
    risk_level: null,
    risk_reasons: [],
    conflicts: [],
    warnings: [],
    next_actions: [],
    current_schema_epoch: 42,
    client_schema_epoch: 42,
    migration_id: null,
    migration_version: null,
    migration_label: null,
    projected_stale_schema_decision: null,
    projection_banner: null,
    ...overrides,
  };
}

function makeObj(overrides: Partial<SchemaAffectedObject> = {}): SchemaAffectedObject {
  return {
    type: "column",
    schema_name: "public",
    name: "t.c",
    table_name: "t",
    operation: "add",
    ...overrides,
  };
}

describe("joinPreviewSql", () => {
  it("joins statements with blank lines and re-adds semicolons", () => {
    expect(joinPreviewSql(["SELECT 1", "SELECT 2"])).toBe("SELECT 1;\n\nSELECT 2;");
  });

  it("strips existing trailing semicolons/whitespace before re-adding", () => {
    expect(joinPreviewSql(["SELECT 1;", "SELECT 2  ; "])).toBe("SELECT 1;\n\nSELECT 2;");
  });

  it("drops empty statements", () => {
    expect(joinPreviewSql(["SELECT 1", "  ", ""])).toBe("SELECT 1;");
  });

  it("returns an empty string for an empty list", () => {
    expect(joinPreviewSql([])).toBe("");
  });
});

describe("mapAffectedObjects", () => {
  it("renames the schema field and pulls kind from type", () => {
    const result = mapAffectedObjects([makeObj({ type: "index", schema_name: "app", name: "ix_email" })]);
    expect(result).toEqual([{ kind: "index", name: "ix_email", schema: "app" }]);
  });

  it("nulls the schema when schema_name is an empty string", () => {
    const result = mapAffectedObjects([makeObj({ schema_name: "" })]);
    expect(result[0]!.schema).toBeNull();
  });
});

describe("buildSchemaSaveChangePayload", () => {
  const ctx = {
    source: "schema_editor" as const,
    workspaceSlug: "ws",
    connectionId: "conn",
    tableName: "users",
    title: "Add column",
    changeSummary: "users.email → text NOT NULL",
  };

  it("passes backend-authored SQL from preview.sql[] as generatedSql", () => {
    const payload = buildSchemaSaveChangePayload(
      makePreview({ sql: ["ALTER TABLE users ADD COLUMN email text"] }),
      ctx,
    );
    expect(payload.generatedSql).toBe("ALTER TABLE users ADD COLUMN email text;");
  });

  it("passes backend-authored affected_objects", () => {
    const payload = buildSchemaSaveChangePayload(
      makePreview({
        affected_objects: [makeObj({ type: "column", schema_name: "public", name: "users.email" })],
      }),
      ctx,
    );
    expect(payload.affectedObjects).toEqual([
      { kind: "column", name: "users.email", schema: "public" },
    ]);
  });

  it("passes the schema epoch through as-is", () => {
    const payload = buildSchemaSaveChangePayload(
      makePreview({ current_schema_epoch: 314 }),
      ctx,
    );
    expect(payload.schemaEpoch).toBe(314);
  });

  it("fixes generated_by to 'diff' — the schema editor is a backend-authored dry-run source", () => {
    const payload = buildSchemaSaveChangePayload(makePreview(), ctx);
    expect(payload.generatedBy).toBe("diff");
  });

  it("locks series selection to read-only (schema-editor callers do not pick series)", () => {
    const payload = buildSchemaSaveChangePayload(makePreview(), ctx);
    expect(payload.allowSeriesSelection).toBe(false);
    expect(payload.requestedSeriesId).toBeNull();
  });

  it("prefers the caller's suggestedLabel over preview.migration_label", () => {
    const payload = buildSchemaSaveChangePayload(
      makePreview({ migration_label: "backend_default" }),
      { ...ctx, suggestedLabel: "user_typed" },
    );
    expect(payload.suggestedLabel).toBe("user_typed");
  });

  it("falls back to preview.migration_label when the caller has no suggestion", () => {
    const payload = buildSchemaSaveChangePayload(
      makePreview({ migration_label: "backend_default" }),
      ctx,
    );
    expect(payload.suggestedLabel).toBe("backend_default");
  });

  it("defaults callerRefresh to timeline + pending_changes + schema + schema_epoch", () => {
    const payload = buildSchemaSaveChangePayload(makePreview(), ctx);
    expect(payload.callerRefresh).toEqual([
      "timeline",
      "pending_changes",
      "schema",
      "schema_epoch",
    ]);
  });

  it("lets the caller override callerRefresh (e.g. table settings needs table_schema too)", () => {
    const payload = buildSchemaSaveChangePayload(makePreview(), {
      ...ctx,
      callerRefresh: ["timeline", "table_schema", "table_overview"],
    });
    expect(payload.callerRefresh).toEqual(["timeline", "table_schema", "table_overview"]);
  });

  it("does not require simulation — schema-editor edits are stateless single-migration creates", () => {
    const payload = buildSchemaSaveChangePayload(makePreview(), ctx);
    expect(payload.requiresSimulation).toBe(false);
  });

  it("passes through callerMetadata unchanged", () => {
    const meta = { originAction: "alter_column", columnName: "email" };
    const payload = buildSchemaSaveChangePayload(makePreview(), { ...ctx, callerMetadata: meta });
    expect(payload.callerMetadata).toBe(meta);
  });
});
