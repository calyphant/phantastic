import type { GovernancePolicyResponse } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";

// Who may make a branch active (Phase 6 D3, question 82). Owners and admins always may. An editor
// may when the effective policy's `active_series_switch_allowed_roles` lists `editor`; the list
// cannot lower the floor below editor, so a viewer never may, whatever it says.

/**
 * `undefined` while the policy loads, so the control waits instead of flashing. A role this build
 * does not rank is refused (fails closed).
 */
export function canActivateSeries(
  role: string | null | undefined,
  policy: Pick<GovernancePolicyResponse, "active_series_switch_allowed_roles"> | null | undefined
): boolean | undefined {
  if (typeof role !== "string" || !Object.hasOwn(ROLE_RANK, role)) return false;
  const rank = ROLE_RANK[role as keyof typeof ROLE_RANK];
  if (rank >= ROLE_RANK.admin) return true;
  if (rank < ROLE_RANK.editor) return false;
  if (policy === undefined) return undefined;
  return (policy?.active_series_switch_allowed_roles ?? []).includes("editor");
}
