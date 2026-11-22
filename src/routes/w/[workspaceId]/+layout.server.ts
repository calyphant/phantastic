import { isWorkspaceId, workspace } from "#lib/api/index.ts";
import { away, toLogin, unavailable } from "#lib/server/guards.ts";
import { error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

/**
 * A workspace needs a token minted for it (F13, C5): the person's own, through the refresh, or a
 * share-link guest session. A refusal is about the workspace, not the session, so the person goes
 * back to their workspaces and is told why. While a staff member views as another user no
 * workspace opens at all (admin.md: the token is account-level).
 */
export const load: LayoutServerLoad = async ({ locals, params, url, cookies }) => {
  if (!isWorkspaceId(params.workspaceId)) error(404);
  if (locals.session.viewingAs()) {
    away(cookies, "/workspaces", "workspace_closed_while_viewing");
  }
  const outcome = await locals.session.ensure(workspace(params.workspaceId));
  if (outcome === "ended") toLogin(url);
  if (outcome === "forbidden") away(cookies, "/workspaces", "workspace_unavailable");
  if (outcome === "unavailable") unavailable();
  const access = locals.session.workspaceAccess(params.workspaceId);
  if (access === null) unavailable();
  // A guest has no account, so there is no user to read.
  const user = access === "member" ? await locals.session.user() : null;
  return { workspaceId: params.workspaceId, access, user };
};
