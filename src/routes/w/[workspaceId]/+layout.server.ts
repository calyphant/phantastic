import {
  ACCOUNT,
  GUEST_SESSION_ENDED,
  getAiStatus,
  getDefaultSchema,
  isApiError,
  isWorkspaceId,
  listWorkspaces,
  publicClient,
  workspace,
} from "#lib/api/index.ts";
import { WORKSPACE_ROLE } from "#lib/features/access/freshness.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import { away, toLogin, unavailable } from "#lib/server/guards.ts";
import { error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

/**
 * A workspace needs a token minted for it (F13, C5): the person's own, through the refresh, or a
 * share-link guest session. A refusal is about the workspace, not the session, so the person goes
 * back to their workspaces and is told why. While a staff member views as another user no
 * workspace opens at all (admin.md: the token is account-level).
 */
export const load: LayoutServerLoad = async ({ locals, params, url, cookies, depends, fetch }) => {
  // Reloaded alone when the role may have changed (F2, `features/access/freshness.ts`).
  depends(WORKSPACE_ROLE);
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
  const statusPromise = settle(() => getAiStatus(publicClient(fetch)));
  if (access === "guest") {
    // A guest session has no refresh and `ensure` cannot test it, so one cheap read the guest may
    // make proves it still holds: a revoked link ends here, with its notice, rather than as a
    // board of failed cards. The live case is the socket's `share_link_revoked` kill event.
    try {
      await getDefaultSchema(
        locals.session.client(workspace(params.workspaceId)),
        params.workspaceId
      );
    } catch (failure) {
      if (isApiError(failure) && failure.code === GUEST_SESSION_ENDED) {
        locals.session.leaveWorkspace(params.workspaceId);
        away(cookies, "/", "share_link_revoked");
      }
    }
    const aiStatus = await statusPromise;
    // A guest holds no account, so there is no user, workspace list or role to read.
    return {
      workspaceId: params.workspaceId,
      access,
      user: null,
      name: null,
      role: null,
      impersonating: false,
      aiStatus: aiStatus.ok ? aiStatus.data : null,
    };
  }
  // The role decides what the shell offers (F2); the backend still checks every call (C7). The
  // list is the only read that carries it, and a failure leaves the role unknown, which fails
  // closed rather than blocking the page.
  const [user, mine, aiStatus] = await Promise.all([
    locals.session.user(),
    listWorkspaces(locals.session.client(ACCOUNT)).catch(() => null),
    statusPromise,
  ]);
  const summary = mine?.find((ws) => ws.id === params.workspaceId) ?? null;
  // Sign-in lands here next time (D5). Only a member is remembered, never a guest.
  locals.session.rememberWorkspace(params.workspaceId);
  return {
    workspaceId: params.workspaceId,
    access,
    user,
    name: summary?.name ?? null,
    role: summary?.role ?? null,
    // A staff member viewing as this person reads only (D7); the bell then offers no actions.
    impersonating: locals.session.impersonation() !== null,
    aiStatus: aiStatus.ok ? aiStatus.data : null,
  };
};
