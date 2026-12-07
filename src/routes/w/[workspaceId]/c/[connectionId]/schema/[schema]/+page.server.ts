import { listSchemaTables, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * The Schema list (Phase 5 task 20): one read of the schema's tables, settled so an asleep
 * database (`503`) renders the asleep state with Wake up instead of a 500.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const tables = await settle(() => listSchemaTables(client, params.connectionId, params.schema));
  return { tables, tablesLoadedAt: Date.now() };
};
