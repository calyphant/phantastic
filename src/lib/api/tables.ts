/**
 * src/lib/api/tables.ts
 *
 * Row-level CRUD, row locks (collaboration), bulk operations, import, and export.
 *
 * ── Row update concurrency ────────────────────────────────────────────────────
 * Pass row_version in updateRow() to get optimistic concurrency:
 *   { data: { email: "new@x.com" }, row_version: { email: "old@x.com" } }
 * 409 StaleRowError = another user changed that column since you loaded the row.
 * 409 RowLocked = another user has an active lock via lockRow().
 *
 * ── Row locks (collaboration) ─────────────────────────────────────────────────
 * lockRow()        → claim edit intent before opening an edit form
 * renewRowLock()   → call every ~15s while the edit form is open
 * releaseRowLock() → call on form close / cancel / save
 * Max 50 concurrent locks per user per table.
 *
 * ── Delete is two-phase ───────────────────────────────────────────────────────
 * Phase 1 (confirmed=false): get a preview of what will be deleted.
 * Phase 2 (confirmed=true):  execute. Always show a confirmation dialog.
 *
 * ── Bulk update is two-phase ──────────────────────────────────────────────────
 * Phase 1 returns a preview with per-row status: would_update | not_found | locked | stale
 * Phase 1 NEVER returns 409 — conflicts appear in the status field.
 * Phase 2 executes after user reviews preview.
 *
 * ── Import (chunked architecture) ────────────────────────────────────────────
 * The frontend parses CSV/Excel locally. Backend only receives JSON.
 * 1. importInit()   → get session_id + chunk_size_limit
 * 2. importChunk()  → repeat until all rows sent (max 5000 rows/chunk)
 *
 * ── Export ───────────────────────────────────────────────────────────────────
 * exportTableCsv() / exportTableJson() return raw fetch Responses (streaming).
 * Use response.blob() to trigger a file download.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  TableListResponse,
  TableRowsResponse,
  QueryRowsParams,
  InsertRowParams,
  UpdateRowParams,
  BulkDeleteParams,
  BulkUpdateParams,
  LockResponse,
  TableLocksResponse,
  ImportInitParams,
  ImportInitResponse,
  ImportChunkParams,
  TablePkResponse,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

// ─── Table list ───────────────────────────────────────────────────────────────

export function listTables(
  connectionId: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<TableListResponse>> {
  return apiCall(`/tables/${connectionId}?schema_name=${schemaName}`, opts);
}

export function getTablePk(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<TablePkResponse>> {
  return apiCall(`/tables/${connectionId}/${tableName}/pk?schema_name=${schemaName}`, opts);
}

// ─── Row queries ──────────────────────────────────────────────────────────────

export function queryRows(
  connectionId: string,
  tableName: string,
  params: QueryRowsParams,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<TableRowsResponse>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/query?schema_name=${schemaName}`,
    { method: "POST", body: params, ...opts }
  );
}

// ─── Row mutations ────────────────────────────────────────────────────────────

export function insertRow(
  connectionId: string,
  tableName: string,
  params: InsertRowParams,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<Record<string, unknown>>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows?schema_name=${schemaName}`,
    { method: "POST", body: params, ...opts }
  );
}

export function updateRow(
  connectionId: string,
  tableName: string,
  pkValue: string | number,
  params: UpdateRowParams,
  opts: AuthOpts,
  options: { schemaName?: string; pkColumn?: string } = {}
): Promise<ApiResult<Record<string, unknown>>> {
  const { schemaName = "public", pkColumn = "id" } = options;
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/${pkValue}?schema_name=${schemaName}&pk_column=${pkColumn}`,
    { method: "PATCH", body: params, ...opts }
  );
}

/**
 * Two-phase row delete.
 * Phase 1 (confirmed=false): preview. Phase 2 (confirmed=true): execute.
 */
