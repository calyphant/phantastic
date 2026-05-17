import type { ApiClient } from "../client";
import { readSseStream } from "../ai/stream";
import { analyzeBlobDownload, type BlobDownloadAnalysis } from "./export";
import type {
  ApiError,
  ApiFailure,
  ApiResult,
  CreateTableRequest,
  RowLockHolder,
  RowWriteEpochFields,
  SchemaChangeCompatibilityFields,
  SchemaChangeResult,
  SchemaPolicyCreateRequest,
  SseChunkEvent,
  TableInfo,
  TableRowsResponse,
} from "../types";

export type TableFilterOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "like"
  | "ilike"
  | "is_null"
  | "is_not_null"
  | "in";

export type ImportInitStatus = "ready_for_chunks" | "schema_changes_required";

export interface ImportSchemaChangeOffer {
  kind: string;
  label?: string;
  blocking: boolean;
  registration?: SchemaChangeResult | null;
  missing_column_definitions?: string[];
  [key: string]: unknown;
}

export interface ImportInitRequest extends SchemaChangeCompatibilityFields {
  table_name: string;
  schema_name?: string;
  columns: string[];
  total_expected_rows?: number;
  column_definitions?: CreateTableRequest["columns"];
  post_import_indexes?: CreateTableRequest["indexes"];
  schema_change_apply_mode?: SchemaChangeCompatibilityFields["apply_mode"];
}

export interface ImportInitResponse {
  import_session_id: string | null;
  chunk_size_limit: number;
  status: ImportInitStatus;
  message?: string;
  required_schema_changes?: ImportSchemaChangeOffer[];
  optional_schema_changes?: ImportSchemaChangeOffer[];
  schema_epoch_metadata?: {
    schema_epoch: number;
    object_schema_epochs: Array<Record<string, unknown>>;
    pending_schema_changes: Array<Record<string, unknown>>;
  };
}

export type TableSchemaShortcutOptions = SchemaChangeCompatibilityFields & {
  migration_label?: string | null;
  schema_name?: string;
};

export interface TableQueryRequest {
  filters?: Array<{
    column: string;
    operator: TableFilterOperator;
    value?: unknown;
  }>;
  sort?: Array<{ column: string; direction?: "asc" | "desc" }>;
  limit?: number;
  offset?: number;
  columns?: string[] | null;
}

export interface TableStreamOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
}

export interface TableStreamSuccess {
  ok: true;
  stream: AsyncGenerator<SseChunkEvent>;
  response: Response;
}

