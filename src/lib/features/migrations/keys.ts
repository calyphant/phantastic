import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// The migrations area's query keys. Phase 5 reads only the governance policy, for the
// schema-change flow's review rules (D36); Phase 6 adds the rest here.

export const migrationsKeys = {
  policy: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "migrations", "policy", connectionId),
};
