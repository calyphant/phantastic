import type { RowsQuery, Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// The table editor's query keys. Each starts with its scope (F3) and then the resource, so the
// socket invalidation map can name one resource of one table: `["tables", "rows", connection,
// schema, table]` refetches that table's rows and nothing else (D13).

/** Stable JSON: object keys sorted at every level, so two equal queries give one key. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * The part of a rows query that names a page set: filters and sort. The filter values are table
 * contents, so this key lives only in TanStack's in-memory cache, never in a URL or a log (C9).
 */
export type RowsShape = Pick<RowsQuery, "filters" | "sort">;

export const tablesKeys = {
  schemas: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "tables", "schemas", connectionId),
  list: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "tables", "list", connectionId, schema),
  pk: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "tables", "pk", connectionId, schema, table),
  detail: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "tables", "detail", connectionId, schema, table),
  /** Every page of one table, for removing evicted pages and refetching on a socket event. */
  rowsOf: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "tables", "rows", connectionId, schema, table),
  rows: (
    scope: Scope,
    connectionId: string,
    schema: string,
    table: string,
    shape: RowsShape,
    page: number
  ) => scopedKey(scope, "tables", "rows", connectionId, schema, table, canonical(shape), page),
  /** The table's whole row count, unfiltered, for the export windows (D22). */
  total: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "tables", "total", connectionId, schema, table),
  locks: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "tables", "locks", connectionId, schema, table),
  display: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "tables", "display", connectionId),
  sensitive: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "tables", "sensitive", connectionId),
  enums: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "tables", "enums", connectionId, schema),
};
