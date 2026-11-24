import { error } from "@sveltejs/kit";
import { listShareLinks, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** Share links are admin and owner only (task 29); anyone else gets the page's 404. */
export const load: PageServerLoad = async ({ locals, parent, params }) => {
  const { access, role } = await parent();
  if (access === "guest" || !can("share_links.manage", { role }).allowed) error(404);
  const links = await settle(() =>
    listShareLinks(locals.session.client(workspace(params.workspaceId)), params.workspaceId)
  );
  return { links, loadedAt: Date.now() };
};
