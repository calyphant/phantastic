/**
 * src/lib/api/tables.ts
 *
 * Row-level CRUD for table data.
 *
 * Pagination:
 *   Prefer cursor-based pagination (after_id) over offset pagination when
 *   the table is live-updated by the presence system — offset pagination
 *   can skip or duplicate rows if rows are inserted/deleted mid-query.
 *
 *   Use: queryRows({ after_id: lastRowId, limit: 50 })
 *   Not: queryRows({ offset: 100, limit: 50 })
 *
 * Column filtering:
 *   Pass columns: ["id", "name", "created_at"] to request only specific columns.
 *   Pass columns: null for all columns.
 *
 * Filter operators:
 *   eq | neq | gt | gte | lt | lte |
 *   like | ilike | is_null | is_not_null | in | not_in | between
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  TableListResponse,
  TableRowsResponse,
  QueryRowsParams,
  InsertRowParams,
  UpdateRowParams,
  DeleteRowParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listTables(
  connectionId: string,
  schemaName = "public",
  opts: AuthOpts
): Promise<ApiResult<TableListResponse>> {
  return apiCall(`/tables/${connectionId}?schema_name=${schemaName}`, opts);
}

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

export function insertRow(
  connectionId: string,
  tableName: string,
  params: InsertRowParams,
  opts: AuthOpts
): Promise<ApiResult<{ row: Record<string, unknown> }>> {
  return apiCall(`/tables/${connectionId}/${tableName}/rows`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

export function updateRow(
  connectionId: string,
  tableName: string,
  params: UpdateRowParams,
  opts: AuthOpts
): Promise<ApiResult<{ row: Record<string, unknown> }>> {
  return apiCall(`/tables/${connectionId}/${tableName}/rows`, {
    method: "PATCH",
    body: params,
    ...opts,
  });
}

export function deleteRow(
  connectionId: string,
  tableName: string,
  params: DeleteRowParams,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/tables/${connectionId}/${tableName}/rows`, {
    method: "DELETE",
    body: params,
    ...opts,
  });
}
