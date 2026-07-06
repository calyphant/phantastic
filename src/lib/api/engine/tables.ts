import type { ApiClient } from "../client";
import type {
  ApiResult,
  TableBulkDeleteRequest,
  TableBulkDeleteResponse,
  TableBulkUpdateRequest,
  TableBulkUpdateResponse,
  TableExportParams,
  TableImportChunkRequest,
  TableImportChunkResponse,
  TableImportCompleteParams,
  TableImportCompleteResponse,
  TableImportInitRequest,
  TableImportInitResponse,
  TableColumnDefinition,
  TablePostImportIndex,
  TableInsertRowRequest,
  TableListLocksResponse,
  TableListParams,
  TableListResponse,
  TableLockParams,
  TableLockResponse,
  TablePkResponse,
  TableQueryRowsRequest,
  TableQueryRowsResponse,
  TableReleaseLockResponse,
  TableRenewLockResponse,
  TableRow,
  TableRowDeleteParams,
  TableRowDeleteResponse,
  TableRowOperationParams,
  TableSchemaColumnRequest,
  TableSchemaConstraintRequest,
  TableSchemaIndexRequest,
  TableSchemaPolicyRequest,
  TableSchemaShortcutBaseRequest,
  TableSchemaShortcutResponse,
  TableSensitiveColumnsListResponse,
  TableSensitiveColumnsSetRequest,
  TableSensitiveColumnsSetResponse,
  TableStreamParams,
  TableStreamResult,
  TableUndoRowResponse,
  TableUpdateRowRequest,
} from "../types";
import { readTableSseStream } from "./stream";

const TABLES_BASE = "/tables";

export class TablesApi {
  constructor(private readonly client: ApiClient) {}

