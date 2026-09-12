import { describe, expect, it, vi } from "vitest";
import type {
  ApiResult,
  TableImportInitResponse,
  TableSchemaChangeSummary,
  TableSchemaImportAddMissingColumnsRequest,
  TableSchemaImportCreateTableRequest,
  TableSchemaImportPostImportIndexesRequest,
  TableSchemaShortcutResponse,
} from "$lib/api";
import {
  buildAddMissingColumnsRequest,
  buildAddPostImportIndexesRequest,
  buildCreateImportTableRequest,
  classifyTableImportSchemaChangeKind,
  deriveTableImportSchemaChange,
  dispatchTableImportSchemaChange,
  toTableImportInitViewModel,
  type TableImportSchemaChangeDispatchApi,
} from "./table-import-init";

function initResponse(overrides: Partial<TableImportInitResponse> = {}): TableImportInitResponse {
  return {
    import_session_id: "sess-1",
    chunk_size_limit: 5000,
    status: "ready_for_chunks",
    required_schema_changes: [],
    optional_schema_changes: [],
    schema_epoch_metadata: {},
    ...overrides,
  };
}

function change(overrides: Partial<TableSchemaChangeSummary> = {}): TableSchemaChangeSummary {
  return { kind: "create_table", label: "Create users", ...overrides };
}

describe("classifyTableImportSchemaChangeKind", () => {
  it("recognizes the three known import schema kinds", () => {
    expect(classifyTableImportSchemaChangeKind("create_table")).toBe("create_table");
    expect(classifyTableImportSchemaChangeKind("add_missing_columns")).toBe("add_missing_columns");
    expect(classifyTableImportSchemaChangeKind("add_post_import_indexes")).toBe(
      "add_post_import_indexes"
    );
  });

  it("returns 'unknown' for any other value, never silently drops it", () => {
    expect(classifyTableImportSchemaChangeKind("")).toBe("unknown");
    expect(classifyTableImportSchemaChangeKind("drop_column")).toBe("unknown");
    expect(classifyTableImportSchemaChangeKind("CREATE_TABLE")).toBe("unknown");
  });
});

describe("deriveTableImportSchemaChange", () => {
  it("normalizes the summary into the view-model shape", () => {
    const view = deriveTableImportSchemaChange(
      change({ kind: "add_missing_columns", label: "Add email", blocking: true })
    );
    expect(view).toMatchObject({
      kind: "add_missing_columns",
      rawKind: "add_missing_columns",
      label: "Add email",
      blocking: true,
    });
    expect(view.raw.kind).toBe("add_missing_columns");
  });

  it("defaults `blocking` to false when the backend omits it", () => {
    expect(deriveTableImportSchemaChange(change()).blocking).toBe(false);
  });

  it("preserves unknown kinds and surfaces them via `kind: 'unknown'`", () => {
    const view = deriveTableImportSchemaChange(change({ kind: "drop_column" }));
    expect(view.kind).toBe("unknown");
    expect(view.rawKind).toBe("drop_column");
  });
});

