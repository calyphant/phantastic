/**
 * src/lib/api/schema.ts
 *
 * Schema editor and schema intelligence endpoints.
 *
 * ── Two-phase destructive operations ─────────────────────────────────────────
 * Several write operations (DROP TABLE, DROP COLUMN, DROP INDEX,
 * DROP CONSTRAINT, DROP ENUM) are two-phase to prevent accidents:
 *
 *   Phase 1: Call with { dry_run: true } or { confirmed: false }.
 *   Server returns:
 *     { requires_confirmation: true, confirm_token: "<32-char-token>" }
 *
 *   Phase 2: Call again with { confirmed: true, confirm_token: "<token>" }.
 *   Token has a 15-minute TTL. Consumed on use.
 *
 *   UI pattern:
 *     1. Show the generated SQL from Phase 1 in a confirmation modal.
 *     2. User clicks "Confirm". Call Phase 2.
 *     3. On success: close modal, invalidate schema state.
 *
 * ── Read-only connections ─────────────────────────────────────────────────────
 * All write routes check capabilities.privileges.is_read_only.
 * Read-only connections → 403 with code READ_ONLY_CONNECTION.
 * Always check this before rendering write UI (hide "Add Column" etc.).
 *
 * ── Async index creation ─────────────────────────────────────────────────────
 * POST /schema/{id}/indexes with concurrently: true returns immediately with
 * status "Background index build started." The WS event `index_created` fires
 * on completion. Disable creating another index on that table until it fires.
 *
 * ── Schema export ─────────────────────────────────────────────────────────────
 * exportSchema() returns a Blob (application/sql), NOT JSON.
 * Use URL.createObjectURL(blob) to trigger a download.
 * Do NOT call response.json() on it.
 *
 * ── Snapshot + Auto-migrate workflow ─────────────────────────────────────────
 * Before opening the schema editor for a session:
 *   1. captureSnapshot() → { snapshot_id, redis_available }
 *      If redis_available: false, skip auto-migrate. Never block the editor.
 *   2. User makes schema edits (each edit calls the DDL endpoints).
 *   3. User clicks "Generate Migration" → autoMigrate({ snapshot_id, label }).
 *   4. If { created: false }, no changes were detected — inform the user.
 *
 * ── Schema diff variants ──────────────────────────────────────────────────────
 * Three diff strategies are available:
 *
 *   syncDiff()            → POST /schema/{id}/diff
 *     Synchronous, returns immediately. Diffs current connection against another
 *     live connection. Use for instant UI comparisons.
 *
 *   diffAgainstSql()      → POST /schema/{id}/diff-against-sql
 *     Async (202). Diffs live schema against raw SQL DDL string. Poll status.
 *
 *   diffAgainstCalyph()   → POST /schema/{id}/diff-against-calyph
 *     Async (202). Diffs live schema against a .calyph.gz backup file.
 *     Request is multipart/form-data — pass a File/Blob as backupFile.
 *
 *   historyDiff()         → POST /schema/{id}/history-diff
 *     Synchronous. Diffs two points in the migration history by order_index.
 *     Prefer order_index over version strings — integers are stable.
 *     Set semantic: true + scratchUrl for a migra-powered semantic diff.
 *
 *   startSchemaDiff()     → POST /schema/diff (async, two connections)
 *     Existing async cross-connection diff. Poll getDiffJobStatus().
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  SchemaTableListResponse,
  SchemaTableDetail,
  TableDdlExportResponse,
  SqlPreviewResponse,
  CreateTableParams,
  AddColumnParams,
  AlterColumnParams,
  DropColumnParams,
  CreateIndexParams,
  AddForeignKeyParams,
  AddCheckConstraintParams,
  AddUniqueConstraintParams,
  DropConstraintParams,
  DropEnumParams,
  EnumsResponse,
  SnapshotResponse,
  AutoMigrateParams,
  AutoMigrateResponse,
  DiffJobResponse,
  SyncDiffParams,
  SyncDiffResponse,
  DiffAgainstSqlParams,
  DiffAgainstCalyphParams,
  HistoryDiffParams,
  HistoryDiffResponse,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

// ─── Catalogues (static, connection-independent) ──────────────────────────────

/** All supported PostgreSQL column types including VECTOR. */
export function getColumnTypes(opts: AuthOpts) {
  return apiCall<{ column_types: unknown[] }>("/schema/column-types", opts);
}

