import { error } from "@sveltejs/kit";
import { listSupportAccess, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** Support access grants, for owners and admins (task 48). */
export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { role } = await parent();
  if (!can("support_access.manage", { role }).allowed) error(404);
  const grants = await settle(() =>
    listSupportAccess(locals.session.client(workspace(params.workspaceId)), params.workspaceId)
  );
  return { grants, loadedAt: Date.now() };
};
