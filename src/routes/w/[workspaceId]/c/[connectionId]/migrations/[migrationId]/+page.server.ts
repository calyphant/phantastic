import { error } from "@sveltejs/kit";
import { getMigration, isApiError, workspace } from "#lib/api/index.ts";
import type { PageServerLoad } from "./$types";

/**
 * One migration (Phase 6 task 34). The layout has already answered 404 for an id that is not a
 * UUID; a migration this connection does not have answers 404 too, so a stale link never shows
 * an empty page. Any other failure is thrown to the error page with its status.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  try {
    const migration = await getMigration(client, params.connectionId, params.migrationId);
    return { migration, loadedAt: Date.now() };
  } catch (cause) {
    if (isApiError(cause) && cause.status === 404) error(404);
    throw cause;
  }
};
