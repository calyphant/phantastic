import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// The Schema section's query keys (Phase 5 task 13). Each starts with its scope (F3), then the
// resource, the connection and the schema, so a `schema_changed` frame from the editor, which
// names its schema, can refetch that schema's reads and leave the others alone (D31). The table
// detail is not here: every tab reads the one `tablesKeys.detail` the table editor owns (D7).

export const schemaKeys = {
  /** Every per-schema read on one connection, for invalidation after ad-hoc DDL. */
  ofConnection: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId),
  /** Every read of one schema on one connection, for invalidation by schema. */
  ofSchema: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema),
  tables: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "tables"),
  snapshot: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "snapshot"),
  projected: (scope: Scope, connectionId: string, schema: string, seriesId?: string | null) =>
    scopedKey(
      scope,
      "schema",
      "by-schema",
      connectionId,
      schema,
      "projected",
      seriesId ?? "default"
    ),
  epochs: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "epochs"),
  sequences: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "sequences"),
  access: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "access"),
  types: (scope: Scope, connectionId: string, schema: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "types"),
  projectedTable: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "projected-table", table),
  /** The history diff between two migration versions (Phase 6 task 63): the semantic flag is
   * part of the key, so flipping it refetches instead of showing the other mode's answer. */
  historyDiff: (
    scope: Scope,
    connectionId: string,
    fromVersion: string,
    toVersion: string,
    semantic: boolean
  ) =>
    scopedKey(
      scope,
      "schema",
      "by-schema",
      connectionId,
      "history-diff",
      fromVersion,
      toVersion,
      semantic ? "semantic" : "structural"
    ),
  constraints: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "constraints", table),
  incoming: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "incoming", table),
  export: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "schema", "by-schema", connectionId, schema, "export", table),
  /** Database-wide: roles are not per schema. */
  roles: (scope: Scope, connectionId: string) => scopedKey(scope, "schema", "roles", connectionId),
  /** Database-wide: the route lists every schema's trigger functions. */
  triggerFunctions: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "schema", "trigger-functions", connectionId),
  /** The same for every connection, read once per session. */
  indexMethods: (scope: Scope) => scopedKey(scope, "schema", "index-methods"),
  /** The same for every connection, read once per session. */
  policyCapabilities: (scope: Scope) => scopedKey(scope, "schema", "policy-capabilities"),
};

export const extensionsKeys = {
  list: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "extensions", "list", connectionId),
  detail: (scope: Scope, connectionId: string, name: string) =>
    scopedKey(scope, "extensions", "detail", connectionId, name),
};

/**
 * Where a page reads the epoch its changes are built on (D9): a table page and the Structure panel
 * read the table detail's `schema_epoch`; the list, Types, Sequences and Compare read
 * `GET /schema-epochs` for the schema.
 */
export type EpochSource =
  { kind: "table"; schema: string; table: string } | { kind: "schema"; schema: string };

export function epochFor(
  page: "list" | "types" | "sequences" | "compare",
  schema: string
): EpochSource;
export function epochFor(page: "table", schema: string, table: string): EpochSource;
export function epochFor(page: string, schema: string, table?: string): EpochSource {
  return page === "table" && table !== undefined
    ? { kind: "table", schema, table }
    : { kind: "schema", schema };
}
