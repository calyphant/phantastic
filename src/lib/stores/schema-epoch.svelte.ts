// src/lib/stores/schema-epoch.svelte.ts
//
// Cross-page "the live schema changed" signal, keyed per connection.
//
// invalidate("app:connection") only reruns SvelteKit loaders that declared
// depends("app:connection") — today that's just the connection layout's own load(), which
// refreshes $page.data.connection. /tables, /extensions, and column-types pages fetch their
// data once in onMount and never re-subscribe to $page.data, so they need a signal of their
// own to know when to refetch after a migration apply/rollback changes the live schema.
function createSchemaEpochStore() {
  let epochs = $state<Record<string, number>>({});
  let dirty = $state<Record<string, number>>({});

  function epochFor(connectionId: string): number | undefined {
    return epochs[connectionId];
  }

  function dirtyFor(connectionId: string): number {
    return dirty[connectionId] ?? 0;
  }

  function bump(connectionId: string) {
    dirty = { ...dirty, [connectionId]: (dirty[connectionId] ?? 0) + 1 };
  }

  /** Feed from a WS payload that carries a documented schema_epoch (e.g. migration_applied). */
  function setEpoch(connectionId: string, epoch: number) {
    if (epochs[connectionId] === epoch) return;
    epochs = { ...epochs, [connectionId]: epoch };
    bump(connectionId);
  }

  return { epochFor, dirtyFor, bump, setEpoch };
}

export const schemaEpoch = createSchemaEpochStore();
