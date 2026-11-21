import { scopeKey, type Scope } from "#lib/api/index.ts";

/** The areas that own query keys, one per feature folder. */
type Area =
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
