import {
  getWorkspaceLimits,
  getWorkspaceSummary,
  listConnections,
  workspace,
} from "#lib/api/index.ts";
import { can, type AccessContext } from "#lib/domain/access/can.ts";
import { CONNECTIONS_PAGE } from "#lib/features/connections/list/queries.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * The connections list (task 11): the first page for everyone who may read it, the summary for a
 * member (a guest is refused it, D12) and the plan limits when the viewer may add a connection.
 * Each read settles on its own, so a failed summary hides only the attention filter.
 */
export const load: PageServerLoad = async ({ locals, parent, params }) => {
  const { access, role } = await parent();
  const guest = access === "guest";
  const ctx: AccessContext = { role, guest };
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const [first, summary, limits] = await Promise.all([
    settle(() => listConnections(client, { limit: CONNECTIONS_PAGE, offset: 0 })),
    guest ? notAsked<never>() : settle(() => getWorkspaceSummary(client)),
    can("connections.create", ctx).allowed
      ? settle(() => getWorkspaceLimits(client, id))
      : notAsked<never>(),
  ]);
  return { first, summary, limits, loadedAt: Date.now() };
};
