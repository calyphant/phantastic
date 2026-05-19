import type { ApiClient } from "../client";
import { evaluateSchemaChangePolicy } from "../schema-change-policy";
import { classifySchemaFailure } from "../failure-classifier";
import {
  createSchemaChangeController,
  decodeSchemaMutationContract,
} from "../schema-change";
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
  SchemaChangePolicyDecision,
  SchemaChangeRiskBucket,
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
  extractConfirmationChallenge,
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

  // New schema endpoint checklist (keep endpoint implementations contract-safe):
  // 1) Decode response at the API boundary via schema-change decoders before returning data.
  // 2) Classify failures through shared failure-classifier helpers (never route-local heuristics).
  // 3) Run/attach preflight validation for endpoint inputs whenever mutation semantics allow it.

  private async requestSchemaMutation(
    path: string,
    options: Parameters<ApiClient["request"]>[1]
  ): Promise<ApiResult<SchemaChangeResult>> {
    const result = await this.client.request<unknown>(path, options);
    if (!result.ok) return result;
    const decoded = decodeSchemaMutationContract(result.data);
    return decoded
      ? { ...result, data: decoded }
      : { ...result, data: result.data as SchemaChangeResult };
  }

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
    return this.requestSchemaMutation(`/schema/${pathPart(connectionId)}/tables`, {
      method: "POST",
      body: (body),
    });
  }

  listPolicies(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<SchemaPoliciesResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies`,
      { query: { schema_name } }
    );
  }

  createPolicy(connectionId: string, tableName: string, body: SchemaPolicyCreateRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies`,
      { method: "POST", body: (body) }
    );
  }

  alterPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaPolicyAlterRequest
  ) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies/${pathPart(policyName)}`,
      { method: "PATCH", body: (body) }
    );
  }

  dropPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaPolicyDropRequest
  ) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies/${pathPart(policyName)}`,
      { method: "DELETE", body: (body) }
    );
  }

  enableRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/enable`,
      { method: "POST", body: (body) }
    );
  }

  disableRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/disable`,
      { method: "POST", body: (body) }
    );
  }

  forceRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/force`,
      { method: "POST", body: (body) }
    );
  }

  noForceRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/no-force`,
      { method: "POST", body: (body) }
    );
  }

  renameTable(connectionId: string, tableName: string, body: RenameTableRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rename`,
      { method: "PATCH", body: (body) }
    );
  }

  dropTable(
    connectionId: string,
    tableName: string,
    query: SchemaConfirmableQuery & { cascade?: boolean }
  ) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}`,
      {
        method: "DELETE",
        query: apiQueryParams(query),
      }
    );
  }

  addColumn(connectionId: string, body: AddColumnRequest) {
    return this.requestSchemaMutation(`/schema/${pathPart(connectionId)}/columns`, {
      method: "POST",
      body: (body),
    });
  }

  alterColumn(connectionId: string, body: AlterColumnRequest) {
    return this.requestSchemaMutation(`/schema/${pathPart(connectionId)}/columns`, {
      method: "PATCH",
      body: (body),
    });
  }

  dropColumn(connectionId: string, body: DropColumnRequest) {
    return this.requestSchemaMutation(`/schema/${pathPart(connectionId)}/columns`, {
      method: "DELETE",
      body: (body),
    });
  }

  createIndex(connectionId: string, body: CreateIndexRequest) {
    return this.requestSchemaMutation(`/schema/${pathPart(connectionId)}/indexes`, {
      method: "POST",
      body: (body),
    });
  }

  dropIndex(connectionId: string, indexName: string, query: SchemaConfirmableQuery) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/indexes/${pathPart(indexName)}`,
      {
        method: "DELETE",
        query: apiQueryParams(query),
      }
    );
  }

  addForeignKey(connectionId: string, body: AddForeignKeyRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/constraints/fk`,
      {
        method: "POST",
        body: (body),
      }
    );
  }

  addCheckConstraint(connectionId: string, body: AddCheckConstraintRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/constraints/check`,
      {
        method: "POST",
        body: (body),
      }
    );
  }

  addUniqueConstraint(connectionId: string, body: AddUniqueConstraintRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/constraints/unique`,
      {
        method: "POST",
        body: (body),
      }
    );
  }

  addPrimaryKey(connectionId: string, body: AddPrimaryKeyRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/constraints/pk`,
      {
        method: "POST",
        body: (body),
      }
    );
  }

  alterForeignKey(connectionId: string, constraintName: string, body: AlterForeignKeyRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/constraints/fk/${pathPart(constraintName)}`,
      { method: "PATCH", body: (body) }
    );
  }

  dropConstraint(connectionId: string, constraintName: string, body: DropConstraintRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/constraints/${pathPart(constraintName)}`,
      { method: "DELETE", body: (body) }
    );
  }

  listEnums(connectionId: string, schema_name = "public") {
    return this.client.request<SchemaEnumsResponse>(`/schema/${pathPart(connectionId)}/enums`, {
      query: { schema_name },
    });
  }

  createEnum(connectionId: string, body: CreateEnumRequest) {
    return this.requestSchemaMutation(`/schema/${pathPart(connectionId)}/enums`, {
      method: "POST",
      body: (body),
    });
  }

  addEnumValue(connectionId: string, enumName: string, body: AddEnumValueRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}/values`,
      { method: "POST", body: (body) }
    );
  }

  renameEnumValue(connectionId: string, enumName: string, body: RenameEnumValueRequest) {
    const { old_value: oldValue, ...requestBody } = body;
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}/values/${pathPart(oldValue)}`,
      { method: "PATCH", body: (requestBody) }
    );
  }

  dropEnumValue(
    connectionId: string,
    enumName: string,
    value: string,
    body: DropEnumValueRequest = {}
  ) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}/values/${pathPart(value)}`,
      { method: "DELETE", body: (body) }
    );
  }

  dropEnum(connectionId: string, enumName: string, body: DropEnumRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/enums/${pathPart(enumName)}`,
      {
        method: "DELETE",
        body: (body),
      }
    );
  }

  setTableComment(connectionId: string, tableName: string, body: SetTableCommentRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/comment`,
      { method: "PUT", body: (body) }
    );
  }

  setColumnComment(
    connectionId: string,
    tableName: string,
    columnName: string,
    body: SetColumnCommentRequest
  ) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/columns/${pathPart(columnName)}/comment`,
      { method: "PUT", body: (body) }
    );
  }

  diff(body: SchemaDiffRequest) {
    return this.client.request<AsyncJob<SchemaDiffResult>>("/schema/diff", {
      method: "POST",
      body: (body),
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  diffLive(connectionId: string, body: SchemaLiveDiffRequest) {
    return this.client.request<SchemaDiffResult>(`/schema/${pathPart(connectionId)}/diff`, {
      method: "POST",
      body: (body),
    });
  }

  diffStatus(jobId: string) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(`/schema/diff/${jobId}/status`);
  }

  diffMigration(connectionId: string, body: SchemaDiffMigrationRequest) {
    return this.requestSchemaMutation(
      `/schema/${pathPart(connectionId)}/diff-migration`,
      {
        method: "POST",
        body: (body),
        expectedStatuses: [201, 200, 202],
      }
    );
  }

  diffAgainstSql(connectionId: string, body: SchemaDiffAgainstSqlRequest) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(
      `/schema/${pathPart(connectionId)}/diff-against-sql`,
      {
        method: "POST",
        body: (body),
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
      { query: apiQueryParams(query) }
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
        body: (body),
      }
    );
  }

  historyDiff(connectionId: string, body: SchemaHistoryDiffRequest) {
    return this.client.request<SchemaHistoryDiffResponse>(
      `/schema/${pathPart(connectionId)}/history-diff`,
      {
        method: "POST",
        body: (body),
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

  validateSchemaOperationMode(
    input: SchemaChangeCompatibilityFields,
    policy?: {
      risk_bucket: SchemaChangeRiskBucket;
      requires_confirmation: boolean;
    }
  ): SchemaInputValidationResult {
    const decision = this.evaluateSchemaOperationPolicy(input, policy);
    const errors = [...decision.reasons];
    return { valid: decision.status !== "reject", errors };
  }

  evaluateSchemaOperationPolicy(
    input: SchemaChangeCompatibilityFields,
    policy?: {
      risk_bucket: SchemaChangeRiskBucket;
      requires_confirmation: boolean;
    }
  ): SchemaChangePolicyDecision {
    if (!policy) {
      const reasons: string[] = [];
      if (input.dry_run === true && input.apply_mode != null) {
        reasons.push("dry_run and apply_mode are mutually exclusive.");
      }
      return {
        status: reasons.length > 0 ? "reject" : "allow",
        reasons,
        warnings: [],
        requires_confirmation: false,
      };
    }

    return evaluateSchemaChangePolicy({
      apply_mode: input.apply_mode,
      dry_run: input.dry_run,
      risk_bucket: policy.risk_bucket,
      confirmation: {
        requires_confirmation: policy.requires_confirmation,
        confirmed: input.confirmed === true,
      },
    });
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
    return classifySchemaFailure(failure);
  }
}
