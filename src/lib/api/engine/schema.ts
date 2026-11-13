import { fetchWithAuthRetry } from "../transport";
import type { ApiClient } from "../client";
import { COLUMN_TYPES } from "./column-types";
import type {
  ApiFailure,
  ApiResult,
  SchemaAddColumnRequest,
  SchemaAddEnumValueRequest,
  SchemaAddForeignKeyRequest,
  SchemaAddPrimaryKeyRequest,
  SchemaAlterColumnRequest,
  SchemaAlterColumnAtomicRequest,
  SchemaAlterForeignKeyRequest,
  SchemaAlterPolicyRequest,
  SchemaAlterSequenceRequest,
  SchemaApplyModeRequest,
  SchemaRlsToggleRequest,
  SchemaAutoMigrateRequest,
  SchemaAutoMigrateResponse,
  SchemaColumnTypesResponse,
  SchemaCommentRequest,
  SchemaConstraintDetail,
  SchemaConstraintsResponse,
  SchemaCreateCheckConstraintRequest,
  SchemaCreateEnumRequest,
  SchemaCreateIndexRequest,
  SchemaCreatePolicyRequest,
  SchemaCreateSequenceRequest,
  SchemaCreateTableRequest,
  SchemaCreateUniqueConstraintRequest,
  SchemaDeleteColumnRequest,
  SchemaDiffJobResponse,
  SchemaDiffRequest,
  SchemaEditorDiffJobResponse,
  SchemaEditorDiffRequest,
  SchemaDiffAgainstSqlRequest,
  SchemaDiffMigrationRequest,
  SchemaDiffMigrationResponse,
  SchemaDiffResponse,
  SchemaDropConstraintRequest,
  SchemaDropEnumRequest,
  SchemaDropEnumValueRequest,
  SchemaDropIndexRequest,
  SchemaDropPolicyRequest,
  SchemaDropSequenceRequest,
  SchemaDropTableRequest,
  SchemaEditorErrorCode,
  SchemaEnumsResponse,
  SchemaEpochParams,
  SchemaEpochsResponse,
  SchemaExportParams,
  SchemaFullExportResponse,
  SchemaGrantRequest,
  SchemaHistoryDiffRequest,
  SchemaHistoryDiffResponse,
  SchemaIndexMethodsResponse,
  SchemaIntelligenceErrorCode,
  SchemaListParams,
  SchemaPendingChangesParams,
  SchemaPendingChangesResponse,
  SchemaPoliciesResponse,
  SchemaPolicyCapabilitiesResponse,
  SchemaProjectedParams,
  SchemaProjectedResponse,
  SchemaReferencingForeignKeysResponse,
  SchemaSchemasResponse,
  SchemaRenameEnumValueRequest,
  SchemaRenameIndexRequest,
  SchemaRenameTableRequest,
  SchemaRenameForeignKeyRequest,
  SchemaRevokeRequest,
  SchemaSequenceDetail,
  SchemaSequencesResponse,
  SchemaSqlPreviewResponse,
  SchemaSnapshotResponse,
  SchemaTableDetail,
  SchemaTableExportParams,
  SchemaTableExportResponse,
  SchemaTableGrantsResponse,
  SchemaTableListResponse,
} from "../types";

const SCHEMA_BASE = "/schema";

export class SchemaApi {
  constructor(private readonly client: ApiClient) {}

  columnTypes(): ApiResult<SchemaColumnTypesResponse> {
    return {
      ok: true,
      data: { column_types: COLUMN_TYPES },
      meta: { status: 200, headers: new Headers(), contentType: "application/json" },
    };
  }
  indexMethods(token?: string | null) {
    return this.client.request<SchemaIndexMethodsResponse>(`${SCHEMA_BASE}/index-methods`, {
      token,
      auth: true,
    });
  }
  policyCapabilities(token?: string | null) {
    return this.client.request<SchemaPolicyCapabilitiesResponse>(
      `${SCHEMA_BASE}/policy-capabilities`,
      { token, auth: true }
    );
  }

