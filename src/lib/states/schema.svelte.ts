/**
 * src/lib/states/schema.svelte.ts
 *
 * Schema table list. Invalidated by WS `schema_changed` and `index_created` events.
 * Call schemaState.load(connectionId, token) on page load.
 * presence.svelte.ts calls schemaState.invalidate() on WS events.
 */

import type { SchemaTableSummary } from "$lib/api/types.js";

export const schemaState = $state({
  tables: [] as SchemaTableSummary[],
  loading: false,
  error: null as string | null,

  _connectionId: null as string | null,
  _token: null as string | null,

  async load(connectionId: string, token: string): Promise<void> {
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
  },

  /** Called by presence.svelte.ts on `schema_changed` / `index_created` WS events. */
  invalidate(): void {
    if (schemaState._connectionId && schemaState._token) {
      void schemaState.load(schemaState._connectionId, schemaState._token);
    }
  },
});
