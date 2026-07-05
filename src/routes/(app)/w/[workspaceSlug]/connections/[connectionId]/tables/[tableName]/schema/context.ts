import type { SchemaTableDetail } from "$lib/api";

export const SCHEMA_TABLE_CONTEXT_KEY = Symbol("schema-table-context");

export interface SchemaTableContext {
  readonly details: SchemaTableDetail | null;
  readonly loading: boolean;
  readonly connId: string;
  readonly tableName: string;
  readonly slug: string;
  readonly isReadOnly: boolean;
  refresh(): Promise<void>;
}
