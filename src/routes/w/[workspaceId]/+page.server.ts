import {
  getAiCredits,
  getStorageSummary,
  getWorkspaceLimits,
  getWorkspaceSummary,
  listAudit,
  listConnections,
  listInvites,
  listMembers,
  workspace,
} from "#lib/api/index.ts";
import { can, type AccessContext } from "#lib/domain/access/can.ts";
import { BOARD_ACTIVITY, BOARD_CONNECTIONS } from "#lib/features/workspace/board/queries.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * The board (task 16). Each read settles on its own, so one failure never blanks the board; a
 * read the viewer's role does not allow is never made. A share-link guest is not a member: no
 * summary, limits or plan usage are asked for one (D1).
 */
export const load: PageServerLoad = async ({ locals, parent, params }) => {
  const { access, role } = await parent();
  const guest = access === "guest";
  const ctx: AccessContext = { role, guest };
  const client = locals.session.client(workspace(params.workspaceId));
  const id = params.workspaceId;
  const allowed = (action: Parameters<typeof can>[0]) => !guest && can(action, ctx).allowed;

  const [summary, connections, limits, members, invites, aiCredits, storage, activity] =
    await Promise.all([
      guest ? notAsked<never>() : settle(() => getWorkspaceSummary(client)),
      guest
        ? notAsked<never>()
        : settle(() => listConnections(client, { limit: BOARD_CONNECTIONS })),
      guest ? notAsked<never>() : settle(() => getWorkspaceLimits(client, id)),
      settle(() => listMembers(client, id)),
      allowed("invites.manage") ? settle(() => listInvites(client, id)) : notAsked<never>(),
      allowed("billing.manage") ? settle(() => getAiCredits(client, id)) : notAsked<never>(),
      allowed("backups.admin") ? settle(() => getStorageSummary(client)) : notAsked<never>(),
      allowed("audit.read")
        ? settle(() => listAudit(client, { limit: BOARD_ACTIVITY }))
        : notAsked<never>(),
    ]);

  return {
    board: { summary, connections, limits, members, invites, aiCredits, storage, activity },
    loadedAt: Date.now(),
  };
};
