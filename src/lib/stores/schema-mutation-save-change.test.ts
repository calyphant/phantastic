import { describe, expect, it, vi } from "vitest";
import type { SchemaSqlPreviewResponse } from "#lib/api/types.ts";
import { createSchemaMutationFlow } from "./schema-mutation.svelte";
import type { MigrationSaveChangePayload } from "./migrations/save-change-state.svelte";

/**
 * Locks in the todo-task-25 opt-in seam on `createSchemaMutationFlow`:
 * when the caller passes a `saveChangeBuilder` alongside `showSqlPreview`,
 * `saveSqlPreviewAsMigration` builds the payload and surfaces it via
 * `saveChangeRequest` instead of invoking the legacy `onSaveMigration`
 * callback. Legacy callers that only pass `onSaveMigration` keep working.
 */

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
    current_schema_epoch: 1,
    client_schema_epoch: 1,
    migration_id: null,
    migration_version: null,
    migration_label: null,
    projected_stale_schema_decision: null,
    projection_banner: null,
    ...overrides,
  };
}

function fakePayload(label: string | null): MigrationSaveChangePayload {
  return {
    source: "schema_editor",
    workspaceSlug: "ws",
    connectionId: "conn",
    tableName: "t",
    title: "Alter column",
    changeSummary: "t.c → text NOT NULL",
    generatedSql: "ALTER TABLE t ADD COLUMN c text;",
    generatedDownSql: null,
    suggestedLabel: label,
    generatedBy: "diff",
    affectedObjects: [],
    schemaEpoch: 1,
    schemaChecksum: null,
    activeSeriesId: null,
    requestedSeriesId: null,
    allowSeriesSelection: false,
    requiresSimulation: false,
    callerRefresh: ["timeline", "pending_changes"],
    callerMetadata: {},
  };
}

describe("createSchemaMutationFlow — save-change opt-in path", () => {
  it("initializes saveChangeRequest as null", () => {
    const flow = createSchemaMutationFlow();
    expect(flow.saveChangeRequest).toBeNull();
  });

  it("prefers saveChangeBuilder over the legacy callback when both are passed", async () => {
    const flow = createSchemaMutationFlow();
    const legacyCallback = vi.fn().mockResolvedValue(undefined);
    const builder = vi.fn().mockImplementation(fakePayload);

    flow.showSqlPreview(
      makePreview({ migration_label: "backend_default" }),
      "Alter column",
      undefined,
      legacyCallback,
      { saveChangeBuilder: builder },
    );
    expect(flow.canSaveMigration).toBe(true);

    await flow.saveSqlPreviewAsMigration();

    expect(builder).toHaveBeenCalledTimes(1);
    expect(legacyCallback).not.toHaveBeenCalled();
    expect(flow.saveChangeRequest).not.toBeNull();
    expect(flow.saveChangeRequest?.title).toBe("Alter column");
    // Preview modal must close so the two dialogs don't stack.
    expect(flow.sqlPreview).toBeNull();
  });

  it("hands saveChangeBuilder the label the user typed in the preview", async () => {
    const flow = createSchemaMutationFlow();
    const builder = vi.fn().mockImplementation(fakePayload);

    flow.showSqlPreview(makePreview(), "Alter column", undefined, null, {
      saveChangeBuilder: builder,
    });
    flow.sqlPreviewMigrationLabel = "add_email_column";

    await flow.saveSqlPreviewAsMigration();

    expect(builder).toHaveBeenCalledWith("add_email_column");
  });

  it("no-ops when saveChangeBuilder returns null (e.g. caller cancels)", async () => {
    const flow = createSchemaMutationFlow();
    const builder = vi.fn().mockReturnValue(null);

    flow.showSqlPreview(makePreview(), "Alter column", undefined, null, {
      saveChangeBuilder: builder,
    });
    await flow.saveSqlPreviewAsMigration();

    expect(flow.saveChangeRequest).toBeNull();
    // The preview modal stays open so the user can retry.
    expect(flow.sqlPreview).not.toBeNull();
  });

  it("falls back to the legacy callback when no builder is provided", async () => {
    const flow = createSchemaMutationFlow();
    const legacyCallback = vi.fn().mockResolvedValue(undefined);

    flow.showSqlPreview(makePreview(), "Alter column", undefined, legacyCallback);
    await flow.saveSqlPreviewAsMigration();

    expect(legacyCallback).toHaveBeenCalledTimes(1);
    expect(flow.saveChangeRequest).toBeNull();
  });

  it("closeSaveChangeRequest clears the request", async () => {
    const flow = createSchemaMutationFlow();
    flow.showSqlPreview(makePreview(), "Alter column", undefined, null, {
      saveChangeBuilder: (label) => fakePayload(label),
    });
    await flow.saveSqlPreviewAsMigration();
    expect(flow.saveChangeRequest).not.toBeNull();
    flow.closeSaveChangeRequest();
    expect(flow.saveChangeRequest).toBeNull();
  });

  it("closeSqlPreview also clears the pending builder registration", async () => {
    const flow = createSchemaMutationFlow();
    const builder = vi.fn().mockImplementation(fakePayload);

    flow.showSqlPreview(makePreview(), "Alter column", undefined, null, {
      saveChangeBuilder: builder,
    });
    flow.closeSqlPreview();
    expect(flow.canSaveMigration).toBe(false);
  });

  it("canSaveMigration is true when a builder is registered without a legacy callback", () => {
    const flow = createSchemaMutationFlow();
    flow.showSqlPreview(makePreview(), "Alter column", undefined, null, {
      saveChangeBuilder: (label) => fakePayload(label),
    });
    expect(flow.canSaveMigration).toBe(true);
  });

  it("openSaveChangeRequest surfaces a payload directly without going through the preview modal", () => {
    // Task-26 direct path: table-settings "Save as migration" buttons run
    // the schema API with `dry_run: true` under the hood and hand the built
    // payload straight to the save-change modal, skipping the intermediate
    // SQL preview dialog.
    const flow = createSchemaMutationFlow();
    const payload = fakePayload("drop_users_table");

    flow.openSaveChangeRequest(payload);

    expect(flow.saveChangeRequest).toBe(payload);
    // No preview modal was opened by this path.
    expect(flow.sqlPreview).toBeNull();
  });

  it("openSaveChangeRequest and closeSaveChangeRequest round-trip cleanly", () => {
    const flow = createSchemaMutationFlow();
    flow.openSaveChangeRequest(fakePayload("x"));
    expect(flow.saveChangeRequest).not.toBeNull();
    flow.closeSaveChangeRequest();
    expect(flow.saveChangeRequest).toBeNull();
  });
});
