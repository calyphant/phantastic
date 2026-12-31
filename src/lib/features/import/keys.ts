import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

/** Scoped TanStack Query keys for the table import wizard's target metadata. */
export const importKeys = {
  targets: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "import", "targets", connectionId),
  targetDetail: (scope: Scope, connectionId: string, schema: string, table: string) =>
    scopedKey(scope, "import", "target-detail", connectionId, schema, table),
};
