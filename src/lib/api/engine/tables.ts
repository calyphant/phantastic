import { stripLegacySaveAsMigration } from "../schema-change";
import type { ApiClient } from "../client";
import { readSseStream } from "../ai/stream";
import { analyzeBlobDownload } from "./export";
import type {
  ApiError,
  ApiFailure,
  ApiResult,
  BlobDownloadAnalysis,
  ImportInitRequest,
  ImportInitResponse,
  RowWriteEpochFields,
  TableAddImportMissingColumnsRequest,
  TableAddPostImportIndexesRequest,
  TableAddSchemaColumnRequest,
  TableAddSchemaIndexRequest,
  TableAddSchemaPolicyRequest,
  TableAddSchemaUniqueConstraintRequest,
  TableBulkDeleteRequest,
  TableBulkDeleteResponse,
  TableBulkUpdateRequest,
  TableBulkUpdateResponse,
  TableClaimLockResponse,
  TableCreateImportTableRequest,
  TableDeleteRowQuery,
  TableDeleteRowResponse,
  TableExportQuery,
  TableFailureKind,
  TableImportChunkRequest,
  TableImportChunkResponse,
  TableInsertRowRequest,
  TablePrimaryKeyQuery,
  TablePrimaryKeyResponse,
  TableQueryRequest,
  TableReleaseLockResponse,
  TableRenewLockResponse,
  TableRowData,
  TableRowMutationResponse,
  TableRowsResponse,
  TableSchemaQuery,
  TableStreamOptions,
  TableStreamResult,
  TableUndoRowResponse,
  TableUpdateRowRequest,
  TableValidationResult,
  TablesListResponse,
  TableLocksResponse,
  SchemaChangeResult,
} from "../types";