/** All supported index methods with extension requirements. */
export function getIndexMethods(opts: AuthOpts) {
  return apiCall<{ index_methods: unknown[] }>("/schema/index-methods", opts);
}

// ─── Schema Snapshots ─────────────────────────────────────────────────────────

/**
 * Full schema snapshot for a connection.
 * Returns the same shape as TableDdlExportResponse for each table.
 * Prefer getTableList() for sidebar tree rendering (cheaper, list-only).
 * Use this when you need full column/index/FK detail for all tables at once.
 */
export function getSchemaSnapshot(
  connectionId: string,
  schemaName = "public",
  opts: AuthOpts
): Promise<ApiResult<TableDdlExportResponse[]>> {
  return apiCall<TableDdlExportResponse[]>(
    `/schema/${connectionId}?schema_name=${schemaName}`,
    opts
  );
}

export function getTableList(
  connectionId: string,
  schemaName = "public",
  opts: AuthOpts
): Promise<ApiResult<SchemaTableListResponse>> {
  const qs = new URLSearchParams({ schema_name: schemaName }).toString();
  return apiCall<SchemaTableListResponse>(`/schema/${connectionId}/tables?${qs}`, opts);
}

/**
 * Full detail for a single table: columns, indexes, foreign keys, and constraints.
 * Use this when opening the schema editor for a specific table.
 * Prefer getTableList() for list rendering — this must only run on explicit
 * user interaction (expand/open a table).
 */
export function getTableDetail(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<SchemaTableDetail>> {
  const qs = new URLSearchParams({ schema_name: schemaName }).toString();
  return apiCall<SchemaTableDetail>(
    `/schema/${connectionId}/tables/${encodeURIComponent(tableName)}?${qs}`,
    opts
  );
}

// ─── Table DDL ────────────────────────────────────────────────────────────────

export function createTable(
  connectionId: string,
  params: CreateTableParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/tables`, { method: "POST", body: params, ...opts });
}

export function renameTable(
  connectionId: string,
  tableName: string,
  newName: string,
  opts: AuthOpts,
  schemaName = "public",
  dryRun = false
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/tables/${tableName}/rename`, {
    method: "PATCH",
    body: { new_name: newName, schema_name: schemaName, dry_run: dryRun },
    ...opts,
  });
}

/**
 * Two-phase table drop.
 * Phase 1: confirmed=false → get confirm_token + SQL preview.
 * Phase 2: confirmed=true + confirm_token → execute.
 */
export function dropTable(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  options: {
    schemaName?: string;
    cascade?: boolean;
    dryRun?: boolean;
    confirmed?: boolean;
    confirmToken?: string;
  } = {}
): Promise<ApiResult<SqlPreviewResponse>> {
  const {
    schemaName = "public",
    cascade = false,
    dryRun = false,
    confirmed = false,
    confirmToken,
  } = options;
  const qs = new URLSearchParams({
    schema_name: schemaName,
    cascade: String(cascade),
    dry_run: String(dryRun),
    confirmed: String(confirmed),
    ...(confirmToken ? { confirm_token: confirmToken } : {}),
  }).toString();
  return apiCall(`/schema/${connectionId}/tables/${tableName}?${qs}`, {
    method: "DELETE",
    ...opts,
  });
}

// ─── Column DDL ───────────────────────────────────────────────────────────────

export function addColumn(
  connectionId: string,
  params: AddColumnParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/columns`, { method: "POST", body: params, ...opts });
}

export function alterColumn(
  connectionId: string,
  params: AlterColumnParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/columns`, { method: "PATCH", body: params, ...opts });
}

/** Two-phase column drop. See module JSDoc for phase protocol. */
export function dropColumn(
  connectionId: string,
  params: DropColumnParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/columns`, { method: "DELETE", body: params, ...opts });
}

// ─── Index DDL ────────────────────────────────────────────────────────────────

/**
 * Create an index. If concurrently=true, runs in background via Celery.
 * WS event `index_created` fires on completion — listen before allowing
 * another index build on the same table.
 */
export function createIndex(
  connectionId: string,
  params: CreateIndexParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/indexes`, { method: "POST", body: params, ...opts });
}