  snapshot(connectionId: string, params: SchemaListParams = {}, token?: string | null) {
    return this.client.request<SchemaFullExportResponse>(
      `${SCHEMA_BASE}/${connectionId}${query(params)}`,
      { token, auth: true }
    );
  }
  tables(connectionId: string, params: SchemaListParams = {}, token?: string | null) {
    return this.client.request<SchemaTableListResponse>(
      `${SCHEMA_BASE}/${connectionId}/tables${query(params)}`,
      { token, auth: true }
    );
  }
  schemas(connectionId: string, token?: string | null) {
    return this.client.request<SchemaSchemasResponse>(`${SCHEMA_BASE}/${connectionId}/schemas`, {
      token,
      auth: true,
    });
  }
  table(
    connectionId: string,
    tableName: string,
    params: SchemaListParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaTableDetail>(
      `${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}${query(params)}`,
      { token, auth: true }
    );
  }
  schemaEpochs(connectionId: string, params: SchemaEpochParams = {}, token?: string | null) {
    return this.client.request<SchemaEpochsResponse>(
      `${SCHEMA_BASE}/${connectionId}/schema-epochs${query(params)}`,
      { token, auth: true }
    );
  }
  pendingChanges(
    connectionId: string,
    params: SchemaPendingChangesParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaPendingChangesResponse>(
      `${SCHEMA_BASE}/${connectionId}/pending-changes${query(params)}`,
      { token, auth: true }
    );
  }
  projected(connectionId: string, params: SchemaProjectedParams = {}, token?: string | null) {
    return this.client.request<SchemaProjectedResponse>(
      `${SCHEMA_BASE}/${connectionId}/projected${query(params)}`,
      { token, auth: true }
    );
  }
  projectedTable(
    connectionId: string,
    tableName: string,
    params: SchemaProjectedParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaTableDetail>(
      `${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/projected${query(params)}`,
      { token, auth: true }
    );
  }
  constraints(
    connectionId: string,
    params: SchemaPendingChangesParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaConstraintsResponse>(
      `${SCHEMA_BASE}/${connectionId}/constraints${query(params)}`,
      { token, auth: true }
    );
  }
  constraint(
    connectionId: string,
    constraintName: string,
    params: SchemaPendingChangesParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaConstraintDetail>(
      `${SCHEMA_BASE}/${connectionId}/constraints/${encodeURIComponent(constraintName)}${query(params)}`,
      { token, auth: true }
    );
  }
  sequences(connectionId: string, params: SchemaListParams = {}, token?: string | null) {
    return this.client.request<SchemaSequencesResponse>(
      `${SCHEMA_BASE}/${connectionId}/sequences${query(params)}`,
      { token, auth: true }
    );
  }
  sequence(
    connectionId: string,
    sequenceName: string,
    params: SchemaListParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaSequenceDetail>(
      `${SCHEMA_BASE}/${connectionId}/sequences/${encodeURIComponent(sequenceName)}${query(params)}`,
      { token, auth: true }
    );
  }
  enums(connectionId: string, params: SchemaListParams = {}, token?: string | null) {
    return this.client.request<SchemaEnumsResponse>(
      `${SCHEMA_BASE}/${connectionId}/enums${query(params)}`,
      { token, auth: true }
    );
  }
  policies(
    connectionId: string,
    tableName: string,
    params: SchemaListParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaPoliciesResponse>(
      `${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/policies${query(params)}`,
      { token, auth: true }
    );
  }
  grants(
    connectionId: string,
    tableName: string,
    params: SchemaListParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaTableGrantsResponse>(
      `${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/grants${query(params)}`,
      { token, auth: true }
    );
  }
  referencingForeignKeys(
    connectionId: string,
    tableName: string,
    params: SchemaListParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaReferencingForeignKeysResponse>(
      `${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/referencing-foreign-keys${query(params)}`,
      { token, auth: true }
    );
  }