export type {
  SchemaChangeCompatibilityFields,
  ImportInitRequest,
  ImportInitResponse,
  ImportInitStatus,
  ImportSchemaChangeOffer,
  TableAddImportMissingColumnsRequest,
  TableAddPostImportIndexesRequest,
  TableAddSchemaColumnRequest,
  TableAddSchemaIndexRequest,
  TableAddSchemaPolicyRequest,
  TableAddSchemaUniqueConstraintRequest,
  TableBulkDeleteRequest,
  TableBulkDeleteResponse,
  TableBulkUpdateRequest,
  TableBulkUpdateResponse,
  TableClaimLockResponse,
  TableCreateImportTableRequest,
  TableDeleteRowQuery,
  TableDeleteRowResponse,
  TableExportQuery,
  TableFailureKind,
  TableFilterOperator,
  TableImportChunkRequest,
  TableImportChunkResponse,
  TableInsertRowRequest,
  TablePrimaryKeyQuery,
  TablePrimaryKeyResponse,
  TableQueryRequest,
  TableReleaseLockResponse,
  TableRenewLockResponse,
  TableRowData,
  TableRowMutationResponse,
  TableRowsResponse,
  TableSchemaQuery,
  TableSchemaShortcutOptions,
  TableStreamOptions,
  TableStreamResult,
  TableUndoRowResponse,
  TableUpdateRowRequest,
  TableValidationResult,
  TablesListResponse,
  TableLocksResponse,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

type ApiQueryParams = Record<
  string,
  string | number | boolean | Array<string | number | boolean> | null | undefined
>;

function apiQueryParams<T extends object>(query: T | undefined): ApiQueryParams | undefined {
  return query as ApiQueryParams | undefined;
}

export class TablesApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string, schema_name = "public"): Promise<ApiResult<TablesListResponse>> {
    return this.client.request(`/tables/${pathPart(connectionId)}`, { query: { schema_name } });
  }

  queryRows(
    connectionId: string,
    tableName: string,
    body: TableQueryRequest,
    schema_name = "public"
  ) {
    return this.client.request<TableRowsResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/query`,
      {
        method: "POST",
        query: { schema_name },
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  streamRows(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.requestRaw(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/stream`,
      {
        query: { schema_name },
      }
    );
  }

  async streamRowEvents(
    connectionId: string,
    tableName: string,
    schema_name = "public",
    options: TableStreamOptions = {}
  ): Promise<TableStreamResult> {
    const response = await this.client.requestRaw(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/stream`,
      {
        query: { schema_name },
        signal: options.signal,
        headers: options.headers,
      }
    );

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
      level: "success",
      stream: readSseStream(response.body),
      response,
      meta,
    };
  }

  insertRow(
    connectionId: string,
    tableName: string,
    data: TableRowData,
    query?: TableSchemaQuery,
    epochFields?: RowWriteEpochFields
  ) {
    const body: TableInsertRowRequest = { data, ...epochFields };
    return this.client.request<TableRowMutationResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows`,
      {
        method: "POST",
        query: apiQueryParams(query),
        body: stripLegacySaveAsMigration(body),
        expectedStatuses: [201],
      }
    );
  }

  updateRow(
    connectionId: string,
    tableName: string,
    pkValue: string,
    body: TableUpdateRowRequest,
    query?: TablePrimaryKeyQuery
  ) {
    return this.client.request<TableRowMutationResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/${pathPart(pkValue)}`,
      { method: "PATCH", query: apiQueryParams(query), body }
    );
  }

  deleteRow(connectionId: string, tableName: string, pkValue: string, query?: TableDeleteRowQuery) {
    return this.client.request<TableDeleteRowResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/${pathPart(pkValue)}`,
      {
        method: "DELETE",
        query: apiQueryParams(query),
      }
    );
  }

  bulkDelete(connectionId: string, tableName: string, body: TableBulkDeleteRequest) {
    return this.client.request<TableBulkDeleteResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/bulk-delete`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  bulkUpdate(connectionId: string, tableName: string, body: TableBulkUpdateRequest) {
    return this.client.request<TableBulkUpdateResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/bulk-update`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  undoRow(connectionId: string, tableName: string, pkValue: string, query?: TablePrimaryKeyQuery) {
    return this.client.request<TableUndoRowResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/${pathPart(pkValue)}/undo`,
      {
        method: "POST",
        query: apiQueryParams(query),
      }
    );
  }

  primaryKey(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<TablePrimaryKeyResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/pk`,
      { query: { schema_name } }
    );
  }

  claimLock(connectionId: string, tableName: string, pkValue: string, schema_name = "public") {
    return this.client.request<TableClaimLockResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/${pathPart(pkValue)}/lock`,
      {
        method: "POST",
        query: { schema_name },
      }
    );
  }

  renewLock(connectionId: string, tableName: string, pkValue: string, schema_name = "public") {
    return this.client.request<TableRenewLockResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/${pathPart(pkValue)}/lock`,
      { method: "PUT", query: { schema_name } }
    );
  }

  releaseLock(connectionId: string, tableName: string, pkValue: string, schema_name = "public") {
    return this.client.request<TableReleaseLockResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/rows/${pathPart(pkValue)}/lock`,
      { method: "DELETE", query: { schema_name } }
    );
  }

  listLocks(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<TableLocksResponse>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/locks`,
      { query: { schema_name } }
    );
  }

  addSchemaColumn(connectionId: string, tableName: string, body: TableAddSchemaColumnRequest) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/schema/columns`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  addSchemaIndex(connectionId: string, tableName: string, body: TableAddSchemaIndexRequest) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/schema/indexes`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  addSchemaUniqueConstraint(
    connectionId: string,
    tableName: string,
    body: TableAddSchemaUniqueConstraintRequest
  ) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/schema/constraints/unique`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  addSchemaPolicy(connectionId: string, tableName: string, body: TableAddSchemaPolicyRequest) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/schema/policies`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  addImportMissingColumns(connectionId: string, body: TableAddImportMissingColumnsRequest) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/import/schema/add-missing-columns`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  createImportTable(connectionId: string, body: TableCreateImportTableRequest) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/import/schema/create-table`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  addPostImportIndexes(connectionId: string, body: TableAddPostImportIndexesRequest) {
    return this.client.request<SchemaChangeResult>(
      `/tables/${pathPart(connectionId)}/import/schema/add-post-import-indexes`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  initImport(connectionId: string, body: ImportInitRequest) {
    return this.client.request<ImportInitResponse>(
      `/tables/${pathPart(connectionId)}/import/init`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  importChunk(connectionId: string, body: TableImportChunkRequest) {
    return this.client.request<TableImportChunkResponse>(
      `/tables/${pathPart(connectionId)}/import/chunk`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
        expectedStatuses: [202],
        successLevelByStatus: { 202: "info" },
      }
    );
  }

  exportCsv(connectionId: string, tableName: string, query?: TableExportQuery) {
    return this.client.request<Blob>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/export/csv`,
      {
        responseType: "blob",
        query: apiQueryParams(query),
      }
    );
  }

  exportJson(connectionId: string, tableName: string, query?: TableExportQuery) {
    return this.client.request<Blob>(
      `/tables/${pathPart(connectionId)}/${pathPart(tableName)}/export/json`,
      {
        responseType: "blob",
        query: apiQueryParams(query),
      }
    );
  }

  analyzeCsvExport(result: ApiResult<Blob>, fallbackName: string): BlobDownloadAnalysis {
    return analyzeBlobDownload(result, fallbackName, { expectedContentTypes: ["text/csv"] });
  }

  analyzeJsonExport(result: ApiResult<Blob>, fallbackName: string): BlobDownloadAnalysis {
    return analyzeBlobDownload(result, fallbackName, {
      expectedContentTypes: ["application/json"],
    });
  }

  validateIdentifier(value: string, fieldName = "identifier"): TableValidationResult {
    const valid = /^[a-zA-Z0-9_]+$/.test(value);
    return {
      valid,
      errors: valid ? [] : [`${fieldName} must match ^[a-zA-Z0-9_]+$.`],
    };
  }

  validateQueryRowsInput(body: TableQueryRequest): TableValidationResult {
    const errors: string[] = [];
    for (const [index, filter] of (body.filters ?? []).entries()) {
      if (filter.operator === "in" && !Array.isArray(filter.value)) {
        errors.push(`filters[${index}].value must be an array when operator is 'in'.`);
      }
    }
    return { valid: errors.length === 0, errors };
  }

  validateBulkDeleteInput(
    input: Pick<TableBulkDeleteRequest, "pk_values" | "confirmed">
  ): TableValidationResult {
    const errors: string[] = [];
    if (input.pk_values.length > 1000) {
      errors.push("pk_values cannot exceed 1000 entries.");
    }
    if (input.confirmed === true && input.pk_values.length === 0) {
      errors.push("pk_values cannot be empty when confirmed is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateBulkUpdateInput(
    input: Pick<TableBulkUpdateRequest, "rows" | "confirmed">
  ): TableValidationResult {
    const errors: string[] = [];
    if (input.rows.length > 500) {
      errors.push("rows cannot exceed 500 entries.");
    }
    if (input.confirmed === true && input.rows.length === 0) {
      errors.push("rows cannot be empty when confirmed is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): TableFailureKind {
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
