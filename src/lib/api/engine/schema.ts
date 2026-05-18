import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ObjectSchemaEpoch,
  RowWriteEpochFields,
  AsyncJob,
  CreateTableRequest,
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
  SchemaTableSummary,
  SchemaRlsOperationRequest,
  SqlPreviewResponse,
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

export type SchemaOperationFields = SchemaChangeCompatibilityFields & {
  migration_label?: string | null;
};

type ConfirmableQuery = SchemaOperationFields & {
  schema_name?: string;
  confirm_token?: string | null;
};

export interface RenameTableRequest extends SchemaOperationFields {
  new_name: string;
  schema_name?: string;
}

export interface AddColumnRequest extends SchemaOperationFields {
  table_name: string;
  schema_name?: string;
  column: CreateTableRequest["columns"][number];
}

export interface CreateIndexRequest extends SchemaOperationFields {
  table_name: string;
  schema_name?: string;
  index: NonNullable<CreateTableRequest["indexes"]>[number];
  concurrently?: boolean;
}

export interface AddForeignKeyRequest extends SchemaOperationFields {
  table: string;
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_delete?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  on_update?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  schema_name?: string;
  ref_schema?: string | null;
}

export interface AddCheckConstraintRequest extends SchemaOperationFields {
  table: string;
  name: string;
  column_name: string;
  constraint: { operator: string; value?: unknown };
  schema_name?: string;
}

export interface AddUniqueConstraintRequest extends SchemaOperationFields {
  table: string;
  name: string;
  columns: string[];
  schema_name?: string;
}

export interface AddPrimaryKeyRequest extends SchemaOperationFields {
  table: string;
  name?: string | null;
  columns: string[];
  schema_name?: string;
}

export interface AlterForeignKeyRequest extends SchemaOperationFields {
  table: string;
  schema_name?: string;
  on_delete?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  on_update?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
}

export interface DropConstraintRequest extends SchemaOperationFields {
  table: string;
  schema_name?: string;
  cascade?: boolean;
}

export interface CreateEnumRequest extends SchemaOperationFields {
  name: string;
  values: string[];
  schema_name?: string;
}

export interface AddEnumValueRequest extends SchemaOperationFields {
  value: string;
  schema_name?: string;
  before?: string | null;
  after?: string | null;
}

export interface RenameEnumValueRequest extends SchemaOperationFields {
  new_value: string;
  schema_name?: string;
}

export interface LegacyRenameEnumValueRequest extends RenameEnumValueRequest {
  old_value: string;
}

export interface DropEnumValueRequest extends SchemaOperationFields {
  schema_name?: string;
}

export interface DropEnumRequest extends SchemaOperationFields {
  schema_name?: string;
  cascade?: boolean;
}

export interface SetTableCommentRequest extends SchemaOperationFields {
  comment: string | null;
  schema_name?: string;
}

export interface SetColumnCommentRequest extends SchemaOperationFields {
  comment: string | null;
  schema_name?: string;
}

export interface SchemaExportStatsHeaders {
  database?: string;
  tables?: number;
  views?: number;
  matViews?: number;
  enums?: number;
}

export interface SchemaExportAnalysis {
  ok: boolean;
  filename: string;
  usedFallbackFilename: boolean;
  contentType?: string | null;
  expectedContentTypes: string[];
  warnings: string[];
  stats?: SchemaExportStatsHeaders;
  requestId?: string;
}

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

export interface AlterColumnRequest extends SchemaOperationFields {
  table_name: string;
  column_name: string;
  schema_name?: string;
  new_name?: string;
  new_type?: string;
  set_nullable?: boolean;
  set_default?: string | null;
  drop_default?: boolean;
}

export interface DropColumnRequest extends SchemaOperationFields {
  table_name: string;
  column_name: string;
  schema_name?: string;
  cascade?: boolean;
}

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