describe("toTableImportInitViewModel", () => {
  it("passes through a clean ready-for-chunks response as ready", () => {
    const vm = toTableImportInitViewModel(initResponse());
    expect(vm.canSendImportChunks).toBe(true);
    expect(vm.hasSchemaChangesRequired).toBe(false);
    expect(vm.hasBlockingRequiredSchemaChanges).toBe(false);
    expect(vm.hasUnknownRequiredSchemaChangeKinds).toBe(false);
    expect(vm.blockers).toEqual([]);
    expect(vm.sessionId).toBe("sess-1");
    expect(vm.chunkSizeLimit).toBe(5000);
    expect(vm.status).toBe("ready_for_chunks");
  });

  it("blocks chunk sending when the status is schema_changes_required, even if a session id is returned", () => {
    const vm = toTableImportInitViewModel(
      initResponse({
        import_session_id: "sess-2",
        status: "schema_changes_required",
        message: "Target table is missing.",
        required_schema_changes: [change({ blocking: true })],
      })
    );
    expect(vm.canSendImportChunks).toBe(false);
    expect(vm.hasSchemaChangesRequired).toBe(true);
    expect(vm.hasBlockingRequiredSchemaChanges).toBe(true);
    expect(vm.blockers.map((b) => b.code)).toEqual([
      "schema_changes_required",
      "blocking_required_schema_changes",
    ]);
    expect(vm.blockers[0].message).toBe("Target table is missing.");
  });

  it("blocks chunk sending when ready_for_chunks but session id is missing", () => {
    const vm = toTableImportInitViewModel(initResponse({ import_session_id: null }));
    expect(vm.canSendImportChunks).toBe(false);
    expect(vm.blockers.map((b) => b.code)).toContain("session_missing_after_ready");
  });

  it("surfaces unrecognized backend statuses as a typed blocker rather than silent fall-through", () => {
    const vm = toTableImportInitViewModel(
      initResponse({
        status: "queued_for_review" as unknown as TableImportInitResponse["status"],
      })
    );
    expect(vm.status).toBe("unknown");
    expect(vm.canSendImportChunks).toBe(false);
    expect(vm.blockers.map((b) => b.code)).toContain("unknown_backend_status");
  });

  it("flags unknown required schema-change kinds as a distinct blocker", () => {
    const vm = toTableImportInitViewModel(
      initResponse({
        status: "schema_changes_required",
        required_schema_changes: [change({ kind: "drop_column" })],
      })
    );
    expect(vm.hasUnknownRequiredSchemaChangeKinds).toBe(true);
    expect(vm.blockers.map((b) => b.code)).toContain("unknown_schema_change_kind");
  });

  it("keeps optional schema changes optional -- they never block chunk sending", () => {
    const vm = toTableImportInitViewModel(
      initResponse({
        optional_schema_changes: [
          change({ kind: "add_post_import_indexes", label: "Add index on email" }),
        ],
      })
    );
    expect(vm.canSendImportChunks).toBe(true);
    expect(vm.optionalSchemaChanges).toHaveLength(1);
    expect(vm.optionalSchemaChanges[0].kind).toBe("add_post_import_indexes");
  });
});

describe("build*Request helpers", () => {
  it("threads table + schema into the create-table body without stripping override options", () => {
    const body = buildCreateImportTableRequest(
      { tableName: "users", schemaName: "public" },
      [{ name: "id", data_type: "integer" }],
      { apply_mode: "now", confirmed: true, base_schema_epoch: 5 }
    );
    expect(body).toEqual({
      apply_mode: "now",
      confirmed: true,
      base_schema_epoch: 5,
      schema_name: "public",
      table_name: "users",
      columns: [{ name: "id", data_type: "integer" }],
    });
  });

  it("prefers an explicit schema_name option over the target's schemaName", () => {
    const body = buildAddMissingColumnsRequest(
      { tableName: "users", schemaName: "public" },
      [{ name: "email", data_type: "text" }],
      { schema_name: "app" }
    );
    expect(body.schema_name).toBe("app");
  });

  it("keeps schema_name undefined when neither the option nor the target provides one", () => {
    const body = buildAddPostImportIndexesRequest({ tableName: "users" }, [
      { name: "users_email_idx", columns: ["email"], unique: true },
    ]);
    expect(body.schema_name).toBeUndefined();
    expect(body.table_name).toBe("users");
    expect(body.indexes).toEqual([{ name: "users_email_idx", columns: ["email"], unique: true }]);
  });
});

