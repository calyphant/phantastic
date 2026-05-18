import type { ApiClient } from "../client";
import { createSchemaChangeController, stripLegacySaveAsMigration } from "../schema-change";
import type {
  ApiFailure,
  ApiResult,
  AddCheckConstraintRequest,
  AddColumnRequest,
  AddEnumValueRequest,
  AddForeignKeyRequest,
  AddPrimaryKeyRequest,
  AddUniqueConstraintRequest,
  AlterColumnRequest,
  AlterForeignKeyRequest,
  CreateEnumRequest,
  CreateIndexRequest,
  DropColumnRequest,
  DropConstraintRequest,
  DropEnumRequest,
  DropEnumValueRequest,
  RenameEnumValueRequest,
  RenameTableRequest,
  SchemaConfirmableQuery,
  SchemaExportAnalysis,
  SchemaExportStatsHeaders,
  SetColumnCommentRequest,
  SetTableCommentRequest,
  ObjectSchemaEpoch,
  RowWriteEpochFields,
  AsyncJob,
  CreateTableRequest,
  SchemaAutoMigrateRequest,
  SchemaAutoMigrateResponse,
  SchemaColumnTypesResponse,
  SchemaDiffAgainstSqlRequest,
  SchemaDiffMigrationRequest,
  SchemaDiffRequest,
  SchemaEnumsResponse,
  SchemaFailureKind,
  SchemaHistoryDiffRequest,
  SchemaHistoryDiffResponse,
  SchemaIndexMethodsResponse,
  SchemaInputValidationResult,
  SchemaLiveDiffRequest,
  SchemaSnapshotCreateResponse,
  SchemaTableExportQuery,
  SchemaTableExportResponse,
  SchemaTablesResponse,
  PendingSchemaChangesResponse,
  SchemaChangeCompatibilityFields,
  SchemaChangeResult,
  SchemaEpochsResponse,
  SchemaEpochsQuery,
  SchemaMutationUiState,
  SchemaPoliciesResponse,
  SchemaPolicyAlterRequest,
  SchemaPolicyCapabilities,
  SchemaPolicyCreateRequest,
  SchemaPolicyDropRequest,
  SchemaSnapshot,
  SchemaDiffResult,
  SchemaTableDetails,
  SchemaRlsOperationRequest,
  VisualMigrationContractResponse,
} from "../types";

export type {
  AddCheckConstraintRequest,
  AddColumnRequest,
  AddEnumValueRequest,
  AddForeignKeyRequest,
  AddPrimaryKeyRequest,
  AddUniqueConstraintRequest,
  AlterColumnRequest,
  AlterForeignKeyRequest,
  CreateEnumRequest,
  CreateIndexRequest,
  DropColumnRequest,
  DropConstraintRequest,
  DropEnumRequest,
  DropEnumValueRequest,
  RenameEnumValueRequest,
  RenameTableRequest,
  SchemaAutoMigrateRequest,
  SchemaAutoMigrateResponse,
  SchemaColumnTypesResponse,
  SchemaConfirmableQuery,
  SchemaDiffAgainstSqlRequest,
  SchemaDiffMigrationRequest,
  SchemaDiffRequest,
  SchemaEnumsResponse,
  SchemaExportAnalysis,
  SchemaExportStatsHeaders,
  SchemaFailureKind,
  SchemaHistoryDiffRequest,
  SchemaHistoryDiffResponse,
  SchemaIndexMethodsResponse,
  SchemaInputValidationResult,
  SchemaLiveDiffRequest,
  SchemaOperationFields,
  SchemaSnapshotCreateResponse,
  SchemaTableExportQuery,
  SchemaTableExportResponse,
  SchemaTablesResponse,
  SetColumnCommentRequest,
  SetTableCommentRequest,
} from "../types";
export {
  createSchemaChangeController,
  extractCanonicalWarnings,
  extractConfirmationToken,
  extractEpochState,
  extractNextActions,
  hasMigrationIdentity,
  hasRenderableSchemaChangeState,
  isAppliedSchemaChange,
  isBlockedSchemaChange,
  isConfirmationRequiredSchemaChange,
  isQueuedOrApplying,
  isReviewRequiredSchemaChange,
  isStaleSchemaResponse,
  mustNotTreatAsAppliedSchemaChange,
  normalizeSchemaChangeResponse,
  staleSchemaResponseFromFailure,
  toVisualMigrationViewModel,
} from "../schema-change";

