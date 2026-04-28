import type { ApiClient } from "../client";
import type { ApiResult, RowLockHolder, TableInfo, TableRowsResponse } from "../types";

export interface TableQueryRequest {
  select?: string[];
  filters?: Array<{
    column: string;
    op:
      | "eq"
      | "ne"
      | "gt"
      | "gte"
      | "lt"
      | "lte"
      | "in"
      | "not_in"
      | "contains"
      | "ilike"
      | "is_null";
    value?: unknown;
  }>;
  order_by?: Array<{ column: string; direction?: "asc" | "desc"; nulls?: "first" | "last" }>;
  limit?: number;
  offset?: number;
}

export class TablesApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string, schema_name = "public"): Promise<ApiResult<{ tables: TableInfo[] }>> {
    return this.client.request(`/tables/${connectionId}`, { query: { schema_name } });
  }

  queryRows(
    connectionId: string,
    tableName: string,
    body: TableQueryRequest,
    schema_name = "public"
  ) {
    return this.client.request<TableRowsResponse>(
      `/tables/${connectionId}/${tableName}/rows/query`,
      {
        method: "POST",
        query: { schema_name },
        body,
      }
    );
  }

  streamRows(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.requestRaw(`/tables/${connectionId}/${tableName}/stream`, {
      query: { schema_name },
    });
  }

  insertRow(connectionId: string, tableName: string, data: Record<string, unknown>) {
    return this.client.request<Record<string, unknown>>(
      `/tables/${connectionId}/${tableName}/rows`,
      {
        method: "POST",
        body: { data },
      }
    );
  }

  updateRow(
    connectionId: string,
    tableName: string,
    pkValue: string,
    body: { data: Record<string, unknown>; row_version?: Record<string, unknown> },
    query?: { schema_name?: string; pk_column?: string }
  ) {
    return this.client.request<Record<string, unknown>>(
      `/tables/${connectionId}/${tableName}/rows/${pkValue}`,
      { method: "PATCH", query, body }
    );
  }

  deleteRow(
    connectionId: string,
    tableName: string,
    pkValue: string,
    query?: { schema_name?: string; pk_column?: string; confirmed?: boolean; cascade?: boolean }
  ) {
    return this.client.request<
      | {
          confirmed: false;
          row: Record<string, unknown>;
          message: string;
        }
      | {
          confirmed: true;
          deleted: boolean;
          row: Record<string, unknown>;
        }
    >(`/tables/${connectionId}/${tableName}/rows/${pkValue}`, {
      method: "DELETE",
      query,
    });
  }

  bulkDelete(
    connectionId: string,
    tableName: string,
    body: { pk_column: string; pk_values: string[]; confirmed?: boolean; cascade?: boolean }
  ) {
    return this.client.request<
      | { confirmed: false; would_delete: number; sample_pks: string[]; message: string }
      | { confirmed: true; deleted: number }
    >(`/tables/${connectionId}/${tableName}/rows/bulk-delete`, {
      method: "POST",
      body,
    });
  }

  bulkUpdate(
    connectionId: string,
    tableName: string,
    body: { pk_column: string; rows: Record<string, unknown>[]; confirmed?: boolean }
  ) {
    return this.client.request<
      | {
          confirmed: false;
          preview: Array<{
            pk: string;
            status: "would_update" | "not_found" | "locked" | "stale";
            current: Record<string, unknown>;
            proposed: Record<string, unknown>;
            changes: Record<string, { from: unknown; to: unknown }>;
            lock_holder: RowLockHolder | null;
            stale_conflicts: Array<{ column: string; expected: unknown; actual: unknown }>;
          }>;
          summary: { would_update: number; not_found: number; locked: number; stale: number };
        }
      | {
          updated: number;
          results: Array<{ pk: string; status: "updated" | "not_found" }>;
        }
    >(`/tables/${connectionId}/${tableName}/rows/bulk-update`, {
      method: "POST",
      body,
    });
  }

  undoRow(
    connectionId: string,
    tableName: string,
    pkValue: string,
    query?: { schema_name?: string; pk_column?: string }
  ) {
    return this.client.request<{
      undone: boolean;
      pk_column: string;
      pk_value: string;
      table: string;
      schema: string;
      restored_row: Record<string, unknown>;
    }>(`/tables/${connectionId}/${tableName}/rows/${pkValue}/undo`, {
      method: "POST",
      query,
    });
  }

  primaryKey(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<{ pk_column: string; columns: string[] }>(
      `/tables/${connectionId}/${tableName}/pk`,
      { query: { schema_name } }
    );
  }

  claimLock(connectionId: string, tableName: string, pkValue: string, schema_name = "public") {
    return this.client.request<{
      conflict: boolean;
      holder: RowLockHolder;
      lock_key: string;
      ttl: number;
      redis_available: boolean;
    }>(`/tables/${connectionId}/${tableName}/rows/${pkValue}/lock`, {
      method: "POST",
      query: { schema_name },
    });
  }

  renewLock(connectionId: string, tableName: string, pkValue: string, schema_name = "public") {
    return this.client.request<{ renewed: boolean }>(
      `/tables/${connectionId}/${tableName}/rows/${pkValue}/lock`,
      { method: "PUT", query: { schema_name } }
    );
  }

  releaseLock(connectionId: string, tableName: string, pkValue: string, schema_name = "public") {
    return this.client.request<{ released: boolean }>(
      `/tables/${connectionId}/${tableName}/rows/${pkValue}/lock`,
      { method: "DELETE", query: { schema_name } }
    );
  }

  listLocks(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<{ locks: Array<RowLockHolder & { pk_value: string }> }>(
      `/tables/${connectionId}/${tableName}/locks`,
      { query: { schema_name } }
    );
  }

  initImport(
    connectionId: string,
    body: {
      table_name: string;
      schema_name?: string;
      columns: string[];
      total_expected_rows?: number;
    }
  ) {
    return this.client.request<{
      import_session_id: string;
      chunk_size_limit: number;
      status: "ready_for_chunks";
    }>(`/tables/${connectionId}/import/init`, { method: "POST", body });
  }

  importChunk(
    connectionId: string,
    body: { import_session_id: string; chunk_index: number; rows: Record<string, unknown>[] }
  ) {
    return this.client.request<{ chunk_index: number; inserted: number; status: "accepted" }>(
      `/tables/${connectionId}/import/chunk`,
      {
        method: "POST",
        body,
        expectedStatuses: [202],
        successLevelByStatus: { 202: "info" },
      }
    );
  }

  exportCsv(
    connectionId: string,
    tableName: string,
    query?: { schema_name?: string; limit?: number }
  ) {
    return this.client.request<Blob>(`/tables/${connectionId}/${tableName}/export/csv`, {
      responseType: "blob",
      query,
    });
  }

  exportJson(
    connectionId: string,
    tableName: string,
    query?: { schema_name?: string; limit?: number }
  ) {
    return this.client.request<Blob>(`/tables/${connectionId}/${tableName}/export/json`, {
      responseType: "blob",
      query,
    });
  }
}
