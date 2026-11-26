import type { Client } from "./client";
import {
  getTableApiV1SchemaConnectionIdTablesTableNameGet,
  listEnumsApiV1SchemaConnectionIdEnumsGet,
  listSchemasApiV1SchemaConnectionIdSchemasGet,
} from "./generated/sdk.gen";
import type {
  CheckConstraintInfo,
  ColumnInfo,
  EnumListResponse,
  EnumResponse,
  ForeignKeyInfo,
  SchemaListResponse,
  TableDetailResponse,
} from "./generated/types.gen";

export type {
  CheckConstraintInfo,
  ColumnInfo,
  EnumListResponse,
  EnumResponse,
  ForeignKeyInfo,
  SchemaListResponse,
  TableDetailResponse,
};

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
