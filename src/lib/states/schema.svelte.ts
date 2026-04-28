/**
 * src/lib/states/schema.svelte.ts
 *
 * Shared schema blueprint + per-table detail cache.
 *
 * Initial page load should only call load() which hydrates the lightweight
 * table list. Detailed table introspection is fetched lazily through
 * ensureDetail() when a user explicitly expands or opens a table.
 */

// import { SvelteSet } from 'svelte/reactivity';
import type { SchemaTableDetail, SchemaTableSummary } from "$lib/api/types.js";

function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

export const schemaState = $state({
  tables: [] as SchemaTableSummary[],
  loading: false,
  error: null as string | null,

  details: {} as Record<string, SchemaTableDetail | undefined>,
  detailLoading: {} as Record<string, boolean | undefined>,
  detailErrors: {} as Record<string, string | null | undefined>,

  _connectionId: null as string | null,
  _token: null as string | null,
  _schemaName: "public",
  _listRequestId: 0,
  _detailRequestIds: {} as Record<string, number>,

  configure(connectionId: string, token: string, schemaName = "public"): boolean {
    const contextChanged =
      schemaState._connectionId !== connectionId || schemaState._schemaName !== schemaName;

    schemaState._connectionId = connectionId;
    schemaState._token = token;
    schemaState._schemaName = schemaName;

    if (contextChanged) {
      schemaState.tables = [];
      schemaState.details = {};
      schemaState.detailLoading = {};
      schemaState.detailErrors = {};
      schemaState.error = null;
      schemaState._detailRequestIds = {};
    }

    return contextChanged;
  },

  async load(connectionId: string, token: string, schemaName = "public"): Promise<void> {
    schemaState.configure(connectionId, token, schemaName);
    schemaState.loading = true;
    schemaState.error = null;

    const requestId = ++schemaState._listRequestId;

    try {
      const { schema } = await import("$lib/api/index.js");
      const result = await schema.getTableList(connectionId, schemaName, { token });

      if (requestId !== schemaState._listRequestId) return;

      if (result.ok) {
        const nextTables = result.data.tables;
        // const validNames = new SvelteSet(nextTables.map((table) => table.name));
        const validNames = new Set(nextTables.map((table) => table.name));
        schemaState.tables = nextTables;
        schemaState.details = Object.fromEntries(
          Object.entries(schemaState.details).filter(([tableName]) => validNames.has(tableName))
        );
        schemaState.detailLoading = Object.fromEntries(
          Object.entries(schemaState.d/schemaetailLoading).filter(([tableName]) =>
            validNames.has(tableName)
          )
        );
        schemaState.detailErrors = Object.fromEntries(
          Object.entries(schemaState.detailErrors).filter(([tableName]) =>
            validNames.has(tableName)
          )
        );
      } else {
        schemaState.error = result.error.error;
      }
    } finally {
      if (requestId === schemaState._listRequestId) {
        schemaState.loading = false;
      }
    }
  },

  async ensureDetail(
    tableName: string,
    opts: { force?: boolean } = {}
  ): Promise<SchemaTableDetail | null> {
    const { force = false } = opts;

    if (!schemaState._connectionId || !schemaState._token) {
      return null;
    }

    if (!force && schemaState.details[tableName]) {
      return schemaState.details[tableName] ?? null;
    }

    if (!force && schemaState.detailLoading[tableName]) {
      return schemaState.details[tableName] ?? null;
    }

    const requestId = (schemaState._detailRequestIds[tableName] ?? 0) + 1;
    schemaState._detailRequestIds[tableName] = requestId;
    schemaState.detailLoading[tableName] = true;
    schemaState.detailErrors[tableName] = null;

    try {
      const { schema } = await import("$lib/api/index.js");
      const result = await schema.getTableDetail(
        schemaState._connectionId,
        tableName,
        { token: schemaState._token },
        schemaState._schemaName
      );

      if (schemaState._detailRequestIds[tableName] !== requestId) {
        return schemaState.details[tableName] ?? null;
      }

      if (result.ok) {
        schemaState.details[tableName] = result.data;
        return result.data;
      }

      schemaState.detailErrors[tableName] = result.error.error;
      return null;
    } finally {
      if (schemaState._detailRequestIds[tableName] === requestId) {
        schemaState.detailLoading[tableName] = false;
      }
    }
  },

  dropDetail(tableName: string): void {
    schemaState.details = omitKey(schemaState.details, tableName);
    schemaState.detailLoading = omitKey(schemaState.detailLoading, tableName);
    schemaState.detailErrors = omitKey(schemaState.detailErrors, tableName);
    schemaState._detailRequestIds = omitKey(schemaState._detailRequestIds, tableName);
  },

  removeTable(tableName: string): void {
    schemaState.tables = schemaState.tables.filter((table) => table.name !== tableName);
    schemaState.dropDetail(tableName);
  },

  /** Called by WS handlers when the backend reports schema changes. */
  invalidate(): void {
    if (schemaState._connectionId && schemaState._token) {
      void schemaState.load(schemaState._connectionId, schemaState._token, schemaState._schemaName);
    }
  },
});
