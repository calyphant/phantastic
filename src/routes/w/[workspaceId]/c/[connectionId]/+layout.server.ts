import { getConnection, getWorkspaceLimits, isApiError } from "#lib/api/index.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import { away, unavailable } from "#lib/server/guards.ts";
import { error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

/**
 * A connection page reads its connection first (F13). One that is gone, or that this person cannot
 * see, sends them to the workspace's connections with a notice; the workspace guard above has
 * already settled access to the workspace itself. The plan's limits say whether keep-alive is on
 * offer (D8): the overview and settings both word the stored flag through them, so they agree
 * (C38). A guest is not asked for them.
 */
export const load: LayoutServerLoad = async ({ locals, params, cookies, parent }) => {
  const { access } = await parent();
  const client = locals.session.workspaceClient(params.workspaceId);
  const limits =
    access === "guest"
      ? Promise.resolve(notAsked<Awaited<ReturnType<typeof getWorkspaceLimits>>>())
      : settle(() => getWorkspaceLimits(client, params.workspaceId));
  try {
    const connection = await getConnection(client, params.connectionId);
    const plan = await limits;
    return {
      connection,
      // When it was read, so the detail query seeded from it knows how fresh it is (D17).
      connectionLoadedAt: Date.now(),
      canKeepAlive: plan.ok ? plan.data.limits.can_keep_alive : null,
      tier: plan.ok ? plan.data.tier : null,
    };
  } catch (failure) {
    if (!isApiError(failure)) unavailable();
    if (failure.status === 404 || failure.status === 422) {
      // 422: an id that cannot be a connection is as missing as one that was deleted.
      away(cookies, `/w/${params.workspaceId}/connections`, "connection_not_found");
    }
    if (failure.status === 403) error(403);
    unavailable();
  }
};
