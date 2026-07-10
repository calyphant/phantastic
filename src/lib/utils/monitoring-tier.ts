// src/lib/utils/monitoring-tier.ts

/** Canonical workspace billing tier values used across this codebase. */
export type BillingTier = "explorer" | "builder" | "team" | "mega_team" | "enterprise";

const TEAM_PLUS: BillingTier[] = ["team", "mega_team", "enterprise"];
const BUSINESS_PLUS: BillingTier[] = ["mega_team", "enterprise"];

export function isTeamPlusTier(billingTier: string | undefined | null): boolean {
  return TEAM_PLUS.includes((billingTier ?? "explorer") as BillingTier);
}

export function isBusinessPlusTier(billingTier: string | undefined | null): boolean {
  return BUSINESS_PLUS.includes((billingTier ?? "explorer") as BillingTier);
}
