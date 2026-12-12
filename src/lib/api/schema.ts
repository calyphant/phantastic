import type { Client } from "./client";
import { toApiError } from "./errors";
import {
  exportSchemaSqlApiV1SchemaConnectionIdExportGet,
  exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet,
  getAccessMatrixApiV1SchemaConnectionIdAccessMatrixGet,
  getFullSnapshotApiV1SchemaConnectionIdGet,
  getProjectedSchemaApiV1SchemaConnectionIdProjectedGet,
  getProjectedTableApiV1SchemaConnectionIdTablesTableNameProjectedGet,
  getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet,
  getTableApiV1SchemaConnectionIdTablesTableNameGet,
  listConstraintsApiV1SchemaConnectionIdConstraintsGet,
  listEnumsApiV1SchemaConnectionIdEnumsGet,
  listIndexMethodsApiV1SchemaIndexMethodsGet,
  listPolicyCapabilitiesApiV1SchemaPolicyCapabilitiesGet,
  listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet,
  listRolesApiV1SchemaConnectionIdRolesGet,
  listSchemasApiV1SchemaConnectionIdSchemasGet,
  listSequencesApiV1SchemaConnectionIdSequencesGet,
  listTablesApiV1SchemaConnectionIdTablesGet,
  listTriggerFunctionsApiV1SchemaConnectionIdTriggerFunctionsGet,
  listTypesApiV1SchemaConnectionIdTypesGet,
} from "./generated/sdk.gen";
import type {
  AccessMatrixResponse,
  CheckConstraintInfo,
  ColumnInfo,
  ConstraintListResponse,
  EnumListResponse,
  EnumResponse,
  ForeignKeyInfo,
  IndexMethodCatalog,
  PolicyCapabilities,
  ProjectedSchemaResponse,
  ProjectedTable,
  ProjectedTableResponse,
  ProjectionBanner,
  ProjectionSource,
  ReferencingForeignKeysResponse,
  RoleListResponse,
  SchemaEpochsResponse,
  SchemaListResponse,
  SchemaSnapshotOutput,
  SequenceListResponse,
  TableBlueprint,
  TableDetailResponse,
  TableExportResponse,
  TableListResponse,
  TriggerFunctionListResponse,
  UserTypeListResponse,
} from "./generated/types.gen";

export type {
  AccessMatrixResponse,
  CheckConstraintInfo,
  ColumnInfo,
  ConstraintListResponse,
  EnumListResponse,
  EnumResponse,
  ForeignKeyInfo,
  IndexMethodCatalog,
  PolicyCapabilities,
  ProjectedSchemaResponse,
  ProjectedTable,
  ProjectedTableResponse,
  ProjectionBanner,
  ProjectionSource,
  ReferencingForeignKeysResponse,
  RoleListResponse,
  SchemaEpochsResponse,
  SchemaListResponse,
  SchemaSnapshotOutput,
  SequenceListResponse,
  TableBlueprint,
  TableDetailResponse,
  TableExportResponse,
  TableListResponse,
  TriggerFunctionListResponse,
  UserTypeListResponse,
};

/** The kinds `GET /types` can narrow to. */
export type UserTypeKind = "enum" | "domain" | "composite";

// The schema-editor reads the table editor needs (schema-editor.md). Each takes a workspace-scoped
// client. `schema_name` is always sent: the routes default it to `public`, which is wrong for any
// other schema, so the wrappers make it a required argument rather than an optional query.

