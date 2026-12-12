import type { GovernancePolicyResponse } from "#lib/api/index.ts";

// The explicit governance policy a test put (Phase 6 task 50): one per connection, reset with
// the rest of the mock. The GET handler in schema-handlers reads it; the PUT handler in
// migration-handlers writes it. Nothing here is a default: an absent entry means the connection
// sets nothing and inherits the workspace policy.

const explicit = new Map<string, GovernancePolicyResponse>();

export function resetGovernancePolicy(): void {
  explicit.clear();
}

export function explicitPolicy(connectionId: string): GovernancePolicyResponse | null {
  return explicit.get(connectionId) ?? null;
}

export function storeExplicitPolicy(connectionId: string, policy: GovernancePolicyResponse): void {
  explicit.set(connectionId, policy);
}
