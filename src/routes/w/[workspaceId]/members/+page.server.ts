import { error } from "@sveltejs/kit";
import { getWorkspaceLimits, listInvites, listMembers, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** The roster for everyone, the open invites and the plan's limits for admins (task 22). */
export const load: PageServerLoad = async ({ locals, parent, params }) => {
  const { access, role } = await parent();
  // A share-link guest holds no membership; the roster is on the board for them (nav: memberOnly).
  if (access === "guest") error(404);
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const admin = can("invites.manage", { role }).allowed;
  const [members, invites, limits] = await Promise.all([
    settle(() => listMembers(client, id)),
    admin ? settle(() => listInvites(client, id)) : notAsked<never>(),
    admin ? settle(() => getWorkspaceLimits(client, id)) : notAsked<never>(),
  ]);
  return { members, invites, limits, loadedAt: Date.now() };
};
