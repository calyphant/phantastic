import type { ApiKeyItem, WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";

export type ApiKeyScope = ApiKeyItem["scope"];

/**
 * The highest role each scope may act as (users.md, "API key scope"): `read` is a viewer,
 * `write` an editor, `admin` an admin or owner. A scope is a ceiling, not a grant (D3).
 */
const SCOPE_CEILING = {
  read: "viewer",
  write: "editor",
  admin: "owner",
} as const satisfies Record<ApiKeyScope, WorkspaceRole>;

export const API_KEY_SCOPES = Object.keys(SCOPE_CEILING) as ApiKeyScope[];

/** What a key of `scope` acts as for an owner holding `role`: the lower of the two. */
export function effectiveRole(scope: ApiKeyScope, role: WorkspaceRole): WorkspaceRole {
  const ceiling = SCOPE_CEILING[scope];
  return ROLE_RANK[ceiling] < ROLE_RANK[role] ? ceiling : role;
}
