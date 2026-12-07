import { getSensitiveColumns, getTableDetail, workspace } from "#lib/api/index.ts";
import { schemaPath } from "#lib/features/schema/paths.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import { away } from "#lib/server/guards.ts";
import type { PageServerLoad } from "./$types";

/**
 * One table, view or materialized view (Phase 5 task 27). The detail is read once and seeds the
 * query every tab reads (D7); the sensitive list marks masked columns. A table that is gone goes
 * back to the list with a notice, and an asleep database (`503`) renders the asleep state.
 */
export const load: PageServerLoad = async ({ locals, params, cookies }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const [detail, sensitive] = await Promise.all([
    settle(() => getTableDetail(client, params.connectionId, params.schema, params.table)),
    settle(() => getSensitiveColumns(client, params.connectionId)),
  ]);
  if (!detail.ok && (detail.status === 404 || detail.status === 422)) {
    away(cookies, schemaPath(params, params.schema), "table_not_found");
  }
  return {
    table: params.table,
    detail,
    sensitive,
    loadedAt: Date.now(),
    // The table's name leads the document title.
    titleLead: params.table,
  };
};
