import type { PlanCode, WorkspaceRole } from "#lib/api/index.ts";
import { roleName } from "#lib/domain/access/can.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { m } from "#paraglide/messages.js";

// A role or plan from a newer server than this build reads as `null`, which the list shows as
// Unknown rather than guessing (C43).

const PLAN_NAMES = {
  explorer: m.plan_explorer,
  team: m.plan_team,
  business: m.plan_business,
  enterprise: m.plan_enterprise,
} satisfies Record<PlanCode, () => string>;

export function planLabel(tier: unknown): string | null {
  return typeof tier === "string" && Object.hasOwn(PLAN_NAMES, tier)
    ? PLAN_NAMES[tier as PlanCode]()
    : null;
}

export function roleLabel(role: unknown): string | null {
  return typeof role === "string" && Object.hasOwn(ROLE_RANK, role)
    ? roleName(role as WorkspaceRole)
    : null;
}
