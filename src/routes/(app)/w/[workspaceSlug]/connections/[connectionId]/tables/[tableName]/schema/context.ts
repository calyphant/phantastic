import type { SchemaTableDetail } from "#lib/api/index.ts";

export const SCHEMA_TABLE_CONTEXT_KEY = Symbol("schema-table-context");

export interface SchemaTableContext {
  readonly details: SchemaTableDetail | null;
  readonly loading: boolean;
  readonly connId: string;
  readonly tableName: string;
  readonly slug: string;
  readonly isReadOnly: boolean;
  readonly schemaName: string;
  refresh(): Promise<void>;
}
