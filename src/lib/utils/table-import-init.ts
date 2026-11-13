import type {
  ApiResult,
  TableColumnDefinition,
  TableImportInitResponse,
  TablePostImportIndex,
  TableSchemaChangeSummary,
  TableSchemaImportAddMissingColumnsRequest,
  TableSchemaImportCreateTableRequest,
  TableSchemaImportPostImportIndexesRequest,
  TableSchemaShortcutBaseRequest,
  TableSchemaShortcutResponse,
} from "#lib/api/index.ts";

/**
 * Kinds the client knows how to fulfil against the three /import/schema/*
 * endpoints. `"unknown"` is the deliberate fallback for kinds the backend
 * added since this client was built -- an exhaustive switch surfaces it as
 * a typed blocker instead of a silent no-op.
 */
export type TableImportSchemaChangeKind =
  | "create_table"
  | "add_missing_columns"
  | "add_post_import_indexes"
  | "unknown";

const KNOWN_IMPORT_SCHEMA_KINDS: readonly Exclude<
  TableImportSchemaChangeKind,
  "unknown"
>[] = ["create_table", "add_missing_columns", "add_post_import_indexes"];

export interface TableImportSchemaChange {
  kind: TableImportSchemaChangeKind;
  rawKind: string;
  label: string;
  blocking: boolean;
  raw: TableSchemaChangeSummary;
}

export type TableImportBlockerCode =
  | "schema_changes_required"
  | "blocking_required_schema_changes"
  | "unknown_schema_change_kind"
  | "session_missing_after_ready"
  | "unknown_backend_status";

/**
 * Structured capability blocker (per principles.md: "when something can't
 * happen, say why -- with structure, not a string"). `code` is machine-
 * dispatchable, `label` and `message` are domain copy the UI can render or
 * override.
 */
export interface TableImportBlocker {
  code: TableImportBlockerCode;
  label: string;
  message?: string;
}

export type TableImportInitStatus = TableImportInitResponse["status"] | "unknown";

export interface TableImportInitViewModel {
  sessionId: string | null;
  chunkSizeLimit: number;
  status: TableImportInitStatus;
  message: string | null;
  requiredSchemaChanges: TableImportSchemaChange[];
  optionalSchemaChanges: TableImportSchemaChange[];
  canSendImportChunks: boolean;
  hasSchemaChangesRequired: boolean;
  hasBlockingRequiredSchemaChanges: boolean;
  hasUnknownRequiredSchemaChangeKinds: boolean;
  blockers: TableImportBlocker[];
}

export function classifyTableImportSchemaChangeKind(
  kind: string
): TableImportSchemaChangeKind {
  return (KNOWN_IMPORT_SCHEMA_KINDS as readonly string[]).includes(kind)
    ? (kind as TableImportSchemaChangeKind)
    : "unknown";
}

export function deriveTableImportSchemaChange(
  raw: TableSchemaChangeSummary
): TableImportSchemaChange {
  return {
    kind: classifyTableImportSchemaChangeKind(raw.kind),
    rawKind: raw.kind,
    label: raw.label,
    blocking: raw.blocking ?? false,
    raw,
  };
}

function classifyStatus(status: string): TableImportInitStatus {
  switch (status) {
    case "ready_for_chunks":
      return "ready_for_chunks";
    case "schema_changes_required":
      return "schema_changes_required";
    default:
      return "unknown";
  }
}

export function toTableImportInitViewModel(
  response: TableImportInitResponse
): TableImportInitViewModel {
  const requiredSchemaChanges = (response.required_schema_changes ?? []).map(
    deriveTableImportSchemaChange
  );
  const optionalSchemaChanges = (response.optional_schema_changes ?? []).map(
    deriveTableImportSchemaChange
  );
  const status = classifyStatus(response.status);
  const sessionId = response.import_session_id;
  const hasSchemaChangesRequired =
    status === "schema_changes_required" || requiredSchemaChanges.length > 0;
  const hasBlockingRequiredSchemaChanges = requiredSchemaChanges.some(
    (change) => change.blocking
  );
  const hasUnknownRequiredSchemaChangeKinds = requiredSchemaChanges.some(
    (change) => change.kind === "unknown"
  );
  const canSendImportChunks =
    status === "ready_for_chunks" && !hasSchemaChangesRequired && sessionId != null;

  const blockers: TableImportBlocker[] = [];
  if (status === "unknown") {
    blockers.push({
      code: "unknown_backend_status",
      label: "Unknown import status",
      message: `Backend returned an unrecognized import init status: "${response.status}". Update the client.`,
    });
  }
  if (hasSchemaChangesRequired) {
    blockers.push({
      code: "schema_changes_required",
      label: "Schema changes required before import",
      message:
        response.message ??
        "The target table needs schema changes before rows can be sent.",
    });
  }
  if (hasBlockingRequiredSchemaChanges) {
    blockers.push({
      code: "blocking_required_schema_changes",
      label: "Blocking schema changes still pending",
      message:
        "One or more required schema changes are marked blocking and must be applied before this import can proceed.",
    });
  }
  if (hasUnknownRequiredSchemaChangeKinds) {
    blockers.push({
      code: "unknown_schema_change_kind",
      label: "Unrecognized schema change kind",
      message:
        "The backend requested a schema change this client does not know how to apply. Update the client.",
    });
  }
  if (status === "ready_for_chunks" && sessionId == null) {
    blockers.push({
      code: "session_missing_after_ready",
      label: "Missing import session id",
      message:
        "The backend reported the session is ready but returned no session id. Retry the init call.",
    });
  }

  return {
    sessionId,
    chunkSizeLimit: response.chunk_size_limit,
    status,
    message: response.message ?? null,
    requiredSchemaChanges,
    optionalSchemaChanges,
    canSendImportChunks,
    hasSchemaChangesRequired,
    hasBlockingRequiredSchemaChanges,
    hasUnknownRequiredSchemaChangeKinds,
    blockers,
  };
}

