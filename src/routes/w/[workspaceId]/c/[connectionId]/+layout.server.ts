import { getConnection, isApiError } from "#lib/api/index.ts";
import { away, unavailable } from "#lib/server/guards.ts";
import { error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

/**
 * A connection page reads its connection first (F13). One that is gone, or that this person cannot
 * see, sends them to the workspace's connections with a notice; the workspace guard above has
 * already settled access to the workspace itself.
 */
export const load: LayoutServerLoad = async ({ locals, params, cookies, parent }) => {
  await parent();
  try {
    const connection = await getConnection(
      locals.session.workspaceClient(params.workspaceId),
      params.connectionId
    );
    // When it was read, so the detail query seeded from it knows how fresh it is (D17).
    return { connection, connectionLoadedAt: Date.now() };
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