/** Two-phase index drop. */
export function dropIndex(
  connectionId: string,
  indexName: string,
  opts: AuthOpts,
  options: {
    schemaName?: string;
    dryRun?: boolean;
    confirmed?: boolean;
    confirmToken?: string;
  } = {}
): Promise<ApiResult<SqlPreviewResponse>> {
  const { schemaName = "public", dryRun = false, confirmed = false, confirmToken } = options;
  const qs = new URLSearchParams({
    schema_name: schemaName,
    dry_run: String(dryRun),
    confirmed: String(confirmed),
    ...(confirmToken ? { confirm_token: confirmToken } : {}),
  }).toString();
  return apiCall(`/schema/${connectionId}/indexes/${indexName}?${qs}`, {
    method: "DELETE",
    ...opts,
  });
}

// ─── Constraints ─────────────────────────────────────────────────────────────

export function addForeignKey(
  connectionId: string,
  params: AddForeignKeyParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/constraints/fk`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

export function addCheckConstraint(
  connectionId: string,
  params: AddCheckConstraintParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/constraints/check`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

export function addUniqueConstraint(
  connectionId: string,
  params: AddUniqueConstraintParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/constraints/unique`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

/** Two-phase constraint drop. */
export function dropConstraint(
  connectionId: string,
  constraintName: string,
  params: DropConstraintParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/constraints/${constraintName}`, {
    method: "DELETE",
    body: params,
    ...opts,
  });
}

// ─── Enums ────────────────────────────────────────────────────────────────────

export function listEnums(
  connectionId: string,
  schemaName = "public",
  opts: AuthOpts
): Promise<ApiResult<EnumsResponse>> {
  return apiCall(`/schema/${connectionId}/enums?schema_name=${schemaName}`, opts);
}

export function createEnum(
  connectionId: string,
  params: { name: string; values: string[]; schema_name?: string; dry_run?: boolean },
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/enums`, { method: "POST", body: params, ...opts });
}

export function addEnumValue(
  connectionId: string,
  enumName: string,
  params: {
    value: string;
    after?: string | null;
    before?: string | null;
    schema_name?: string;
    dry_run?: boolean;
  },
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/enums/${enumName}/values`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

export function renameEnumValue(
  connectionId: string,
  enumName: string,
  params: { old_value: string; new_value: string; schema_name?: string; dry_run?: boolean },
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/enums/${enumName}/values`, {
    method: "PATCH",
    body: params,
    ...opts,
  });
}

/**
 * Two-phase enum drop.
 * Phase 1: confirmed=false → get confirm_token + SQL preview.
 * Phase 2: confirmed=true + confirm_token → execute.
 *
 * cascade: true also drops columns/defaults that depend on this enum type.
 * Always show what will be affected before confirming.
 */
export function dropEnum(
  connectionId: string,
  enumName: string,
  params: DropEnumParams,
  opts: AuthOpts
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/enums/${enumName}`, {
    method: "DELETE",
    body: params,
    ...opts,
  });
}

// ─── Comments ─────────────────────────────────────────────────────────────────