function extractFilenameFromContentDisposition(
  contentDisposition: string | null | undefined
): string | undefined {
  if (!contentDisposition) return undefined;

  const filenameStar = /filename\*\s*=\s*([^;]+)/i.exec(contentDisposition)?.[1]?.trim();
  if (filenameStar) {
    const withoutQuotes = filenameStar.replace(/^"|"$/g, "");
    const encoded = withoutQuotes.split("''").pop() ?? withoutQuotes;
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }

  const filename = /filename\s*=\s*("?)([^";]+)\1/i.exec(contentDisposition)?.[2];
  if (filename) return filename.trim();
  return undefined;
}

function parseSchemaExportStats(headers: Headers): SchemaExportStatsHeaders | undefined {
  const parseNumber = (value: string | null): number | undefined => {
    if (!value) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const stats: SchemaExportStatsHeaders = {
    database: headers.get("X-Export-Database") ?? undefined,
    tables: parseNumber(headers.get("X-Export-Stats-Tables")),
    views: parseNumber(headers.get("X-Export-Stats-Views")),
    matViews: parseNumber(headers.get("X-Export-Stats-MatViews")),
    enums: parseNumber(headers.get("X-Export-Stats-Enums")),
  };

  const hasValue = Object.values(stats).some((value) => value !== undefined);
  return hasValue ? stats : undefined;
}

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

function mutationUiState(response: VisualMigrationContractResponse): SchemaMutationUiState {
  const controller = createSchemaChangeController(response);
  if (controller.canonical.error) return "error";
  if (controller.requires_confirmation || controller.canonical.extensions_required.length > 0) return "warning";
  if (controller.canonical.dry_run) return "info";
  return "success";
}

export function tableEpochFromObjectEpochs(
  objectEpochs: ObjectSchemaEpoch[] | null | undefined,
  tableName: string,
  schemaName = "public"
): number | null {
  const tableEpoch = (objectEpochs ?? []).find(
    (epoch) =>
      epoch.object_type === "table" &&
      epoch.object_name === tableName &&
      (epoch.table_name == null || epoch.table_name === tableName) &&
      epoch.schema_name === schemaName
  );
  return tableEpoch?.epoch ?? null;
}

export function schemaEpochFieldsFromResponse(
  response: SchemaEpochsResponse | null | undefined,
  tableName?: string | null,
  schemaName = "public"
): RowWriteEpochFields {
  if (!response) return {};
  const objectEpochs = response.object_schema_epochs ?? [];
  return {
    base_schema_epoch: response.schema_epoch ?? response.current_schema_epoch ?? null,
    base_table_epoch: tableName
      ? (response.current_table_epoch ??
        tableEpochFromObjectEpochs(objectEpochs, tableName, response.schema_name ?? schemaName))
      : (response.current_table_epoch ?? null),
    base_object_epochs: objectEpochs,
  };
}

export class SchemaApi {
  constructor(private client: ApiClient) {}

  columnTypes() {
    return this.client.request<SchemaColumnTypesResponse>("/schema/column-types");
  }

  indexMethods() {
    return this.client.request<SchemaIndexMethodsResponse>("/schema/index-methods");
  }

  get(connectionId: string, schema_name = "public") {
    return this.client.request<SchemaSnapshot>(`/schema/${pathPart(connectionId)}`, {
      query: { schema_name },
    });
  }

  listTables(connectionId: string, schema_name = "public") {
    return this.client.request<SchemaTablesResponse>(`/schema/${pathPart(connectionId)}/tables`, {
      query: { schema_name },
    });
  }

  table(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<SchemaTableDetails>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}`,
      {
        query: { schema_name },
      }
    );
  }

  schemaEpochs(connectionId: string, query: SchemaEpochsQuery | string = "public") {
    const resolvedQuery = typeof query === "string" ? { schema_name: query } : query;
    return this.client.request<SchemaEpochsResponse>(
      `/schema/${pathPart(connectionId)}/schema-epochs`,
      {
        query: apiQueryParams(resolvedQuery),
      }
    );
  }

  pendingChanges(
    connectionId: string,
    query?: {
      schema_name?: string;
      table_name?: string;
      object_type?: string;
      object_name?: string;
    }
  ) {
    return this.client.request<PendingSchemaChangesResponse>(
      `/schema/${pathPart(connectionId)}/pending-changes`,
      { query }
    );
  }

  policyCapabilities() {
    return this.client.request<SchemaPolicyCapabilities>("/schema/policy-capabilities");
  }

  createTable(
    connectionId: string,
    body: CreateTableRequest
  ): Promise<ApiResult<SchemaChangeResult>> {
    return this.client.request(`/schema/${pathPart(connectionId)}/tables`, {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
    });
  }

  listPolicies(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<SchemaPoliciesResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies`,
      { query: { schema_name } }
    );
  }

  createPolicy(connectionId: string, tableName: string, body: SchemaPolicyCreateRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  alterPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaPolicyAlterRequest
  ) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies/${pathPart(policyName)}`,
      { method: "PATCH", body: stripLegacySaveAsMigration(body) }
    );
  }

  dropPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaPolicyDropRequest
  ) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies/${pathPart(policyName)}`,
      { method: "DELETE", body: stripLegacySaveAsMigration(body) }
    );
  }

  enableRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/enable`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  disableRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/disable`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  forceRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/force`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  noForceRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/no-force`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  renameTable(connectionId: string, tableName: string, body: RenameTableRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rename`,
      { method: "PATCH", body: stripLegacySaveAsMigration(body) }
    );
  }

  dropTable(
    connectionId: string,
    tableName: string,
    query: SchemaConfirmableQuery & { cascade?: boolean }
  ) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}`,
      {
        method: "DELETE",
        query: apiQueryParams(stripLegacySaveAsMigration(query)),
      }
    );
  }

  addColumn(connectionId: string, body: AddColumnRequest) {
    return this.client.request<SchemaChangeResult>(`/schema/${pathPart(connectionId)}/columns`, {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
    });
  }

  alterColumn(connectionId: string, body: AlterColumnRequest) {
    return this.client.request<SchemaChangeResult>(`/schema/${pathPart(connectionId)}/columns`, {
      method: "PATCH",
      body: stripLegacySaveAsMigration(body),
    });
  }

  dropColumn(connectionId: string, body: DropColumnRequest) {
    return this.client.request<SchemaChangeResult>(`/schema/${pathPart(connectionId)}/columns`, {
      method: "DELETE",
      body: stripLegacySaveAsMigration(body),
    });
  }

  createIndex(connectionId: string, body: CreateIndexRequest) {
    return this.client.request<SchemaChangeResult>(`/schema/${pathPart(connectionId)}/indexes`, {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
    });
  }

  dropIndex(connectionId: string, indexName: string, query: SchemaConfirmableQuery) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/indexes/${pathPart(indexName)}`,
      {
        method: "DELETE",
        query: apiQueryParams(stripLegacySaveAsMigration(query)),
      }
    );
  }

  addForeignKey(connectionId: string, body: AddForeignKeyRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/constraints/fk`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  addCheckConstraint(connectionId: string, body: AddCheckConstraintRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/constraints/check`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  addUniqueConstraint(connectionId: string, body: AddUniqueConstraintRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/constraints/unique`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  addPrimaryKey(connectionId: string, body: AddPrimaryKeyRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/constraints/pk`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  alterForeignKey(connectionId: string, constraintName: string, body: AlterForeignKeyRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/constraints/fk/${pathPart(constraintName)}`,
      { method: "PATCH", body: stripLegacySaveAsMigration(body) }
    );
  }

  dropConstraint(connectionId: string, constraintName: string, body: DropConstraintRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/constraints/${pathPart(constraintName)}`,
      { method: "DELETE", body: stripLegacySaveAsMigration(body) }
    );
  }

  listEnums(connectionId: string, schema_name = "public") {
    return this.client.request<SchemaEnumsResponse>(`/schema/${pathPart(connectionId)}/enums`, {
      query: { schema_name },
    });
  }

  createEnum(connectionId: string, body: CreateEnumRequest) {
    return this.client.request<SchemaChangeResult>(`/schema/${pathPart(connectionId)}/enums`, {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
    });
  }

  addEnumValue(connectionId: string, enumName: string, body: AddEnumValueRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}/values`,
      { method: "POST", body: stripLegacySaveAsMigration(body) }
    );
  }

  renameEnumValue(connectionId: string, enumName: string, body: RenameEnumValueRequest) {
    const { old_value: oldValue, ...requestBody } = body;
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}/values/${pathPart(oldValue)}`,
      { method: "PATCH", body: stripLegacySaveAsMigration(requestBody) }
    );
  }

  dropEnumValue(
    connectionId: string,
    enumName: string,
    value: string,
    body: DropEnumValueRequest = {}
  ) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}/values/${pathPart(value)}`,
      { method: "DELETE", body: stripLegacySaveAsMigration(body) }
    );
  }

  dropEnum(connectionId: string, enumName: string, body: DropEnumRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}`,
      {
        method: "DELETE",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  setTableComment(connectionId: string, tableName: string, body: SetTableCommentRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/comment`,
      { method: "PUT", body: stripLegacySaveAsMigration(body) }
    );
  }

  setColumnComment(
    connectionId: string,
    tableName: string,
    columnName: string,
    body: SetColumnCommentRequest
  ) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/columns/${pathPart(columnName)}/comment`,
      { method: "PUT", body: stripLegacySaveAsMigration(body) }
    );
  }

  diff(body: SchemaDiffRequest) {
    return this.client.request<AsyncJob<SchemaDiffResult>>("/schema/diff", {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  diffLive(connectionId: string, body: SchemaLiveDiffRequest) {
    return this.client.request<SchemaDiffResult>(`/schema/${pathPart(connectionId)}/diff`, {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
    });
  }

  diffStatus(jobId: string) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(`/schema/diff/${jobId}/status`);
  }

  diffMigration(connectionId: string, body: SchemaDiffMigrationRequest) {
    return this.client.request<SchemaChangeResult>(
      `/schema/${pathPart(connectionId)}/diff-migration`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
        expectedStatuses: [201, 200, 202],
      }
    );
  }

  diffAgainstSql(connectionId: string, body: SchemaDiffAgainstSqlRequest) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(
      `/schema/${pathPart(connectionId)}/diff-against-sql`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
        expectedStatuses: [202],
        successLevelByStatus: { 202: "info" },
      }
    );
  }

  diffAgainstCalyph(connectionId: string, formData: FormData) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(
      `/schema/${pathPart(connectionId)}/diff-against-calyph`,
      {
        method: "POST",
        body: formData,
        headers: { Accept: "application/json" },
        expectedStatuses: [202],
        successLevelByStatus: { 202: "info" },
      }
    );
  }

  exportSchema(connectionId: string, schema_name = "public") {
    return this.client.request<Blob>(`/schema/${pathPart(connectionId)}/export`, {
      responseType: "blob",
      query: { schema_name },
    });
  }

  analyzeSchemaExport(
    result: ApiResult<Blob>,
    fallbackFilename = "schema.sql",
    expectedContentTypes = ["application/sql", "text/plain", "application/octet-stream"]
  ): SchemaExportAnalysis {
    const contentType = result.meta.contentType;
    const filename = extractFilenameFromContentDisposition(
      result.meta.headers.get("Content-Disposition")
    );
    const warnings: string[] = [];

    if (result.ok && !filename) {
      warnings.push("Missing Content-Disposition filename; fallback filename used.");
    }

    if (result.ok && expectedContentTypes.length > 0) {
      const normalized = (contentType ?? "").toLowerCase();
      const matchesExpected = expectedContentTypes.some((candidate) =>
        normalized.includes(candidate.toLowerCase())
      );
      if (!matchesExpected) {
        warnings.push(
          `Unexpected content type '${contentType ?? "unknown"}'; expected one of: ${expectedContentTypes.join(", ")}.`
        );
      }
    }

    return {
      ok: result.ok,
      filename: filename ?? fallbackFilename,
      usedFallbackFilename: !filename,
      contentType,
      expectedContentTypes,
      warnings,
      stats: parseSchemaExportStats(result.meta.headers),
      requestId: result.meta.requestId,
    };
  }

  exportTable(connectionId: string, tableName: string, query?: SchemaTableExportQuery) {
    return this.client.request<SchemaTableExportResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/export`,
      { query: apiQueryParams(stripLegacySaveAsMigration(query)) }
    );
  }

  snapshot(connectionId: string, schema_name = "public") {
    return this.client.request<SchemaSnapshotCreateResponse>(
      `/schema/${pathPart(connectionId)}/snapshot`,
      {
        method: "POST",
        query: { schema_name },
      }
    );
  }

  autoMigrate(connectionId: string, body: SchemaAutoMigrateRequest) {
    return this.client.request<SchemaAutoMigrateResponse>(
      `/schema/${pathPart(connectionId)}/auto-migrate`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  historyDiff(connectionId: string, body: SchemaHistoryDiffRequest) {
    return this.client.request<SchemaHistoryDiffResponse>(
      `/schema/${pathPart(connectionId)}/history-diff`,
      {
        method: "POST",
        body: stripLegacySaveAsMigration(body),
      }
    );
  }

  validateConfirmableInput(input: SchemaConfirmableQuery): SchemaInputValidationResult {
    const errors: string[] = [];
    if (input.confirmed && !input.confirm_token) {
      errors.push("confirm_token is required when confirmed is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateSchemaOperationMode(input: SchemaChangeCompatibilityFields): SchemaInputValidationResult {
    const errors: string[] = [];
    if (input.dry_run === true && input.apply_mode != null) {
      errors.push("dry_run and apply_mode are mutually exclusive.");
    }
    if (input.save_as_migration != null) {
      errors.push("save_as_migration is no longer supported; use apply_mode instead.");
    }
    return { valid: errors.length === 0, errors };
  }

  mutationUiState(response: VisualMigrationContractResponse): SchemaMutationUiState {
    return mutationUiState(response);
  }

  validateEnumValuePosition(input: {
    before?: string | null;
    after?: string | null;
  }): SchemaInputValidationResult {
    const errors: string[] = [];
    if (input.before && input.after) {
      errors.push("before and after are mutually exclusive.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): SchemaFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 400 || failure.meta.status === 422) return "validation_error";

    const code = failure.error.code.toUpperCase();
    if (code === "READ_ONLY_CONNECTION") return "read_only";
    if (code === "TIER_LIMIT_EXCEEDED") return "tier_limit";

    const message =
      `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
    if (message.includes("confirm_token") || message.includes("requires confirmation")) {
      return "requires_confirmation";
    }

    return "unknown";
  }
}
