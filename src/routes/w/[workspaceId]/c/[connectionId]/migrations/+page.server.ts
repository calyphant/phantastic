import { getApplyStatus, getPendingConflicts, listMigrations, workspace } from "#lib/api/index.ts";
import { PAGE_SIZE } from "#lib/features/migrations/timeline/rows.svelte.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * The Timeline (Phase 6 task 21): the first page of migrations in the server's order, the
 * conflict summary for the banner and the apply lease, each seeded into its query so the first
 * paint makes no client request. `?table=` is the server's `table_name` filter (D4), read by the
 * page's own query, so the server reads the unfiltered first page only.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const [first, conflicts, lease] = await Promise.all([
    settle(() => listMigrations(client, params.connectionId, { limit: PAGE_SIZE, offset: 0 })),
    settle(() => getPendingConflicts(client, params.connectionId)),
    settle(() => getApplyStatus(client, params.connectionId)),
  ]);
  return { first, conflicts, lease, loadedAt: Date.now() };
};
