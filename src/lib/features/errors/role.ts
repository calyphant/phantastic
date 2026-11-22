import type { InsufficientRoleDetail } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { roleName } from "#lib/domain/access/can.ts";
import { m } from "#paraglide/messages.js";
import { getLocale } from "#paraglide/runtime.js";

const ROLES = Object.keys(ROLE_RANK) as (keyof typeof ROLE_RANK)[];

/**
 * What a `403 INSUFFICIENT_ROLE` tells the person (F4). The roles come from `allowed_roles`, not
 * from a rank comparison: most gates are a minimum role, worded "or higher", but some allow a set
 * with gaps (owner and editor, not admin), which is named in full.
 */
export function roleRefusalMessage(detail: InsufficientRoleDetail): string {
  const allowed = new Set(detail.allowed_roles);
  const required = detail.required_role;
  if (required === null || allowed.size === 0) return m.error_insufficient_role_none();
  const atLeast = ROLES.filter((role) => ROLE_RANK[role] >= ROLE_RANK[required]);
  if (atLeast.length === allowed.size && atLeast.every((role) => allowed.has(role))) {
    return m.error_insufficient_role_needs({ role: roleName(required) });
  }
  const names = ROLES.filter((role) => allowed.has(role))
    .sort((a, b) => ROLE_RANK[b] - ROLE_RANK[a])
    .map(roleName);
  return m.error_insufficient_role_one_of({
    roles: new Intl.ListFormat(getLocale(), { type: "conjunction" }).format(names),
  });
}
