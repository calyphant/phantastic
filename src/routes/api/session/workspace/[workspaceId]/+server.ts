import { isWorkspaceId } from "#lib/api/index.ts";
import { badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import type { RequestHandler } from "./$types";

/**
 * Forget this browser's access to one workspace (its token, guest session and share mapping).
 * The workspace socket calls it after a kill event. It is idempotent: leaving a workspace this
 * browser holds nothing for is still a 204.
 */
export const DELETE: RequestHandler = ({ request, url, params, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  if (!isWorkspaceId(params.workspaceId)) {
    return badRequest("invalid_workspace", "Invalid workspace id");
  }
  locals.session.leaveWorkspace(params.workspaceId);
  return new Response(null, { status: 204 });
};
