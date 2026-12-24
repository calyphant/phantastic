import { listApprovalRequests, workspace } from "#lib/api/index.ts";
import { approvalListParams, approvalRequestFilters } from "#lib/domain/migrations/approvals.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * Approval requests of one connection (Phase 6 task 42, D19): the page the URL's filters name,
 * read once here and seeded into the page's query. The filters are fixed with this load's clock,
 * so the page's query key does not move while it is open.
 */
export const load: PageServerLoad = async ({ locals, params, url }) => {
  const list = approvalListParams(url.searchParams);
  const filters = approvalRequestFilters(list, Date.now());
  const client = locals.session.client(workspace(params.workspaceId));
  const first = await settle(() => listApprovalRequests(client, params.connectionId, filters));
  return { list, filters, first, loadedAt: Date.now() };
};