  createTable(connectionId: string, body: SchemaCreateTableRequest, token?: string | null) {
    return this.mutate(`${connectionId}/tables`, "POST", body, token);
  }
  renameTable(
    connectionId: string,
    tableName: string,
    body: SchemaRenameTableRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/rename`,
      "PATCH",
      body,
      token
    );
  }
  dropTable(
    connectionId: string,
    tableName: string,
    body: SchemaDropTableRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}`,
      "DELETE",
      body,
      token
    );
  }
  addColumn(connectionId: string, body: SchemaAddColumnRequest, token?: string | null) {
    return this.mutate(`${connectionId}/columns`, "POST", body, token);
  }
  alterColumn(connectionId: string, body: SchemaAlterColumnRequest, token?: string | null) {
    return this.mutate(`${connectionId}/columns`, "PATCH", body, token);
  }
  alterColumnAtomic(
    connectionId: string,
    tableName: string,
    columnName: string,
    body: SchemaAlterColumnAtomicRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/columns/${encodeURIComponent(columnName)}`,
      "PUT",
      body,
      token
    );
  }
  dropColumn(connectionId: string, body: SchemaDeleteColumnRequest, token?: string | null) {
    return this.mutate(`${connectionId}/columns`, "DELETE", body, token);
  }
  createIndex(connectionId: string, body: SchemaCreateIndexRequest, token?: string | null) {
    return this.mutate(`${connectionId}/indexes`, "POST", body, token);
  }
  dropIndex(
    connectionId: string,
    indexName: string,
    body: SchemaDropIndexRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/indexes/${encodeURIComponent(indexName)}`,
      "DELETE",
      body,
      token
    );
  }
  renameIndex(
    connectionId: string,
    indexName: string,
    body: SchemaRenameIndexRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/indexes/${encodeURIComponent(indexName)}/rename`,
      "PATCH",
      body,
      token
    );
  }
  createForeignKey(connectionId: string, body: SchemaAddForeignKeyRequest, token?: string | null) {
    return this.mutate(`${connectionId}/constraints/fk`, "POST", body, token);
  }
  alterForeignKey(
    connectionId: string,
    constraintName: string,
    body: SchemaAlterForeignKeyRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/constraints/fk/${encodeURIComponent(constraintName)}`,
      "PUT",
      body,
      token
    );
  }
  renameForeignKey(
    connectionId: string,
    constraintName: string,
    body: SchemaRenameForeignKeyRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/constraints/fk/${encodeURIComponent(constraintName)}/rename`,
      "PATCH",
      body,
      token
    );
  }
  createCheckConstraint(
    connectionId: string,
    body: SchemaCreateCheckConstraintRequest,
    token?: string | null
  ) {
    return this.mutate(`${connectionId}/constraints/check`, "POST", body, token);
  }
  createUniqueConstraint(
    connectionId: string,
    body: SchemaCreateUniqueConstraintRequest,
    token?: string | null
  ) {
    return this.mutate(`${connectionId}/constraints/unique`, "POST", body, token);
  }
  createPrimaryKey(connectionId: string, body: SchemaAddPrimaryKeyRequest, token?: string | null) {
    return this.mutate(`${connectionId}/constraints/pk`, "POST", body, token);
  }
  grant(connectionId: string, body: SchemaGrantRequest, token?: string | null) {
    return this.mutate(`${connectionId}/grants`, "POST", body, token);
  }
  revoke(connectionId: string, body: SchemaRevokeRequest, token?: string | null) {
    return this.mutate(`${connectionId}/grants`, "DELETE", body, token);
  }
  dropConstraint(
    connectionId: string,
    constraintName: string,
    body: SchemaDropConstraintRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/constraints/${encodeURIComponent(constraintName)}`,
      "DELETE",
      body,
      token
    );
  }
  createSequence(connectionId: string, body: SchemaCreateSequenceRequest, token?: string | null) {
    return this.mutate(`${connectionId}/sequences`, "POST", body, token);
  }
  alterSequence(
    connectionId: string,
    sequenceName: string,
    body: SchemaAlterSequenceRequest,
    params: SchemaListParams = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/sequences/${encodeURIComponent(sequenceName)}${query(params)}`,
      "PATCH",
      body,
      token
    );
  }
  dropSequence(
    connectionId: string,
    sequenceName: string,
    body: SchemaDropSequenceRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/sequences/${encodeURIComponent(sequenceName)}`,
      "DELETE",
      body,
      token
    );
  }
  enableRls(
    connectionId: string,
    tableName: string,
    body: SchemaRlsToggleRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/rls/enable`,
      "POST",
      body,
      token
    );
  }
  disableRls(
    connectionId: string,
    tableName: string,
    body: SchemaRlsToggleRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/rls/disable`,
      "POST",
      body,
      token
    );
  }
  forceRls(
    connectionId: string,
    tableName: string,
    body: SchemaRlsToggleRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/rls/force`,
      "POST",
      body,
      token
    );
  }
  noForceRls(
    connectionId: string,
    tableName: string,
    body: SchemaRlsToggleRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/rls/no-force`,
      "POST",
      body,
      token
    );
  }
  createPolicy(
    connectionId: string,
    tableName: string,
    body: SchemaCreatePolicyRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/policies`,
      "POST",
      body,
      token
    );
  }
  alterPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaAlterPolicyRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/policies/${encodeURIComponent(policyName)}`,
      "PATCH",
      body,
      token
    );
  }
  dropPolicy(
    connectionId: string,
    tableName: string,
    policyName: string,
    body: SchemaDropPolicyRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/policies/${encodeURIComponent(policyName)}`,
      "DELETE",
      body,
      token
    );
  }
  createEnum(connectionId: string, body: SchemaCreateEnumRequest, token?: string | null) {
    return this.mutate(`${connectionId}/enums`, "POST", body, token);
  }
  addEnumValue(
    connectionId: string,
    enumName: string,
    body: SchemaAddEnumValueRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/enums/${encodeURIComponent(enumName)}/values`,
      "POST",
      body,
      token
    );
  }
  renameEnumValue(
    connectionId: string,
    enumName: string,
    body: SchemaRenameEnumValueRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/enums/${encodeURIComponent(enumName)}/values`,
      "PATCH",
      body,
      token
    );
  }
  dropEnumValue(
    connectionId: string,
    enumName: string,
    value: string,
    body: SchemaDropEnumValueRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/enums/${encodeURIComponent(enumName)}/values/${encodeURIComponent(value)}`,
      "DELETE",
      body,
      token
    );
  }
  dropEnum(
    connectionId: string,
    enumName: string,
    body: SchemaDropEnumRequest = {},
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/enums/${encodeURIComponent(enumName)}`,
      "DELETE",
      body,
      token
    );
  }
  commentTable(
    connectionId: string,
    tableName: string,
    body: SchemaCommentRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/comment`,
      "PUT",
      body,
      token
    );
  }
  commentColumn(
    connectionId: string,
    tableName: string,
    columnName: string,
    body: SchemaCommentRequest,
    token?: string | null
  ) {
    return this.mutate(
      `${connectionId}/tables/${encodeURIComponent(tableName)}/columns/${encodeURIComponent(columnName)}/comment`,
      "PUT",
      body,
      token
    );
  }

  queueEditorDiff(body: SchemaEditorDiffRequest, token?: string | null) {
    return this.client.request<SchemaEditorDiffJobResponse>(`${SCHEMA_BASE}/diff`, {
      method: "POST",
      body,
      token,
      auth: true,
      expectedStatuses: [202],
    });
  }
  editorDiffStatus(jobId: string, token?: string | null) {
    return this.client.request<SchemaEditorDiffJobResponse>(
      `${SCHEMA_BASE}/diff/${encodeURIComponent(jobId)}/status`,
      { token, auth: true }
    );
  }

  diff(connectionId: string, body: SchemaDiffRequest, token?: string | null) {
    return this.client.request<SchemaDiffResponse>(`${SCHEMA_BASE}/${connectionId}/diff`, {
      method: "POST",
      body,
      token,
      auth: true,
    });
  }
  diffAgainstSql(connectionId: string, body: SchemaDiffAgainstSqlRequest, token?: string | null) {
    return this.client.request<SchemaDiffJobResponse>(
      `${SCHEMA_BASE}/${connectionId}/diff-against-sql`,
      { method: "POST", body, token, auth: true, expectedStatuses: [202] }
    );
  }
  diffAgainstCalyph(
    connectionId: string,
    params: { backup_file: Blob; live_label?: string; calyph_label?: string; schema_name?: string },
    token?: string | null
  ) {
    return this.client.request<SchemaDiffJobResponse>(
      `${SCHEMA_BASE}/${connectionId}/diff-against-calyph`,
      { method: "POST", body: formData(params), token, auth: true, expectedStatuses: [202] }
    );
  }
  createDiffMigration(
    connectionId: string,
    body: SchemaDiffMigrationRequest,
    token?: string | null
  ) {
    return this.client.request<SchemaDiffMigrationResponse>(
      `${SCHEMA_BASE}/${connectionId}/diff-migration`,
      { method: "POST", body, token, auth: true, expectedStatuses: [201] }
    );
  }
  // Streams a raw `application/sql` file with export stats in headers — not JSON.
  // Use response.blob()/.text() directly; do not route through client.request().
  exportSchema(connectionId: string, params: SchemaExportParams = {}): Promise<Response> {
    const headers = new Headers();
    const token = this.client.accessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    // The body is SQL text, so the caller gets the raw Response. It still goes through the shared
    // 401 recovery (C6) instead of a bare fetch that would surface an expired token as a failure.
    return fetchWithAuthRetry(
      this.client,
      new Request(this.client.url(`${SCHEMA_BASE}/${connectionId}/export${query(params)}`), {
        method: "GET",
        headers,
      })
    );
  }
  exportTable(
    connectionId: string,
    tableName: string,
    params: SchemaTableExportParams = {},
    token?: string | null
  ) {
    return this.client.request<SchemaTableExportResponse>(
      `${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/export${query(params)}`,
      { token, auth: true }
    );
  }
  createSnapshot(connectionId: string, body: SchemaExportParams = {}, token?: string | null) {
    return this.client.request<SchemaSnapshotResponse>(`${SCHEMA_BASE}/${connectionId}/snapshot`, {
      method: "POST",
      body,
      token,
      auth: true,
    });
  }
  autoMigrate(connectionId: string, body: SchemaAutoMigrateRequest, token?: string | null) {
    return this.client.request<SchemaAutoMigrateResponse>(
      `${SCHEMA_BASE}/${connectionId}/auto-migrate`,
      { method: "POST", body, token, auth: true }
    );
  }
  historyDiff(connectionId: string, body: SchemaHistoryDiffRequest, token?: string | null) {
    return this.client.request<SchemaHistoryDiffResponse>(
      `${SCHEMA_BASE}/${connectionId}/history-diff`,
      { method: "POST", body, token, auth: true }
    );
  }

  classifyFailure(
    failure: ApiFailure
  ): SchemaEditorErrorCode | SchemaIntelligenceErrorCode | "validation" | "not_found" | "unknown" {
    const code = domainCode(failure);
    if (
      code &&
      (SCHEMA_EDITOR_ERROR_CODES.has(code as SchemaEditorErrorCode) ||
        SCHEMA_INTELLIGENCE_ERROR_CODES.has(code as SchemaIntelligenceErrorCode))
    )
      return code as SchemaEditorErrorCode | SchemaIntelligenceErrorCode;
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 404) return "not_found";
    return "unknown";
  }

  private mutate(
    path: string,
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    body: SchemaApplyModeRequest,
    token?: string | null
  ) {
    // DELETE endpoints take dry_run/confirmed/confirm_token/etc. as query
    // parameters per the API contract, not a JSON body — a DELETE body is
    // otherwise silently dropped, which defaults dry_run to false server-side.
    if (method === "DELETE") {
      return this.client.request<SchemaSqlPreviewResponse>(`${SCHEMA_BASE}/${path}${query(body)}`, {
        method,
        token,
        auth: true,
      });
    }
    return this.client.request<SchemaSqlPreviewResponse>(`${SCHEMA_BASE}/${path}`, {
      method,
      body,
      token,
      auth: true,
    });
  }
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