export function deleteRow(
  connectionId: string,
  tableName: string,
  pkValue: string | number,
  opts: AuthOpts,
  options: { schemaName?: string; pkColumn?: string; confirmed?: boolean; cascade?: boolean } = {}
): Promise<ApiResult<unknown>> {
  const { schemaName = "public", pkColumn = "id", confirmed = false, cascade = false } = options;
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/${pkValue}?schema_name=${schemaName}&pk_column=${pkColumn}&confirmed=${confirmed}&cascade=${cascade}`,
    { method: "DELETE", ...opts }
  );
}

/** Undo the most recent UPDATE. Single-level only. Does not undo inserts or deletes. */
export function undoRowUpdate(
  connectionId: string,
  tableName: string,
  pkValue: string | number,
  opts: AuthOpts,
  options: { schemaName?: string; pkColumn?: string } = {}
): Promise<ApiResult<{ undone: boolean; restored_row: Record<string, unknown> }>> {
  const { schemaName = "public", pkColumn = "id" } = options;
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/${pkValue}/undo?schema_name=${schemaName}&pk_column=${pkColumn}`,
    { method: "POST", ...opts }
  );
}

// ─── Bulk operations ──────────────────────────────────────────────────────────

export function bulkDeleteRows(
  connectionId: string,
  tableName: string,
  params: BulkDeleteParams,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<unknown>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/bulk-delete?schema_name=${schemaName}`,
    { method: "POST", body: params, ...opts }
  );
}

export function bulkUpdateRows(
  connectionId: string,
  tableName: string,
  params: BulkUpdateParams,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<unknown>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/bulk-update?schema_name=${schemaName}`,
    { method: "POST", body: params, ...opts }
  );
}

// ─── Row Locks (collaboration) ────────────────────────────────────────────────

/** Claim edit intent. Call before opening an edit form. */
export function lockRow(
  connectionId: string,
  tableName: string,
  pkValue: string | number,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<LockResponse>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/${pkValue}/lock?schema_name=${schemaName}`,
    { method: "POST", ...opts }
  );
}

/** Renew lock TTL. Call every ~15s while the edit form is open. */
export function renewRowLock(
  connectionId: string,
  tableName: string,
  pkValue: string | number,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<{ renewed: boolean }>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/${pkValue}/lock?schema_name=${schemaName}`,
    { method: "PUT", ...opts }
  );
}

/** Release lock. Call on form close, cancel, or after save. */
export function releaseRowLock(
  connectionId: string,
  tableName: string,
  pkValue: string | number,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<{ released: boolean }>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/rows/${pkValue}/lock?schema_name=${schemaName}`,
    { method: "DELETE", ...opts }
  );
}

/** List all active row locks for a table. */
export function getTableLocks(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<TableLocksResponse>> {
  return apiCall(
    `/tables/${connectionId}/${tableName}/locks?schema_name=${schemaName}`,
    opts
  );
}

// ─── Import (chunked) ─────────────────────────────────────────────────────────

export function importInit(
  connectionId: string,
  params: ImportInitParams,
  opts: AuthOpts
): Promise<ApiResult<ImportInitResponse>> {
  return apiCall(`/tables/${connectionId}/import/init`, { method: "POST", body: params, ...opts });
}

export function importChunk(
  connectionId: string,
  params: ImportChunkParams,
  opts: AuthOpts
): Promise<ApiResult<{ chunk_index: number; inserted: number; status: string }>> {
  return apiCall(`/tables/${connectionId}/import/chunk`, { method: "POST", body: params, ...opts });
}

// ─── Export (streaming — returns raw Response) ────────────────────────────────

export async function exportTableCsv(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  options: { schemaName?: string; limit?: number } = {}
): Promise<Response> {
  const { schemaName = "public", limit } = options;
  const { token, fetchImpl = fetch } = opts;
  const qs = new URLSearchParams({ schema_name: schemaName, ...(limit ? { limit: String(limit) } : {}) }).toString();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetchImpl(`/api/v1/tables/${connectionId}/${tableName}/export/csv?${qs}`, { headers });
}

export async function exportTableJson(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<Response> {
  const { token, fetchImpl = fetch } = opts;
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetchImpl(`/api/v1/tables/${connectionId}/${tableName}/export/json?schema_name=${schemaName}`, { headers });
}