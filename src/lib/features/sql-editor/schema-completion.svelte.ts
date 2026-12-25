import type { SQLNamespace } from "@codemirror/lang-sql";
import { getSchemaSnapshot, type Client } from "#lib/api/index.ts";

// Converts a connection schema snapshot into a CodeMirror `SQLNamespace` for SQL autocomplete
// (Phase 7 D17). Degrades quietly to `undefined` on any failure so Run is never blocked.

type SnapshotTable = {
  table_name?: string;
  name?: string;
  columns?: Array<{ column_name?: string; name?: string }>;
};

export function snapshotToSqlNamespace(snapshot: unknown): SQLNamespace | undefined {
  if (typeof snapshot !== "object" || snapshot === null) return undefined;
  const tablesRaw =
    "tables" in snapshot && Array.isArray((snapshot as { tables?: unknown }).tables)
      ? ((snapshot as { tables: unknown[] }).tables as SnapshotTable[])
      : [];
  const ns: Record<string, string[]> = {};
  for (const table of tablesRaw) {
    const tableName = table.table_name ?? table.name;
    if (!tableName) continue;
    const cols = Array.isArray(table.columns)
      ? table.columns
          .map((c) => c.column_name ?? c.name)
          .filter((name): name is string => typeof name === "string" && name.length > 0)
      : [];
    ns[tableName] = cols;
  }
  return Object.keys(ns).length > 0 ? ns : undefined;
}

export async function loadSqlCompletion(
  client: Client,
  connectionId: string,
  schema: string,
  signal?: AbortSignal
): Promise<SQLNamespace | undefined> {
  try {
    const snapshot = await getSchemaSnapshot(client, connectionId, schema, signal);
    return snapshotToSqlNamespace(snapshot);
  } catch {
    return undefined;
  }
}
