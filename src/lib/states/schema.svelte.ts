/**
 * src/lib/states/schema.svelte.ts
 *
 * Schema table list + invalidation.
 * Invalidated by WS `schema_changed` event via presence.svelte.ts.
 *
 * Components read `schemaState.tables` directly.
 * Call loadSchema(connectionId, token) on page load.
 * The WS event handler calls schemaState.invalidate() — which triggers
 * a background refetch if a connection + token are known.
 */

import type { SchemaTableSummary } from "$lib/api/types.js";

export const schemaState = $state({
  tables: [] as SchemaTableSummary[],
  loading: false,
  error: null as string | null,
  /** Set on load. Used by invalidate() to know what to refetch. */
  _connectionId: null as string | null,
  _token: null as string | null,
});

export async function loadSchema(connectionId: string, token: string): Promise<void> {
  schemaState._connectionId = connectionId;
  schemaState._token = token;
  schemaState.loading = true;
  schemaState.error = null;
  try {
    const { schema } = await import("$lib/api/index.js");
    const result = await schema.getTableList(connectionId, "public", { token });
    if (result.ok) {
      schemaState.tables = result.data.tables;
    } else {
      schemaState.error = result.error.error;
    }
  } finally {
    schemaState.loading = false;
  }
}

/** Called by presence.svelte.ts on `schema_changed` WS event. */
export function invalidate(): void {
  if (schemaState._connectionId && schemaState._token) {
    void loadSchema(schemaState._connectionId, schemaState._token);
  }
}