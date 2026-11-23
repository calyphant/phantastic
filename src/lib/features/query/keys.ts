import { scopeKey, type Scope } from "#lib/api/index.ts";

/** The areas that own query keys, one per feature folder. */
export type Area =
  | "access"
  | "account"
  | "admin"
  | "ai"
  | "backups"
  | "billing"
  | "connections"
  | "extensions"
  | "import"
  | "migrations"
  | "monitoring"
  | "notifications"
  | "query"
  | "schema"
  | "support"
  | "tables"
  | "workspace";

type KeyParam = string | number | boolean | null | { readonly [key: string]: KeyParam };

/**
 * A query key that starts with its scope, so two workspaces never share a cache entry and one
 * scope can be dropped whole (F3). The brand means only `scopedKey` can make one.
 */
export type ScopedKey = readonly [scope: string, area: Area, resource: string, ...KeyParam[]] & {
  readonly __scoped: unique symbol;
};

export function scopedKey(
  scope: Scope,
  area: Area,
  resource: string,
  ...params: KeyParam[]
): ScopedKey {
  return [scopeKey(scope), area, resource, ...params] as unknown as ScopedKey;
}

/**
 * The prefix of every key one area (or one resource of it) holds in a scope, or with no area,
 * every key of the scope. Only the realtime invalidation map uses it: an event says which areas
 * changed, not which variants.
 */
export function areaKey(
  scope: Scope,
  ...parts: [] | [area: Area] | [area: Area, resource: string]
): readonly string[] {
  return [scopeKey(scope), ...parts];
}
