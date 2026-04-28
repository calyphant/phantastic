/**
 * src/lib/states/migrations.svelte.ts
 *
 * Migration list state.
 * Invalidated by WS `migration_applied` and `migration_failed` events.
 */

import type { Migration } from "$lib/api/types.js";

export const migrationsState = $state({
  items: [] as Migration[],
  loading: false,
  error: null as string | null,
  _connectionId: null as string | null,
  _token: null as string | null,
});

export const pendingMigrations = $derived(
  migrationsState.items.filter((m) => !m.applied)
);

export const appliedMigrations = $derived(
  migrationsState.items.filter((m) => m.applied)
);

export const hasConflicts = $derived(
  migrationsState.items.some((m) => m.has_conflict)
);

export async function loadMigrations(connectionId: string, token: string): Promise<void> {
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
}

export function invalidate(): void {
  if (migrationsState._connectionId && migrationsState._token) {
    void loadMigrations(migrationsState._connectionId, migrationsState._token);
  }
}