export interface TableImportSchemaTarget {
  tableName: string;
  schemaName?: string;
}

/**
 * Build the request body for POST /{connection_id}/import/schema/create-table.
 * Callers supply the target and columns as first-class arguments; anything
 * else (apply mode, confirmation flow, epoch guard) rides on the options
 * object -- keeping the callsite readable without hiding the base fields
 * behind a convenience wrapper.
 */
export function buildCreateImportTableRequest(
  target: TableImportSchemaTarget,
  columns: TableColumnDefinition[],
  options: TableSchemaShortcutBaseRequest = {},
  extras: { ifNotExists?: boolean } = {}
): TableSchemaImportCreateTableRequest {
  return {
    ...options,
    schema_name: options.schema_name ?? target.schemaName,
    table_name: target.tableName,
    columns,
    ...(extras.ifNotExists ? { if_not_exists: true } : {}),
  };
}

export function buildAddMissingColumnsRequest(
  target: TableImportSchemaTarget,
  columns: TableColumnDefinition[],
  options: TableSchemaShortcutBaseRequest = {}
): TableSchemaImportAddMissingColumnsRequest {
  return {
    ...options,
    schema_name: options.schema_name ?? target.schemaName,
    table_name: target.tableName,
    columns,
  };
}

export function buildAddPostImportIndexesRequest(
  target: TableImportSchemaTarget,
  indexes: TablePostImportIndex[],
  options: TableSchemaShortcutBaseRequest = {}
): TableSchemaImportPostImportIndexesRequest {
  return {
    ...options,
    schema_name: options.schema_name ?? target.schemaName,
    table_name: target.tableName,
    indexes,
  };
}

/**
 * The three transport methods needed to fulfil an import schema change.
 * Named after the API-doc endpoints so the callsite reads as the doc does.
 * Passed as a plain object rather than the whole `TablesApi` so tests (and
 * any non-Svelte callsite) can wire mocks without instantiating the full
 * engine surface.
 */
export interface TableImportSchemaChangeDispatchApi {
  createImportTable: (
    body: TableSchemaImportCreateTableRequest
  ) => Promise<ApiResult<TableSchemaShortcutResponse>>;
  addImportMissingColumns: (
    body: TableSchemaImportAddMissingColumnsRequest
  ) => Promise<ApiResult<TableSchemaShortcutResponse>>;
  addPostImportIndexes: (
    body: TableSchemaImportPostImportIndexesRequest
  ) => Promise<ApiResult<TableSchemaShortcutResponse>>;
}

export interface TableImportSchemaChangeDispatchInput {
  change: TableImportSchemaChange;
  target: TableImportSchemaTarget;
  columnDefinitions: TableColumnDefinition[];
  postImportIndexes: TablePostImportIndex[];
  options?: TableSchemaShortcutBaseRequest;
  // create-table-only. Emits `CREATE TABLE IF NOT EXISTS` when true.
  ifNotExists?: boolean;
}

/**
 * Discriminated result: `ok:true` means the transport call was made (and its
 * ApiResult is passed through untouched -- HTTP-level success/failure is the
 * caller's concern), `ok:false` means the client refused to dispatch (with a
 * structured blocker explaining why -- today only the "unknown kind" case).
 */
export type TableImportSchemaChangeDispatchResult =
  | { ok: true; response: ApiResult<TableSchemaShortcutResponse> }
  | { ok: false; blocker: TableImportBlocker };

/**
 * Route one schema-change summary to the right /import/schema/* endpoint.
 * Exhaustive over `TableImportSchemaChangeKind`: adding a new kind requires
 * either handling it here or accepting the compile-time break -- unknown
 * kinds surface as a typed blocker, never a silent no-op.
 */
export function dispatchTableImportSchemaChange(
  input: TableImportSchemaChangeDispatchInput,
  api: TableImportSchemaChangeDispatchApi
): Promise<TableImportSchemaChangeDispatchResult> {
  switch (input.change.kind) {
    case "create_table":
      return api
        .createImportTable(
          buildCreateImportTableRequest(
            input.target,
            input.columnDefinitions,
            input.options,
            { ifNotExists: input.ifNotExists }
          )
        )
        .then((response) => ({ ok: true, response }));
    case "add_missing_columns":
      return api
        .addImportMissingColumns(
          buildAddMissingColumnsRequest(
            input.target,
            input.columnDefinitions,
            input.options
          )
        )
        .then((response) => ({ ok: true, response }));
    case "add_post_import_indexes":
      return api
        .addPostImportIndexes(
          buildAddPostImportIndexesRequest(
            input.target,
            input.postImportIndexes,
            input.options
          )
        )
        .then((response) => ({ ok: true, response }));
    case "unknown":
      return Promise.resolve({
        ok: false,
        blocker: {
          code: "unknown_schema_change_kind",
          label: "Unrecognized schema change kind",
          message: `The backend requested a schema change of kind "${input.change.rawKind}" which this client does not know how to apply. Update the client.`,
        },
      });
  }
}