  listTables(
    connectionId: string,
    params: TableListParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableListResponse>> {
    return this.request<TableListResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}${query(params)}`,
      "GET",
      undefined,
      [200],
      signal
    );
  }

  queryRows(
    connectionId: string,
    tableName: string,
    body: TableQueryRowsRequest = {},
    schemaName?: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TableQueryRowsResponse>> {
    return this.request<TableQueryRowsResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/query${query({ schema_name: schemaName })}`,
      "POST",
      body,
      [200],
      signal
    );
  }

  async streamRows(
    connectionId: string,
    tableName: string,
    params: TableStreamParams = {},
    signal?: AbortSignal
  ): Promise<TableStreamResult> {
    const response = await this.raw(
      `${this.tablePath(connectionId, tableName)}/stream${query(params)}`,
      signal
    );
    const meta = {
      status: response.status,
      headers: response.headers,
      contentType: response.headers.get("content-type") ?? "",
    };
    if (!response.ok || !meta.contentType.includes("text/event-stream")) {
      return {
        ok: false,
        error: {
          error: response.ok ? "Table endpoint did not return an event stream." : response.statusText,
          detail: null,
          status: response.status,
        },
        meta,
      };
    }
    return { ok: true, stream: readTableSseStream(response), meta };
  }

  insertRow(
    connectionId: string,
    tableName: string,
    body: TableInsertRowRequest,
    schemaName?: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TableRow>> {
    return this.request<TableRow>(
      `${this.tablePath(connectionId, tableName)}/rows${query({ schema_name: schemaName })}`,
      "POST",
      body,
      [201],
      signal
    );
  }

  updateRow(
    connectionId: string,
    tableName: string,
    pkValue: string | number | boolean,
    body: TableUpdateRowRequest,
    params: TableRowOperationParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableRow>> {
    return this.request<TableRow>(
      `${this.tablePath(connectionId, tableName)}/rows/${encodeURIComponent(String(pkValue))}${query(params)}`,
      "PATCH",
      body,
      [200],
      signal
    );
  }

  deleteRow(
    connectionId: string,
    tableName: string,
    pkValue: string | number | boolean,
    params: TableRowDeleteParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableRowDeleteResponse>> {
    return this.request<TableRowDeleteResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/${encodeURIComponent(String(pkValue))}${query(params)}`,
      "DELETE",
      undefined,
      [200],
      signal
    );
  }

  bulkDeleteRows(
    connectionId: string,
    tableName: string,
    body: TableBulkDeleteRequest,
    schemaName?: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TableBulkDeleteResponse>> {
    return this.request<TableBulkDeleteResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/bulk-delete${query({ schema_name: schemaName })}`,
      "POST",
      body,
      [200],
      signal
    );
  }

  bulkUpdateRows(
    connectionId: string,
    tableName: string,
    body: TableBulkUpdateRequest,
    schemaName?: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TableBulkUpdateResponse>> {
    return this.request<TableBulkUpdateResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/bulk-update${query({ schema_name: schemaName })}`,
      "POST",
      body,
      [200],
      signal
    );
  }

  undoRow(
    connectionId: string,
    tableName: string,
    pkValue: string | number | boolean,
    params: TableRowOperationParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableUndoRowResponse>> {
    return this.request<TableUndoRowResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/${encodeURIComponent(String(pkValue))}/undo${query(params)}`,
      "POST",
      undefined,
      [200],
      signal
    );
  }

  getPrimaryKey(
    connectionId: string,
    tableName: string,
    schemaName?: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TablePkResponse>> {
    return this.request<TablePkResponse>(
      `${this.tablePath(connectionId, tableName)}/pk${query({ schema_name: schemaName })}`,
      "GET",
      undefined,
      [200],
      signal
    );
  }

  claimLock(
    connectionId: string,
    tableName: string,
    pkValue: string | number | boolean,
    params: TableLockParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableLockResponse>> {
    return this.request<TableLockResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/${encodeURIComponent(String(pkValue))}/lock${query(params)}`,
      "POST",
      undefined,
      [200],
      signal
    );
  }

  releaseLock(
    connectionId: string,
    tableName: string,
    pkValue: string | number | boolean,
    params: TableLockParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableReleaseLockResponse>> {
    return this.request<TableReleaseLockResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/${encodeURIComponent(String(pkValue))}/lock${query(params)}`,
      "DELETE",
      undefined,
      [200],
      signal
    );
  }

  renewLock(
    connectionId: string,
    tableName: string,
    pkValue: string | number | boolean,
    params: TableLockParams = {},
    signal?: AbortSignal
  ): Promise<ApiResult<TableRenewLockResponse>> {
    return this.request<TableRenewLockResponse>(
      `${this.tablePath(connectionId, tableName)}/rows/${encodeURIComponent(String(pkValue))}/lock${query(params)}`,
      "PUT",
      undefined,
      [200],
      signal
    );
  }

  listLocks(
    connectionId: string,
    tableName: string,
    schemaName?: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TableListLocksResponse>> {
    return this.request<TableListLocksResponse>(
      `${this.tablePath(connectionId, tableName)}/locks${query({ schema_name: schemaName })}`,
      "GET",
      undefined,
      [200],
      signal
    );
  }

  initImport(
    connectionId: string,
    body: TableImportInitRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableImportInitResponse>> {
    return this.request<TableImportInitResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/import/init`,
      "POST",
      body,
      [200],
      signal
    );
  }

  importChunk(
    connectionId: string,
    body: TableImportChunkRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableImportChunkResponse>> {
    return this.request<TableImportChunkResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/import/chunk`,
      "POST",
      body,
      [202],
      signal
    );
  }

  completeImport(
    connectionId: string,
    params: TableImportCompleteParams,
    signal?: AbortSignal
  ): Promise<ApiResult<TableImportCompleteResponse>> {
    return this.request<TableImportCompleteResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/import/complete${query(params)}`,
      "POST",
      undefined,
      [200],
      signal
    );
  }

  exportCsv(
    connectionId: string,
    tableName: string,
    params: TableExportParams = {},
    signal?: AbortSignal
  ): Promise<Response> {
    return this.raw(
      `${this.tablePath(connectionId, tableName)}/export/csv${query(params)}`,
      signal
    );
  }

  exportJson(
    connectionId: string,
    tableName: string,
    params: TableExportParams = {},
    signal?: AbortSignal
  ): Promise<Response> {
    return this.raw(
      `${this.tablePath(connectionId, tableName)}/export/json${query(params)}`,
      signal
    );
  }

  addColumn(
    connectionId: string,
    tableName: string,
    body: TableSchemaColumnRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.schemaShortcut(connectionId, tableName, "columns", body, signal);
  }

  addIndex(
    connectionId: string,
    tableName: string,
    body: TableSchemaIndexRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.schemaShortcut(connectionId, tableName, "indexes", body, signal);
  }

  addUniqueConstraint(
    connectionId: string,
    tableName: string,
    body: TableSchemaConstraintRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.schemaShortcut(connectionId, tableName, "constraints/unique", body, signal);
  }

  addPolicy(
    connectionId: string,
    tableName: string,
    body: TableSchemaPolicyRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.schemaShortcut(connectionId, tableName, "policies", body, signal);
  }

  addImportMissingColumns(
    connectionId: string,
    body: TableSchemaColumnRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.request<TableSchemaShortcutResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/import/schema/add-missing-columns`,
      "POST",
      body,
      [200],
      signal
    );
  }

  createImportTable(
    connectionId: string,
    body: TableSchemaShortcutBaseRequest & { table_name: string; columns: TableColumnDefinition[] },
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.request<TableSchemaShortcutResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/import/schema/create-table`,
      "POST",
      body,
      [200],
      signal
    );
  }

  addPostImportIndexes(
    connectionId: string,
    body: TableSchemaShortcutBaseRequest & { table_name: string; indexes: TablePostImportIndex[] },
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.request<TableSchemaShortcutResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/import/schema/add-post-import-indexes`,
      "POST",
      body,
      [200],
      signal
    );
  }

  setSensitiveColumns(
    connectionId: string,
    body: TableSensitiveColumnsSetRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSensitiveColumnsSetResponse>> {
    return this.request<TableSensitiveColumnsSetResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/sensitive-columns`,
      "PUT",
      body,
      [200],
      signal
    );
  }

  getSensitiveColumns(
    connectionId: string,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSensitiveColumnsListResponse>> {
    return this.request<TableSensitiveColumnsListResponse>(
      `${TABLES_BASE}/${encodeURIComponent(connectionId)}/sensitive-columns`,
      "GET",
      undefined,
      [200],
      signal
    );
  }

  private schemaShortcut(
    connectionId: string,
    tableName: string,
    suffix: string,
    body: unknown,
    signal?: AbortSignal
  ): Promise<ApiResult<TableSchemaShortcutResponse>> {
    return this.request<TableSchemaShortcutResponse>(
      `${this.tablePath(connectionId, tableName)}/schema/${suffix}`,
      "POST",
      body,
      [200],
      signal
    );
  }

  private tablePath(connectionId: string, tableName: string): string {
    return `${TABLES_BASE}/${encodeURIComponent(connectionId)}/${encodeURIComponent(tableName)}`;
  }

  private request<T>(
    path: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    body: unknown,
    expectedStatuses: readonly number[],
    signal?: AbortSignal
  ): Promise<ApiResult<T>> {
    return this.client.request<T>(path, { method, body, auth: true, signal, expectedStatuses });
  }

  private raw(path: string, signal?: AbortSignal): Promise<Response> {
    const headers = new Headers();
    const token = this.client.accessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(this.client.url(path), { method: "GET", headers, signal });
  }
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as Array<[string, unknown]>) {
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
