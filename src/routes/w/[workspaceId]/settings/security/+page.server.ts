import { error } from "@sveltejs/kit";
import { getSecurityPolicy, listConnections, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** The security policy is the owner's (task 41); the connections show who would not meet it. */
export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { role } = await parent();
  if (!can("workspace.security_policy", { role }).allowed) error(404);
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const [policy, connections] = await Promise.all([
    settle(() => getSecurityPolicy(client, id)),
    settle(() => listConnections(client, { limit: 100 })),
  ]);
  return { policy, connections, loadedAt: Date.now() };
};