describe("dispatchTableImportSchemaChange", () => {
  function fakeApi(): TableImportSchemaChangeDispatchApi & {
    calls: {
      createImportTable: TableSchemaImportCreateTableRequest[];
      addImportMissingColumns: TableSchemaImportAddMissingColumnsRequest[];
      addPostImportIndexes: TableSchemaImportPostImportIndexesRequest[];
    };
  } {
    // TableSchemaShortcutResponse is SchemaSqlPreviewResponse; provide a
    // minimal valid envelope so the test isn't tightly coupled to any one
    // field the dispatcher happens to inspect.
    const success: ApiResult<TableSchemaShortcutResponse> = {
      ok: true,
      data: {
        sql: [],
        status: "applied",
        code: null,
        dry_run: false,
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
        current_schema_epoch: null,
        client_schema_epoch: null,
        migration_id: null,
        migration_version: null,
        migration_label: null,
        projected_stale_schema_decision: null,
        projection_banner: null,
      },
      meta: { status: 200, headers: new Headers(), contentType: "application/json" },
    };
    const calls = {
      createImportTable: [] as TableSchemaImportCreateTableRequest[],
      addImportMissingColumns: [] as TableSchemaImportAddMissingColumnsRequest[],
      addPostImportIndexes: [] as TableSchemaImportPostImportIndexesRequest[],
    };
    return {
      calls,
      createImportTable: vi.fn(async (body) => {
        calls.createImportTable.push(body);
        return success;
      }),
      addImportMissingColumns: vi.fn(async (body) => {
        calls.addImportMissingColumns.push(body);
        return success;
      }),
      addPostImportIndexes: vi.fn(async (body) => {
        calls.addPostImportIndexes.push(body);
        return success;
      }),
    };
  }

  it("routes create_table to createImportTable with the built body", async () => {
    const api = fakeApi();
    const result = await dispatchTableImportSchemaChange(
      {
        change: deriveTableImportSchemaChange(change({ kind: "create_table" })),
        target: { tableName: "users", schemaName: "public" },
        columnDefinitions: [{ name: "id", data_type: "integer" }],
        postImportIndexes: [],
        options: { apply_mode: "now", confirmed: true },
      },
      api
    );
    expect(result.ok).toBe(true);
    expect(api.calls.createImportTable).toHaveLength(1);
    expect(api.calls.createImportTable[0]).toMatchObject({
      table_name: "users",
      schema_name: "public",
      columns: [{ name: "id", data_type: "integer" }],
      apply_mode: "now",
      confirmed: true,
    });
    expect(api.calls.addImportMissingColumns).toHaveLength(0);
    expect(api.calls.addPostImportIndexes).toHaveLength(0);
  });

  it("routes add_missing_columns to addImportMissingColumns", async () => {
    const api = fakeApi();
    await dispatchTableImportSchemaChange(
      {
        change: deriveTableImportSchemaChange(change({ kind: "add_missing_columns" })),
        target: { tableName: "users" },
        columnDefinitions: [{ name: "email", data_type: "text" }],
        postImportIndexes: [],
      },
      api
    );
    expect(api.calls.addImportMissingColumns).toHaveLength(1);
    expect(api.calls.addImportMissingColumns[0].columns).toEqual([
      { name: "email", data_type: "text" },
    ]);
  });

  it("routes add_post_import_indexes to addPostImportIndexes with the indexes payload", async () => {
    const api = fakeApi();
    await dispatchTableImportSchemaChange(
      {
        change: deriveTableImportSchemaChange(change({ kind: "add_post_import_indexes" })),
        target: { tableName: "users" },
        columnDefinitions: [],
        postImportIndexes: [{ name: "users_email_idx", columns: ["email"], unique: true }],
      },
      api
    );
    expect(api.calls.addPostImportIndexes).toHaveLength(1);
    expect(api.calls.addPostImportIndexes[0].indexes).toEqual([
      { name: "users_email_idx", columns: ["email"], unique: true },
    ]);
  });

  it("refuses unknown kinds with a structured blocker instead of a silent no-op", async () => {
    const api = fakeApi();
    const result = await dispatchTableImportSchemaChange(
      {
        change: deriveTableImportSchemaChange(change({ kind: "drop_column" })),
        target: { tableName: "users" },
        columnDefinitions: [],
        postImportIndexes: [],
      },
      api
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.blocker.code).toBe("unknown_schema_change_kind");
    expect(result.blocker.message).toContain('"drop_column"');
    expect(api.calls.createImportTable).toHaveLength(0);
    expect(api.calls.addImportMissingColumns).toHaveLength(0);
    expect(api.calls.addPostImportIndexes).toHaveLength(0);
  });
});
