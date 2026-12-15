import { error } from "@sveltejs/kit";
import { getPromotionRun, isApiError, workspace } from "#lib/api/index.ts";
import type { PageServerLoad } from "./$types";

/**
 * One promotion run (Phase 6 task 67, D27). The layout has already answered 404 for an id
 * that is not a UUID; a run this connection does not have answers 404 too, and so does a run
 * whose source is another connection — the run page lives on the source connection only.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  try {
    const run = await getPromotionRun(client, params.runId);
    if (run.source_connection_id !== params.connectionId) error(404);
    return { run, loadedAt: Date.now() };
  } catch (cause) {
    if (isApiError(cause) && cause.status === 404) error(404);
    throw cause;
  }
};