function mutationUiState(response: SqlPreviewResponse): SchemaMutationUiState {
  if (response.error) return "error";
  if (response.requires_confirmation || (response.extensions_required?.length ?? 0) > 0)
    return "warning";
  if (response.dry_run) return "info";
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
    return this.client.request<{
      column_types: Array<{
        type: string;
        name: string;
        requires_extension: string | null;
        smart_defaults?: Array<{ label: string; value: string }>;
        vector_dimension_presets?: Record<string, number>;
        vector_dimensions_min?: number;
        vector_dimensions_max?: number;
      }>;
    }>("/schema/column-types");
  }

  indexMethods() {
    return this.client.request<{
      index_methods: Array<{
        method: string;
        requires_extension: string | null;
        description: string;
        with_options: string[];
      }>;
    }>("/schema/index-methods");
  }

  get(connectionId: string, schema_name = "public") {
    return this.client.request<SchemaSnapshot>(`/schema/${connectionId}`, {
      query: { schema_name },
    });
  }

  listTables(connectionId: string, schema_name = "public") {
    return this.client.request<{ tables: SchemaTableSummary[]; total: number }>(
      `/schema/${connectionId}/tables`,
      {
        query: { schema_name },
      }
    );
  }

  table(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<SchemaTableDetails>(`/schema/${connectionId}/tables/${tableName}`, {
      query: { schema_name },
    });
  }

  schemaEpochs(connectionId: string, query: SchemaEpochsQuery | string = "public") {
    const resolvedQuery = typeof query === "string" ? { schema_name: query } : query;
    return this.client.request<SchemaEpochsResponse>(`/schema/${connectionId}/schema-epochs`, {
      query: resolvedQuery as Record<
        string,
        string | number | boolean | Array<string | number | boolean> | null | undefined
      >,
    });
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
      `/schema/${connectionId}/pending-changes`,
      { query }
    );
  }

  policyCapabilities() {
    return this.client.request<SchemaPolicyCapabilities>("/schema/policy-capabilities");
  }

  createTable(
    connectionId: string,
    body: CreateTableRequest
  ): Promise<ApiResult<SqlPreviewResponse>> {
    return this.client.request(`/schema/${pathPart(connectionId)}/tables`, {
      method: "POST",
      body,
    });
  }

  listPolicies(connectionId: string, tableName: string, schema_name = "public") {
    return this.client.request<SchemaPoliciesResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies`,
      { query: { schema_name } }
    );
  }

  createPolicy(connectionId: string, tableName: string, body: SchemaPolicyCreateRequest) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies`,
      { method: "POST", body }
    );
  }

  alterPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaPolicyAlterRequest
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies/${pathPart(policyName)}`,
      { method: "PATCH", body }
    );
  }

  dropPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaPolicyDropRequest
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/policies/${pathPart(policyName)}`,
      { method: "DELETE", body }
    );
  }

  enableRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/enable`,
      { method: "POST", body }
    );
  }

  disableRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/disable`,
      { method: "POST", body }
    );
  }

  forceRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/force`,
      { method: "POST", body }
    );
  }

  noForceRls(connectionId: string, tableName: string, body: SchemaRlsOperationRequest = {}) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${pathPart(connectionId)}/tables/${pathPart(tableName)}/rls/no-force`,
      { method: "POST", body }
    );
  }

  renameTable(connectionId: string, tableName: string, body: RenameTableRequest) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/tables/${tableName}/rename`,
      { method: "PATCH", body }
    );
  }

  dropTable(
    connectionId: string,
    tableName: string,
    query: ConfirmableQuery & { cascade?: boolean }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/tables/${tableName}`, {
      method: "DELETE",
      query: query as Record<
        string,
        string | number | boolean | Array<string | number | boolean> | null | undefined
      >,
    });
  }

  addColumn(connectionId: string, body: AddColumnRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/columns`, {
      method: "POST",
      body,
    });
  }

  alterColumn(connectionId: string, body: AlterColumnRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/columns`, {
      method: "PATCH",
      body,
    });
  }

  dropColumn(connectionId: string, body: DropColumnRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/columns`, {
      method: "DELETE",
      body,
    });
  }

  createIndex(connectionId: string, body: CreateIndexRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/indexes`, {
      method: "POST",
      body,
    });
  }

  dropIndex(connectionId: string, indexName: string, query: ConfirmableQuery) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/indexes/${indexName}`, {
      method: "DELETE",
      query: query as Record<
        string,
        string | number | boolean | Array<string | number | boolean> | null | undefined
      >,
    });
  }

  addForeignKey(connectionId: string, body: AddForeignKeyRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/fk`, {
      method: "POST",
      body,
    });
  }

  addCheckConstraint(connectionId: string, body: AddCheckConstraintRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/check`, {
      method: "POST",
      body,
    });
  }

  addUniqueConstraint(connectionId: string, body: AddUniqueConstraintRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/unique`, {
      method: "POST",
      body,
    });
  }

  addPrimaryKey(connectionId: string, body: AddPrimaryKeyRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/pk`, {
      method: "POST",
      body,
    });
  }

  alterForeignKey(connectionId: string, constraintName: string, body: AlterForeignKeyRequest) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/constraints/fk/${constraintName}`,
      { method: "PATCH", body }
    );
  }

  dropConstraint(connectionId: string, constraintName: string, body: DropConstraintRequest) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/constraints/${constraintName}`,
      { method: "DELETE", body }
    );
  }

  listEnums(connectionId: string, schema_name = "public") {
    return this.client.request<{
      enums: Array<{ name: string; schema: string; values: string[] }>;
      total: number;
    }>(`/schema/${connectionId}/enums`, {
      query: { schema_name },
    });
  }

  createEnum(connectionId: string, body: CreateEnumRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/enums`, {
      method: "POST",
      body,
    });
  }

  addEnumValue(connectionId: string, enumName: string, body: AddEnumValueRequest) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/enums/${enumName}/values`,
      { method: "POST", body }
    );
  }

  renameEnumValue(
    connectionId: string,
    enumName: string,
    value: string,
    body: RenameEnumValueRequest
  ): Promise<ApiResult<SqlPreviewResponse>>;
  renameEnumValue(
    connectionId: string,
    enumName: string,
    body: LegacyRenameEnumValueRequest
  ): Promise<ApiResult<SqlPreviewResponse>>;
  renameEnumValue(
    connectionId: string,
    enumName: string,
    valueOrBody: string | LegacyRenameEnumValueRequest,
    maybeBody?: RenameEnumValueRequest
  ) {
    const value = typeof valueOrBody === "string" ? valueOrBody : valueOrBody.old_value;
    const body =
      typeof valueOrBody === "string"
        ? maybeBody
        : (({ old_value: _oldValue, ...rest }) => rest)(valueOrBody);
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/enums/${pathPart(enumName)}/values/${pathPart(value)}`,
      { method: "PATCH", body }
    );
  }

  dropEnumValue(
    connectionId: string,
    enumName: string,
    value: string,
    body: DropEnumValueRequest = {}
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/enums/${pathPart(enumName)}/values/${pathPart(value)}`,
      { method: "DELETE", body }
    );
  }

  dropEnum(connectionId: string, enumName: string, body: DropEnumRequest) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/enums/${enumName}`, {
      method: "DELETE",
      body,
    });
  }

  setTableComment(connectionId: string, tableName: string, body: SetTableCommentRequest) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/tables/${tableName}/comment`,
      { method: "PUT", body }
    );
  }

  setColumnComment(
    connectionId: string,
    tableName: string,
    columnName: string,
    body: SetColumnCommentRequest
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/tables/${tableName}/columns/${columnName}/comment`,
      { method: "PUT", body }
    );
  }

  diff(body: { source_connection_id: string; target_connection_id: string; schema_name?: string }) {
    return this.client.request<AsyncJob<SchemaDiffResult>>("/schema/diff", {
      method: "POST",
      body,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  diffLive(
    connectionId: string,
    body: {
      target_connection_id: string;
      source_label?: string;
      target_label?: string;
      schema_name?: string;
    }
  ) {
    return this.client.request<SchemaDiffResult>(`/schema/${connectionId}/diff`, {
      method: "POST",
      body,
    });
  }

  diffStatus(jobId: string) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(`/schema/diff/${jobId}/status`);
  }

  diffMigration(
    connectionId: string,
    body: SchemaChangeCompatibilityFields & {
      label: string;
      up_sql: string;
      down_sql?: string;
      source?: string | null;
      schema_name?: string;
      migration_label?: string | null;
      [key: string]: unknown;
    }
  ) {
    return this.client.request<SchemaChangeResult>(`/schema/${connectionId}/diff-migration`, {
      method: "POST",
      body,
      expectedStatuses: [201, 200, 202],
    });
  }

  diffAgainstSql(
    connectionId: string,
    body: { schema_sql: string; live_label?: string; sql_label?: string; schema_name?: string }
  ) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(
      `/schema/${connectionId}/diff-against-sql`,
      {
        method: "POST",
        body,
        expectedStatuses: [202],
        successLevelByStatus: { 202: "info" },
      }
    );
  }

  diffAgainstCalyph(connectionId: string, formData: FormData) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(
      `/schema/${connectionId}/diff-against-calyph`,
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
    return this.client.request<Blob>(`/schema/${connectionId}/export`, {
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

  exportTable(
    connectionId: string,
    tableName: string,
    query?: {
      schema_name?: string;
      include_indexes?: boolean;
      include_constraints?: boolean;
      include_drop?: boolean;
    }
  ) {
    return this.client.request<SchemaTableDetails & { sql: string }>(
      `/schema/${connectionId}/tables/${tableName}/export`,
      { query }
    );
  }

  snapshot(connectionId: string, schema_name = "public") {
    return this.client.request<{
      snapshot_id: string;
      captured_at: string;
      table_count: number;
      redis_available: boolean;
    }>(`/schema/${connectionId}/snapshot`, {
      method: "POST",
      query: { schema_name },
    });
  }

  autoMigrate(
    connectionId: string,
    body: { snapshot_id: string; label: string; schema_name?: string }
  ) {
    return this.client.request<{
      created: boolean;
      migration_id?: string;
      version?: string;
      label?: string;
      up_sql?: string;
      down_sql?: string;
      changes?: Array<{
        kind: string;
        object_type: string;
        object_name: string;
        is_destructive: boolean;
      }>;
      message: string;
    }>(`/schema/${connectionId}/auto-migrate`, { method: "POST", body });
  }

  historyDiff(
    connectionId: string,
    body: {
      from_order_index: number;
      to_order_index: number;
      semantic?: boolean;
      scratch_url?: string | null;
    }
  ) {
    return this.client.request<{
      from_version: string;
      to_version: string;
      migration_count: number;
      changes: Array<Record<string, unknown>>;
      up_sql: string;
      down_sql: string;
      has_destructive_changes: boolean;
      summary: string;
    }>(`/schema/${connectionId}/history-diff`, { method: "POST", body });
  }

  validateConfirmableInput(input: ConfirmableQuery): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (input.confirmed && !input.confirm_token) {
      errors.push("confirm_token is required when confirmed is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateSchemaOperationMode(input: SchemaChangeCompatibilityFields): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];
    if (input.dry_run === true && input.apply_mode != null) {
      errors.push("dry_run and apply_mode are mutually exclusive.");
    }
    if (input.dry_run === true && input.save_as_migration === true) {
      errors.push("dry_run and save_as_migration are mutually exclusive.");
    }
    return { valid: errors.length === 0, errors };
  }

  mutationUiState(response: SqlPreviewResponse): SchemaMutationUiState {
    return mutationUiState(response);
  }

  validateEnumValuePosition(input: { before?: string | null; after?: string | null }): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];
    if (input.before && input.after) {
      errors.push("before and after are mutually exclusive.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "validation_error"
    | "read_only"
    | "tier_limit"
    | "requires_confirmation"
    | "rate_limited"
    | "unknown" {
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
