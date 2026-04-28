/**
 * src/lib/states/migrations.svelte.ts
 *
 * Migration list state.
 * Invalidated by WS `migration_applied` and `migration_failed` events.
 * Call migrationsState.load(connectionId, token) on page load.
 */

import type { Migration } from "$lib/api/types.js";

export const migrationsState = $state({
  items: [] as Migration[],
  loading: false,
  error: null as string | null,

  _connectionId: null as string | null,
  _token: null as string | null,

  get pending(): Migration[] {
    return migrationsState.items.filter((m) => !m.applied);
  },

  get applied(): Migration[] {
    return migrationsState.items.filter((m) => m.applied);
  },

  get hasConflicts(): boolean {
    return migrationsState.items.some((m) => m.has_conflict);
  },

  get hasSyntaxErrors(): boolean {
    return migrationsState.items.some((m) => !m.syntax_valid);
  },

  async load(connectionId: string, token: string): Promise<void> {
    migrationsState._connectionId = connectionId;
    migrationsState._token = token;
    migrationsState.loading = true;
    migrationsState.error = null;
    try {
      const { migrations } = await import("$lib/api/index.js");
      const result = await migrations.listMigrations(connectionId, { token });
      if (result.ok) {
        migrationsState.items = result.data;
      } else {
        migrationsState.error = result.error.error;
      }
    } finally {
      migrationsState.loading = false;
    }
  },

  /** Called by presence.svelte.ts on `migration_applied` / `migration_failed` WS events. */
  invalidate(): void {
    if (migrationsState._connectionId && migrationsState._token) {
      void migrationsState.load(migrationsState._connectionId, migrationsState._token);
    }
  },
});