/** `GET /schema/{id}/schemas`: the schema names the connection's role can see. */
export async function listSchemas(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<SchemaListResponse> {
  const { data } = await listSchemasApiV1SchemaConnectionIdSchemasGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/tables/{table}`: columns (`ColumnInfo`), keys, checks and epochs of one table. */
export async function getTableDetail(
  client: Client,
  connectionId: string,
  schemaName: string,
  tableName: string,
  signal?: AbortSignal
): Promise<TableDetailResponse> {
  const { data } = await getTableApiV1SchemaConnectionIdTablesTableNameGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, table_name: tableName },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/enums?schema_name=`: the enums of one schema with their values in order. */
export async function listEnums(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<EnumListResponse> {
  const { data } = await listEnumsApiV1SchemaConnectionIdEnumsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

// Phase 5 reads (task 7). Every read whose route takes `schema_name` always sends it.

/** `GET /schema/{id}/tables?schema_name=`: the schema's tables, views and materialized views. */
export async function listSchemaTables(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<TableListResponse> {
  const { data } = await listTablesApiV1SchemaConnectionIdTablesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET /schema/{id}?schema_name=`: the whole schema, for the diagram (D6). */
export async function getSchemaSnapshot(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<SchemaSnapshotOutput> {
  const { data } = await getFullSnapshotApiV1SchemaConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/**
 * `GET /schema/{id}/projected?schema_name=`: the schema with its pending migrations applied (D5).
 * `series_id` names the branch to project (Phase 6 task 62, D26); without it the server's
 * default applies.
 */
export async function getProjectedSchema(
  client: Client,
  connectionId: string,
  schemaName: string,
  seriesId?: string | null,
  signal?: AbortSignal
): Promise<ProjectedSchemaResponse> {
  const { data } = await getProjectedSchemaApiV1SchemaConnectionIdProjectedGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName, series_id: seriesId ?? undefined },
    signal,
  });
  return data;
}

/**
 * `GET /schema/{id}/export?schema_name=`: the whole schema as a streamed `application/sql` body
 * (D24). Server code only (the export route): the answer is the raw response, body unread, for
 * the route to pass on or refuse by status.
 */
export async function exportSchemaSql(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<Response> {
  const result = await exportSchemaSqlApiV1SchemaConnectionIdExportGet({
    client,
    throwOnError: false,
    parseAs: "stream",
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  // No response means the request itself failed; that is a network error, not an export answer.
  if (!result.response) throw toApiError(null);
  return result.response;
}

/** `GET /schema/{id}/tables/{table}/projected?schema_name=`: one table, live and projected (D24). */
export async function getProjectedTable(
  client: Client,
  connectionId: string,
  schemaName: string,
  tableName: string,
  signal?: AbortSignal
): Promise<ProjectedTableResponse> {
  const { data } = await getProjectedTableApiV1SchemaConnectionIdTablesTableNameProjectedGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, table_name: tableName },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/schema-epochs?schema_name=`: the epoch a list-level change is built on (D9). */
export async function getSchemaEpochs(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<SchemaEpochsResponse> {
  const { data } = await getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/constraints?schema_name=&table_name=`: names, SQL and deferrability (D7). */
export async function listConstraints(
  client: Client,
  connectionId: string,
  schemaName: string,
  tableName: string,
  signal?: AbortSignal
): Promise<ConstraintListResponse> {
  const { data } = await listConstraintsApiV1SchemaConnectionIdConstraintsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName, table_name: tableName },
    signal,
  });
  return data;
}

/** `GET .../tables/{table}/referencing-foreign-keys`: the keys other tables hold on this one (D7). */
export async function getReferencingForeignKeys(
  client: Client,
  connectionId: string,
  schemaName: string,
  tableName: string,
  signal?: AbortSignal
): Promise<ReferencingForeignKeysResponse> {
  const { data } =
    await listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet(
      {
        client,
        throwOnError: true,
        path: { connection_id: connectionId, table_name: tableName },
        query: { schema_name: schemaName },
        signal,
      }
    );
  return data;
}

/** `GET /schema/{id}/sequences?schema_name=`: numbers arrive as digit strings (D25). */
export async function listSequences(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<SequenceListResponse> {
  const { data } = await listSequencesApiV1SchemaConnectionIdSequencesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/access-matrix?schema_name=`: RLS, grants and exposure per table (D27). */
export async function getAccessMatrix(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<AccessMatrixResponse> {
  const { data } = await getAccessMatrixApiV1SchemaConnectionIdAccessMatrixGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET .../tables/{table}/export?include_drop=false`: the table's DDL (D24). */
export async function exportTableDefinition(
  client: Client,
  connectionId: string,
  schemaName: string,
  tableName: string,
  signal?: AbortSignal
): Promise<TableExportResponse> {
  const { data } = await exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, table_name: tableName },
    query: { schema_name: schemaName, include_drop: false },
    signal,
  });
  return data;
}

/** `GET /schema/index-methods`: the same for every connection, read once per session (D17). */
export async function getIndexMethods(
  client: Client,
  signal?: AbortSignal
): Promise<IndexMethodCatalog> {
  const { data } = await listIndexMethodsApiV1SchemaIndexMethodsGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/** `GET /schema/policy-capabilities`: what the policy editor may build, read once per session (D21). */
export async function getPolicyCapabilities(
  client: Client,
  signal?: AbortSignal
): Promise<PolicyCapabilities> {
  const { data } = await listPolicyCapabilitiesApiV1SchemaPolicyCapabilitiesGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/** `GET /schema/{id}/types?schema_name=`: enums, domains and composites (D26). */
export async function listUserTypes(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal,
  kind?: UserTypeKind
): Promise<UserTypeListResponse> {
  const { data } = await listTypesApiV1SchemaConnectionIdTypesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: kind ? { schema_name: schemaName, kind } : { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/roles`: the database roles grants and policies may name (D20). */
export async function listRoles(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<RoleListResponse> {
  const { data } = await listRolesApiV1SchemaConnectionIdRolesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `GET /schema/{id}/trigger-functions`: every schema's trigger functions, so no `schema_name` (D34). */
export async function listTriggerFunctions(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<TriggerFunctionListResponse> {
  const { data } = await listTriggerFunctionsApiV1SchemaConnectionIdTriggerFunctionsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}