export function setTableComment(
  connectionId: string,
  tableName: string,
  comment: string | null,
  opts: AuthOpts,
  schemaName = "public",
  dryRun = false
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/tables/${tableName}/comment`, {
    method: "PUT",
    body: { comment, schema_name: schemaName, dry_run: dryRun },
    ...opts,
  });
}

export function setColumnComment(
  connectionId: string,
  tableName: string,
  columnName: string,
  comment: string | null,
  opts: AuthOpts,
  schemaName = "public",
  dryRun = false
): Promise<ApiResult<SqlPreviewResponse>> {
  return apiCall(`/schema/${connectionId}/tables/${tableName}/columns/${columnName}/comment`, {
    method: "PUT",
    body: { comment, schema_name: schemaName, dry_run: dryRun },
    ...opts,
  });
}

// ─── Schema Export ────────────────────────────────────────────────────────────

/**
 * Download the full schema as a SQL file (Blob).
 * Use URL.createObjectURL(blob) + <a download> to trigger the file save.
 * Content-Type is application/sql — do NOT call .json() on this response.
 */
export function exportSchema(
  connectionId: string,
  schemaName = "public",
  opts: AuthOpts
): Promise<ApiResult<Blob>> {
  return apiCall(`/schema/${connectionId}/export?schema_name=${schemaName}`, {
    responseType: "blob",
    ...opts,
  });
}

export function exportTableDdl(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  options: {
    schemaName?: string;
    includeIndexes?: boolean;
    includeConstraints?: boolean;
    includeDrop?: boolean;
  } = {}
): Promise<ApiResult<TableDdlExportResponse>> {
  const {
    schemaName = "public",
    includeIndexes = true,
    includeConstraints = true,
    includeDrop = false,
  } = options;
  const qs = new URLSearchParams({
    schema_name: schemaName,
    include_indexes: String(includeIndexes),
    include_constraints: String(includeConstraints),
    include_drop: String(includeDrop),
  }).toString();
  return apiCall<TableDdlExportResponse>(
    `/schema/${connectionId}/tables/${tableName}/export?${qs}`,
    opts
  );
}

// ─── Schema Intelligence ──────────────────────────────────────────────────────

/**
 * Capture a schema snapshot before opening the editor.
 * Stored in Redis with 2-hour TTL.
 *
 * If redis_available: false → skip auto-migrate. Do NOT block the editor.
 */
export function captureSnapshot(
  connectionId: string,
  schemaName = "public",
  opts: AuthOpts
): Promise<ApiResult<SnapshotResponse>> {
  return apiCall(`/schema/${connectionId}/snapshot?schema_name=${schemaName}`, {
    method: "POST",
    ...opts,
  });
}

/**
 * Generate a migration from the diff since the snapshot.
 * If result.created === false, no schema changes were detected.
 */
export function autoMigrate(
  connectionId: string,
  params: AutoMigrateParams,
  opts: AuthOpts
): Promise<ApiResult<AutoMigrateResponse>> {
  return apiCall(`/schema/${connectionId}/auto-migrate`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

// ─── Schema Diff variants ─────────────────────────────────────────────────────

/**
 * Async schema diff between two live connections. Returns a job ID — poll status.
 * Use syncDiff() if you need an immediate result between two connections.
 */
export function startSchemaDiff(
  params: { source_connection_id: string; target_connection_id: string; schema_name?: string },
  opts: AuthOpts
): Promise<ApiResult<DiffJobResponse>> {
  return apiCall("/schema/diff", { method: "POST", body: params, ...opts });
}

/** Poll this to check async diff status. */
export function getDiffJobStatus(
  jobId: string,
  opts: AuthOpts
): Promise<ApiResult<DiffJobResponse>> {
  return apiCall(`/schema/diff/${jobId}/status`, opts);
}

/**
 * Synchronous live diff between the current connection and another live connection.
 * Returns immediately (no polling). Best for instant side-by-side UI comparisons.
 *
 * For async cross-connection diff, use startSchemaDiff() instead.
 */
export function syncDiff(
  connectionId: string,
  params: SyncDiffParams,
  opts: AuthOpts
): Promise<ApiResult<SyncDiffResponse>> {
  return apiCall(`/schema/${connectionId}/diff`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

/**
 * Async diff of the live schema against a raw SQL DDL string.
 * Returns 202 + job ID — poll getDiffJobStatus().
 *
 * Use case: comparing your live DB against a migration file before applying it.
 */
export function diffAgainstSql(
  connectionId: string,
  params: DiffAgainstSqlParams,
  opts: AuthOpts
): Promise<ApiResult<DiffJobResponse>> {
  return apiCall(`/schema/${connectionId}/diff-against-sql`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

/**
 * Async diff of the live schema against a .calyph.gz backup file.
 * Request is multipart/form-data — pass a File or Blob as backupFile.
 * Returns 202 + job ID — poll getDiffJobStatus().
 *
 * Use case: "what changed since this backup?"
 */
export function diffAgainstCalyph(
  connectionId: string,
  params: DiffAgainstCalyphParams,
  opts: AuthOpts
): Promise<ApiResult<DiffJobResponse>> {
  const form = new FormData();
  form.append("backup_file", params.backupFile);
  if (params.live_label) form.append("live_label", params.live_label);
  if (params.calyph_label) form.append("calyph_label", params.calyph_label);
  if (params.schema_name) form.append("schema_name", params.schema_name);

  return apiCall(`/schema/${connectionId}/diff-against-calyph`, {
    method: "POST",
    formData: form,
    ...opts,
  });
}

/**
 * Diff two points in migration history by order_index (preferred) or version string.
 * Returns immediately — synchronous.
 *
 * Prefer order_index over version strings — integers are stable.
 * Set semantic: true + scratch_url for a full migra-powered diff that catches
 * index changes, FK constraint diffs, and default value changes.
 */
export function historyDiff(
  connectionId: string,
  params: HistoryDiffParams,
  opts: AuthOpts
): Promise<ApiResult<HistoryDiffResponse>> {
  return apiCall(`/schema/${connectionId}/history-diff`, {
    method: "POST",
    body: params,
    ...opts,
  });
}
