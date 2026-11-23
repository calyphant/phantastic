import { error } from "@sveltejs/kit";
import { AUDIT_PAGE_DEFAULT, listAudit, listMembers, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { filtersOf } from "#lib/features/workspace/audit/filters.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** The audit log, admin and owner (task 47): the first page for the URL's filters, and the roster. */
export const load: PageServerLoad = async ({ locals, params, parent, url }) => {
  const { access, role } = await parent();
  if (access === "guest" || !can("audit.read", { role }).allowed) error(404);
  const client = locals.session.client(workspace(params.workspaceId));
  const filters = filtersOf(url.searchParams);
  const [first, members] = await Promise.all([
    settle(() => listAudit(client, { ...filters, limit: AUDIT_PAGE_DEFAULT })),
    settle(() => listMembers(client, params.workspaceId)),
  ]);
  return { filters, first, members, loadedAt: Date.now() };
};
