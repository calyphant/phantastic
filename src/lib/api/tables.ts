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
 *
 * ── SSE Row Stream ────────────────────────────────────────────────────────────
 * streamTableRows() → GET /tables/{id}/{table}/stream
 *
 * Streams ALL rows using a REPEATABLE READ snapshot. Designed for large tables
 * where queryRows() with pagination is impractical (e.g. CSV export, analytics).
 *
 * Returns a raw fetch Response. Parse SSE frames manually or use the shared
 * parseSSEStream() helper from $lib/utils/sse.
 *
 * Frame shape:
 *   data: {"chunk":0,"rows":[...],"count":500}   ← data chunk
 *   data: {"done":true}                           ← end of stream
 *   data: {"error":"..."}                         ← stream error
 *
 * On user cancel or tab close: abort the ReadableStream reader — no server-side
 * cancel endpoint exists for table streams (unlike query streams which have cancelQuery()).
 *
 * ── IMPORTANT: URL construction ───────────────────────────────────────────────
 * streamTableRows(), exportTableCsv(), and exportTableJson() bypass apiCall()
 * and construct URLs directly. They MUST NOT hardcode /api/v1 as a relative
 * path — that breaks when PUBLIC_API_BASE_URL is set to an absolute origin
 * (e.g. https://api.calyphant.com). Use STREAM_BASE, derived from
 * PUBLIC_API_BASE_URL exactly as ai.ts does.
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

// ── Streaming base — used by streamTableRows, exportTableCsv, exportTableJson ─
// Mirrors SSE_BASE in ai.ts and query.ts. Always derives from PUBLIC_API_BASE_URL
// so the prefix is appended once and the URL is absolute when an origin is set.
const STREAM_BASE =
  (import.meta.env.PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "") + "/api/v1";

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
// NOTE: STREAM_BASE already contains /api/v1 — do NOT add it again here.

export async function exportTableCsv(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  options: { schemaName?: string; limit?: number } = {}
): Promise<Response> {
  const { schemaName = "public", limit } = options;
  const { token, fetchImpl = fetch } = opts;
  const qs = new URLSearchParams({
    schema_name: schemaName,
    ...(limit ? { limit: String(limit) } : {}),
  }).toString();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetchImpl(
    `${STREAM_BASE}/tables/${connectionId}/${tableName}/export/csv?${qs}`,
    { headers }
  );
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
  return fetchImpl(
    `${STREAM_BASE}/tables/${connectionId}/${tableName}/export/json?schema_name=${schemaName}`,
    { headers }
  );
}

// ─── SSE Row Stream ───────────────────────────────────────────────────────────
// Returns a raw fetch Response — caller must consume as a ReadableStream.
// Uses REPEATABLE READ snapshot — rows are consistent at stream open time.
//
// Parse SSE frames:
//   data: {"chunk":0,"rows":[...],"count":500}  → data chunk
//   data: {"done":true}                          → stream complete
//   data: {"error":"..."}                        → stream error, abort
//
// There is no server-side cancel endpoint for table streams. To cancel:
//   reader.cancel() on the response body ReadableStream reader.
//
// Use the shared parseSSEStream() from $lib/utils/sse for frame parsing.
// NOTE: STREAM_BASE already contains /api/v1 — do NOT add it again here.

export async function streamTableRows(
  connectionId: string,
  tableName: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<Response> {
  const { token, fetchImpl = fetch } = opts;
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetchImpl(
    `${STREAM_BASE}/tables/${connectionId}/${tableName}/stream?schema_name=${schemaName}`,
    { headers }
  );
}