import { createQuery } from "@tanstack/svelte-query";
import {
  browserClient,
  getGovernancePolicy,
  type GovernancePolicyResponse,
  type Scope,
} from "#lib/api/index.ts";
import { migrationsKeys } from "#lib/features/migrations/keys.ts";

// The effective governance policy the schema-change flow reads its review rules from (Phase 5
// task 5, D36), shared by every panel on a connection through one query.

export interface GovernancePolicy {
  /** `undefined` while it loads, the effective policy, or `null` when it could not be read. */
  readonly current: GovernancePolicyResponse | null | undefined;
}

export function governancePolicy(scope: () => Scope, connectionId: () => string): GovernancePolicy {
  const query = createQuery(() => ({
    queryKey: migrationsKeys.policy(scope(), connectionId()),
    queryFn: ({ signal }) => getGovernancePolicy(browserClient(scope()), connectionId(), signal),
  }));
  return {
    get current() {
      if (query.isPending) return undefined;
      // A failed read, or no policy at either level, offers only "Save for later" (FlowOptions).
      return query.isError ? null : (query.data?.effective_policy ?? null);
    },
  };
}