function formData(params: {
  backup_file: Blob;
  live_label?: string;
  calyph_label?: string;
  schema_name?: string;
}): FormData {
  const data = new FormData();
  data.set("backup_file", params.backup_file);
  if (params.live_label) data.set("live_label", params.live_label);
  if (params.calyph_label) data.set("calyph_label", params.calyph_label);
  if (params.schema_name) data.set("schema_name", params.schema_name);
  return data;
}

function domainCode(failure: ApiFailure): string | null {
  const detail = failure.error.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "code" in detail)
    return typeof detail.code === "string" ? detail.code : null;
  return failure.error.code ?? null;
}

const SCHEMA_EDITOR_ERROR_CODES = new Set<SchemaEditorErrorCode>([
  "READ_ONLY_CONNECTION",
  "MIGRATION_REGISTRATION_REQUIRED",
  "STALE_SCHEMA",
  "ENUM_VALUE_DROP_UNSUPPORTED",
  "USER_REQUIRED",
]);
const SCHEMA_INTELLIGENCE_ERROR_CODES = new Set<SchemaIntelligenceErrorCode>([
  "connection_not_found",
  "workspace_required",
  "invalid_snapshot",
  "scratch_url_required",
  "invalid_calyph_file",
  "redis_unavailable",
  "export_metadata_failed",
]);
