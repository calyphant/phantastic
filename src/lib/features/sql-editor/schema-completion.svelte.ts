import type { SQLNamespace } from "@codemirror/lang-sql";
import { getSchemaSnapshot, type Client, type SchemaSnapshotOutput } from "#lib/api/index.ts";

// Converts a connection schema snapshot into a CodeMirror `SQLNamespace` for SQL autocomplete
// (Phase 7 D17). Degrades quietly to `undefined` on any failure so Run is never blocked.

export function snapshotToSqlNamespace(snapshot: SchemaSnapshotOutput): SQLNamespace | undefined {
  const ns: Record<string, string[]> = {};
  for (const table of snapshot.tables ?? []) {
    if (!table.name) continue;
    const cols = (table.columns ?? [])
      .map((c) => c.name)
      .filter((name): name is string => typeof name === "string" && name.length > 0);
    ns[table.name] = cols;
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
