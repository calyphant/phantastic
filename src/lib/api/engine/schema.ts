import type { ApiClient } from "../client";
import type {
  ApiResult,
  AsyncJob,
  SchemaDiffResult,
  SchemaTableDetails,
  SchemaTableSummary,
  SqlPreviewResponse,
} from "../types";

type ConfirmableQuery = {
  schema_name?: string;
  dry_run?: boolean;
  confirmed?: boolean;
  confirm_token?: string;
};

export interface CreateTableRequest {
  table_name: string;
  schema_name?: string;
  columns: Array<{
    name: string;
    data_type: string;
    nullable?: boolean;
    default?: string | null;
    primary_key?: boolean;
    unique?: boolean;
    check?: { operator: string; value?: unknown } | null;
    references?: string | null;
    comment?: string | null;
    vector_dimensions?: number | null;
  }>;
  if_not_exists?: boolean;
  composite_pk?: string[];
  dry_run?: boolean;
}

export interface AlterColumnRequest {
  table_name: string;
  column_name: string;
  schema_name?: string;
  new_name?: string;
  new_type?: string;
  set_nullable?: boolean;
  set_default?: string | null;
  drop_default?: boolean;
  dry_run?: boolean;
}

export interface DropColumnRequest {
  table_name: string;
  column_name: string;
  schema_name?: string;
  cascade?: boolean;
  dry_run?: boolean;
  confirmed?: boolean;
  confirm_token?: string | null;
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
    return this.client.request<{ schema_name: string; tables: SchemaTableSummary[] }>(
      `/schema/${connectionId}`,
      {
        query: { schema_name },
      }
    );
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

  createTable(connectionId: string, body: CreateTableRequest): Promise<ApiResult<SqlPreviewResponse>> {
    return this.client.request(`/schema/${connectionId}/tables`, {
      method: "POST",
      body,
    });
  }

  renameTable(
    connectionId: string,
    tableName: string,
    body: { new_name: string; schema_name?: string; dry_run?: boolean }
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/tables/${tableName}/rename`,
      { method: "PATCH", body }
    );
  }

  dropTable(connectionId: string, tableName: string, query: ConfirmableQuery & { cascade?: boolean }) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/tables/${tableName}`, {
      method: "DELETE",
      query,
    });
  }

  addColumn(
    connectionId: string,
    body: {
      table_name: string;
      schema_name?: string;
      column: CreateTableRequest["columns"][number];
      dry_run?: boolean;
    }
  ) {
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

  createIndex(
    connectionId: string,
    body: {
      table_name: string;
      schema_name?: string;
      index: {
        name: string;
        columns: string[];
        unique?: boolean;
        method?: string;
        predicate?: string | null;
        vector_lists?: number | null;
        vector_m?: number | null;
        vector_ef_construction?: number | null;
      };
      dry_run?: boolean;
      concurrently?: boolean;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/indexes`, {
      method: "POST",
      body,
    });
  }

  dropIndex(connectionId: string, indexName: string, query: ConfirmableQuery) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/indexes/${indexName}`, {
      method: "DELETE",
      query,
    });
  }

  addForeignKey(
    connectionId: string,
    body: {
      table: string;
      name: string;
      columns: string[];
      ref_table: string;
      ref_columns: string[];
      on_delete?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
      on_update?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
      schema_name?: string;
      ref_schema?: string | null;
      dry_run?: boolean;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/fk`, {
      method: "POST",
      body,
    });
  }

  addCheckConstraint(
    connectionId: string,
    body: {
      table: string;
      name: string;
      column_name: string;
      constraint: { operator: string; value?: unknown };
      schema_name?: string;
      dry_run?: boolean;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/check`, {
      method: "POST",
      body,
    });
  }

  addUniqueConstraint(
    connectionId: string,
    body: {
      table: string;
      name: string;
      columns: string[];
      schema_name?: string;
      dry_run?: boolean;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/constraints/unique`, {
      method: "POST",
      body,
    });
  }

  dropConstraint(
    connectionId: string,
    constraintName: string,
    body: {
      table: string;
      schema_name?: string;
      cascade?: boolean;
      dry_run?: boolean;
      confirmed?: boolean;
      confirm_token?: string | null;
    }
  ) {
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

  createEnum(
    connectionId: string,
    body: {
      name: string;
      values: string[];
      schema_name?: string;
      dry_run?: boolean;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/enums`, {
      method: "POST",
      body,
    });
  }

  addEnumValue(
    connectionId: string,
    enumName: string,
    body: {
      value: string;
      schema_name?: string;
      before?: string | null;
      after?: string | null;
      dry_run?: boolean;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/enums/${enumName}/values`,
      { method: "POST", body }
    );
  }

  renameEnumValue(
    connectionId: string,
    enumName: string,
    body: { old_value: string; new_value: string; schema_name?: string; dry_run?: boolean }
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/enums/${enumName}/values`,
      { method: "PATCH", body }
    );
  }

  dropEnum(
    connectionId: string,
    enumName: string,
    body: {
      schema_name?: string;
      cascade?: boolean;
      dry_run?: boolean;
      confirmed?: boolean;
      confirm_token?: string | null;
    }
  ) {
    return this.client.request<SqlPreviewResponse>(`/schema/${connectionId}/enums/${enumName}`, {
      method: "DELETE",
      body,
    });
  }

  setTableComment(
    connectionId: string,
    tableName: string,
    body: { comment: string | null; schema_name?: string; dry_run?: boolean }
  ) {
    return this.client.request<SqlPreviewResponse>(
      `/schema/${connectionId}/tables/${tableName}/comment`,
      { method: "PUT", body }
    );
  }

  setColumnComment(
    connectionId: string,
    tableName: string,
    columnName: string,
    body: { comment: string | null; schema_name?: string; dry_run?: boolean }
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

  diffStatus(jobId: string) {
    return this.client.request<AsyncJob<SchemaDiffResult>>(`/schema/diff/${jobId}/status`);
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
}