export type TableStreamResult = TableStreamSuccess | ApiFailure;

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

  async streamRowEvents(
    connectionId: string,
    tableName: string,
    schema_name = "public",
    options: TableStreamOptions = {}
  ): Promise<TableStreamResult> {
    const response = await this.client.requestRaw(`/tables/${connectionId}/${tableName}/stream`, {
      query: { schema_name },
      signal: options.signal,
      headers: options.headers,
    });

    const meta = {
      status: response.status,
      requestId: response.headers.get("X-Request-ID") ?? undefined,
      processTimeMs: response.headers.get("X-Process-Time") ?? undefined,
      contentType: response.headers.get("content-type"),
      headers: response.headers,
    };

    if (!response.ok) {
      return {
        ok: false,
        level: "error",
        error: await this.parseApiError(response),
        meta,
      };
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/event-stream")) {
      return {
        ok: false,
        level: "error",
        error: {
          error: `Expected SSE response, received '${contentType || "unknown"}'.`,
          code: "HTTP_ERROR",
        },
        meta,
      };
    }

    if (!response.body) {
      return {
        ok: false,
        level: "error",
        error: {
          error: "Expected stream body but received an empty response body.",
          code: "HTTP_ERROR",
        },
        meta,
      };
    }

    return {
      ok: true,
      stream: readSseStream(response.body),
      response,
    };
  }

  insertRow(
    connectionId: string,
    tableName: string,
    data: Record<string, unknown>,
    query?: { schema_name?: string },
    epochFields?: RowWriteEpochFields
  ) {
    return this.client.request<Record<string, unknown>>(
      `/tables/${connectionId}/${tableName}/rows`,
      {
        method: "POST",
        query,
        body: { data, ...epochFields },
        expectedStatuses: [201],
      }
    );
  }

  updateRow(
    connectionId: string,
    tableName: string,
    pkValue: string,
    body: {
      data: Record<string, unknown>;
      row_version?: Record<string, unknown>;
    } & RowWriteEpochFields,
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
    body: {
      pk_column: string;
      rows: Record<string, unknown>[];
      confirmed?: boolean;
    } & RowWriteEpochFields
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

  addSchemaColumn(
    connectionId: string,
    tableName: string,
    body: TableSchemaShortcutOptions & { column: CreateTableRequest["columns"][number] }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/${tableName}/schema/columns`,
      { method: "POST", body }
    );
  }

  addSchemaIndex(
    connectionId: string,
    tableName: string,
    body: TableSchemaShortcutOptions & { index: NonNullable<CreateTableRequest["indexes"]>[number] }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/${tableName}/schema/indexes`,
      { method: "POST", body }
    );
  }

  addSchemaUniqueConstraint(
    connectionId: string,
    tableName: string,
    body: TableSchemaShortcutOptions & {
      constraint: NonNullable<CreateTableRequest["unique_constraints"]>[number];
    }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/${tableName}/schema/constraints/unique`,
      { method: "POST", body }
    );
  }

  addSchemaPolicy(
    connectionId: string,
    tableName: string,
    body: TableSchemaShortcutOptions & { policy: SchemaPolicyCreateRequest["policy"] }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/${tableName}/schema/policies`,
      { method: "POST", body }
    );
  }

  addImportMissingColumns(
    connectionId: string,
    body: SchemaChangeCompatibilityFields & {
      table_name: string;
      schema_name?: string;
      columns: CreateTableRequest["columns"];
      migration_label?: string | null;
    }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/import/schema/add-missing-columns`,
      { method: "POST", body }
    );
  }

  createImportTable(
    connectionId: string,
    body: SchemaChangeCompatibilityFields & CreateTableRequest
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/import/schema/create-table`,
      { method: "POST", body }
    );
  }

  addPostImportIndexes(
    connectionId: string,
    body: SchemaChangeCompatibilityFields & {
      table_name: string;
      schema_name?: string;
      indexes: CreateTableRequest["indexes"];
      migration_label?: string | null;
    }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${connectionId}/import/schema/add-post-import-indexes`,
      { method: "POST", body }
    );
  }

  initImport(connectionId: string, body: ImportInitRequest) {
    return this.client.request<ImportInitResponse>(`/tables/${connectionId}/import/init`, {
      method: "POST",
      body,
    });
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

  analyzeCsvExport(result: ApiResult<Blob>, fallbackName: string): BlobDownloadAnalysis {
    return analyzeBlobDownload(result, fallbackName, { expectedContentTypes: ["text/csv"] });
  }

  analyzeJsonExport(result: ApiResult<Blob>, fallbackName: string): BlobDownloadAnalysis {
    return analyzeBlobDownload(result, fallbackName, {
      expectedContentTypes: ["application/json"],
    });
  }

  validateIdentifier(
    value: string,
    fieldName = "identifier"
  ): { valid: boolean; errors: string[] } {
    const valid = /^[a-zA-Z0-9_]+$/.test(value);
    return {
      valid,
      errors: valid ? [] : [`${fieldName} must match ^[a-zA-Z0-9_]+$.`],
    };
  }

  validateQueryRowsInput(body: TableQueryRequest): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    for (const [index, filter] of (body.filters ?? []).entries()) {
      if (filter.operator === "in" && !Array.isArray(filter.value)) {
        errors.push(`filters[${index}].value must be an array when operator is 'in'.`);
      }
    }
    return { valid: errors.length === 0, errors };
  }

  validateBulkDeleteInput(input: { pk_values: string[]; confirmed?: boolean }): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];
    if (input.pk_values.length > 1000) {
      errors.push("pk_values cannot exceed 1000 entries.");
    }
    if (input.confirmed === true && input.pk_values.length === 0) {
      errors.push("pk_values cannot be empty when confirmed is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateBulkUpdateInput(input: { rows: Record<string, unknown>[]; confirmed?: boolean }): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];
    if (input.rows.length > 500) {
      errors.push("rows cannot exceed 500 entries.");
    }
    if (input.confirmed === true && input.rows.length === 0) {
      errors.push("rows cannot be empty when confirmed is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "not_found"
    | "locked"
    | "stale"
    | "conflict"
    | "validation_error"
    | "rate_limited"
    | "tier_limited"
    | "insufficient_privileges"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 402) return "tier_limited";

    const message =
      `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
    if (message.includes("locked")) return "locked";
    if (message.includes("stale")) return "stale";
    if (failure.meta.status === 409) return "conflict";

    return "unknown";
  }

  private async parseApiError(response: Response): Promise<ApiError> {
    const bodyText = await response.text().catch(() => "");
    if (bodyText.trim()) {
      try {
        const parsed = JSON.parse(bodyText) as unknown;
        if (parsed && typeof parsed === "object") {
          const payload = parsed as Record<string, unknown>;
          return {
            error:
              typeof payload.error === "string"
                ? payload.error
                : typeof payload.message === "string"
                  ? payload.message
                  : bodyText.trim(),
            code: typeof payload.code === "string" ? payload.code : "HTTP_ERROR",
            detail: parsed,
          };
        }
        return {
          error: typeof parsed === "string" ? parsed : bodyText.trim(),
          code: "HTTP_ERROR",
        };
      } catch {
        return { error: bodyText.trim(), code: "HTTP_ERROR" };
      }
    }

    return { error: response.statusText || "Request failed", code: "HTTP_ERROR" };
  }
}
