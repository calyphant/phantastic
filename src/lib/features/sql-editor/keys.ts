import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

/** Scoped TanStack Query keys for the SQL editor's cached server resources. */
export const sqlEditorKeys = {
  history: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "query", "history", connectionId),
  saved: (scope: Scope, connectionId: string) => scopedKey(scope, "query", "saved", connectionId),
  describe: (scope: Scope, connectionId: string, sql: string) =>
    scopedKey(scope, "query", "describe", connectionId, sql),
};
