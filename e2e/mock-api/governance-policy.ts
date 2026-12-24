import type { DriftStatusResponse, GovernancePolicyResponse } from "#lib/api/index.ts";

// The explicit governance policy a test put (Phase 6 task 50): one per connection, reset with
// the rest of the mock. The GET handler in schema-handlers reads it; the PUT handler in
// migration-handlers writes it. Nothing here is a default: an absent entry means the connection
// sets nothing and inherits the workspace policy.

// The drift state a test put (Phase 6 tasks 53 and 54): one per connection, reset with the rest
// of the mock. An absent entry means the policy read carries no drift block, so the banner shows
// nothing. The adopt handler clears a detected drift to clean once it is adopted.
const explicit = new Map<string, GovernancePolicyResponse>();
const drift = new Map<string, DriftStatusResponse>();

/** What the next adopt answers: adopted, no_drift, or a 409. */
export type AdoptOutcome = "adopted" | "no_drift" | "conflict";
let adopt: AdoptOutcome = "adopted";

export function resetGovernancePolicy(): void {
  explicit.clear();
  drift.clear();
  adopt = "adopted";
}

export function explicitPolicy(connectionId: string): GovernancePolicyResponse | null {
  return explicit.get(connectionId) ?? null;
}

export function storeExplicitPolicy(connectionId: string, policy: GovernancePolicyResponse): void {
  explicit.set(connectionId, policy);
}

export function driftOf(connectionId: string): DriftStatusResponse | null {
  return drift.get(connectionId) ?? null;
}

export function storeDrift(connectionId: string, value: DriftStatusResponse | null): void {
  if (value === null) drift.delete(connectionId);
  else drift.set(connectionId, value);
}

export function adoptOutcome(): AdoptOutcome {
  return adopt;
}

export function setAdoptOutcome(next: AdoptOutcome): void {
  adopt = next;
}
